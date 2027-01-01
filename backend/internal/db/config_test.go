package db

import (
	"reflect"
	"testing"
)

// The expected values are the options postgres.js makes of the same URL.
func TestPoolURL(t *testing.T) {
	type want struct {
		user, password, host string
		port                 uint16
		database             string
		tls                  bool
		runtime              map[string]string
	}
	plain := want{"u", "p", "db", 5432, "app", false, nil}
	with := func(password string) want { w := plain; w.password = password; return w }
	for raw, want := range map[string]want{
		"postgres://u:p@db:5432/app":                        plain,
		"postgresql://u:p@db/app":                           plain,
		"postgres://u:p@db:5432/app\n":                      plain,
		"  postgres://u:p@db:5432/app?sslmode=disable\r\n":  plain,
		"postgres://u:p@db:5432/app#x":                      plain,
		"postgres://u@db/app":                               with(""),
		"postgres://u:a@b@db:5432/app":                      with("a@b"),
		"postgres://u:a@b:c@db/app":                         with("a@b:c"),
		"postgres://u:a b@db/app":                           with("a b"),
		"postgres://u:a%40b%2Fc%25@db/app":                  with("a@b/c%"),
		"postgres://u:a+b=c&d;e!$'()*,@db/app":              with("a+b=c&d;e!$'()*,"),
		`postgres://u:"<>^|{}\@db/app`:                      with(`"<>^|{}\`),
		"postgres://u:zürich@db/app":                        with("zürich"),
		"postgres://u:p@db:6543/app?ssl=require":            {"u", "p", "db", 6543, "app", true, nil},
		"postgres://u:p@db/app?ssl=require&sslmode=disable": plain,
		"postgres://u:p@db/app?a=1;b=2": {"u", "p", "db", 5432, "app", false,
			map[string]string{"a": "1;b=2"}},
		"postgres://u:p@db/app?search_path=x&search_path=y%2Cz&max=3": {"u", "p", "db", 5432, "app", false,
			map[string]string{"search_path": "y,z"}},
	} {
		cfg, err := Config{URL: raw, PoolMax: 5}.pool()
		if err != nil {
			t.Errorf("%q: %v", raw, err)
			continue
		}
		c := cfg.ConnConfig
		delete(c.RuntimeParams, "client_encoding")
		if want.runtime == nil {
			want.runtime = map[string]string{}
		}
		got := want
		got.user, got.password, got.host, got.port, got.database = c.User, c.Password, c.Host, c.Port, c.Database
		got.tls, got.runtime = c.TLSConfig != nil, c.RuntimeParams
		if !reflect.DeepEqual(got, want) {
			t.Errorf("%q:\n got %+v\nwant %+v", raw, got, want)
		}
	}
	for _, raw := range []string{"postgres://u:50%@db/app", "postgres://u:a/b@db/app"} {
		if _, err := (Config{URL: raw, PoolMax: 5}).pool(); err == nil {
			t.Errorf("%q is accepted", raw)
		}
	}
}
