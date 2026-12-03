// Package tiktokoauth refreshes TikTok Login Kit user tokens (the account
// connected for the Content Posting API). The authorize and code exchange
// run in the Next.js app; this service only keeps the token fresh.
//
// Endpoint and fields follow developers.tiktok.com "Manage User Access
// Tokens": POST https://open.tiktokapis.com/v2/oauth/token/ with a form body
// (client_key, client_secret, grant_type=refresh_token, refresh_token). Every
// refresh returns a new refresh_token that replaces the stored one. The
// error shape {error, error_description, log_id} is taken from TikTok's
// OAuth error-handling page, which could not be fetched while writing this
// (unverified against a live app).
package tiktokoauth

import (
	"context"
	"encoding/json"
	"net/url"
	"strconv"
	"time"

	"github.com/syabanf/white-superapp/white-backend/pkg/apperr"
	"github.com/syabanf/white-superapp/white-backend/pkg/httpx"
)

const (
	provider = "tiktok"
	TokenURL = "https://open.tiktokapis.com/v2/oauth/token/"
	Timeout  = 15 * time.Second
)

type Refreshed struct {
	AccessToken string
	// RefreshToken is the replacement; empty when TikTok sent none.
	RefreshToken string
	ExpiresIn    *int
	OpenID       string
}

type Client struct {
	HTTP     *httpx.Client
	TokenURL string
}

func New() *Client { return &Client{HTTP: httpx.New(Timeout), TokenURL: TokenURL} }

type tokenBody struct {
	AccessToken      string `json:"access_token"`
	RefreshToken     string `json:"refresh_token"`
	ExpiresIn        *int   `json:"expires_in"`
	OpenID           string `json:"open_id"`
	Error            string `json:"error"`
	ErrorDescription string `json:"error_description"`
}

// Refresh trades a refresh token for a new access token. invalid_grant (a
// revoked or expired refresh token) maps to TOKEN_EXPIRED so the user is
// asked to reconnect.
func (c *Client) Refresh(ctx context.Context, clientKey, clientSecret, refreshToken string) (*Refreshed, error) {
	form := url.Values{
		"client_key":    {clientKey},
		"client_secret": {clientSecret},
		"grant_type":    {"refresh_token"},
		"refresh_token": {refreshToken},
	}
	res, err := c.HTTP.PostForm(ctx, c.TokenURL, form, map[string]string{"Cache-Control": "no-cache"})
	if err != nil {
		return nil, apperr.FromProvider(provider, apperr.Network, "Tidak dapat menghubungi server token TikTok", err)
	}
	var body tokenBody
	_ = json.Unmarshal(res.Body, &body)
	if res.Status >= 400 || body.Error != "" || body.AccessToken == "" {
		code := apperr.Permission
		reason := body.Error
		if reason == "invalid_grant" {
			code = apperr.TokenExpired
		}
		if reason == "" {
			reason = strconv.Itoa(res.Status)
		}
		return nil, apperr.FromProvider(provider, code, "TikTok menolak refresh token ("+reason+").", nil)
	}
	return &Refreshed{AccessToken: body.AccessToken, RefreshToken: body.RefreshToken, ExpiresIn: body.ExpiresIn, OpenID: body.OpenID}, nil
}
