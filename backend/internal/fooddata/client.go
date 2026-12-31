package fooddata

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/outbound"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

const (
	apiBase             = "https://api.nal.usda.gov/fdc/v1"
	timeout             = 10 * time.Second
	searchPageSize      = 10
	maxCandidates       = 6
	userRequestsPerHour = 60
	searchTTL           = 60 * 60_000
	foodTTL             = 24 * 60 * 60_000
	cacheMaxEntries     = 500
)

// DatabaseError is NutrientDatabaseError: its message is meant for the caller.
type DatabaseError struct{ Message string }

func (e *DatabaseError) Error() string { return e.Message }

func fail(message string) error { return &DatabaseError{message} }

const (
	unavailable  = "The nutrient database is unavailable right now. Use another source."
	invalidQuery = `The nutrient database could not read that query. Rephrase it with plain words, for example "ground beef raw".`
)

type cached struct {
	value     any
	expiresAt int64
}

var cache = struct {
	sync.Mutex
	entries map[string]cached
	order   []string
}{entries: map[string]cached{}}

func forget(key string) {
	delete(cache.entries, key)
	cache.order = slices.DeleteFunc(cache.order, func(k string) bool { return k == key })
}

func cacheGet(key string) (any, bool) {
	cache.Lock()
	defer cache.Unlock()
	hit, ok := cache.entries[key]
	if !ok {
		return nil, false
	}
	if hit.expiresAt <= clock.Millis() {
		forget(key)
		return nil, false
	}
	return hit.value, true
}

func cacheSet(key string, value any, ttl int64) {
	cache.Lock()
	defer cache.Unlock()
	if _, known := cache.entries[key]; known {
		forget(key)
	}
	cache.entries[key] = cached{value, clock.Millis() + ttl}
	cache.order = append(cache.order, key)
	if len(cache.entries) > cacheMaxEntries {
		forget(cache.order[0])
	}
}

// Configured reports whether there is a key for the database.
func Configured() bool { return app.Config().FDCAPIKey != "" }

// request asks the API; a nil answer is a 404. ctx is the caller's signal: its
// end is returned as it is.
func request(ctx context.Context, userID, path string, body any, badRequest string) (any, error) {
	apiKey := app.Config().FDCAPIKey
	if apiKey == "" {
		return nil, fail("The nutrient database is not configured.")
	}
	if err := api.RateLimit("fdc:"+userID, userRequestsPerHour, 60*60_000); err != nil {
		report.Breadcrumb(ctx, "rate-limit", err.Error(), true,
			map[string]any{"retryAfterSeconds": api.RetryAfter(err)})
		return nil, fail("Too many nutrient database lookups for now. Use another source.")
	}

	method, reader := http.MethodGet, io.Reader(nil)
	if body != nil {
		method, reader = http.MethodPost, bytes.NewReader(js.Stringify(body))
	}
	limited, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	noAnswer := func(err error) (any, error) {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		reason := "TypeError"
		if errors.Is(err, context.DeadlineExceeded) {
			reason = "TimeoutError"
		}
		report.Breadcrumb(ctx, "fdc", "FoodData Central did not answer", true,
			map[string]any{"path": path, "reason": reason})
		return nil, fail(unavailable)
	}
	req, err := http.NewRequestWithContext(limited, method, apiBase+path, reader)
	if err != nil {
		return noAnswer(err)
	}
	req.Header.Set("X-Api-Key", apiKey)
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	response, err := outbound.Client.Do(req)
	if err != nil {
		return noAnswer(err)
	}
	defer response.Body.Close()

	status := response.StatusCode
	switch {
	case status == 404:
		return nil, nil
	case status == 400 && badRequest != "":
		report.Breadcrumb(ctx, "fdc", "FoodData Central rejected a query", false,
			map[string]any{"path": path, "status": 400})
		return nil, fail(badRequest)
	case status < 200 || status >= 300:
		if status == 429 || status >= 500 {
			report.Breadcrumb(ctx, "fdc", "FoodData Central refused a request", true,
				map[string]any{"path": path, "status": status})
		} else {
			report.Error(ctx, fmt.Errorf("FoodData Central answered %d", status),
				report.Job("fdc"), report.Extra("path", path))
		}
		return nil, fail(unavailable)
	}

	data, err := io.ReadAll(response.Body)
	var parsed any
	if err == nil {
		parsed, err = js.Parse([]byte(js.DecodeText(data)))
	}
	if err != nil {
		report.Error(ctx, err, report.Job("fdc"), report.Extra("path", path))
		return nil, fail(unavailable)
	}
	return parsed, nil
}

func unexpectedAnswer(ctx context.Context, path string, issues []string) error {
	report.Error(ctx, errors.New("FoodData Central answered in an unexpected shape"),
		report.Job("fdc"), report.Extra("path", path), report.Extra("issues", issues[:min(len(issues), 5)]))
	return fail(unavailable)
}

var (
	spaces     = regexp.MustCompile(`[\t\n\v\f\r \x{a0}\x{1680}\x{2000}-\x{200a}\x{2028}\x{2029}\x{202f}\x{205f}\x{3000}\x{feff}]+`)
	queryRunes = func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsNumber(r) || js.IsSpace(r) || r == '.' || r == ',' || r == '\'' {
			return r
		}
		return ' '
	}
)

// PlainQuery leaves of a query what the database reads.
func PlainQuery(query string) string {
	plain := strings.Map(queryRunes, js.ToLower(query))
	return js.Trim(spaces.ReplaceAllString(plain, " "))
}

// SearchFoods gives the best candidates of a query. The context is the caller's
// abort signal.
func SearchFoods(ctx context.Context, userID, query string) ([]*Food, error) {
	plain := PlainQuery(query)
	if plain == "" {
		return nil, fail(invalidQuery)
	}
	key := "search:" + plain
	if hit, ok := cacheGet(key); ok {
		return hit.([]*Food), nil
	}

	const path = "/foods/search"
	answer, err := request(ctx, userID, path,
		js.NewObject("query", plain, "dataType", DataTypes, "pageSize", searchPageSize), invalidQuery)
	if err != nil {
		return nil, err
	}
	o, ok := answer.(*js.Object)
	if !ok {
		return nil, unexpectedAnswer(ctx, path, []string{"(root): invalid_type"})
	}
	var list []any
	if v, present := o.Lookup("foods"); present {
		if list, ok = v.([]any); !ok {
			return nil, unexpectedAnswer(ctx, path, []string{"foods: invalid_type"})
		}
	}
	var records []record
	var issues []string
	for i, entry := range list {
		r, wrong := parseRecord(entry, fmt.Sprintf("foods.%d.", i))
		records, issues = append(records, r), append(issues, wrong...)
	}
	if issues != nil {
		return nil, unexpectedAnswer(ctx, path, issues)
	}

	var first, others []*Food
	for _, r := range records {
		if !isDataType(r.dataType) {
			continue
		}
		food := toFood(r)
		cacheSet("food:"+js.NumberString(food.FDCID), food, foodTTL)
		if preferred(food.DataType) {
			first = append(first, food)
		} else {
			others = append(others, food)
		}
	}
	ranked := append(append([]*Food{}, first...), others...)
	ranked = ranked[:min(len(ranked), maxCandidates)]
	cacheSet(key, ranked, searchTTL)
	return ranked, nil
}

// GetFood gives one record.
func GetFood(ctx context.Context, userID string, fdcID float64) (*Food, error) {
	id := js.NumberString(fdcID)
	key := "food:" + id
	if hit, ok := cacheGet(key); ok {
		return hit.(*Food), nil
	}

	path := "/food/" + id
	answer, err := request(ctx, userID, path, nil, "")
	if err != nil {
		return nil, err
	}
	if answer == nil {
		return nil, fail("FoodData Central has no record " + id + ".")
	}
	r, issues := parseRecord(answer, "")
	if issues != nil {
		return nil, unexpectedAnswer(ctx, path, issues)
	}
	if !isDataType(r.dataType) {
		return nil, fail(fmt.Sprintf("Record %s is %s data. Only %s records can fill nutrients.",
			id, r.dataType, strings.Join(DataTypes, ", ")))
	}
	food := toFood(r)
	cacheSet(key, food, foodTTL)
	return food, nil
}
