package cli

import (
	"bytes"
	"context"
	"os"
	"regexp"
	"strconv"
	"strings"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/signin"
)

func server(t *testing.T, args string) (string, string, int) {
	t.Helper()
	var out, errs bytes.Buffer
	code := Run(context.Background(), strings.Fields(args), &out, &errs)
	return out.String(), errs.String(), code
}

func says(t *testing.T, args, want string) {
	t.Helper()
	if out, errs, code := server(t, args); code != 0 || !regexp.MustCompile("^"+want+"\n$").MatchString(out) {
		t.Errorf("%s: exit %d\n got  %q %q\n want %q", args, code, out, errs, want)
	}
}

func refuses(t *testing.T, args, want string) {
	t.Helper()
	if out, errs, code := server(t, args); code != 1 || out != "" || !strings.HasPrefix(errs, want) {
		t.Errorf("%s: exit %d\n got  %q %q\n want %q", args, code, out, errs, want)
	}
}

func TestUsage(t *testing.T) {
	t.Setenv("DATABASE_URL", "")
	refuses(t, "help", "Usage:\n  server account create <username>\n  server account reset-password")
	refuses(t, "account", "Usage:\n  server account create <username>\n  server account reset-password")
	refuses(t, "account create", "Usage:\n  server account")
	refuses(t, "admin promote anna", "Usage:\n  server admin grant <username|email|id>\n")
	refuses(t, "admin list", "DATABASE_URL environment variable is required")
}

// The test has a database of its own beside the one of the comparison runs (PARITY_DATABASE_URL);
// it is skipped when there is none.
func open(t *testing.T) context.Context {
	t.Helper()
	admin := os.Getenv("PARITY_DATABASE_URL")
	if admin == "" {
		admin = "postgres://parity:parity@localhost:55432/parity"
	}
	connect := func(url string) *db.DB {
		t.Setenv("DATABASE_URL", url)
		d, err := db.Open(t.Context(), config.Load(nil).Database)
		if err == nil {
			err = d.Ping(t.Context())
		}
		if err != nil {
			t.Skipf("no database: %v", err)
		}
		return d
	}
	main := connect(admin)
	name := `"cli_test_` + strconv.Itoa(os.Getpid()) + `"`
	run := func(sql string) {
		if _, err := db.Exec(context.Background(), main, db.Raw(sql)); err != nil {
			t.Fatal(err)
		}
	}
	run("DROP DATABASE IF EXISTS " + name + " WITH (FORCE)")
	run("CREATE DATABASE " + name)
	t.Cleanup(func() {
		run("DROP DATABASE " + name + " WITH (FORCE)")
		main.Close()
	})
	d := connect(regexp.MustCompile(`/[^/]*$`).ReplaceAllString(admin, "/"+strings.Trim(name, `"`)))
	t.Cleanup(d.Close)
	if err := d.Migrate(t.Context(), "../../../drizzle"); err != nil {
		t.Fatal(err)
	}
	app.Start(config.Load(nil), d)
	return t.Context()
}

func TestCommands(t *testing.T) {
	ctx := open(t)
	database := app.DB()
	one := func(sql string) string {
		t.Helper()
		value, err := db.One[string](ctx, database, db.Raw(sql))
		if err != nil || value == nil {
			t.Fatalf("%s: %v %v", sql, value, err)
		}
		return *value
	}
	signsIn := func(password string, want bool) {
		t.Helper()
		app.Start(app.Config(), database)
		app.Config().LocalAccounts.Enabled = true
		user, err := signin.VerifyLocalSignIn(ctx, "anna", password)
		if (err == nil && user != nil) != want {
			t.Errorf("signing in with %q: %v, want %v", password, err, want)
		}
	}
	word := regexp.MustCompile(`: ([a-z0-9]{20})\n`)

	out, errs, _ := server(t, "account create Anna")
	password := word.FindStringSubmatch(out)
	if password == nil || !strings.HasPrefix(out, "Created Anna. Password: ") || !strings.HasSuffix(out, "\n"+changeIt+"\n") {
		t.Fatalf("create: %q %q", out, errs)
	}
	signsIn(password[1], true)
	refuses(t, "account create anna", "That username is taken")
	refuses(t, "account create .", "A username has 3 to 64 letters")

	id := one("select id::text from users")
	for _, sql := range []string{
		"insert into sessions (user_id, expires_at) values ('" + id + "', now() + interval '1 day')",
		"insert into users (email) values ('Bea@example.com')",
		"insert into users (email) values ('bea@example.com')",
		"insert into users (name) values ('anna')",
		"insert into totp_credentials (user_id, secret, confirmed_at) values ('" + id + "', 'x', now())",
		"insert into recovery_codes (user_id, code_hash) values ('" + id + "', 'x')",
	} {
		if _, err := db.Exec(ctx, database, db.Raw(sql)); err != nil {
			t.Fatalf("%s: %v", sql, err)
		}
	}
	out, errs, _ = server(t, "account reset-password anna")
	next := word.FindStringSubmatch(out)
	if next == nil || !strings.HasPrefix(out, "New password for anna: ") {
		t.Fatalf("reset: %q %q", out, errs)
	}
	signsIn(password[1], false)
	signsIn(next[1], true)
	if n := one("select count(*)::text from sessions"); n != "0" {
		t.Errorf("%s sessions are left", n)
	}
	says(t, "account disable-2fa "+id, "Two-factor sign-in is off for Anna")
	says(t, "account disable-2fa ANNA", "Anna has no two-factor sign-in")
	if n := one("select count(*)::text from recovery_codes"); n != "0" {
		t.Errorf("%s recovery codes are left", n)
	}

	refuses(t, "account reset-password nobody", `No user matching "nobody"`)
	refuses(t, "admin grant BEA@example.com", `"BEA@example.com" matches 2 users, use the id instead: `)
	bea := one("select id::text from users where email = 'bea@example.com'")
	refuses(t, "account reset-password "+bea, `"`+bea+`" signs in with a provider and has no password`)

	says(t, "admin list", `\(no admins\)`)
	says(t, "admin grant anna", `Granted admin to Anna \(`+id+`\)`)
	says(t, "admin grant anna", `Anna \(`+id+`\) is already an admin`)
	says(t, "admin grant "+bea, `Granted admin to bea@example\.com \(`+bea+`\)`)
	says(t, "admin list", `Anna \(`+id+`\)\nbea@example\.com \(`+bea+`\)`)
	says(t, "admin revoke anna", `Revoked admin from Anna \(`+id+`\)`)
	says(t, "admin revoke anna", `Anna \(`+id+`\) is not an admin`)
	if got := one("select string_agg(actor_label || ' ' || action || ' ' || (before->>'isAdmin') || ' ' || (after->>'isAdmin'), ', ' order by created_at) from admin_audit_log"); got !=
		"cli admin.grant false true, cli admin.grant false true, cli admin.revoke true false" {
		t.Errorf("audit log: %s", got)
	}
}
