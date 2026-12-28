// Package report sends errors to Sentry with the settings of the original. It
// does nothing until Start got a DSN and an environment.
package report

import (
	"context"
	"log"
	"regexp"
	"strings"
	"time"

	"github.com/getsentry/sentry-go"
)

var release = regexp.MustCompile(`^v?\d{1,6}\.\d{1,6}\.\d{1,6}(?:[-+].*)?$`)

// Start needs both: a DSN alone would make any local run report into the live project.
func Start(dsn, environment, version string) error {
	if dsn == "" || environment == "" {
		return nil
	}
	options := sentry.ClientOptions{
		Dsn: dsn, Environment: environment, EnableTracing: true, TracesSampleRate: 0.2, AttachStacktrace: true,
	}
	if v := strings.TrimSpace(version); release.MatchString(v) {
		options.Release = "bissbilanz-web@" + strings.TrimPrefix(v, "v")
	}
	return sentry.Init(options)
}

func Flush(timeout time.Duration) { sentry.Flush(timeout) }

type Option func(*sentry.Scope)

// Warning lowers the level from error.
func Warning(s *sentry.Scope) { s.SetLevel(sentry.LevelWarning) }

func Tag(name, value string) Option { return func(s *sentry.Scope) { s.SetTag(name, value) } }

// Severe raises a message to the level error.
func Severe(s *sentry.Scope) { s.SetLevel(sentry.LevelError) }

// Job tags the background job an error comes from.
func Job(name string) Option { return Tag("job", name) }

func Extra(name string, value any) Option {
	return func(s *sentry.Scope) { s.SetContext("extra", sentry.Context{name: value}) }
}

func hub(ctx context.Context) *sentry.Hub {
	if h := sentry.GetHubFromContext(ctx); h != nil {
		return h
	}
	return sentry.CurrentHub().Clone()
}

// Error is Sentry.captureException.
func Error(ctx context.Context, err error, options ...Option) {
	h := hub(ctx)
	h.WithScope(func(s *sentry.Scope) {
		for _, o := range options {
			o(s)
		}
		h.CaptureException(err)
	})
}

// Message is Sentry.captureMessage.
func Message(ctx context.Context, text string, options ...Option) {
	h := hub(ctx)
	h.WithScope(func(s *sentry.Scope) {
		s.SetLevel(sentry.LevelInfo)
		for _, o := range options {
			o(s)
		}
		h.CaptureMessage(text)
	})
}

// Breadcrumb is Sentry.addBreadcrumb.
func Breadcrumb(ctx context.Context, category, message string, warning bool, data map[string]any) {
	level := sentry.LevelInfo
	if warning {
		level = sentry.LevelWarning
	}
	h := sentry.GetHubFromContext(ctx)
	if h == nil {
		// Of a background job: kept for whatever is reported next.
		h = sentry.CurrentHub()
	}
	h.AddBreadcrumb(&sentry.Breadcrumb{Category: category, Message: message, Level: level, Data: data}, nil)
}

// SetTag tags every later event of the request.
func SetTag(ctx context.Context, name, value string) {
	if h := sentry.GetHubFromContext(ctx); h != nil {
		h.Scope().SetTag(name, value)
	}
}

// Annotate sets attributes on the request's transaction.
func Annotate(ctx context.Context, name, value string) {
	if t := sentry.TransactionFromContext(ctx); t != nil {
		t.SetData(name, value)
	}
}

// Request starts the transaction of a request; call done with the status sent.
func Request(ctx context.Context, method, route string, headers func(string) string) (_ context.Context, done func(status int)) {
	if sentry.CurrentHub().Client() == nil {
		return ctx, func(int) {}
	}
	ctx = sentry.SetHubOnContext(ctx, sentry.CurrentHub().Clone())
	t := sentry.StartTransaction(ctx, method+" "+route,
		sentry.WithOpName("http.server"), sentry.WithTransactionSource(sentry.SourceRoute),
		sentry.ContinueFromHeaders(headers(sentry.SentryTraceHeader), headers(sentry.SentryBaggageHeader)))
	return t.Context(), func(status int) {
		t.Status = sentry.HTTPtoSpanStatus(status)
		t.SetData("http.response.status_code", status)
		t.Finish()
	}
}

// Go runs a background task that must not take the server down with it.
func Go(job string, task func()) {
	go func() {
		defer func() {
			if v := recover(); v != nil {
				log.Printf("[%s] panic: %v", job, v)
				h := sentry.CurrentHub().Clone()
				h.Scope().SetTag("job", job)
				h.Recover(v)
			}
		}()
		task()
	}()
}
