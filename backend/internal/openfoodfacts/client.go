package openfoodfacts

import (
	"context"
	"errors"
	"io"
	"math"
	"net"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/getsentry/sentry-go"

	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/outbound"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

const (
	productBase = "https://world.openfoodfacts.org/api/v2/product"
	searchBase  = "https://world.openfoodfacts.org/cgi/search.pl"
	userAgent   = "Bissbilanz/1.0 (https://github.com/bissbilanz)"
	// Below the 10 s idle timeout, which otherwise cuts the client off.
	timeout = 8 * time.Second
	fields  = "product_name,brands,nutriscore_grade,nova_group,additives_tags,ingredients_text," +
		"image_front_url,categories_tags,quantity,serving_size,nutriments"
)

// request is new Request(target): a barcode can hold anything, which the path
// and query carry as fetch serialises them.
func request(ctx context.Context, target string) (*http.Request, error) {
	u, ok := weburl.Parse(target)
	if !ok {
		return nil, errors.New("Invalid URL")
	}
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, u.Origin(), nil)
	if err != nil {
		return nil, err
	}
	r.URL.Opaque, r.URL.RawQuery = u.Pathname, strings.TrimPrefix(u.Search, "?")
	return r, nil
}

// get sends one request; cancel ends it together with its body.
func get(ctx context.Context, target string) (*http.Response, context.CancelFunc, error) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), timeout)
	r, err := request(ctx, target)
	if err != nil {
		cancel()
		return nil, nil, err
	}
	r.Header.Set("User-Agent", userAgent)
	response, err := outbound.Client.Do(r)
	if err != nil {
		cancel()
		return nil, nil, err
	}
	return response, func() {
		response.Body.Close()
		cancel()
	}, nil
}

func ok(response *http.Response) bool { return response.StatusCode >= 200 && response.StatusCode < 300 }

// readJSON is response.json().
func readJSON(response *http.Response) (any, error) {
	data, err := io.ReadAll(response.Body)
	if err != nil {
		return nil, err
	}
	return js.Parse([]byte(js.DecodeText(data)))
}

var (
	driftMu       sync.Mutex
	reportedDrift = map[string]bool{}
)

func reportDrift(ctx context.Context, issues []string, barcode string) {
	sorted := slices.Clone(issues)
	slices.SortFunc(sorted, js.Compare)
	signature := strings.Join(sorted, "|")
	driftMu.Lock()
	defer driftMu.Unlock()
	if reportedDrift[signature] {
		return
	}
	reportedDrift[signature] = true
	report.Message(ctx, "Open Food Facts response failed schema validation", report.Warning,
		func(s *sentry.Scope) { s.SetFingerprint([]string{"off-schema-drift", signature}) },
		report.Extra("barcode", barcode), report.Extra("issues", issues))
}

func parseProduct(ctx context.Context, body any, barcode string) parsed {
	result := parseResponse(body, barcode)
	if result.issues != nil {
		reportDrift(ctx, result.issues, barcode)
	}
	return result
}

// FetchProduct gives the product of a barcode, nil when there is none or the
// answer is a refusal. A request or body that fails is an error.
func FetchProduct(ctx context.Context, barcode string) (*Product, error) {
	response, done, err := get(ctx, productBase+"/"+barcode+"?fields="+fields)
	if err != nil {
		return nil, err
	}
	defer done()
	if !ok(response) {
		return nil, nil
	}
	body, err := readJSON(response)
	if err != nil {
		return nil, err
	}
	return parseProduct(ctx, body, barcode).product, nil
}

// Lookup is what LookupProduct found out: Status is "found", "not_found",
// "invalid" or "unavailable".
type Lookup struct {
	Status  string
	Product *Product
	Issues  []string
	// HTTPStatus and RetryAfterSeconds are nil where the original has null.
	HTTPStatus, RetryAfterSeconds *int
	Err                           error
}

const maxRetryAfterSeconds = 3600

var digits = regexp.MustCompile(`^\d+$`)

// ParseRetryAfter gives the seconds a Retry-After header asks to wait.
func ParseRetryAfter(value string, now int64) (int, bool) {
	if value == "" {
		return 0, false
	}
	trimmed := js.Trim(value)
	var seconds float64
	if digits.MatchString(trimmed) {
		seconds = js.ParseNumber(trimmed)
	} else {
		at, valid := js.ParseDate(trimmed)
		if !valid {
			return 0, false
		}
		seconds = math.Ceil((js.Millis(at) - float64(now)) / 1000)
	}
	if math.IsInf(seconds, 0) || math.IsNaN(seconds) {
		return 0, false
	}
	return int(min(max(seconds, 0), maxRetryAfterSeconds)), true
}

// header is headers.get(name): repeated fields joined.
func header(response *http.Response, name string) string {
	return strings.Join(response.Header.Values(name), ", ")
}

func LookupProduct(ctx context.Context, barcode string) Lookup {
	response, done, err := get(ctx, productBase+"/"+barcode+"?fields="+fields)
	if err != nil {
		return Lookup{Status: "unavailable", Err: err}
	}
	defer done()
	status := response.StatusCode
	if status == 404 {
		return Lookup{Status: "not_found"}
	}
	if !ok(response) {
		result := Lookup{Status: "unavailable", HTTPStatus: &status}
		if seconds, valid := ParseRetryAfter(header(response, "Retry-After"), clock.Millis()); valid {
			result.RetryAfterSeconds = &seconds
		}
		return result
	}
	body, err := readJSON(response)
	if err != nil {
		return Lookup{Status: "unavailable", HTTPStatus: &status, Err: err}
	}
	result := parseProduct(ctx, body, barcode)
	switch {
	case result.product != nil:
		return Lookup{Status: "found", Product: result.product}
	case result.issues != nil:
		return Lookup{Status: "invalid", Issues: result.issues}
	}
	return Lookup{Status: "not_found"}
}

func isTimeout(err error) bool {
	var network net.Error
	if errors.Is(err, context.DeadlineExceeded) || errors.As(err, &network) && network.Timeout() {
		return true
	}
	return strings.Contains(err.Error(), "ETIMEDOUT") || strings.Contains(err.Error(), "ETIMEOUT")
}

// SearchResult tells an empty search apart from Open Food Facts not answering.
type SearchResult struct {
	Products    []*Product
	Unavailable bool
}

const (
	searchPageSize = 20
	cacheTTL       = 24 * 60 * 60_000
	cacheEntries   = 300
	// Open Food Facts allows 10 searches a minute per IP address, and every
	// user of this server shares its address; one is spare.
	searchesPerMinute = 9
	minute            = 60_000
	// After a 429, a 403 or a 5xx no search is sent until the cooldown is over;
	// it doubles with every refusal in a row.
	cooldown    = 30_000
	maxCooldown = 15 * 60_000
)

type cachedSearch struct {
	products  []*Product
	fetchedAt int64
}

type flight struct {
	done     chan struct{}
	products []*Product
}

var searches = struct {
	sync.Mutex
	cache        map[string]cachedSearch
	order        []string
	running      map[string]*flight
	sentAt       []int64
	blockedUntil int64
	refusals     int
	reportedBan  bool
}{cache: map[string]cachedSearch{}, running: map[string]*flight{}}

// remember, mayAsk and refused are called with searches locked.
func remember(key string, products []*Product) {
	if _, known := searches.cache[key]; known {
		searches.order = slices.DeleteFunc(searches.order, func(k string) bool { return k == key })
	}
	searches.cache[key] = cachedSearch{products, clock.Millis()}
	searches.order = append(searches.order, key)
	if len(searches.cache) > cacheEntries {
		delete(searches.cache, searches.order[0])
		searches.order = searches.order[1:]
	}
}

func mayAsk() bool {
	now := clock.Millis()
	if now < searches.blockedUntil {
		return false
	}
	searches.sentAt = slices.DeleteFunc(searches.sentAt, func(sent int64) bool { return now-sent >= minute })
	if len(searches.sentAt) >= searchesPerMinute {
		return false
	}
	searches.sentAt = append(searches.sentAt, now)
	return true
}

func refused(ctx context.Context, response *http.Response) {
	status := response.StatusCode
	if status != 429 && status != 403 && status < 500 {
		return
	}
	searches.refusals++
	backoff := int64(min(cooldown*math.Pow(2, float64(searches.refusals-1)), maxCooldown))
	seconds, _ := ParseRetryAfter(header(response, "Retry-After"), clock.Millis())
	searches.blockedUntil = clock.Millis() + max(backoff, int64(seconds)*1000)
	if status == 403 && !searches.reportedBan {
		searches.reportedBan = true
		report.Message(ctx, "Open Food Facts refuses this server (403)", report.Warning)
	}
}

// ask gives the products of a search, false when Open Food Facts did not answer.
func ask(ctx context.Context, query string) ([]*Product, bool) {
	params := weburl.Params{
		{Key: "search_terms", Value: query},
		{Key: "search_simple", Value: "1"},
		{Key: "action", Value: "process"},
		{Key: "json", Value: "1"},
		{Key: "page_size", Value: js.NumberString(searchPageSize)},
		{Key: "fields", Value: "code," + fields},
	}
	failed := func(err error) ([]*Product, bool) {
		// Their search endpoint is slow often enough that a timeout is
		// expected, so it only leaves a breadcrumb.
		if isTimeout(err) {
			report.Breadcrumb(ctx, "openfoodfacts", "Open Food Facts search timed out", true,
				map[string]any{"query": query})
		} else {
			report.Error(ctx, err, report.Extra("query", query))
		}
		return nil, false
	}
	response, done, err := get(ctx, searchBase+"?"+params.String())
	if err != nil {
		return failed(err)
	}
	defer done()
	if !ok(response) {
		searches.Lock()
		refused(ctx, response)
		searches.Unlock()
		report.Breadcrumb(ctx, "openfoodfacts", "Open Food Facts refused a search", true,
			map[string]any{"query": query, "status": response.StatusCode})
		return nil, false
	}
	body, err := readJSON(response)
	if err != nil {
		return failed(err)
	}
	searches.Lock()
	searches.refusals = 0
	searches.Unlock()
	return parseSearch(body), true
}

var spaces = regexp.MustCompile(`[\t\n\v\f\r \x{a0}\x{1680}\x{2000}-\x{200a}\x{2028}\x{2029}\x{202f}\x{205f}\x{3000}\x{feff}]+`)

// first is products.slice(0, count): a negative count leaves out the last ones.
func first(products []*Product, count int) []*Product {
	if count < 0 {
		count += len(products)
	}
	return products[:max(0, min(count, len(products)))]
}

// Search is the text search with what it remembers: answers of the last day (an
// older one is still served while Open Food Facts does not answer), the searches
// of the last minute and the cooldown after a refusal.
func Search(ctx context.Context, query string, limit float64) SearchResult {
	term := spaces.ReplaceAllString(js.Trim(query), " ")
	key := js.ToLower(term)
	count := int(max(min(limit, searchPageSize), -searchPageSize*searchPageSize))

	searches.Lock()
	cached, known := searches.cache[key]
	if known && clock.Millis()-cached.fetchedAt < cacheTTL {
		searches.Unlock()
		return SearchResult{Products: first(cached.products, count)}
	}
	pending := searches.running[key]
	if pending == nil && mayAsk() {
		pending = &flight{done: make(chan struct{})}
		searches.running[key] = pending
		report.Go("openfoodfacts-search", func() {
			var products []*Product
			defer func() {
				searches.Lock()
				defer searches.Unlock()
				if products != nil {
					remember(key, products)
					pending.products = products
				}
				delete(searches.running, key)
				close(pending.done)
			}()
			if found, answered := ask(context.WithoutCancel(ctx), term); answered {
				products = found
			}
		})
	}
	searches.Unlock()

	var products []*Product
	if pending != nil {
		<-pending.done
		products = pending.products
	}
	if products == nil {
		products = cached.products
	}
	if products == nil {
		return SearchResult{Products: []*Product{}, Unavailable: true}
	}
	return SearchResult{Products: first(products, count)}
}
