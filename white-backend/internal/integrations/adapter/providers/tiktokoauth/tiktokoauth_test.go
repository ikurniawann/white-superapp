package tiktokoauth

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/syabanf/white-superapp/white-backend/pkg/apperr"
	"github.com/syabanf/white-superapp/white-backend/pkg/httpx"
)

func newTestClient(t *testing.T, h http.HandlerFunc) *Client {
	t.Helper()
	srv := httptest.NewServer(h)
	t.Cleanup(srv.Close)
	return &Client{HTTP: httpx.New(2 * time.Second), TokenURL: srv.URL + "/v2/oauth/token/"}
}

func TestRefresh(t *testing.T) {
	c := newTestClient(t, func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		if r.Method != http.MethodPost || r.URL.Path != "/v2/oauth/token/" || r.Form.Get("grant_type") != "refresh_token" ||
			r.Form.Get("client_key") != "ck" || r.Form.Get("client_secret") != "cs" || r.Form.Get("refresh_token") != "rt-old" {
			w.WriteHeader(400)
			_, _ = w.Write([]byte(`{"error":"invalid_request","error_description":"bad"}`))
			return
		}
		_, _ = w.Write([]byte(`{"access_token":"act.new","expires_in":86400,"open_id":"oid","refresh_expires_in":31536000,"refresh_token":"rft.new","scope":"user.info.basic,video.publish","token_type":"Bearer"}`))
	})
	got, err := c.Refresh(context.Background(), "ck", "cs", "rt-old")
	if err != nil {
		t.Fatal(err)
	}
	if got.AccessToken != "act.new" || got.RefreshToken != "rft.new" || got.ExpiresIn == nil || *got.ExpiresIn != 86400 || got.OpenID != "oid" {
		t.Fatalf("%+v", got)
	}
}

func TestRefreshErrors(t *testing.T) {
	cases := []struct {
		status int
		body   string
		want   apperr.Code
	}{
		{400, `{"error":"invalid_grant","error_description":"Refresh token is invalid or expired."}`, apperr.TokenExpired},
		{401, `{"error":"invalid_client"}`, apperr.Permission},
		{200, `{"error":"invalid_grant"}`, apperr.TokenExpired},
		{500, ``, apperr.Permission},
	}
	for _, tc := range cases {
		c := newTestClient(t, func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(tc.status)
			_, _ = w.Write([]byte(tc.body))
		})
		_, err := c.Refresh(context.Background(), "ck", "cs", "rt")
		if e := apperr.As(err); e == nil || e.Code != tc.want {
			t.Errorf("%d %s: %v", tc.status, tc.body, err)
		}
	}
	c := &Client{HTTP: httpx.New(200 * time.Millisecond), TokenURL: "http://127.0.0.1:1/"}
	if _, err := c.Refresh(context.Background(), "ck", "cs", "rt"); apperr.As(err).Code != apperr.Network {
		t.Fatalf("network: %v", err)
	}
}
