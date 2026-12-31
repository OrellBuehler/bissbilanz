package claude

import (
	"math"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// Pricing is USD per 1M tokens.
type Pricing struct{ Input, Output, CacheWrite, CacheRead float64 }

type modelRow struct {
	id, label  string
	selectable bool
	webSearch  string
	// webFetch is "" for a model without it.
	webFetch   string
	price      Pricing
	longPrompt *LongPrompt
}

const (
	webSearchCurrent = "web_search_20260209"
	webFetchCurrent  = "web_fetch_20260209"
)

func row(id, label string, selectable bool, price Pricing) modelRow {
	return modelRow{id: id, label: label, selectable: selectable, webSearch: webSearchCurrent, webFetch: webFetchCurrent, price: price}
}

// pricingTable is CLAUDE_PRICING_USD_PER_MTOK, in its order.
var pricingTable = []modelRow{
	row("claude-fable-5-2", "Claude Fable 5.2", true, Pricing{Input: 8, Output: 40, CacheWrite: 10, CacheRead: 0.2}),
	row("claude-opus-5-6", "Claude Opus 5.6", true, Pricing{Input: 4, Output: 20, CacheWrite: 5, CacheRead: 0.2}),
	row("claude-opus-5-5", "Claude Opus 5.5", true, Pricing{Input: 4, Output: 20, CacheWrite: 5, CacheRead: 0.2}),
	row("claude-sonnet-5-6", "Claude Sonnet 5.6", true, Pricing{Input: 2, Output: 10, CacheWrite: 2.5, CacheRead: 0.1}),
	row("claude-sonnet-5-5", "Claude Sonnet 5.5", true, Pricing{Input: 2, Output: 10, CacheWrite: 2.5, CacheRead: 0.1}),
	{
		id: "claude-haiku-5-5", label: "Claude Haiku 5.5", selectable: true, webSearch: "web_search_20250305",
		price: Pricing{Input: 0.1, Output: 0.5, CacheWrite: 0.125, CacheRead: 0.01},
		longPrompt: &LongPrompt{AboveTokens: 100_000,
			Pricing: Pricing{Input: 0.5, Output: 2.5, CacheWrite: 0.625, CacheRead: 0.05}},
	},
	row("claude-fable-5-1", "Claude Fable 5.1", false, Pricing{Input: 10, Output: 50, CacheWrite: 12.5, CacheRead: 0.25}),
}

var pricingRows = func() map[string]*modelRow {
	out := map[string]*modelRow{}
	for i := range pricingTable {
		out[pricingTable[i].id] = &pricingTable[i]
	}
	return out
}()

var mostExpensive = func() *modelRow {
	best := &pricingTable[0]
	for i := range pricingTable {
		if r := &pricingTable[i]; r.price.Output+r.price.Input > best.price.Output+best.price.Input {
			best = r
		}
	}
	return best
}()

// TokenUsage is the usage of a response.
type TokenUsage struct {
	Input, Output, CacheWrite, CacheRead float64
	WebSearches                          float64
}

// usageOf reads the usage object of a response.
func usageOf(usage any) TokenUsage {
	return TokenUsage{
		Input:       num(get(usage, "input_tokens")),
		Output:      num(get(usage, "output_tokens")),
		CacheWrite:  numOrZero(get(usage, "cache_creation_input_tokens")),
		CacheRead:   numOrZero(get(usage, "cache_read_input_tokens")),
		WebSearches: numOrZero(get(get(usage, "server_tool_use"), "web_search_requests")),
	}
}

// ServerToolAllowance is what the server tools of a request may use.
type ServerToolAllowance struct{ WebSearches, WebFetches, WebFetchTokens float64 }

const (
	WebSearchUSDPerRequest    = 0.01
	WebSearchResultTokenBound = 10_000
	WebFetchMaxContentTokens  = 10_000
	ServerToolLoopIterations  = 10
)

// WebFetchResultTokenBound is webFetchResultTokenBound.
func WebFetchResultTokenBound(maxContentTokens float64) float64 {
	return math.Ceil(maxContentTokens * 1.2)
}

func round6(value float64) float64 { return js.Round(value*1e6) / 1e6 }

// PricingFor is pricingFor: Anthropic models from the table, an admin's models
// from the loaded catalog, anything else at the most expensive row.
func PricingFor(model string, promptTokens float64) Pricing {
	r, listed := pricingRows[model]
	if !listed {
		if entry, ok := Catalog(model); ok {
			if long := entry.LongPrompt; long != nil && promptTokens > long.AboveTokens {
				return long.Pricing
			}
			return entry.Pricing
		}
		r = mostExpensive
	}
	if r.longPrompt != nil && promptTokens > r.longPrompt.AboveTokens {
		return r.longPrompt.Pricing
	}
	return r.price
}

// PriceUsage is priceUsage. The conversions keep the compiler from fusing a
// product into the sum, which would round differently.
func PriceUsage(model string, u TokenUsage) float64 {
	price := PricingFor(model, u.Input+u.CacheRead+u.CacheWrite)
	return round6(
		(float64(u.Input*price.Input)+
			float64(u.Output*price.Output)+
			float64(u.CacheWrite*price.CacheWrite)+
			float64(u.CacheRead*price.CacheRead))/
			1e6 +
			float64(u.WebSearches*WebSearchUSDPerRequest))
}

// MaxCallCostUSD is maxCallCostUsd.
func MaxCallCostUSD(model string, inputTokens, maxTokens float64, tools ServerToolAllowance) float64 {
	passes := 1.0
	if tools.WebSearches+tools.WebFetches > 0 {
		passes = ServerToolLoopIterations
	}
	added := 0.0
	if passes > 1 {
		added = maxTokens + float64(tools.WebSearches*WebSearchResultTokenBound) + tools.WebFetchTokens
	}
	rereads := float64((passes-1)*inputTokens) + float64(max(0, passes-2)*added)
	price := PricingFor(model, inputTokens+added+rereads)
	return round6(
		(float64((inputTokens+added)*max(price.CacheWrite, price.Input))+
			float64(rereads*price.CacheRead)+
			float64(maxTokens*price.Output))/
			1e6 +
			float64(tools.WebSearches*WebSearchUSDPerRequest))
}
