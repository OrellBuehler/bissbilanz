package claude

import (
	"context"
	"sync"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

// CatalogTTLMs bounds how long another instance can price with old rows.
const CatalogTTLMs = 60_000

// LongPrompt is the price tier above AboveTokens prompt tokens (input + cache
// read + cache write), which then bills the whole call.
type LongPrompt struct {
	Pricing
	AboveTokens float64
}

// CatalogEntry is a model an admin added.
type CatalogEntry struct {
	ID, ProviderModel, Label string
	Pricing                  Pricing
	LongPrompt               *LongPrompt
	ContextLength            int
	MaxOutputTokens          *int
	SupportsTools            bool
	SupportsImages           bool
	SupportsReasoning        bool
	Enabled                  bool
}

type loading struct {
	done chan struct{}
	err  error
}

var catalog struct {
	sync.Mutex
	entries map[string]CatalogEntry
	order   []string
	// loadedAt is 0 while there is none or it was marked stale.
	loadedAt int64
	loading  *loading
}

func init() {
	zod.CatalogModelEnabled = func(id string) bool {
		entry, ok := Catalog(id)
		return ok && entry.Enabled
	}
}

// Catalog is catalogEntry: the model in the last loaded catalog.
func Catalog(id string) (CatalogEntry, bool) {
	catalog.Lock()
	defer catalog.Unlock()
	entry, ok := catalog.entries[id]
	return entry, ok
}

// CatalogEntries is catalogEntries.
func CatalogEntries() []CatalogEntry {
	catalog.Lock()
	defer catalog.Unlock()
	out := make([]CatalogEntry, 0, len(catalog.order))
	for _, id := range catalog.order {
		out = append(out, catalog.entries[id])
	}
	return out
}

// ReplaceCatalog is replaceCatalog with the current time.
func ReplaceCatalog(next []CatalogEntry) {
	catalog.Lock()
	defer catalog.Unlock()
	replaceLocked(next)
}

func replaceLocked(next []CatalogEntry) {
	catalog.entries = map[string]CatalogEntry{}
	catalog.order = nil
	for _, entry := range next {
		if _, ok := catalog.entries[entry.ID]; !ok {
			catalog.order = append(catalog.order, entry.ID)
		}
		catalog.entries[entry.ID] = entry
	}
	catalog.loadedAt = clock.Millis()
}

// InvalidateModelCatalog is invalidateModelCatalog.
func InvalidateModelCatalog() {
	catalog.Lock()
	defer catalog.Unlock()
	catalog.loadedAt = 0
}

func toCatalogEntry(row db.AIModelsRow) CatalogEntry {
	entry := CatalogEntry{
		ID: row.ID, ProviderModel: row.ProviderModel, Label: row.Label,
		Pricing: Pricing{
			Input: row.InputUSDPerMtok, Output: row.OutputUSDPerMtok,
			CacheRead: row.CacheReadUSDPerMtok, CacheWrite: row.CacheWriteUSDPerMtok,
		},
		ContextLength: row.ContextLength, MaxOutputTokens: row.MaxOutputTokens,
		SupportsTools: row.SupportsTools, SupportsImages: row.SupportsImages,
		SupportsReasoning: row.SupportsReasoning, Enabled: row.Enabled,
	}
	if row.LongPromptAboveTokens != nil && row.LongInputUSDPerMtok != nil && row.LongOutputUSDPerMtok != nil &&
		row.LongCacheReadUSDPerMtok != nil && row.LongCacheWriteUSDPerMtok != nil {
		entry.LongPrompt = &LongPrompt{
			AboveTokens: float64(*row.LongPromptAboveTokens),
			Pricing: Pricing{
				Input: *row.LongInputUSDPerMtok, Output: *row.LongOutputUSDPerMtok,
				CacheRead: *row.LongCacheReadUSDPerMtok, CacheWrite: *row.LongCacheWriteUSDPerMtok,
			},
		}
	}
	return entry
}

// LoadModelCatalog loads the admin's models into the cache that pricing and
// selection read, at most once per TTL.
func LoadModelCatalog(ctx context.Context) error {
	catalog.Lock()
	if catalog.loadedAt != 0 && clock.Millis()-catalog.loadedAt < CatalogTTLMs {
		catalog.Unlock()
		return nil
	}
	run := catalog.loading
	if run != nil {
		catalog.Unlock()
		<-run.done
		return run.err
	}
	run = &loading{done: make(chan struct{})}
	catalog.loading = run
	catalog.Unlock()

	rows, err := db.All[db.AIModelsRow](context.WithoutCancel(ctx), app.DB(),
		db.F("select ? from ai_models", db.AIModels.Columns("")))

	catalog.Lock()
	defer catalog.Unlock()
	if err == nil {
		entries := make([]CatalogEntry, len(rows))
		for i, row := range rows {
			entries[i] = toCatalogEntry(row)
		}
		replaceLocked(entries)
	}
	run.err, catalog.loading = err, nil
	close(run.done)
	return err
}

// FindCatalogModel is findCatalogModel.
func FindCatalogModel(ctx context.Context, id string) (CatalogEntry, bool, error) {
	if err := LoadModelCatalog(ctx); err != nil {
		return CatalogEntry{}, false, err
	}
	entry, ok := Catalog(id)
	return entry, ok, nil
}
