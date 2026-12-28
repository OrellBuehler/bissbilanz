package auth_test

import (
	"context"
	"fmt"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
)

// database is a migrated database of its own, as internal/db's tests make one.
func database(t *testing.T) *db.DB {
	t.Helper()
	admin := os.Getenv("PARITY_DATABASE_URL")
	if admin == "" {
		admin = "postgres://parity:parity@localhost:55432/parity"
	}
	open := func(u string) *db.DB {
		c := db.ConfigFromEnv(func(string) (string, bool) { return "", false })
		c.URL = u
		d, err := db.Open(context.Background(), c)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(d.Close)
		return d
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	root := open(admin)
	if err := root.Ping(ctx); err != nil {
		t.Skipf("no PostgreSQL: %v", err)
	}
	name := fmt.Sprintf("godb_auth_%d_%d", os.Getpid(), time.Now().UnixNano())
	exec(t, root, "create database "+name)
	t.Cleanup(func() { exec(t, root, "drop database "+name+" with (force)") })
	u, err := url.Parse(admin)
	if err != nil {
		t.Fatal(err)
	}
	u.Path = "/" + name
	d := open(u.String())
	if err := d.Migrate(context.Background(), "../../../drizzle"); err != nil {
		t.Fatal(err)
	}
	return d
}

func exec(t *testing.T, d *db.DB, statement string) {
	t.Helper()
	if _, err := db.Exec(context.Background(), d, db.Raw(statement)); err != nil {
		t.Fatal(err)
	}
}

func count(t *testing.T, d *db.DB, table, where string) int {
	t.Helper()
	n, err := db.All[int](context.Background(), d, db.Raw("select count(*)::int from "+table+" where "+where))
	if err != nil {
		t.Fatal(err)
	}
	return n[0]
}

// The client a user manages in Settings: no route of this server calls these yet.
func TestOwnOAuthClient(t *testing.T) {
	d := database(t)
	app.Start(&config.Config{}, d)
	ctx := context.Background()
	user, other := "00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"
	exec(t, d, "insert into users (id) values ('"+user+"'), ('"+other+"')")
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}

	client, secret, err := auth.GetOrCreateOAuthClient(ctx, user)
	must(err)
	if len(secret) == 0 || client.TokenEndpointAuthMethod != "client_secret_post" || len(client.AllowedRedirectUris) != 0 ||
		client.ClientSecretHash == nil || !strings.HasPrefix(*client.ClientSecretHash, "$2a$10$") {
		t.Errorf("new client %+v, secret %q", client, secret)
	}
	again, none, err := auth.GetOrCreateOAuthClient(ctx, user)
	must(err)
	if none != "" || again.ClientID != client.ClientID || count(t, d, "oauth_clients", "user_id = '"+user+"'") != 1 {
		t.Errorf("second call: %+v, secret %q", again, none)
	}
	if ok, err := auth.VerifyOAuthClient(ctx, client.ClientID, secret); err != nil || ok == nil {
		t.Errorf("own secret refused: %v", err)
	}
	if ok, err := auth.VerifyOAuthClient(ctx, client.ClientID, secret+"x"); err != nil || ok != nil {
		t.Errorf("wrong secret accepted: %v", err)
	}
	theirs, _, err := auth.GetOrCreateOAuthClient(ctx, other)
	must(err)

	for i, uri := range []string{"https://a.example/cb/", "https://a.example/cb", "https://a.example/two//"} {
		updated, err := auth.AddAllowedRedirectURI(ctx, client.ClientID, uri)
		must(err)
		want := []string{"[https://a.example/cb]", "[https://a.example/cb]", "[https://a.example/cb https://a.example/two/]"}[i]
		if got := fmt.Sprint(updated.AllowedRedirectUris); got != want {
			t.Errorf("after %s: %s, want %s", uri, got, want)
		}
	}
	if _, err := auth.AddAllowedRedirectURI(ctx, "nobody", "https://a.example"); err == nil {
		t.Error("an unknown client took an address")
	}

	first, err := auth.CreateAuthorization(ctx, user, client.ClientID)
	must(err)
	second, err := auth.CreateAuthorization(ctx, user, client.ClientID)
	must(err)
	if first.ID != second.ID {
		t.Error("approving twice made two rows")
	}
	for _, pair := range [][2]string{{user, theirs.ClientID}, {other, client.ClientID}} {
		_, err := auth.CreateAuthorization(ctx, pair[0], pair[1])
		must(err)
	}
	listed, err := auth.ListAuthorizedClients(ctx, user)
	must(err)
	if len(listed) != 2 || listed[0].ApprovedAt == nil {
		t.Errorf("listed %+v", listed)
	}

	token := func(u, c, hash string) {
		exec(t, d, "insert into oauth_tokens (user_id, client_id, access_token_hash, expires_at) values ('"+u+"', '"+c+"', '"+hash+"', now())")
	}
	token(user, client.ClientID, "1")
	token(other, client.ClientID, "2")
	token(user, theirs.ClientID, "3")
	left := func(want string) {
		t.Helper()
		got, err := db.All[string](ctx, d, db.Raw("select access_token_hash from oauth_tokens order by 1"))
		must(err)
		if fmt.Sprint(got) != want {
			t.Errorf("tokens left %v, want %s", got, want)
		}
	}

	must(auth.RevokeAuthorization(ctx, user, client.ClientID))
	left("[2 3]")
	if count(t, d, "oauth_authorizations", "true") != 2 || count(t, d, "oauth_authorizations", "user_id = '"+user+"' and client_id = '"+client.ClientID+"'") != 0 {
		t.Error("the wrong approval was removed")
	}

	token(user, client.ClientID, "1")
	renewed, secondSecret, err := auth.RegenerateClientSecret(ctx, user)
	must(err)
	left("[3]")
	if renewed.ClientID != client.ClientID || secondSecret == secret {
		t.Errorf("renewed %+v", renewed)
	}
	if ok, err := auth.VerifyOAuthClient(ctx, client.ClientID, secret); err != nil || ok != nil {
		t.Errorf("old secret still accepted: %v", err)
	}
	if ok, err := auth.VerifyOAuthClient(ctx, client.ClientID, secondSecret); err != nil || ok == nil {
		t.Errorf("new secret refused: %v", err)
	}
	if _, _, err := auth.RegenerateClientSecret(ctx, "00000000-0000-4000-8000-000000000003"); err == nil {
		t.Error("a secret for nobody")
	}

	must(auth.RevokeClientTokens(ctx, theirs.ClientID))
	left("[]")

	for uri, want := range map[string]bool{
		"http://localhost:1/x": true, "http://127.0.0.1/x": true, "http://[::1]:8/x": true,
		"https://localhost/x": false, "http://localhost.example/x": false, "not a url": false,
	} {
		if auth.IsLoopbackRedirectURI(uri) != want {
			t.Errorf("IsLoopbackRedirectURI(%q) = %v", uri, !want)
		}
	}
}
