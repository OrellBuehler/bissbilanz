package report

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/getsentry/sentry-go"
)

// logged are the fields a log line may have; any other is dropped before it is sent. None may say
// who someone is or what they eat, search for or write.
var logged = map[string]bool{
	"http.request.method": true, "http.route": true, "http.response.status_code": true, "duration_ms": true,
	"client.platform": true, "client.version": true, "client.identity": true, "mcp.refusal": true,
	"job": true, "service": true, "status": true, "httpStatus": true, "reason": true,
	"attempt": true, "attempts": true, "retryAfterSeconds": true, "waiting": true, "dropped": true,
}

// services are the categories of breadcrumbs that are log lines as well: what the services the
// server asks answered. Their messages are texts of the code, without a value in them.
var services = map[string]bool{
	"openfoodfacts": true, "swiss-foods": true, "fdc": true, "food-enrichment": true, "widget-push": true,
}

// slow is how long a request may take before it is a log line although it went well.
var slow = time.Second

// onlyLogged also drops what the SDK adds about a user.
func onlyLogged(line *sentry.Log) *sentry.Log {
	for name := range line.Attributes {
		if !logged[name] && !strings.HasPrefix(name, "sentry.") {
			delete(line.Attributes, name)
		}
	}
	return line
}

// Log writes a line to the logs in Sentry. The text must be one of the code: not that of an error,
// which may quote a value, and nothing from a request.
func Log(ctx context.Context, text string, fields map[string]any) {
	write(ctx, sentry.LogLevelInfo, text, fields)
}

func write(ctx context.Context, level sentry.LogLevel, text string, fields map[string]any) {
	logger := sentry.NewLogger(ctx)
	line := logger.Info()
	switch level {
	case sentry.LogLevelWarn:
		line = logger.Warn()
	case sentry.LogLevelError:
		line = logger.Error()
	}
	for name, value := range fields {
		switch value := value.(type) {
		case string:
			line.String(name, value)
		case int:
			line.Int(name, value)
		case *int:
			if value != nil {
				line.Int(name, *value)
			}
		}
	}
	line.Emit(text)
}

// logRequest writes the requests that failed or took long.
func logRequest(ctx context.Context, method, route string, status int, took time.Duration) {
	level := sentry.LogLevelInfo
	switch {
	case status >= 500:
		level = sentry.LogLevelError
	case took >= slow:
		level = sentry.LogLevelWarn
	case status < 400:
		return
	}
	ms := int(took.Milliseconds())
	write(ctx, level, fmt.Sprintf("%s %s: %d after %d ms", method, route, status, ms), map[string]any{
		"http.request.method": method, "http.route": route, "http.response.status_code": status, "duration_ms": ms,
	})
}

// Ran writes how a background job ended. What its error says is in the report of the error.
func Ran(ctx context.Context, job string, took time.Duration, err error) {
	level, how := sentry.LogLevelInfo, "finished"
	if err != nil {
		level, how = sentry.LogLevelError, "failed"
	}
	ms := int(took.Milliseconds())
	write(ctx, level, fmt.Sprintf("%s %s after %d ms", job, how, ms), map[string]any{"job": job, "duration_ms": ms})
}
