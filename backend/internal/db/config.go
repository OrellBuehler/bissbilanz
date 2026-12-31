package db

import (
	"context"
	"fmt"
	"math"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Config struct {
	URL                   string
	PoolMax               float64
	IdleTimeoutSeconds    float64
	ConnectTimeoutSeconds float64
	StatementTimeoutMs    float64
	MaxLifetimeSeconds    float64
	ApplicationName       string
}

// ConfigFromEnv is parseDatabaseConfig. A nil lookup reads the process
// environment.
func ConfigFromEnv(lookup func(string) (string, bool)) Config {
	if lookup == nil {
		lookup = os.LookupEnv
	}
	number := func(key string, fallback float64) float64 {
		if v, ok := lookup(key); ok {
			if n := js.ParseNumber(v); !math.IsNaN(n) && !math.IsInf(n, 0) {
				return n
			}
		}
		return fallback
	}
	url, _ := lookup("DATABASE_URL")
	name, ok := lookup("DATABASE_APPLICATION_NAME")
	if !ok {
		name = "bissbilanz"
	}
	return Config{
		URL:                   url,
		PoolMax:               number("DATABASE_POOL_MAX", 5),
		IdleTimeoutSeconds:    number("DATABASE_IDLE_TIMEOUT_SECONDS", 300),
		ConnectTimeoutSeconds: number("DATABASE_CONNECT_TIMEOUT_SECONDS", 10),
		StatementTimeoutMs:    number("DATABASE_STATEMENT_TIMEOUT_MS", 30_000),
		MaxLifetimeSeconds:    number("DATABASE_MAX_LIFETIME_SECONDS", 1800),
		ApplicationName:       name,
	}
}

// Parameters of the URL that configure postgres.js itself; every other one is
// sent to the server when connecting.
var clientParams = map[string]bool{
	"max": true, "ssl": true, "sslmode": true, "sslnegotiation": true, "sslrootcert": true,
	"idle_timeout": true, "connect_timeout": true, "max_lifetime": true, "max_pipeline": true,
	"backoff": true, "keep_alive": true, "prepare": true, "debug": true, "fetch_types": true,
	"publications": true, "target_session_attrs": true,
}

func seconds(s float64) time.Duration {
	if s <= 0 || s > 1e9 {
		return 0
	}
	return time.Duration(s * float64(time.Second))
}

// splitURL reads DATABASE_URL as new URL() does and gives it back in the form pgx
// takes: that one accepts neither spaces and line breaks around the URL nor a
// password with an @ or a space in it.
func splitURL(raw string) (base string, query map[string]string) {
	raw = strings.TrimFunc(raw, func(r rune) bool { return r <= ' ' })
	raw = strings.NewReplacer("\t", "", "\n", "", "\r", "").Replace(raw)
	raw, _, _ = strings.Cut(raw, "#")
	base, rawQuery, _ := strings.Cut(raw, "?")
	query = map[string]string{}
	for _, p := range weburl.ParseParams(rawQuery) {
		query[p.Key] = p.Value
	}

	scheme, rest, ok := strings.Cut(base, "://")
	if !ok {
		return base, query
	}
	authority, path, hasPath := strings.Cut(rest, "/")
	at := strings.LastIndexByte(authority, '@')
	if at < 0 {
		return base, query
	}
	user, password, hasPassword := strings.Cut(authority[:at], ":")
	user, userOK := weburl.DecodeURIComponent(user)
	password, passwordOK := weburl.DecodeURIComponent(password)
	if !userOK || !passwordOK {
		return base, query
	}
	info := url.User(user)
	if hasPassword {
		info = url.UserPassword(user, password)
	}
	base = scheme + "://" + info.String() + "@" + authority[at+1:]
	if hasPath {
		base += "/" + path
	}
	return base, query
}

func (c Config) pool() (*pgxpool.Config, error) {
	base, query := splitURL(c.URL)

	// postgres.js speaks TLS only when the URL or PGSSL asks for it.
	ssl := os.Getenv("PGSSL")
	for _, key := range []string{"ssl", "sslmode"} {
		if value, ok := query[key]; ok {
			ssl = value
		}
	}
	if query["sslrootcert"] == "system" {
		ssl = "verify-full"
	}
	mode := "verify-full"
	switch ssl {
	case "", "disable", "false":
		mode = "disable"
	case "require", "allow":
		mode = "require"
	case "prefer":
		mode = "prefer"
	}
	params := url.Values{"sslmode": {mode}}
	if root := query["sslrootcert"]; root != "" && root != "system" {
		params.Set("sslrootcert", root)
	}
	if t := query["target_session_attrs"]; t != "" {
		params.Set("target_session_attrs", t)
	}

	cfg, err := pgxpool.ParseConfig(base + "?" + params.Encode())
	if err != nil {
		return nil, fmt.Errorf("db: invalid DATABASE_URL: %w", err)
	}
	cfg.MaxConns = int32(max(1, min(c.PoolMax, 10_000)))
	// postgres.js sees a connection close while it is idle; pgx only when it uses it.
	cfg.ShouldPing = func(_ context.Context, p pgxpool.ShouldPingParams) bool {
		return p.IdleDuration > 50*time.Millisecond
	}
	cfg.MinConns = 0
	forever := time.Duration(math.MaxInt64 / 4)
	if cfg.MaxConnIdleTime = seconds(c.IdleTimeoutSeconds); cfg.MaxConnIdleTime == 0 {
		cfg.MaxConnIdleTime = forever
	}
	if cfg.MaxConnLifetime = seconds(c.MaxLifetimeSeconds); cfg.MaxConnLifetime == 0 {
		cfg.MaxConnLifetime = forever
	}
	if d := cfg.MaxConnIdleTime; d < cfg.HealthCheckPeriod {
		cfg.HealthCheckPeriod = max(d, time.Second)
	}
	cfg.ConnConfig.ConnectTimeout = seconds(c.ConnectTimeoutSeconds)

	runtime := cfg.ConnConfig.RuntimeParams
	runtime["client_encoding"] = "UTF8"
	runtime["application_name"] = c.ApplicationName
	if c.StatementTimeoutMs != 0 {
		runtime["statement_timeout"] = js.NumberString(c.StatementTimeoutMs)
	}
	for key, value := range query {
		if !clientParams[key] {
			runtime[key] = value
		}
	}
	for key, value := range runtime {
		if value == "" {
			delete(runtime, key)
		}
	}
	return cfg, nil
}
