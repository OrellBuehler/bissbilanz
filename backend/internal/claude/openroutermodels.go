package claude

import (
	"context"
	"io"
	"math"
	"net/http"
	"slices"
	"strconv"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/outbound"
)

const (
	openRouterModelsURL = "https://openrouter.ai/api/v1/models"
	modelsPageSize      = 1000
	maxModelPages       = 5
	modelsTimeout       = 20 * time.Second

	// MinContextTokens is the smallest window a chat can start in: its first
	// request and its longest answer.
	MinContextTokens = config.ChatFirstCallInputTokens + config.ChatMinOutputTokens
)

// ModelInfo is what the catalog stores for a model, read off OpenRouter's record;
// prices in USD per 1M tokens.
type ModelInfo struct {
	// ID is OpenRouter's id of the record.
	ID              string
	Label           string
	Pricing         Pricing
	LongPrompt      *LongPrompt
	ContextLength   float64
	MaxOutputTokens *float64
	SupportsImages  bool
	SupportsTools   bool
	// SupportsReasoning says whether the model takes a reasoning effort.
	SupportsReasoning bool
}

func upstreamError(message string) error { return api.Fail(502, message) }

func fetchPage(ctx context.Context, offset int) ([]any, error) {
	ctx, cancel := context.WithTimeout(ctx, modelsTimeout)
	defer cancel()
	unreachable := upstreamError("OpenRouter could not be reached")
	req, err := http.NewRequestWithContext(ctx, http.MethodGet,
		openRouterModelsURL+"?limit="+strconv.Itoa(modelsPageSize)+"&offset="+strconv.Itoa(offset), nil)
	if err != nil {
		return nil, unreachable
	}
	req.Header.Set("Accept", "*/*")
	if key := app.Config().OpenRouterAPIKey; key != "" {
		req.Header.Set("Authorization", "Bearer "+key)
	}
	res, err := outbound.Client.Do(req)
	if err != nil {
		return nil, unreachable
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode > 299 {
		return nil, upstreamError("OpenRouter answered " + strconv.Itoa(res.StatusCode))
	}
	raw, err := io.ReadAll(res.Body)
	if err != nil {
		return nil, unreachable
	}
	body, err := js.Parse([]byte(js.DecodeText(raw)))
	if err != nil {
		return nil, unreachable
	}
	data, ok := get(body, "data").([]any)
	if !ok {
		return nil, upstreamError("OpenRouter sent an unexpected model list")
	}
	return data, nil
}

// The checks of openRouterModelSchema: absent and null pass, anything else must
// have the type.
func optional(v any, is func(any) bool) bool { return js.IsNullish(v) || is(v) }

func isString(v any) bool { _, ok := v.(string); return ok }

func isNumber(v any) bool {
	f, ok := v.(float64)
	return ok && !math.IsInf(f, 0) && !math.IsNaN(f)
}

func isPrice(v any) bool { return isString(v) || isNumber(v) }

func arrayOf(is func(any) bool) func(any) bool {
	return func(v any) bool {
		list, ok := v.([]any)
		return ok && !slices.ContainsFunc(list, func(item any) bool { return !is(item) })
	}
}

func objectOf(fields map[string]func(any) bool) func(any) bool {
	return func(v any) bool {
		o, ok := v.(*js.Object)
		if !ok {
			return false
		}
		for key, is := range fields {
			if !optional(o.Get(key), is) {
				return false
			}
		}
		return true
	}
}

var priceFields = map[string]func(any) bool{
	"prompt": isPrice, "completion": isPrice, "input_cache_read": isPrice, "input_cache_write": isPrice,
}

func pricesWith(extra map[string]func(any) bool) func(any) bool {
	fields := map[string]func(any) bool{}
	for _, from := range []map[string]func(any) bool{priceFields, extra} {
		for key, is := range from {
			fields[key] = is
		}
	}
	return objectOf(fields)
}

func validRecord(record *js.Object) bool {
	pricing := pricesWith(map[string]func(any) bool{
		"request":   isPrice,
		"overrides": arrayOf(pricesWith(map[string]func(any) bool{"min_prompt_tokens": isNumber})),
	})
	rest := objectOf(map[string]func(any) bool{
		"canonical_slug": isString,
		"name":           isString,
		"context_length": isNumber,
		"architecture":   objectOf(map[string]func(any) bool{"input_modalities": arrayOf(isString)}),
		"top_provider": objectOf(map[string]func(any) bool{
			"context_length": isNumber, "max_completion_tokens": isNumber,
		}),
		"supported_parameters": arrayOf(isString),
		"endpoints":            arrayOf(isString),
	})
	return isString(record.Get("id")) && pricing(record.Get("pricing")) && rest(record)
}

// FetchOpenRouterModel is fetchOpenRouterModel: OpenRouter's record of one model,
// by its id or canonical slug, from the public models API.
func FetchOpenRouterModel(ctx context.Context, slug string) (*js.Object, error) {
	for page := range maxModelPages {
		models, err := fetchPage(ctx, page*modelsPageSize)
		if err != nil {
			return nil, err
		}
		for _, item := range models {
			if item == nil {
				continue
			}
			if get(item, "id") != slug && get(item, "canonical_slug") != slug {
				continue
			}
			record, ok := item.(*js.Object)
			if !ok || !validRecord(record) {
				return nil, upstreamError("OpenRouter sent an unexpected model record")
			}
			return record, nil
		}
		if len(models) < modelsPageSize {
			break
		}
	}
	return nil, api.Fail(400, "OpenRouter has no model with this id")
}

// perMtok is the price per 1M tokens, false for null.
func perMtok(value any) (float64, bool) {
	if js.IsNullish(value) || value == "" {
		return 0, false
	}
	parsed, ok := value.(float64)
	if !ok {
		parsed = js.ParseNumber(str(value))
	}
	if math.IsNaN(parsed) || math.IsInf(parsed, 0) {
		return 0, false
	}
	return js.Round(parsed*1e6*1e6) / 1e6, true
}

func nonNegative(value any, fallback float64) float64 {
	if price, ok := perMtok(value); ok && price >= 0 {
		return price
	}
	return fallback
}

// The long-prompt tier of a model, which the budget prices like Anthropic's. A
// price that depends on the time of day or week, more than one tier, or an
// override without a prompt token threshold cannot be priced ahead of a call, so
// such a model is refused.
func longPromptOf(overrides []any, base Pricing) (*LongPrompt, error) {
	if len(overrides) == 0 {
		return nil, nil
	}
	for _, entry := range overrides {
		for _, key := range []string{"utc_start", "utc_end", "utc_days"} {
			if !js.IsNullish(get(entry, key)) {
				return nil, api.Fail(400, "The price of this model changes with the time, which the budget cannot price")
			}
		}
	}
	tier := overrides[0]
	above, ok := get(tier, "min_prompt_tokens").(float64)
	if len(overrides) > 1 || !ok || !js.IsInteger(above) || above <= 0 {
		return nil, api.Fail(400, "This model has price tiers the budget cannot price")
	}
	return &LongPrompt{AboveTokens: above, Pricing: Pricing{
		Input:      nonNegative(get(tier, "prompt"), base.Input),
		Output:     nonNegative(get(tier, "completion"), base.Output),
		CacheRead:  nonNegative(get(tier, "input_cache_read"), base.CacheRead),
		CacheWrite: nonNegative(get(tier, "input_cache_write"), base.CacheWrite),
	}}, nil
}

// ToModelInfo is toModelInfo: the catalog row of an OpenRouter record, or why the
// model cannot be used here. It must call tools, be served on the Messages API,
// have a fixed per-token price (no router, no per-request fee, at most a
// long-prompt tier) and a context window that fits a chat.
func ToModelInfo(record *js.Object) (ModelInfo, error) {
	none := ModelInfo{}
	strs := func(v any) []any { list, _ := v.([]any); return list }
	params := strs(record.Get("supported_parameters"))
	pricing := record.Get("pricing")
	input, hasInput := perMtok(get(pricing, "prompt"))
	output, hasOutput := perMtok(get(pricing, "completion"))
	if !hasInput || !hasOutput || input < 0 || output < 0 {
		return none, api.Fail(400, "This model has no fixed price per token")
	}
	if fee, _ := perMtok(get(pricing, "request")); fee > 0 {
		return none, api.Fail(400, "This model charges per request, which the budget cannot price")
	}
	if !slices.Contains(params, any("tools")) {
		return none, api.Fail(400, "This model does not support tool use")
	}
	if endpoints, ok := record.Get("endpoints").([]any); ok && !slices.Contains(endpoints, any("/api/v1/messages")) {
		return none, api.Fail(400, "OpenRouter does not serve this model on its Messages API")
	}
	top := record.Get("top_provider")
	contextLength := 0.0
	for _, window := range []any{record.Get("context_length"), get(top, "context_length")} {
		if v, ok := window.(float64); ok && v > 0 && (contextLength == 0 || v < contextLength) {
			contextLength = v
		}
	}
	if contextLength < MinContextTokens {
		return none, api.Fail(400, "The context window of this model is below "+
			strconv.Itoa(MinContextTokens)+" tokens, too small for the assistant")
	}
	base := Pricing{
		Input: input, Output: output,
		CacheRead:  nonNegative(get(pricing, "input_cache_read"), input),
		CacheWrite: nonNegative(get(pricing, "input_cache_write"), input),
	}
	long, err := longPromptOf(strs(get(pricing, "overrides")), base)
	if err != nil {
		return none, err
	}
	info := ModelInfo{
		ID: str(record.Get("id")), Pricing: base, LongPrompt: long, ContextLength: contextLength,
		SupportsTools:     true,
		SupportsImages:    slices.Contains(strs(get(record.Get("architecture"), "input_modalities")), any("image")),
		SupportsReasoning: slices.Contains(params, any("reasoning")) || slices.Contains(params, any("reasoning_effort")),
	}
	if info.Label = js.Trim(str(record.Get("name"))); info.Label == "" {
		info.Label = info.ID
	}
	if most, ok := get(top, "max_completion_tokens").(float64); ok && most > 0 {
		info.MaxOutputTokens = &most
	}
	return info, nil
}
