// Package swissfoods is $lib/server/swiss-foods: the Swiss Food Composition
// Database (naehrwertdaten.ch) behind a cache shared by all users. Matching a
// food against it and adopting one are ported with the foods.
package swissfoods

import (
	"context"
	"errors"
	"math"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

const SourceURL = "https://naehrwertdaten.ch"

// SourceNames are the attribution the licence asks for, in the app's languages.
var SourceNames = map[string]string{
	"en": "Swiss Food Composition Database, FSVO",
	"de": "Schweizer Nährwertdatenbank, BLV",
}

const (
	MinQueryLength = 2
	MaxResults     = 20
	// NoBudget lets a lookup wait for everything.
	NoBudget = -1

	cacheTTL          = 30 * 24 * 60 * 60_000
	versionCheckMs    = 24 * 60 * 60_000
	versionRetryMs    = 60 * 60_000
	detailConcurrency = 2
	// API calls one user can cause per hour by asking for something the cache
	// does not have.
	userCallsPerHour = 300
)

// Lang picks the language of names, "de" or "en", from a locale.
func Lang(value string) string {
	if strings.HasPrefix(js.ToLower(js.Trim(value)), "de") {
		return "de"
	}
	return "en"
}

func IsSourceName(brand string) bool {
	brand = js.Trim(brand)
	return brand == SourceNames["en"] || brand == SourceNames["de"]
}

func now() int64 { return clock.Millis() }

type flight[T any] struct {
	done  chan struct{}
	value T
	err   error
}

func start[T any](work func() (T, error), finish func()) *flight[T] {
	f := &flight[T]{done: make(chan struct{})}
	go func() {
		defer close(f.done)
		defer finish()
		f.err = report.Guard(context.Background(), "swiss-foods", func() (err error) {
			f.value, err = work()
			return err
		})
	}()
	return f
}

var service = struct {
	sync.Mutex
	version          *string
	nextVersionCheck int64
	versionCheck     *flight[struct{}]
	searches         map[string]*flight[[]Hit]
	details          map[string]*flight[*db.SwissFoodsRow]
	// DBIDs the API answered 404 for, with when: not asked again in this
	// version.
	missing map[float64]int64
}{
	searches: map[string]*flight[[]Hit]{},
	details:  map[string]*flight[*db.SwissFoodsRow]{},
	missing:  map[float64]int64{},
}

// checkVersion asks for the database version, or joins the check on its way.
func checkVersion(ctx context.Context) *flight[struct{}] {
	service.Lock()
	defer service.Unlock()
	if service.versionCheck == nil {
		ctx = context.WithoutCancel(ctx)
		service.versionCheck = start(func() (struct{}, error) {
			version, err := DBVersion(ctx)
			service.Lock()
			defer service.Unlock()
			switch {
			case err == nil:
				if service.version == nil || *service.version != version {
					clear(service.missing)
				}
				service.version = &version
				service.nextVersionCheck = now() + versionCheckMs
			case IsFailure(err):
				service.nextVersionCheck = now() + versionRetryMs
			default:
				report.Error(ctx, err, report.Job("swiss-foods"))
				return struct{}{}, err
			}
			return struct{}{}, nil
		}, func() {
			service.Lock()
			service.versionCheck = nil
			service.Unlock()
		})
	}
	return service.versionCheck
}

func versionDue() bool {
	service.Lock()
	defer service.Unlock()
	return now() >= service.nextVersionCheck
}

func currentVersion() *string {
	service.Lock()
	defer service.Unlock()
	return service.version
}

// knownVersion is the version to judge the cache by, without waiting: a check
// that is due runs in the background.
func knownVersion(ctx context.Context) *string {
	if versionDue() {
		checkVersion(ctx)
	}
	return currentVersion()
}

// versionBy is for a lookup that asks the API anyway: the version after a due
// check, waited for until the deadline.
func versionBy(ctx context.Context, deadline int64) (*string, error) {
	if versionDue() {
		check := checkVersion(ctx)
		if settled(check.done, deadline) && check.err != nil {
			return nil, check.err
		}
	}
	return currentVersion(), nil
}

// deadlineIn is the moment a budget ends, math.MaxInt64 without one.
func deadlineIn(budget time.Duration) int64 {
	if budget == NoBudget {
		return math.MaxInt64
	}
	return now() + budget.Milliseconds()
}

// settled waits for done until the deadline; false when it came first.
func settled(done <-chan struct{}, deadline int64) bool {
	select {
	case <-done:
		return true
	default:
	}
	if deadline == math.MaxInt64 {
		<-done
		return true
	}
	timer := time.NewTimer(time.Duration(max(deadline-now(), 0)) * time.Millisecond)
	defer timer.Stop()
	select {
	case <-done:
		return true
	case <-timer.C:
		return false
	}
}

func sameVersion(a, b *string) bool { return a != nil && b != nil && *a == *b }

func isFresh(fetchedAt time.Time, dbVersion, current *string) bool {
	return float64(now())-js.Millis(fetchedAt) < cacheTTL && (current == nil || sameVersion(dbVersion, current))
}

func isMissing(dbid float64) bool {
	service.Lock()
	defer service.Unlock()
	seen, ok := service.missing[dbid]
	if !ok {
		return false
	}
	if now()-seen < cacheTTL {
		return true
	}
	delete(service.missing, dbid)
	return false
}

func limitUser(ctx context.Context, userID string) error {
	if err := api.RateLimit("swiss-foods:"+userID, userCallsPerHour, hour); err != nil {
		noteRateLimited(ctx, err)
		return errRateLimited
	}
	return nil
}

func refreshSearch(ctx context.Context, query, lang, userID string, current *string) *flight[[]Hit] {
	key := lang + ":" + query
	service.Lock()
	defer service.Unlock()
	pending := service.searches[key]
	if pending == nil {
		ctx = context.WithoutCancel(ctx)
		pending = start(func() ([]Hit, error) {
			if err := limitUser(ctx, userID); err != nil {
				return nil, err
			}
			found, err := ListFoods(ctx, query, lang)
			if err != nil {
				return nil, err
			}
			hits := RankHits(query, found)
			hits = hits[:min(len(hits), MaxResults)]
			return hits, putSearch(ctx, query, lang, hits, current)
		}, func() {
			service.Lock()
			delete(service.searches, key)
			service.Unlock()
		})
		service.searches[key] = pending
	}
	return pending
}

// loadDetail loads one record from the API; the caller joins a request already
// on its way for free.
func loadDetail(ctx context.Context, dbid float64, lang string, current *string, userID string) (*flight[*db.SwissFoodsRow], error) {
	key := lang + ":" + js.NumberString(dbid)
	service.Lock()
	defer service.Unlock()
	pending := service.details[key]
	if pending == nil {
		if err := limitUser(ctx, userID); err != nil {
			return nil, err
		}
		ctx = context.WithoutCancel(ctx)
		pending = start(func() (*db.SwissFoodsRow, error) {
			record, err := FoodDetail(ctx, dbid, lang)
			if err != nil {
				return nil, err
			}
			if record == nil {
				service.Lock()
				service.missing[dbid] = now()
				service.Unlock()
				return nil, nil
			}
			row := &db.SwissFoodsRow{
				FoodID: int(record.FoodID), Lang: lang, Dbid: int(record.DBID), Name: record.Name,
				Category: record.Category, Generic: record.Generic, Nutrients: record.Nutrients,
				DbVersion: current, FetchedAt: js.FromMillis(float64(now())),
			}
			return row, putFood(ctx, row)
		}, func() {
			service.Lock()
			delete(service.details, key)
			service.Unlock()
		})
		service.details[key] = pending
	}
	return pending, nil
}

// errDone ends the refresh of findHits with a result.
var errDone = errors.New("done")

// HitsResult is the ranked matches of a query by name.
type HitsResult struct {
	Hits        []Hit
	Unavailable bool
}

func findHits(ctx context.Context, query, lang, userID string, deadline int64) (HitsResult, error) {
	none := HitsResult{Hits: []Hit{}}
	normalized := NormalizeQuery(query)
	if !IsQuery(normalized, MinQueryLength) {
		return none, nil
	}
	cached, err := getSearch(ctx, normalized, lang)
	if err != nil {
		return none, err
	}
	if cached != nil && isFresh(cached.fetchedAt, cached.dbVersion, knownVersion(ctx)) {
		return HitsResult{Hits: cached.hits}, nil
	}
	err = func() error {
		current, err := versionBy(ctx, deadline)
		if err != nil {
			return err
		}
		refresh := refreshSearch(ctx, normalized, lang, userID, current)
		if settled(refresh.done, deadline) {
			if refresh.err != nil {
				return refresh.err
			}
			none.Hits = refresh.value
			return errDone
		}
		reportLate(ctx, refresh.done, func() error { return refresh.err })
		report.Breadcrumb(ctx, "swiss-foods", "Swiss food search still loading when the search answered",
			false, nil)
		return nil
	}()
	switch {
	case err == errDone:
		return none, nil
	case err != nil && !IsFailure(err):
		return none, err
	}
	// A failed or late refresh keeps serving what the cache has.
	if cached != nil {
		return HitsResult{Hits: cached.hits}, nil
	}
	none.Unavailable = true
	return none, nil
}

// reportLate reports a fault of work nobody waits for any more; an outage has
// left its breadcrumb.
func reportLate(ctx context.Context, done <-chan struct{}, failed func() error) {
	ctx = context.WithoutCancel(ctx)
	report.Go("swiss-foods", func() {
		<-done
		if err := failed(); err != nil && !IsFailure(err) {
			report.Error(ctx, err, report.Job("swiss-foods"))
		}
	})
}

// Result is the records of a search.
type Result struct {
	Foods       []*db.SwissFoodsRow
	Unavailable bool
}

func loadRecords(ctx context.Context, wanted []Hit, lang, userID string, deadline int64) (Result, error) {
	none := Result{Foods: []*db.SwissFoodsRow{}}
	if len(wanted) == 0 {
		return none, nil
	}
	known := knownVersion(ctx)
	ids := make([]float64, len(wanted))
	for i, hit := range wanted {
		ids[i] = hit.FoodID
	}
	rows, err := getFoods(ctx, ids)
	if err != nil {
		return none, err
	}
	var (
		mu      sync.Mutex
		found   = map[float64]*db.SwissFoodsRow{}
		stale   = map[float64]*db.SwissFoodsRow{}
		gone    = map[float64]bool{}
		missing []Hit
	)
	inOrder := func() []*db.SwissFoodsRow {
		foods := []*db.SwissFoodsRow{}
		for _, hit := range wanted {
			if food := found[hit.FoodID]; food != nil {
				foods = append(foods, food)
			}
		}
		return foods
	}
	for _, hit := range wanted {
		matches := func(row db.SwissFoodsRow, sameLang bool) bool {
			return float64(row.FoodID) == hit.FoodID && (row.Lang == lang) == sameLang
		}
		var own *db.SwissFoodsRow
		if at := slices.IndexFunc(rows, func(row db.SwissFoodsRow) bool { return matches(row, true) }); at >= 0 {
			own = &rows[at]
		}
		if own != nil && float64(own.Dbid) == hit.DBID && isFresh(own.FetchedAt, own.DbVersion, known) {
			found[hit.FoodID] = own
			continue
		}
		// The values do not depend on the language: a record cached in the
		// other language only needs this language's name, which the match has.
		other := slices.IndexFunc(rows, func(row db.SwissFoodsRow) bool {
			return matches(row, false) && float64(row.Dbid) == hit.DBID && isFresh(row.FetchedAt, row.DbVersion, known)
		})
		if other >= 0 {
			copied := rows[other]
			copied.Lang, copied.Name, copied.Category = lang, hit.Name, hit.Category
			if err := putFood(ctx, &copied); err != nil {
				return none, err
			}
			found[hit.FoodID] = &copied
			continue
		}
		if isMissing(hit.DBID) {
			gone[hit.FoodID] = true
			continue
		}
		if own != nil {
			stale[hit.FoodID] = own
		}
		missing = append(missing, hit)
	}
	if len(missing) == 0 {
		return Result{Foods: inOrder()}, nil
	}

	failed := false
	current, err := versionBy(ctx, deadline)
	if err != nil {
		return none, err
	}
	queue := slices.Clone(missing)
	background := context.WithoutCancel(ctx)
	type job struct {
		hit     Hit
		pending *flight[*db.SwissFoodsRow]
	}
	// next takes a record off the queue and asks for it; nil when there is none
	// left to ask for. It is called with mu locked.
	next := func() *job {
		for len(queue) > 0 && now() < deadline {
			hit := queue[0]
			queue = queue[1:]
			pending, err := loadDetail(background, hit.DBID, lang, current, userID)
			if err != nil {
				// Over the user's budget, every further record would be
				// refused too.
				failed, queue = true, nil
				return nil
			}
			return &job{hit, pending}
		}
		return nil
	}
	var workers sync.WaitGroup
	var fault error
	mu.Lock()
	for range min(detailConcurrency, len(missing)) {
		first := next()
		workers.Go(func() {
			for current := first; current != nil; {
				<-current.pending.done
				mu.Lock()
				row, err := current.pending.value, current.pending.err
				switch {
				case err != nil && !IsFailure(err):
					if fault == nil {
						fault = err
						report.Breadcrumb(background, "swiss-foods", "Swiss food records failed", true, nil)
					}
					mu.Unlock()
					return
				case err != nil:
					failed = true
					// Over a budget, every further record would be refused too.
					if errors.Is(err, errRateLimited) {
						queue = nil
					}
				case row != nil:
					found[current.hit.FoodID] = row
				default:
					gone[current.hit.FoodID] = true
				}
				current = next()
				mu.Unlock()
			}
		})
	}
	mu.Unlock()
	finished := make(chan struct{})
	go func() {
		workers.Wait()
		close(finished)
	}()
	done := settled(finished, deadline)

	mu.Lock()
	defer mu.Unlock()
	if fault != nil {
		return none, fault
	}
	if !done {
		reportLate(ctx, finished, func() error {
			mu.Lock()
			defer mu.Unlock()
			return fault
		})
		waiting := 0
		for _, hit := range missing {
			if found[hit.FoodID] == nil {
				waiting++
			}
		}
		report.Breadcrumb(ctx, "swiss-foods", "Swiss food records still loading when the search answered",
			false, map[string]any{"waiting": waiting})
	}
	// A record the API could not send in time is served from the stale cache.
	unavailable := failed || !done
	for _, hit := range missing {
		if found[hit.FoodID] == nil && stale[hit.FoodID] != nil && !gone[hit.FoodID] {
			found[hit.FoodID] = stale[hit.FoodID]
		}
		if found[hit.FoodID] == nil && !gone[hit.FoodID] {
			unavailable = true
		}
	}
	return Result{Foods: inOrder(), Unavailable: unavailable}, nil
}

// Options of a lookup. Budget is how long to wait for what the cache does not
// have; what arrives later is cached for the next lookup and left out.
type Options struct {
	UserID string
	// Limit of a Search; 0 means the usual 10.
	Limit  int
	Budget time.Duration
}

// Hits gives the ranked matches of a query by name only, cache first.
func Hits(ctx context.Context, query, lang string, o Options) (HitsResult, error) {
	return findHits(ctx, query, lang, o.UserID, deadlineIn(o.Budget))
}

// Records gives the records of these matches, cache first; a record that cannot
// be loaded is left out.
func Records(ctx context.Context, hits []Hit, lang string, o Options) (Result, error) {
	return loadRecords(ctx, hits, lang, o.UserID, deadlineIn(o.Budget))
}

// Search gives the ranked matches of a query with their full records.
func Search(ctx context.Context, query, lang string, o Options) (Result, error) {
	// One budget for the whole search: the list, then the records.
	deadline := deadlineIn(o.Budget)
	result, err := findHits(ctx, query, lang, o.UserID, deadline)
	if err != nil {
		return Result{}, err
	}
	limit := o.Limit
	if limit == 0 {
		limit = 10
	}
	wanted := result.Hits[:min(len(result.Hits), max(limit, 1), MaxResults)]
	loaded, err := loadRecords(ctx, wanted, lang, o.UserID, deadline)
	if err != nil {
		return Result{}, err
	}
	foods := []*db.SwissFoodsRow{}
	for _, food := range loaded.Foods {
		if HasCoreNutrients(values(food)) {
			foods = append(foods, food)
		}
	}
	return Result{Foods: foods, Unavailable: result.Unavailable || loaded.Unavailable}, nil
}

func values(food *db.SwissFoodsRow) *js.Object {
	o, _ := food.Nutrients.(*js.Object)
	return o
}

func loadFood(ctx context.Context, foodID float64, lang, userID string) (*db.SwissFoodsRow, error) {
	rows, err := getFoods(ctx, []float64{foodID})
	if err != nil {
		return nil, err
	}
	var own, other *db.SwissFoodsRow
	for i := range rows {
		if rows[i].Lang == lang && own == nil {
			own = &rows[i]
		} else if rows[i].Lang != lang && other == nil {
			other = &rows[i]
		}
	}
	if own != nil && isFresh(own.FetchedAt, own.DbVersion, knownVersion(ctx)) {
		return own, nil
	}
	row, err := func() (*db.SwissFoodsRow, error) {
		current, err := versionBy(ctx, math.MaxInt64)
		if err != nil {
			return nil, err
		}
		// A DBID belongs to one database version; ask for the current one
		// unless a record of this version is cached.
		var dbid float64
		at := slices.IndexFunc(rows, func(row db.SwissFoodsRow) bool {
			return current == nil || sameVersion(row.DbVersion, current)
		})
		if at >= 0 {
			dbid = float64(rows[at].Dbid)
		} else {
			if err := limitUser(ctx, userID); err != nil {
				return nil, err
			}
			found, known, err := DBIDForFood(ctx, foodID)
			if err != nil || !known {
				return nil, err
			}
			dbid = found
		}
		if isMissing(dbid) {
			return nil, nil
		}
		pending, err := loadDetail(ctx, dbid, lang, current, userID)
		if err != nil {
			return nil, err
		}
		<-pending.done
		if pending.err != nil || pending.value == nil || float64(pending.value.FoodID) != foodID {
			return nil, pending.err
		}
		return pending.value, nil
	}()
	if err != nil && IsFailure(err) {
		// The requested language first; else the other one, which says so in
		// its lang.
		if own != nil {
			return own, nil
		}
		if other != nil {
			return other, nil
		}
	}
	return row, err
}

// Get gives one food by its Swiss food id, cache first; nil when the database
// has no such food or not its five core values.
func Get(ctx context.Context, foodID float64, lang, userID string) (*db.SwissFoodsRow, error) {
	food, err := loadFood(ctx, foodID, lang, userID)
	if err != nil || food == nil || !HasCoreNutrients(values(food)) {
		return nil, err
	}
	return food, nil
}

// Product is a food of the database as the API returns it: per 100 g,
// adoptable like an Open Food Facts product.
func Product(food *db.SwissFoodsRow) *js.Object {
	lang := Lang(food.Lang)
	amounts := values(food)
	value := func(key string) any {
		if amount, ok := field(amounts, key).(float64); ok {
			return amount
		}
		return nil
	}
	core := func(key string) any {
		if v := value(key); v != nil {
			return v
		}
		return 0
	}
	product := js.NewObject(
		"id", strconv.Itoa(food.FoodID),
		"name", food.Name,
		"brand", SourceNames[lang],
		"category", food.Category,
		"generic", food.Generic,
		"language", lang,
		"servingSize", 100,
		"servingUnit", "g",
	)
	for _, key := range coreKeys {
		product.Set(key, core(key))
	}
	for _, key := range nutrients.AllKeys {
		product.Set(key, value(key))
	}
	return product.Set("sourceName", SourceNames[lang]).Set("sourceUrl", SourceURL)
}
