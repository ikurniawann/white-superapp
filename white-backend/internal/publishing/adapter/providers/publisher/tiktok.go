package publisher

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode/utf16"

	"github.com/syabanf/white-superapp/white-backend/internal/publishing/domain"
	"github.com/syabanf/white-superapp/white-backend/pkg/apperr"
)

// TikTok Content Posting API v2, Direct Post.
//
// Endpoints and field names were checked against developers.tiktok.com
// (Content Posting API reference: Query Creator Info, Video Direct Post,
// Photo Post, Get Post Status) on 2026-12-03. Not yet run against a live
// TikTok app: media URLs must sit under a domain or URL prefix verified in
// the TikTok developer portal (PULL_FROM_URL), and an unaudited app can only
// post with privacy SELF_ONLY.
const (
	TikTokProviderName = "tiktok-publisher"
	TikTokBaseURL      = "https://open.tiktokapis.com"
	// Status is polled every 5 s up to 36 times (3 minutes). The status
	// endpoint allows 30 requests per minute per token.
	DefaultTikTokPollInterval = 5 * time.Second
	DefaultTikTokPollMax      = 36
	// PrivacySelfOnly is the only level an unaudited app may use.
	PrivacySelfOnly = "SELF_ONLY"

	tiktokTitleMax       = 2200 // video title, UTF-16 units
	tiktokPhotoDescMax   = 4000 // photo description, UTF-16 units
	tiktokPhotoMax       = 35
	tiktokCreatorInfo    = "/v2/post/publish/creator_info/query/"
	tiktokVideoInit      = "/v2/post/publish/video/init/"
	tiktokContentInit    = "/v2/post/publish/content/init/"
	tiktokStatusFetch    = "/v2/post/publish/status/fetch/"
	tiktokStatusComplete = "PUBLISH_COMPLETE"
	tiktokStatusFailed   = "FAILED"
	tiktokStatusInbox    = "SEND_TO_USER_INBOX"
)

// TikTok publishes one video or a photo carousel to the creator account
// whose user token comes in PublishInput.AccessToken.
type TikTok struct {
	HTTP         *http.Client
	BaseURL      string
	PollInterval time.Duration
	PollMax      int
	// PreferredPrivacy is used when the creator allows it; otherwise the
	// first level creator_info returns. Keep SELF_ONLY until the app passes
	// TikTok's audit, then set e.g. PUBLIC_TO_EVERYONE.
	PreferredPrivacy string
}

func NewTikTok() *TikTok {
	return &TikTok{
		HTTP:             &http.Client{Timeout: 60 * time.Second},
		BaseURL:          TikTokBaseURL,
		PollInterval:     DefaultTikTokPollInterval,
		PollMax:          DefaultTikTokPollMax,
		PreferredPrivacy: PrivacySelfOnly,
	}
}

type tiktokError struct {
	Code    string `json:"code"`
	Message string `json:"message"`
	LogID   string `json:"log_id"`
}

type creatorInfo struct {
	Username        string   `json:"creator_username"`
	PrivacyOptions  []string `json:"privacy_level_options"`
	CommentDisabled bool     `json:"comment_disabled"`
	DuetDisabled    bool     `json:"duet_disabled"`
	StitchDisabled  bool     `json:"stitch_disabled"`
	MaxVideoSec     int      `json:"max_video_post_duration_sec"`
}

type tiktokPostInfo struct {
	Title          string `json:"title,omitempty"`
	Description    string `json:"description,omitempty"`
	PrivacyLevel   string `json:"privacy_level"`
	DisableComment bool   `json:"disable_comment"`
	// Video only.
	DisableDuet   *bool `json:"disable_duet,omitempty"`
	DisableStitch *bool `json:"disable_stitch,omitempty"`
	// Photo only.
	AutoAddMusic *bool `json:"auto_add_music,omitempty"`
}

type tiktokSourceInfo struct {
	Source          string   `json:"source"`
	VideoURL        string   `json:"video_url,omitempty"`
	PhotoImages     []string `json:"photo_images,omitempty"`
	PhotoCoverIndex *int     `json:"photo_cover_index,omitempty"`
}

type tiktokInitRequest struct {
	PostInfo   tiktokPostInfo   `json:"post_info"`
	SourceInfo tiktokSourceInfo `json:"source_info"`
	// Photo only.
	PostMode  string `json:"post_mode,omitempty"`
	MediaType string `json:"media_type,omitempty"`
}

type postStatus struct {
	Status     string `json:"status"`
	FailReason string `json:"fail_reason"`
	// Spelled this way in TikTok's API.
	PostIDs []json.Number `json:"publicaly_available_post_id"`
}

func (t *TikTok) Publish(ctx context.Context, in domain.PublishInput) (*domain.PublishResult, error) {
	if in.Format == domain.FormatStory {
		return nil, tiktokErr(apperr.Unknown, "TikTok tidak mendukung story lewat API. Pilih format feed atau reel.")
	}
	var videos, images []domain.PublishMedia
	for _, m := range in.Media {
		if m.Kind == domain.MediaVideo {
			videos = append(videos, m)
		} else {
			images = append(images, m)
		}
	}
	switch {
	case len(videos) > 0 && len(in.Media) > 1:
		return nil, tiktokErr(apperr.Unknown, "TikTok hanya menerima satu video per post, tanpa foto tambahan.")
	case len(videos) == 0 && len(images) == 0:
		return nil, tiktokErr(apperr.Unknown, "TikTok membutuhkan satu video atau minimal satu foto.")
	case len(images) > tiktokPhotoMax:
		return nil, tiktokErr(apperr.Unknown, fmt.Sprintf("TikTok menerima maksimal %d foto per post.", tiktokPhotoMax))
	}

	var info creatorInfo
	if err := t.call(ctx, in.AccessToken, tiktokCreatorInfo, nil, &info); err != nil {
		return nil, err
	}
	privacy, ok := pickPrivacy(info.PrivacyOptions, t.PreferredPrivacy)
	if !ok {
		return nil, tiktokErr(apperr.Unknown, "Akun TikTok tidak memberi pilihan privasi untuk posting.")
	}

	req := tiktokInitRequest{PostInfo: tiktokPostInfo{PrivacyLevel: privacy, DisableComment: info.CommentDisabled}}
	path, kind := tiktokVideoInit, "video"
	if len(videos) == 1 {
		req.PostInfo.Title = truncateUTF16(in.Text, tiktokTitleMax)
		req.PostInfo.DisableDuet, req.PostInfo.DisableStitch = &info.DuetDisabled, &info.StitchDisabled
		req.SourceInfo = tiktokSourceInfo{Source: "PULL_FROM_URL", VideoURL: videos[0].URL}
	} else {
		path, kind = tiktokContentInit, "photo"
		urls := make([]string, 0, len(images))
		for _, m := range images {
			urls = append(urls, m.URL)
		}
		cover, music := 0, true
		req.PostInfo.Description = truncateUTF16(in.Text, tiktokPhotoDescMax)
		req.PostInfo.AutoAddMusic = &music
		req.SourceInfo = tiktokSourceInfo{Source: "PULL_FROM_URL", PhotoImages: urls, PhotoCoverIndex: &cover}
		req.PostMode, req.MediaType = "DIRECT_POST", "PHOTO"
	}
	var init struct {
		PublishID string `json:"publish_id"`
	}
	if err := t.call(ctx, in.AccessToken, path, req, &init); err != nil {
		return nil, err
	}
	if init.PublishID == "" {
		return nil, tiktokErr(apperr.Unknown, "TikTok tidak mengembalikan publish_id.")
	}
	st, err := t.waitForPublish(ctx, in.AccessToken, init.PublishID)
	if err != nil {
		return nil, err
	}
	// Posts that are not public (SELF_ONLY) have no public post id; the
	// publish id is kept instead so the target still has a reference.
	if len(st.PostIDs) == 0 {
		return &domain.PublishResult{ExternalID: init.PublishID}, nil
	}
	postID := st.PostIDs[0].String()
	var permalink *string
	if info.Username != "" {
		link := "https://www.tiktok.com/@" + info.Username + "/" + kind + "/" + postID
		permalink = &link
	}
	return &domain.PublishResult{ExternalID: postID, Permalink: permalink}, nil
}

// pickPrivacy returns the preferred level when the creator allows it,
// otherwise the first allowed level.
func pickPrivacy(options []string, preferred string) (string, bool) {
	if preferred != "" && slices.Contains(options, preferred) {
		return preferred, true
	}
	if len(options) == 0 {
		return "", false
	}
	return options[0], true
}

func (t *TikTok) waitForPublish(ctx context.Context, token, publishID string) (*postStatus, error) {
	for i := 0; i < t.PollMax; i++ {
		var st postStatus
		if err := t.call(ctx, token, tiktokStatusFetch, map[string]string{"publish_id": publishID}, &st); err != nil {
			return nil, err
		}
		switch st.Status {
		case tiktokStatusComplete:
			return &st, nil
		case tiktokStatusFailed:
			return nil, tiktokErr(apperr.Unknown, failReasonMessage(st.FailReason))
		case tiktokStatusInbox:
			return nil, tiktokErr(apperr.Unknown, "Post masuk ke inbox TikTok dan perlu diselesaikan di aplikasi TikTok.")
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(t.PollInterval):
		}
	}
	return nil, tiktokErr(apperr.Network, "TikTok terlalu lama memproses post. Cek akun TikTok sebelum mencoba lagi agar tidak terbit dua kali.")
}

// call POSTs JSON (no body when payload is nil, as in TikTok's creator_info
// example) and decodes the {data, error} envelope.
func (t *TikTok) call(ctx context.Context, token, path string, payload, out any) error {
	var body io.Reader
	if payload != nil {
		b, err := json.Marshal(payload)
		if err != nil {
			return err
		}
		body = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(t.BaseURL, "/")+path, body)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json; charset=UTF-8")
	res, err := t.HTTP.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return apperr.FromProvider(TikTokProviderName, apperr.Network, "Tidak dapat menghubungi TikTok", err)
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return apperr.FromProvider(TikTokProviderName, apperr.Network, "Respons TikTok terputus", err)
	}
	var env struct {
		Data  json.RawMessage `json:"data"`
		Error tiktokError     `json:"error"`
	}
	_ = json.Unmarshal(raw, &env)
	if env.Error.Code != "" && env.Error.Code != "ok" {
		return mapTikTokError(res.StatusCode, env.Error)
	}
	if res.StatusCode >= 400 {
		return mapTikTokError(res.StatusCode, tiktokError{Code: fmt.Sprintf("http_%d", res.StatusCode)})
	}
	if out != nil && len(env.Data) > 0 {
		if err := json.Unmarshal(env.Data, out); err != nil {
			return apperr.FromProvider(TikTokProviderName, apperr.Unknown, "Respons TikTok tidak bisa dibaca", err)
		}
	}
	return nil
}

func mapTikTokError(status int, e tiktokError) error {
	code, msg := apperr.Unknown, ""
	switch e.Code {
	case "access_token_invalid":
		code, msg = apperr.TokenExpired, "Token TikTok kedaluwarsa atau dicabut. Sambungkan ulang akun TikTok."
	case "scope_not_authorized":
		code, msg = apperr.Permission, "Akun TikTok belum memberi izin posting (video.publish). Sambungkan ulang akun TikTok."
	case "rate_limit_exceeded":
		code, msg = apperr.RateLimit, "Batas request TikTok tercapai. Coba lagi beberapa menit lagi."
	case "spam_risk_too_many_posts", "spam_risk_too_many_pending_share":
		code, msg = apperr.RateLimit, "Akun TikTok sudah mencapai batas posting harian."
	case "reached_active_user_cap":
		code, msg = apperr.RateLimit, "Kuota harian pengguna aktif app TikTok sudah habis."
	case "spam_risk_user_banned_from_posting":
		msg = "Akun TikTok ini sedang diblokir dari posting."
	case "unaudited_client_can_only_post_to_private_accounts":
		msg = "App TikTok belum lolos audit, jadi hanya bisa posting dengan privasi SELF_ONLY ke akun privat."
	case "url_ownership_unverified":
		msg = "Domain media belum diverifikasi di TikTok. Verifikasi domain atau URL prefix di portal developer TikTok."
	case "privacy_level_option_mismatch":
		msg = "Pilihan privasi tidak diizinkan untuk akun TikTok ini."
	case "invalid_param":
		msg = "TikTok menolak data post: " + e.Message
	default:
		if status >= 500 || e.Code == "internal_error" {
			code, msg = apperr.Network, "Server TikTok sedang bermasalah. Coba lagi nanti."
		} else {
			msg = "TikTok menolak permintaan (" + e.Code + ")."
		}
	}
	return apperr.FromProvider(TikTokProviderName, code, msg, fmt.Errorf("tiktok %d %s: %s (log_id %s)", status, e.Code, e.Message, e.LogID))
}

func failReasonMessage(reason string) string {
	switch reason {
	case "video_pull_failed", "photo_pull_failed":
		return "TikTok gagal mengambil media dari URL. Pastikan URL publik dan domainnya sudah diverifikasi."
	case "file_format_check_failed":
		return "Format file ditolak TikTok."
	case "duration_check_failed":
		return "Durasi video tidak sesuai batas akun TikTok."
	case "frame_rate_check_failed":
		return "Frame rate video ditolak TikTok."
	case "picture_size_check_failed":
		return "Ukuran gambar ditolak TikTok."
	case "auth_removed":
		return "Izin app dicabut dari akun TikTok. Sambungkan ulang akun TikTok."
	case "publish_cancelled":
		return "Post dibatalkan di TikTok."
	case "spam_risk_too_many_posts", "spam_risk_user_banned_from_posting", "spam_risk_text", "spam_risk":
		return "TikTok menahan post karena risiko spam (" + reason + ")."
	}
	if reason == "" {
		reason = "tanpa alasan"
	}
	return "TikTok gagal menerbitkan post (" + reason + ")."
}

func tiktokErr(code apperr.Code, msg string) error {
	return apperr.FromProvider(TikTokProviderName, code, msg, nil)
}

// truncateUTF16 cuts s to at most max UTF-16 code units (TikTok's limit
// unit) without splitting a surrogate pair.
func truncateUTF16(s string, max int) string {
	n := 0
	for i, r := range s {
		w := utf16.RuneLen(r)
		if n+w > max {
			return s[:i]
		}
		n += w
	}
	return s
}
