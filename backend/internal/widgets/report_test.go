package widgets

import (
	"fmt"
	"net"
	"os"
	"syscall"
	"testing"

	"github.com/getsentry/sentry-go"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// The original reports each kind of failure once, so the kinds must not merge.
func TestErrorCode(t *testing.T) {
	dial := func(err error) error { return &net.OpError{Op: "dial", Err: os.NewSyscallError("connect", err)} }
	for want, err := range map[string]error{
		"ECONNREFUSED": dial(syscall.ECONNREFUSED),
		"ENOTFOUND":    &net.OpError{Op: "dial", Err: &net.DNSError{IsNotFound: true}},
		"SyntaxError":  js.ErrJSON,
		"57P01":        fmt.Errorf("query: %w", &pgconn.PgError{Code: "57P01"}),
		"Error":        fmt.Errorf("request timed out"),
	} {
		if got := errorCode(err); got != want {
			t.Errorf("%v: %q, want %q", err, got, want)
		}
	}
}

// captureMessage of the original with level 'error'.
func TestUnusableKeyIsAnError(t *testing.T) {
	var level sentry.Level
	if err := sentry.Init(sentry.ClientOptions{BeforeSend: func(e *sentry.Event, _ *sentry.EventHint) *sentry.Event {
		level = e.Level
		return nil
	}}); err != nil {
		t.Fatal(err)
	}
	defer sentry.CurrentHub().BindClient(nil)
	CheckKey(APNsConfig{PrivateKey: "no key"})
	if level != sentry.LevelError {
		t.Errorf("level %q", level)
	}
}
