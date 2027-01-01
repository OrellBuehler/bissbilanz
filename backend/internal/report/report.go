// Package report sends errors to Sentry with the settings of the original. It
// does nothing until Start got a DSN and an environment.
package report

import (
	"context"
	"encoding/json"
	"log"
	"maps"
	"regexp"
	"strings"
	"time"

	"github.com/getsentry/sentry-go"
	"github.com/getsentry/sentry-go/attribute"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

var release = regexp.MustCompile(`^v?\d{1,6}\.\d{1,6}\.\d{1,6}(?:[-+].*)?$`)

// Start needs both: a DSN alone would make any local run report into the live project.
func Start(dsn, environment, version string) error {
	if dsn == "" || environment == "" {
		return nil
	}
	return sentry.Init(options(dsn, environment, version))
}

func options(dsn, environment, version string) sentry.ClientOptions {
	o := sentry.ClientOptions{
		Dsn: dsn, Environment: environment, EnableTracing: true, TracesSampleRate: 0.2, AttachStacktrace: true,
		// Tells these events from those of the page server and of the TypeScript backend.
		Tags:       map[string]string{"backend": "go"},
		BeforeSend: markOwnFrames, BeforeSendLog: onlyLogged,
	}
	if v := strings.TrimSpace(version); release.MatchString(v) {
		o.Release = "bissbilanz-web@" + strings.TrimPrefix(v, "v")
	}
	return o
}

func Flush(timeout time.Duration) { sentry.Flush(timeout) }

// details is what the options of one report fill in.
type details struct {
	*sentry.Scope
	extra sentry.Context
}

type Option func(*details)

// Warning lowers the level from error.
func Warning(d *details) { d.SetLevel(sentry.LevelWarning) }

func Tag(name, value string) Option { return func(d *details) { d.SetTag(name, value) } }

// Severe raises a message to the level error.
func Severe(d *details) { d.SetLevel(sentry.LevelError) }

// Fatal is the level of what ends a request or a task halfway.
func Fatal(d *details) { d.SetLevel(sentry.LevelFatal) }

// Job tags the background job an error comes from.
func Job(name string) Option { return Tag("job", name) }

// Fingerprint groups events by its parts instead of by stack or text.
func Fingerprint(parts ...string) Option {
	return func(d *details) { d.SetFingerprint(parts) }
}

func Extra(name string, value any) Option {
	if object, ok := value.(*js.Object); ok {
		value = json.RawMessage(js.Stringify(object))
	}
	return func(d *details) { d.extra[name] = value }
}

func apply(s *sentry.Scope, options []Option) {
	d := &details{s, sentry.Context{}}
	for _, o := range options {
		o(d)
	}
	if len(d.extra) > 0 {
		s.SetContext("extra", d.extra)
	}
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
		describe(ctx, s, err)
		apply(s, options)
		h.CaptureException(err)
	})
}

// Message is Sentry.captureMessage.
func Message(ctx context.Context, text string, options ...Option) {
	h := hub(ctx)
	h.WithScope(func(s *sentry.Scope) {
		s.SetLevel(sentry.LevelInfo)
		apply(s, options)
		h.CaptureMessage(text)
	})
}

// Breadcrumb is Sentry.addBreadcrumb. That of a service is a log line as well.
func Breadcrumb(ctx context.Context, category, message string, warning bool, data map[string]any) {
	level, logLevel := sentry.LevelInfo, sentry.LogLevelInfo
	if warning {
		level, logLevel = sentry.LevelWarning, sentry.LogLevelWarn
	}
	if services[category] {
		fields := map[string]any{"service": category}
		maps.Copy(fields, data)
		write(ctx, logLevel, message, fields)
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

// Annotate sets attributes on the request's transaction and log lines.
func Annotate(ctx context.Context, name, value string) {
	if h := sentry.GetHubFromContext(ctx); h != nil {
		h.Scope().SetAttributes(attribute.String(name, value))
	}
	if t := sentry.TransactionFromContext(ctx); t != nil {
		t.SetData(name, value)
	}
}

// Span times a part of a sampled request; call the result when it is over.
func Span(ctx context.Context, op, description string) func() {
	parent := sentry.SpanFromContext(ctx)
	if parent == nil || !parent.Sampled.Bool() {
		return func() {}
	}
	return parent.StartChild(op, sentry.WithDescription(description)).Finish
}

// sentHeaders are the headers of a request that say something about an error and nothing secret.
var sentHeaders = []string{
	"Accept", "Accept-Language", "Content-Length", "Content-Type", "Mcp-Protocol-Version", "User-Agent",
	"X-Client-Platform", "X-Client-Version",
}

// secretQuery are the routes whose query holds codes and states of a sign-in.
var secretQuery = regexp.MustCompile(`^(?:/de)?/(?:api/(?:auth|oauth)|oauth|authorize|login|token)(?:/|$)`)

func describeRequest(method string, u *weburl.URL, headers func(string) string) *sentry.Request {
	r := &sentry.Request{Method: method, URL: u.Origin() + u.Pathname, Headers: map[string]string{}}
	if !secretQuery.MatchString(u.Pathname) {
		r.URL += u.Search
		r.QueryString = strings.TrimPrefix(u.Search, "?")
	}
	for _, name := range sentHeaders {
		if value := headers(name); value != "" {
			r.Headers[name] = value
		}
	}
	return r
}

// Request starts the transaction of a request; call done with the status sent. Every event of the
// request says which one it was.
func Request(ctx context.Context, method, route string, u *weburl.URL, headers func(string) string) (_ context.Context, done func(status int)) {
	if sentry.CurrentHub().Client() == nil {
		return ctx, func(int) {}
	}
	started := time.Now()
	h, name := sentry.CurrentHub().Clone(), method+" "+route
	request := describeRequest(method, u, headers)
	h.Scope().AddEventProcessor(func(event *sentry.Event, _ *sentry.EventHint) *sentry.Event {
		event.Transaction, event.Request = name, request
		return event
	})
	t := sentry.StartTransaction(sentry.SetHubOnContext(ctx, h), name,
		sentry.WithOpName("http.server"), sentry.WithTransactionSource(sentry.SourceRoute),
		sentry.ContinueFromHeaders(headers(sentry.SentryTraceHeader), headers(sentry.SentryBaggageHeader)))
	return t.Context(), func(status int) {
		t.Status = sentry.HTTPtoSpanStatus(status)
		t.SetData("http.response.status_code", status)
		t.Finish()
		logRequest(t.Context(), method, route, status, time.Since(started))
	}
}

// Go runs a background task that must not take the server down with it.
func Go(job string, task func()) {
	go func() {
		defer Recover(context.Background(), job)
		task()
	}()
}

// Recover, deferred, reports a panic of a background task instead of ending the server.
func Recover(ctx context.Context, job string) {
	if v := recover(); v != nil {
		log.Printf("[%s] panic: %v", job, v)
		Error(ctx, Panicked(v), Job(job), Fatal)
	}
}
