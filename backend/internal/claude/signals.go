package claude

import (
	"context"
	"math"
	"net/http"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

// header is Headers.get: false without the header.
func header(h http.Header, name string) (string, bool) {
	values := h.Values(name)
	if len(values) == 0 {
		return "", false
	}
	trimmed := make([]string, len(values))
	for i, v := range values {
		trimmed[i] = strings.Trim(v, " \t\r\n")
	}
	return strings.Join(trimmed, ", "), true
}

// RetryAfterMs is retryAfterMs: retry-after-ms (milliseconds) wins over
// retry-after (seconds or an HTTP date). nil without a readable one.
func RetryAfterMs(h http.Header, now time.Time) *float64 {
	finite := func(n float64) bool { return !math.IsNaN(n) && !math.IsInf(n, 0) && n >= 0 }
	if v, ok := header(h, "retry-after-ms"); ok {
		if ms := js.ParseNumber(v); finite(ms) {
			return &ms
		}
	}
	value, _ := header(h, "retry-after")
	if value == "" {
		return nil
	}
	if seconds := js.ParseNumber(value); finite(seconds) {
		ms := seconds * 1000
		return &ms
	}
	date, ok := js.ParseDate(value)
	if !ok {
		return nil
	}
	ms := max(0, js.Millis(date)-js.Millis(now))
	return &ms
}

// reportRefusal is reportRefusal. Only the policy category leaves the server:
// the explanation can echo the request.
func reportRefusal(ctx context.Context, response *Response, feature string) {
	if response.StopReason() != "refusal" {
		return
	}
	category, ok := get(response.Message.Get("stop_details"), "category").(string)
	if !ok {
		category = "none"
	}
	report.Message(ctx, "Claude refused a request", report.Warning,
		report.Tag("model", response.Model()), report.Tag("feature", feature), report.Tag("category", category))
}
