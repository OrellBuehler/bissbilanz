package claude

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"math"
	"net/http"
	"regexp"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// OpenRouterBaseURL is OpenRouter's Anthropic Messages endpoint, without the
// /v1/messages the client appends.
const OpenRouterBaseURL = "https://openrouter.ai/api"

// A hair above the stored price, rounded up to the 6 decimals it is stored with,
// so that a provider at exactly that price is never excluded by floating point.
func priceCeiling(usdPerMtok float64) float64 {
	return math.Ceil(usdPerMtok*(1+1e-6)*1e6) / 1e6
}

var portableBlocks = []string{"text", "image", "document", "tool_use", "tool_result", "thinking", "redacted_thinking"}

func openRouterMessages(messages []any) []any {
	out := []any{}
	for _, message := range messages {
		content, ok := get(message, "content").([]any)
		if !ok {
			out = append(out, message)
			continue
		}
		var blocks []any
		for _, block := range content {
			kind := str(get(block, "type"))
			if !slices.Contains(portableBlocks, kind) {
				continue
			}
			if o := block.(*js.Object); kind == "text" && o.Has("citations") {
				o = o.Clone()
				o.Delete("citations")
				block = o
			}
			blocks = append(blocks, block)
		}
		if len(blocks) > 0 {
			out = append(out, spread(message).Set("content", blocks))
		}
	}
	return out
}

// ToOpenRouterRequest is the one place an Anthropic request becomes an OpenRouter
// request: the slug as model, max_tokens within the model's limit, effort only
// for a model that reasons, custom tools only (without strict and cache_control),
// no container, only blocks any model takes, and the privacy routing with
// max_price at the catalog's prices, so that a request fails rather than reaching
// a provider that costs more than the budget reserved for.
func ToOpenRouterRequest(request *js.Object, entry CatalogEntry) *js.Object {
	next := request.Clone()
	next.Delete("container")
	next.Delete("output_config")
	next.Set("model", entry.ProviderModel)
	if entry.MaxOutputTokens != nil && *entry.MaxOutputTokens != 0 {
		next.Set("max_tokens", min(num(request.Get("max_tokens")), float64(*entry.MaxOutputTokens)))
	}
	if effort, ok := request.Lookup("output_config"); ok && entry.SupportsReasoning {
		next.Set("output_config", effort)
	}
	if tools, ok := request.Get("tools").([]any); ok {
		custom := []any{}
		for _, tool := range tools {
			if kind := get(tool, "type"); js.IsNullish(kind) || kind == "custom" {
				copy := spread(tool)
				copy.Delete("strict")
				copy.Delete("cache_control")
				custom = append(custom, copy)
			}
		}
		next.Set("tools", custom)
	}
	messages, _ := request.Get("messages").([]any)
	next.Set("messages", openRouterMessages(messages))
	next.Set("provider", js.NewObject("data_collection", "deny", "max_price", js.NewObject(
		"prompt", priceCeiling(entry.Pricing.Input), "completion", priceCeiling(entry.Pricing.Output))))
	return next
}

func count(v any) float64 {
	if f, ok := v.(float64); ok && !math.IsInf(f, 0) && f >= 0 {
		return f
	}
	return 0
}

func generationID(h http.Header) string {
	if h == nil {
		return ""
	}
	id, _ := header(h, "x-generation-id")
	return id
}

var billingFields = []string{"cost", "cost_details", "is_byok"}

// withStreamedCost is a streamed message with OpenRouter's billing from its
// message_delta event. The final message is built from message_start and takes
// only Anthropic's usage counters from the delta, so a cost in message_start (a
// placeholder before any output) would survive and one in the delta be lost.
func withStreamedCost(message *js.Object, delta any) *js.Object {
	usage := spread(message.Get("usage"))
	for _, field := range billingFields {
		usage.Delete(field)
	}
	for _, field := range billingFields {
		if v := get(delta, field); !js.IsNullish(v) {
			usage.Set(field, v)
		}
	}
	return message.Clone().Set("usage", usage)
}

// Anthropic only takes tool_use ids like this; another provider may send ids
// such as "functions.log_food:0", which would break a conversation that moves to
// a Claude model.
var toolUseID = regexp.MustCompile(`^[a-zA-Z0-9_-]+$`)

// PortableToolUseID is portableToolUseId.
func PortableToolUseID(id string) string {
	if toolUseID.MatchString(id) {
		return id
	}
	sum := sha256.Sum256([]byte(js.ValidUTF8(id)))
	return "toolu_or_" + hex.EncodeToString(sum[:])[:24]
}

// fromOpenRouterMessage is an OpenRouter answer in the shape the pipeline
// expects: our model id, numeric usage and a signature on every thinking block.
// An error body (OpenRouter answers errors after the 200 in the body) or a
// message without a stop reason (a stream that broke off) fails: that call may
// have been billed.
func fromOpenRouterMessage(raw any, requestID, model string) (*js.Object, error) {
	message, _ := raw.(*js.Object)
	content, ok := get(raw, "content").([]any)
	if get(raw, "type") == "error" || !ok {
		return nil, errorFromBody(raw, 0, requestID, nil)
	}
	if js.IsNullish(message.Get("stop_reason")) {
		return nil, &APIError{Kind: KindConnection, Retryable: true, RequestID: requestID}
	}
	blocks := make([]any, len(content))
	for i, block := range content {
		blocks[i] = block
		switch get(block, "type") {
		case "thinking":
			signature := get(block, "signature")
			if js.IsNullish(signature) {
				signature = ""
			}
			blocks[i] = spread(block).Set("signature", signature)
		case "tool_use":
			next := spread(block)
			if id, ok := next.Get("id").(string); ok {
				next.Set("id", PortableToolUseID(id))
			}
			blocks[i] = next
		}
	}
	usage := spread(message.Get("usage"))
	for _, key := range []string{"input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"} {
		usage.Set(key, count(usage.Get(key)))
	}
	return message.Clone().Set("model", model).Set("content", blocks).Set("usage", usage), nil
}

// reportedCostUSD is what OpenRouter charged for the call, when it said; not for
// bring-your-own-key calls.
func reportedCostUSD(usage any) (float64, bool) {
	cost, ok := get(usage, "cost").(float64)
	if get(usage, "is_byok") == true || !ok || math.IsInf(cost, 0) || cost < 0 {
		return 0, false
	}
	return round6(cost), true
}

// Spending limits of the OpenRouter account or key: nothing to retry until an
// admin acts.
var accountLimits = []string{
	"openrouter_credits", "openrouter_key_limit", "openrouter_guardrail_budget", "openrouter_workspace_budget",
}

type classified struct {
	kind      string
	retryable bool
	topic     string
}

func classify(status int, body any) classified {
	failure := get(body, "error")
	kind, native := get(failure, "error_type"), get(failure, "type")
	limit := get(get(failure, "metadata"), "limit_source")
	if js.IsNullish(limit) {
		limit = get(get(body, "metadata"), "limit_source")
	}
	limitName, _ := limit.(string)
	switch {
	case limitName == "openrouter_in_flight_budget":
		return classified{kind: KindRateLimited, retryable: true}
	case status == 402 || kind == "payment_required" || native == "billing_error" || slices.Contains(accountLimits, limitName):
		return classified{kind: KindCreditsExhausted}
	case status == 429 || kind == "rate_limit_exceeded" || native == "rate_limit_error":
		return classified{kind: KindRateLimited, retryable: true}
	case kind == "context_length_exceeded":
		return classified{kind: KindInvalidRequest, topic: TopicPromptTooLong}
	case status == 401 || kind == "authentication" || native == "authentication_error":
		return classified{kind: KindAuth}
	case status == 408 || kind == "timeout" || native == "timeout_error":
		return classified{kind: KindTimeout, retryable: true}
	case kind == "refusal" || kind == "content_policy_violation":
		return classified{kind: KindInvalidRequest, topic: TopicRefusal}
	case status == 404 || (status == 503 && kind != "provider_overloaded" && native != "overloaded_error"):
		return classified{kind: KindNoProvider}
	case status == 403 || native == "permission_error":
		if kind == "permission_denied" {
			return classified{kind: KindAuth}
		}
		return classified{kind: KindInvalidRequest}
	case status >= 500 || native == "overloaded_error" || native == "api_error":
		return classified{kind: KindServer, retryable: true}
	case status >= 400 || native == "invalid_request_error" || native == "not_found_error":
		return classified{kind: KindInvalidRequest}
	}
	return classified{kind: KindOther}
}

// Only the classification is kept: OpenRouter's messages can echo request
// content.
func errorFromBody(body any, status int, requestID string, headers http.Header) *APIError {
	if _, ok := body.(*js.Object); !ok {
		body = js.NewObject()
	}
	c := classify(status, body)
	if requestID == "" {
		requestID, _ = get(body, "request_id").(string)
	}
	e := &APIError{Kind: c.kind, Status: status, RequestID: requestID, Retryable: c.retryable, Topic: c.topic, Detail: apiErrorDetail(body)}
	if c.retryable && headers != nil {
		e.RetryAfterMs = RetryAfterMs(headers, clock.Now())
	}
	return e
}

// MapOpenRouterError is mapOpenRouterError: nil for an error that is none of the
// call's, which keeps its own.
func MapOpenRouterError(err error) error {
	if mine := ownError(err); mine != nil {
		return mine
	}
	var sdk *sdkError
	if !errors.As(err, &sdk) {
		return nil
	}
	switch sdk.class {
	case errAbort:
		return ErrAborted
	case errTimeout:
		return &APIError{Kind: KindTimeout, Retryable: true}
	case errConnection:
		return &APIError{Kind: KindConnection, Retryable: true}
	case errStatus:
		id := generationID(sdk.header)
		if id == "" {
			id = sdk.requestID()
		}
		return errorFromBody(sdk.body, sdk.status, id, sdk.header)
	}
	return &APIError{Kind: KindOther}
}
