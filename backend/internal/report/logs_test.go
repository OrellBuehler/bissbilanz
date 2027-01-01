package report

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/getsentry/sentry-go"

	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

// lines are the log lines sent so far, without the fields of the SDK.
func lines(k *kept) []string {
	sentry.CurrentHub().Flush(time.Second)
	var out []string
	for _, event := range k.events {
		for _, line := range event.Logs {
			var fields []string
			for name, value := range line.Attributes {
				if !strings.HasPrefix(name, "sentry.") {
					fields = append(fields, fmt.Sprintf("%s=%v", name, value.AsInterface()))
				}
			}
			slices.Sort(fields)
			out = append(out, fmt.Sprintf("%s: %s %v", line.Level, line.Body, fields))
		}
	}
	return out
}

func request(t *testing.T, status int, during func(ctx context.Context)) {
	t.Helper()
	u, ok := weburl.Parse("https://food.example.org/api/foods/8f14e45f?q=secret")
	if !ok {
		t.Fatal("address")
	}
	ctx, done := Request(context.Background(), "GET", "/api/foods/[id]", u, func(string) string { return "secret" })
	during(ctx)
	done(status)
}

func contains(t *testing.T, line string, parts ...string) {
	t.Helper()
	for _, part := range parts {
		if !strings.Contains(line, part) {
			t.Errorf("%q is missing in %s", part, line)
		}
	}
}

func TestOnlyFailedAndSlowRequestsAreLogged(t *testing.T) {
	k := sent(t)
	nothing := func(context.Context) {}
	request(t, 200, nothing)
	request(t, 404, nothing)
	request(t, 500, nothing)
	slow = 0
	t.Cleanup(func() { slow = time.Second })
	request(t, 200, nothing)
	got := lines(k)
	if len(got) != 3 {
		t.Fatalf("%d lines: %q", len(got), got)
	}
	contains(t, got[0], "info: GET /api/foods/[id]: 404 after ", "http.route=/api/foods/[id]", "http.response.status_code=404", "duration_ms=")
	contains(t, got[1], "error: GET /api/foods/[id]: 500 after ")
	contains(t, got[2], "warn: GET /api/foods/[id]: 200 after ")
}

func TestLogLinesSayNothingAboutAPerson(t *testing.T) {
	k := sent(t)
	request(t, 500, func(ctx context.Context) {
		sentry.GetHubFromContext(ctx).Scope().SetUser(sentry.User{ID: "secret", Email: "secret", Name: "secret"})
		Annotate(ctx, "client.platform", "ios")
		Annotate(ctx, "mcp.refusal.message", "secret")
		Breadcrumb(ctx, "openfoodfacts", "Open Food Facts refused a search", true, map[string]any{"query": "secret", "status": 503})
		Breadcrumb(ctx, "chat", "Unusable value in the chat context", false, map[string]any{"value": "secret"})
		Log(ctx, "A line", map[string]any{"userId": "secret", "error": "secret"})
	})
	Ran(context.Background(), "image-cleanup", 12*time.Millisecond, nil)
	Ran(context.Background(), "session-cleanup", 3*time.Second, errors.New("secret"))
	got := lines(k)
	if len(got) != 5 {
		t.Fatalf("%d lines: %q", len(got), got)
	}
	if text := strings.Join(got, "\n"); strings.Contains(text, "secret") {
		t.Errorf("a secret in %s", text)
	}
	contains(t, got[0], "warn: Open Food Facts refused a search [client.platform=ios service=openfoodfacts status=503]")
	contains(t, got[1], "info: A line [client.platform=ios]")
	contains(t, got[2], "error: GET /api/foods/[id]: 500", "client.platform=ios")
	contains(t, got[3], "info: image-cleanup finished after 12 ms [duration_ms=12 job=image-cleanup]")
	contains(t, got[4], "error: session-cleanup failed after 3000 ms [duration_ms=3000 job=session-cleanup]")
}

func TestLogLinesBelongToTheTraceOfTheirRequest(t *testing.T) {
	k := sent(t)
	var trace sentry.TraceID
	request(t, 500, func(ctx context.Context) { trace = sentry.TransactionFromContext(ctx).TraceID })
	lines(k)
	for _, event := range k.events {
		for _, line := range event.Logs {
			if line.TraceID != trace {
				t.Errorf("trace %s, want %s", line.TraceID, trace)
			}
		}
	}
}

func TestLogsWithoutSentry(t *testing.T) {
	Log(context.Background(), "A line", map[string]any{"status": 1})
	Ran(context.Background(), "image-cleanup", time.Second, nil)
}
