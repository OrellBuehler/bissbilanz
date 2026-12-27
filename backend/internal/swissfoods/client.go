package swissfoods

import (
	"context"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/getsentry/sentry-go"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/openfoodfacts"
	"github.com/OrellBuehler/bissbilanz/backend/internal/outbound"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

const (
	apiBase        = "https://api.webapp.prod.blv.foodcase-services.com/BLV_WebApp_WS/webresources/BLV-api"
	userAgent      = "Bissbilanz/1.0 (https://github.com/OrellBuehler/bissbilanz)"
	requestTimeout = 10 * time.Second
	// The API sorts matches by name; the full list of a short query stays a
	// few hundred small rows, which the caller ranks itself.
	listLimit = 1000
	hour      = 60 * 60_000
	// Every request this server sends, whoever caused it.
	globalRequestsPerHour = 2000
	// After a 429, a 5xx, a 403, no answer or one it cannot read, nothing is
	// sent until the cooldown is over; it doubles with every failure in a row.
	// Switched off, the client stays in it.
	baseCooldown = 15_000
	maxCooldown  = 15 * 60_000
)

// DatabaseError is SwissFoodDatabaseError; Reason is "unavailable" or
// "rate_limited".
type DatabaseError struct{ Reason string }

func (e *DatabaseError) Error() string {
	if e.Reason == "rate_limited" {
		return "Too many Swiss Food Composition Database lookups for now. Use another source."
	}
	return "The Swiss Food Composition Database is unavailable right now. Use another source."
}

var (
	errUnavailable = &DatabaseError{"unavailable"}
	errRateLimited = &DatabaseError{"rate_limited"}
)

// IsFailure reports whether the database could not answer, as opposed to a
// fault of this server.
func IsFailure(err error) bool {
	var failure *DatabaseError
	return errors.As(err, &failure)
}

var client = struct {
	sync.Mutex
	blockedUntil int64
	failures     int
	reported     map[string]bool
}{reported: map[string]bool{}}

// coolDown blocks further requests; retryAfter is -1 when none was asked for.
func coolDown(retryAfter int) {
	client.Lock()
	defer client.Unlock()
	client.failures++
	backoff := int64(min(baseCooldown*math.Pow(2, float64(client.failures-1)), maxCooldown))
	requested := max(int64(retryAfter)*1000, 0)
	client.blockedUntil = max(client.blockedUntil, clock.Millis()+max(backoff, requested))
}

func answered() {
	client.Lock()
	client.failures = 0
	client.Unlock()
}

func blocked() bool {
	client.Lock()
	defer client.Unlock()
	return clock.Millis() < client.blockedUntil
}

func once(signature string) bool {
	client.Lock()
	defer client.Unlock()
	if client.reported[signature] {
		return false
	}
	client.reported[signature] = true
	return true
}

func noteRateLimited(ctx context.Context, err error) {
	report.Breadcrumb(ctx, "rate-limit", err.Error(), true,
		map[string]any{"retryAfterSeconds": api.RetryAfter(err)})
}

// request gives the parsed body, nil for a 404. ctx is the caller's signal.
func request(ctx context.Context, path string) (any, error) {
	if !app.Config().SwissFoodsEnabled || blocked() {
		return nil, errUnavailable
	}
	if err := api.RateLimit("swiss-food-api", globalRequestsPerHour, hour); err != nil {
		noteRateLimited(ctx, err)
		return nil, errRateLimited
	}

	limited, cancel := context.WithTimeout(ctx, requestTimeout)
	defer cancel()
	noAnswer := func(err error) (any, error) {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		coolDown(-1)
		reason := "TypeError"
		if errors.Is(err, context.DeadlineExceeded) {
			reason = "TimeoutError"
		}
		report.Breadcrumb(ctx, "swiss-foods", "Swiss Food Composition Database did not answer", true,
			map[string]any{"path": path, "reason": reason})
		return nil, errUnavailable
	}
	req, err := http.NewRequestWithContext(limited, http.MethodGet, apiBase+path, nil)
	if err != nil {
		return noAnswer(err)
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", "application/json")
	response, err := outbound.Client.Do(req)
	if err != nil {
		return noAnswer(err)
	}
	defer response.Body.Close()

	status := response.StatusCode
	if status == 404 {
		return nil, nil
	}
	if status < 200 || status >= 300 {
		throttled := status == 429 || status >= 500
		if throttled || status == 403 {
			seconds, ok := openfoodfacts.ParseRetryAfter(
				strings.Join(response.Header.Values("Retry-After"), ", "), clock.Millis())
			if !ok {
				seconds = -1
			}
			coolDown(seconds)
		}
		if throttled {
			report.Breadcrumb(ctx, "swiss-foods", "Swiss Food Composition Database refused a request", true,
				map[string]any{"path": path, "status": status})
		} else if once(fmt.Sprintf("status:%d", status)) {
			report.Error(ctx, fmt.Errorf("Swiss Food Composition Database answered %d", status),
				report.Job("swiss-foods"), report.Extra("path", path))
		}
		return nil, errUnavailable
	}

	data, err := io.ReadAll(response.Body)
	var body any
	if err == nil {
		body, err = js.Parse([]byte(js.DecodeText(data)))
	}
	if err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		coolDown(-1)
		if once("json") {
			report.Error(ctx, err, report.Job("swiss-foods"), report.Extra("path", path))
		}
		return nil, errUnavailable
	}
	// A body of "null" reads like a missing record.
	return body, nil
}

var digitRuns = regexp.MustCompile(`\d+`)

func drift(ctx context.Context, path string, found issues) error {
	coolDown(-1)
	shape, _, _ := strings.Cut(path, "?")
	found = found[:min(len(found), 5)]
	if once("drift:" + digitRuns.ReplaceAllString(shape, ":id") + ":" + strings.Join(found, "|")) {
		report.Message(ctx, "Swiss Food Composition Database answered in an unexpected shape",
			report.Warning, func(s *sentry.Scope) { s.SetTag("job", "swiss-foods") },
			report.Extra("path", path), report.Extra("issues", []string(found)))
	}
	return errUnavailable
}

// listRows reads the rows that can be read; a few unreadable ones are dropped,
// a list of only those is drift.
func listRows(ctx context.Context, body any, path string) ([]Hit, error) {
	rows, ok := body.([]any)
	if !ok {
		return nil, drift(ctx, path, issues{"(root): invalid_type"})
	}
	hits := []Hit{}
	var bad issues
	for _, row := range rows {
		if hit, ok := rowOf(row, &bad); ok {
			hits = append(hits, hit)
		}
	}
	if len(bad) == 0 {
		return hits, nil
	}
	var distinct issues
	for _, issue := range bad {
		if !slices.Contains(distinct, issue) && len(distinct) < 5 {
			distinct = append(distinct, issue)
		}
	}
	if len(hits) == 0 {
		return nil, drift(ctx, path, distinct)
	}
	report.Breadcrumb(ctx, "swiss-foods", "Swiss Food Composition Database list rows dropped", true,
		map[string]any{"path": path, "dropped": len(rows) - len(hits), "issues": []string(distinct)})
	return hits, nil
}

// ListFoods gives every food whose name or a synonym contains the query, in the
// API's (alphabetical) order.
func ListFoods(ctx context.Context, query, lang string) ([]Hit, error) {
	params := weburl.Params{
		{Key: "search", Value: query},
		{Key: "lang", Value: lang},
		{Key: "limit", Value: js.NumberString(listLimit)},
	}
	path := "/foods?" + params.String()
	body, err := request(ctx, path)
	if err != nil {
		return nil, err
	}
	// No match is an empty list; a 404 means the search itself is gone.
	if body == nil {
		coolDown(-1)
		if once("status:404:/foods") {
			report.Error(ctx, errors.New("Swiss Food Composition Database answered 404 to a search"),
				report.Job("swiss-foods"), report.Extra("path", path))
		}
		return nil, errUnavailable
	}
	hits, err := listRows(ctx, body, path)
	if err != nil {
		return nil, err
	}
	answered()
	return hits, nil
}

// FoodDetail gives the full record of one food, nil when the API has no record
// with this DBID.
func FoodDetail(ctx context.Context, dbid float64, lang string) (*Record, error) {
	path := "/food/" + js.NumberString(dbid) + "?lang=" + lang
	body, err := request(ctx, path)
	if err != nil {
		return nil, err
	}
	if body == nil {
		answered()
		return nil, nil
	}
	record, bad := parseDetail(body)
	if bad != nil {
		return nil, drift(ctx, path, bad)
	}
	answered()
	return record, nil
}

// DBVersion gives the current database version, for example "V 7.1".
func DBVersion(ctx context.Context) (string, error) {
	const path = "/versiondb"
	body, err := request(ctx, path)
	if err != nil {
		return "", err
	}
	if body == nil {
		return "", errUnavailable
	}
	var bad issues
	var version string
	if o, ok := bad.object(body, ""); ok {
		version = bad.text(o, "versiontext", "", false)
	}
	if bad != nil {
		return "", drift(ctx, path, bad)
	}
	answered()
	return js.Trim(version), nil
}

// DBIDForFood gives the DBID of the current record of a food, false when the
// API does not know the food.
func DBIDForFood(ctx context.Context, foodID float64) (float64, bool, error) {
	path := "/fooddbid/" + js.NumberString(foodID)
	body, err := request(ctx, path)
	if err != nil {
		return 0, false, err
	}
	if body == nil {
		answered()
		return 0, false, nil
	}
	list, isList := body.([]any)
	if !isList {
		list = []any{body}
	}
	ids := make([]float64, 0, len(list))
	for _, entry := range list {
		if f, ok := entry.(float64); ok && !math.IsInf(f, 0) && f == math.Trunc(f) && js.IsSafeInteger(f) {
			ids = append(ids, f)
		}
	}
	if len(list) == 0 || len(ids) != len(list) {
		return 0, false, drift(ctx, path, issues{"(root): invalid_union"})
	}
	answered()
	return ids[0], true, nil
}
