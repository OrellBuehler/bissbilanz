package hooks

import (
	"context"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
	"github.com/OrellBuehler/bissbilanz/backend/internal/widgets"
)

// Handle is the chain of the original: session, client version, idempotency and
// widget push, from the outside in.
func Handle(e *web.Event, resolve web.Resolve) (*web.Response, error) {
	done := func(int) {}
	ctx, finish := report.Request(e.Request.Context(), e.Method, e.RouteID, e.URL, e.Header)
	e.Request, done = e.Request.WithContext(ctx), finish
	response, err := session(e, func(e *web.Event) *web.Response {
		return clientVersion(e, func(e *web.Event) *web.Response {
			return idempotent(e, func(e *web.Event) *web.Response { return widgetPush(e, resolve) })
		})
	})
	if response != nil {
		done(response.Status)
	} else {
		done(500)
	}
	return response, err
}

var versionPattern = regexp.MustCompile(`^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})(?:[-+].*)?$`)

func parseVersion(s string) (v [3]int, ok bool) {
	m := versionPattern.FindStringSubmatch(js.Trim(s))
	if m == nil {
		return v, false
	}
	for i := range v {
		v[i], _ = strconv.Atoi(m[i+1])
	}
	return v, true
}

func older(a, b [3]int) bool {
	for i := range a {
		if a[i] != b[i] {
			return a[i] < b[i]
		}
	}
	return false
}

func clientVersion(e *web.Event, resolve web.Resolve) *web.Response {
	if !strings.HasPrefix(e.URL.Pathname, "/api/") {
		return resolve(e)
	}
	platform, version := js.ToLower(js.Trim(e.Header("X-Client-Platform"))), js.Trim(e.Header("X-Client-Version"))
	switch platform {
	case "web", "android", "wearos", "ios", "watchos":
	default:
		return resolve(e)
	}
	current, ok := parseVersion(version)
	if !ok || js.Len(version) > 64 {
		return resolve(e)
	}
	ctx := e.Ctx()
	report.SetTag(ctx, "client.platform", platform)
	report.SetTag(ctx, "client.version", version)
	report.Annotate(ctx, "client.platform", platform)
	report.Annotate(ctx, "client.version", version)
	if e.Locals.User != nil {
		recordClientVersion(ctx, platform, version)
	}
	if response := updateRequired(platform, current, minClientVersions); response != nil {
		return response
	}
	return resolve(e)
}

// updateRequired is the answer to an app older than its platform's minimum, else nil.
func updateRequired(platform string, current [3]int, minimums map[string]string) *web.Response {
	minimum := minimums[platform]
	if min, ok := parseVersion(minimum); !ok || !older(current, min) {
		return nil
	}
	return web.JSONStatus(426, js.NewObject("error", "Update required", "code", "client_update_required",
		"platform", platform, "minVersion", minimum)).Set("X-Client-Min-Version", minimum)
}

var recorded = struct {
	sync.Mutex
	at map[string]time.Time
}{at: map[string]time.Time{}}

func recordClientVersion(ctx context.Context, platform, version string) {
	key, now := platform+"/"+version, clock.Now()
	recorded.Lock()
	defer recorded.Unlock()
	if at, ok := recorded.at[key]; ok && now.Sub(at) < 10*time.Minute {
		return
	}
	recorded.at[key] = now
	report.Go("client-version", func() {
		_, err := db.Exec(ctx, app.DB(), db.InsertInto(db.ClientVersions, js.NewObject("platform", platform, "version", version)).
			Append(db.Raw("on conflict (platform, version) do update set last_seen_at = now()")))
		if err != nil {
			recorded.Lock()
			delete(recorded.at, key)
			recorded.Unlock()
			report.Error(ctx, err, report.Extra("context", "recordClientVersion"), report.Extra("key", key))
		}
	})
}

const uuid = `[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}`

// widgetWrites are the writes that change what the widgets draw.
var widgetWrites = []*regexp.Regexp{
	regexp.MustCompile(`^/api/entries(/.*)?$`),
	regexp.MustCompile(`^/api/goals$`),
	regexp.MustCompile(`^/api/day-properties(/[^/]+)?$`),
	regexp.MustCompile(`^/api/weight(/[^/]+)?$`),
	regexp.MustCompile(`(?i)^/api/foods/` + uuid + `$`),
	regexp.MustCompile(`^/api/foods/(merge|batch)$`),
	regexp.MustCompile(`(?i)^/api/recipes/` + uuid + `$`),
	regexp.MustCompile(`^/api/supplements/[^/]+/log(/[^/]+)?$`),
	regexp.MustCompile(`^/api/ai-tasks/[^/]+/proposal/accept$`),
	regexp.MustCompile(`^/api/account/import$`),
	regexp.MustCompile(`^/api/meal-types(/[^/]+)?$`),
}

func affectsWidgets(method, path string, status int) bool {
	if status >= 400 || !isWrite(method) {
		return false
	}
	for _, pattern := range widgetWrites {
		if pattern.MatchString(path) {
			return true
		}
	}
	return false
}

// ChangesWidgetGoals is changesWidgetGoals: of the preferences, only the
// activity adjustment of the goals reaches the widgets.
func ChangesWidgetGoals(update any) bool {
	fields, ok := update.(*js.Object)
	return ok && (fields.Has("activityGoalAdjustment") || fields.Has("activityCreditPercent"))
}

// NotifyWidgets schedules a push to the user's widgets, except those of the
// token family that made the change.
var NotifyWidgets = widgets.Notify

func widgetPush(e *web.Event, resolve web.Resolve) *web.Response {
	response := resolve(e)
	if e.Locals.User != nil && affectsWidgets(e.Method, e.URL.Pathname, response.Status) {
		NotifyWidgets(e.Locals.User.ID, e.Locals.TokenFamilyID)
	}
	return response
}
