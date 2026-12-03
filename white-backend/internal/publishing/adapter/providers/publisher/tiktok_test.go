package publisher

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/syabanf/white-superapp/white-backend/internal/publishing/domain"
	"github.com/syabanf/white-superapp/white-backend/pkg/apperr"
)

type ttCall struct {
	Path string
	Auth string
	Body map[string]any
	Raw  string
}

// ttStub is a fake open.tiktokapis.com: queued JSON bodies per path, the
// last one repeats.
type ttStub struct {
	mu     sync.Mutex
	calls  []ttCall
	queue  map[string][]string
	status map[string]int
}

func newTTStub() *ttStub { return &ttStub{queue: map[string][]string{}, status: map[string]int{}} }

func (s *ttStub) on(path string, bodies ...string) { s.queue[path] = append(s.queue[path], bodies...) }

func (s *ttStub) handler(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	raw, _ := io.ReadAll(r.Body)
	c := ttCall{Path: r.URL.Path, Auth: r.Header.Get("Authorization"), Raw: string(raw)}
	_ = json.Unmarshal(raw, &c.Body)
	s.calls = append(s.calls, c)
	if r.Method != http.MethodPost || r.Header.Get("Content-Type") != "application/json; charset=UTF-8" {
		w.WriteHeader(400)
		_, _ = w.Write([]byte(`{"error":{"code":"invalid_param","message":"bad request"}}`))
		return
	}
	q := s.queue[r.URL.Path]
	if len(q) == 0 {
		w.WriteHeader(404)
		_, _ = w.Write([]byte(`{"error":{"code":"not_found","message":"unexpected ` + r.URL.Path + `"}}`))
		return
	}
	body := q[0]
	if len(q) > 1 {
		s.queue[r.URL.Path] = q[1:]
	}
	if st := s.status[r.URL.Path]; st != 0 {
		w.WriteHeader(st)
	}
	_, _ = w.Write([]byte(body))
}

func (s *ttStub) callsTo(path string) []ttCall {
	var out []ttCall
	for _, c := range s.calls {
		if c.Path == path {
			out = append(out, c)
		}
	}
	return out
}

func newTT(t *testing.T, s *ttStub) *TikTok {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(s.handler))
	t.Cleanup(srv.Close)
	tt := NewTikTok()
	tt.BaseURL = srv.URL
	tt.PollInterval = time.Millisecond
	tt.PollMax = 4
	return tt
}

const (
	creatorOK = `{"data":{"creator_username":"kopisenja","creator_nickname":"Kopi Senja","privacy_level_options":["PUBLIC_TO_EVERYONE","MUTUAL_FOLLOW_FRIENDS","SELF_ONLY"],"comment_disabled":false,"duet_disabled":true,"stitch_disabled":false,"max_video_post_duration_sec":600},"error":{"code":"ok","message":"","log_id":"l1"}}`
	initOK    = `{"data":{"publish_id":"v_pub_url~v2.123"},"error":{"code":"ok","message":"","log_id":"l2"}}`
)

func status(st, reason, ids string) string {
	return `{"data":{"status":"` + st + `","fail_reason":"` + reason + `","publicaly_available_post_id":[` + ids + `],"downloaded_bytes":0},"error":{"code":"ok","message":"","log_id":"l3"}}`
}

func TestTikTokVideoDirectPost(t *testing.T) {
	s := newTTStub()
	s.on(tiktokCreatorInfo, creatorOK)
	s.on(tiktokVideoInit, initOK)
	s.on(tiktokStatusFetch, status("PROCESSING_DOWNLOAD", "", ""), status("PUBLISH_COMPLETE", "", "7350000000000000001"))
	tt := newTT(t, s)
	caption := strings.Repeat("é", 2300)
	res, err := tt.Publish(context.Background(), domain.PublishInput{
		Platform: domain.PlatformTikTok, Format: domain.FormatReel, AccessToken: "act.1", AccountExternalID: "oid", Text: caption,
		Media: []domain.PublishMedia{{URL: "https://cdn.mixist.id/v.mp4", Kind: domain.MediaVideo}},
	})
	if err != nil {
		t.Fatal(err)
	}
	if res.ExternalID != "7350000000000000001" || res.Permalink == nil || *res.Permalink != "https://www.tiktok.com/@kopisenja/video/7350000000000000001" {
		t.Fatalf("%+v", res)
	}
	ci := s.callsTo(tiktokCreatorInfo)
	if len(ci) != 1 || ci[0].Auth != "Bearer act.1" || ci[0].Raw != "" {
		t.Fatalf("creator info call: %+v", ci)
	}
	init := s.callsTo(tiktokVideoInit)[0].Body
	post := init["post_info"].(map[string]any)
	src := init["source_info"].(map[string]any)
	// SELF_ONLY is preferred by default and allowed here.
	if post["privacy_level"] != "SELF_ONLY" || post["disable_duet"] != true || post["disable_stitch"] != false || post["disable_comment"] != false {
		t.Fatalf("post_info %v", post)
	}
	if title := post["title"].(string); len([]rune(title)) != tiktokTitleMax {
		t.Fatalf("title not cut to %d: %d", tiktokTitleMax, len([]rune(title)))
	}
	if src["source"] != "PULL_FROM_URL" || src["video_url"] != "https://cdn.mixist.id/v.mp4" || init["post_mode"] != nil || init["media_type"] != nil {
		t.Fatalf("source_info %v / %v", src, init)
	}
	if _, ok := post["auto_add_music"]; ok {
		t.Fatal("photo field in video request")
	}
	polls := s.callsTo(tiktokStatusFetch)
	if len(polls) != 2 || polls[0].Body["publish_id"] != "v_pub_url~v2.123" {
		t.Fatalf("polls %+v", polls)
	}
}

func TestTikTokPhotoCarousel(t *testing.T) {
	s := newTTStub()
	s.on(tiktokCreatorInfo, creatorOK)
	s.on(tiktokContentInit, initOK)
	s.on(tiktokStatusFetch, status("PUBLISH_COMPLETE", "", ""))
	tt := newTT(t, s)
	tt.PreferredPrivacy = "PUBLIC_TO_EVERYONE"
	res, err := tt.Publish(context.Background(), domain.PublishInput{
		Platform: domain.PlatformTikTok, Format: domain.FormatFeed, AccessToken: "act.1", Text: "Menu baru #kopi",
		Media: []domain.PublishMedia{{URL: "https://cdn.mixist.id/1.jpg", Kind: domain.MediaImage}, {URL: "https://cdn.mixist.id/2.jpg", Kind: domain.MediaImage}},
	})
	if err != nil {
		t.Fatal(err)
	}
	// No public post id: the publish id is the reference, no permalink.
	if res.ExternalID != "v_pub_url~v2.123" || res.Permalink != nil {
		t.Fatalf("%+v", res)
	}
	init := s.callsTo(tiktokContentInit)[0].Body
	post := init["post_info"].(map[string]any)
	src := init["source_info"].(map[string]any)
	if init["post_mode"] != "DIRECT_POST" || init["media_type"] != "PHOTO" {
		t.Fatalf("%v", init)
	}
	if post["privacy_level"] != "PUBLIC_TO_EVERYONE" || post["description"] != "Menu baru #kopi" || post["auto_add_music"] != true || post["disable_comment"] != false {
		t.Fatalf("post_info %v", post)
	}
	if _, ok := post["disable_duet"]; ok {
		t.Fatal("video field in photo request")
	}
	imgs := src["photo_images"].([]any)
	if src["source"] != "PULL_FROM_URL" || len(imgs) != 2 || imgs[1] != "https://cdn.mixist.id/2.jpg" || src["photo_cover_index"] != float64(0) {
		t.Fatalf("source_info %v", src)
	}
}

func TestTikTokStatusFailureAndTimeout(t *testing.T) {
	s := newTTStub()
	s.on(tiktokCreatorInfo, creatorOK)
	s.on(tiktokVideoInit, initOK)
	s.on(tiktokStatusFetch, status("PROCESSING_DOWNLOAD", "", ""), status("FAILED", "video_pull_failed", ""))
	in := domain.PublishInput{Platform: domain.PlatformTikTok, AccessToken: "a", Media: []domain.PublishMedia{{URL: "https://x/v.mp4", Kind: domain.MediaVideo}}}
	_, err := newTT(t, s).Publish(context.Background(), in)
	e := apperr.As(err)
	if e.Code != apperr.Unknown || e.Provider != TikTokProviderName || !strings.Contains(e.Message, "mengambil media") {
		t.Fatalf("%+v", e)
	}

	s = newTTStub()
	s.on(tiktokCreatorInfo, creatorOK)
	s.on(tiktokVideoInit, initOK)
	s.on(tiktokStatusFetch, status("PROCESSING_DOWNLOAD", "", ""))
	tt := newTT(t, s)
	_, err = tt.Publish(context.Background(), in)
	if e := apperr.As(err); e.Code != apperr.Network || len(s.callsTo(tiktokStatusFetch)) != tt.PollMax {
		t.Fatalf("%+v polls=%d", e, len(s.callsTo(tiktokStatusFetch)))
	}
}

func TestTikTokPrivacyFallback(t *testing.T) {
	cases := []struct {
		options   []string
		preferred string
		want      string
		ok        bool
	}{
		{[]string{"PUBLIC_TO_EVERYONE", "SELF_ONLY"}, "SELF_ONLY", "SELF_ONLY", true},
		{[]string{"FOLLOWER_OF_CREATOR", "MUTUAL_FOLLOW_FRIENDS"}, "SELF_ONLY", "FOLLOWER_OF_CREATOR", true},
		{[]string{"MUTUAL_FOLLOW_FRIENDS", "SELF_ONLY"}, "", "MUTUAL_FOLLOW_FRIENDS", true},
		{nil, "SELF_ONLY", "", false},
	}
	for _, tc := range cases {
		got, ok := pickPrivacy(tc.options, tc.preferred)
		if got != tc.want || ok != tc.ok {
			t.Errorf("%v pref %q: %q %v", tc.options, tc.preferred, got, ok)
		}
	}

	// The creator does not allow the preferred level: the first allowed one is sent.
	s := newTTStub()
	s.on(tiktokCreatorInfo, `{"data":{"creator_username":"k","privacy_level_options":["FOLLOWER_OF_CREATOR","MUTUAL_FOLLOW_FRIENDS"]},"error":{"code":"ok"}}`)
	s.on(tiktokVideoInit, initOK)
	s.on(tiktokStatusFetch, status("PUBLISH_COMPLETE", "", "1"))
	in := domain.PublishInput{Platform: domain.PlatformTikTok, AccessToken: "a", Media: []domain.PublishMedia{{URL: "https://x/v.mp4", Kind: domain.MediaVideo}}}
	if _, err := newTT(t, s).Publish(context.Background(), in); err != nil {
		t.Fatal(err)
	}
	if got := s.callsTo(tiktokVideoInit)[0].Body["post_info"].(map[string]any)["privacy_level"]; got != "FOLLOWER_OF_CREATOR" {
		t.Fatalf("privacy %v", got)
	}

	// No options at all: refused before init.
	s = newTTStub()
	s.on(tiktokCreatorInfo, `{"data":{"privacy_level_options":[]},"error":{"code":"ok"}}`)
	if _, err := newTT(t, s).Publish(context.Background(), in); err == nil || len(s.callsTo(tiktokVideoInit)) != 0 {
		t.Fatalf("expected refusal, got %v", err)
	}
}

func TestTikTokErrorMapping(t *testing.T) {
	video := []domain.PublishMedia{{URL: "https://x/v.mp4", Kind: domain.MediaVideo}}
	cases := []struct {
		status    int
		body      string
		code      apperr.Code
		reconnect bool
	}{
		{401, `{"data":{},"error":{"code":"access_token_invalid","message":"expired","log_id":"x"}}`, apperr.TokenExpired, true},
		{401, `{"data":{},"error":{"code":"scope_not_authorized","message":"","log_id":"x"}}`, apperr.Permission, true},
		{429, `{"data":{},"error":{"code":"rate_limit_exceeded","message":"","log_id":"x"}}`, apperr.RateLimit, false},
		{403, `{"data":{},"error":{"code":"url_ownership_unverified","message":"","log_id":"x"}}`, apperr.Unknown, false},
		{403, `{"data":{},"error":{"code":"unaudited_client_can_only_post_to_private_accounts","message":"","log_id":"x"}}`, apperr.Unknown, false},
		{502, `bad gateway`, apperr.Network, false},
	}
	for _, tc := range cases {
		s := newTTStub()
		s.on(tiktokCreatorInfo, creatorOK)
		s.on(tiktokVideoInit, tc.body)
		s.status[tiktokVideoInit] = tc.status
		_, err := newTT(t, s).Publish(context.Background(), domain.PublishInput{Platform: domain.PlatformTikTok, AccessToken: "a", Media: video})
		if e := apperr.As(err); e.Code != tc.code || e.RequiresReconnect != tc.reconnect || e.Provider != TikTokProviderName {
			t.Errorf("%d %s: %+v", tc.status, tc.body, e)
		}
	}

	// Media rules are checked before any call.
	for _, in := range []domain.PublishInput{
		{Format: domain.FormatStory, Media: video},
		{Media: append(video, domain.PublishMedia{URL: "https://x/1.jpg", Kind: domain.MediaImage})},
		{Media: make([]domain.PublishMedia, tiktokPhotoMax+1)},
	} {
		s := newTTStub()
		in.Platform = domain.PlatformTikTok
		if _, err := newTT(t, s).Publish(context.Background(), in); err == nil || len(s.calls) != 0 {
			t.Errorf("%+v: err=%v calls=%d", in, err, len(s.calls))
		}
	}
}

func TestTruncateUTF16(t *testing.T) {
	if got := truncateUTF16("ab😀c", 3); got != "ab" {
		t.Fatalf("surrogate pair split: %q", got)
	}
	if got := truncateUTF16("ab😀c", 4); got != "ab😀" {
		t.Fatalf("%q", got)
	}
	if got := truncateUTF16("abc", 10); got != "abc" {
		t.Fatalf("%q", got)
	}
}
