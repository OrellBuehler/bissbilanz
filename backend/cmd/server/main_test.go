package main

import (
	"strings"
	"testing"
)

// Bun listens on an IPv4 address with IPv4 alone; "tcp" would add IPv6 to 0.0.0.0.
func TestNetworkFor(t *testing.T) {
	for host, want := range map[string]string{
		"0.0.0.0": "tcp4", "127.0.0.1": "tcp4", "::": "tcp", "::1": "tcp", "localhost": "tcp", "": "tcp",
	} {
		if got := networkFor(host); got != want {
			t.Errorf("%q: got %s, want %s", host, got, want)
		}
	}
}

// As with the adapter, a bad setting of the server stops the start before the
// database is touched: nothing answers at this one's address.
func TestSettingsAreCheckedBeforeTheDatabase(t *testing.T) {
	for name, value := range map[string]string{
		"ORIGIN": "nonsense", "BODY_SIZE_LIMIT": "1T", "XFF_DEPTH": "+3",
		"CONNECTION_IDLE_TIMEOUT": "300", "SHUTDOWN_TIMEOUT": "+1",
	} {
		t.Run(name, func(t *testing.T) {
			t.Setenv("DATABASE_URL", "postgres://nobody@127.0.0.1:1/none")
			t.Setenv("SESSION_SECRET", "0123456789012345678901234567890123456789")
			t.Setenv("PUBLIC_APP_URL", "http://localhost")
			t.Setenv("LOCAL_ACCOUNTS_ENABLED", "true")
			t.Setenv(name, value)
			if err := run(); err == nil || !strings.Contains(err.Error(), "environment variable "+name) {
				t.Errorf("got %v", err)
			}
		})
	}
}
