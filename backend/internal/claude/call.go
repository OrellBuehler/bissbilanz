package claude

import (
	"context"
	"errors"
	"fmt"
	"math"
	"regexp"
	"slices"
	"strings"
	"sync/atomic"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

// CallParams is ClaudeCallParams. System, tools and messages hold the API's
// objects (*js.Object), so that unknown block types and fields survive.
type CallParams struct {
	System, Tools, Messages []any
	// Container is left out when "".
	Container string
}

// The SDK timeout only covers the wait for the response headers; a stream that
// stalls afterwards is cut by these, like any other unknown outcome.
const (
	StreamIdleTimeout  = 90 * time.Second
	StreamTotalTimeout = 10 * time.Minute

	maxOutputTokensPerHour = 128_000
)

// streamTotal is streamTotalMs: how long a stream may take in all.
func streamTotal(maxTokens float64) time.Duration {
	return max(StreamTotalTimeout, time.Duration(maxTokens/maxOutputTokensPerHour*float64(time.Hour)))
}

// StreamOptions make a call a stream. A zero timeout is the default.
type StreamOptions struct {
	Handlers
	Idle, Total time.Duration
}

// CallOptions is ClaudeCallOptions.
type CallOptions struct {
	UserID, Feature, Model       string
	AITaskID, ChatConversationID string
	Params                       CallParams
	ImageCount                   int
	// MaxTokens is TaskMaxTokens when 0.
	MaxTokens int
	// Signal aborts the call when it is done; nil never does.
	Signal context.Context
	Stream *StreamOptions
	// ExpectedRejection picks the refusals that are no news for Sentry.
	ExpectedRejection func(*APIError) bool
}

// Response is the message of a call, as the API sent it (content blocks, usage,
// stop_reason and everything else).
type Response struct {
	Message *js.Object
	// RequestID is nil when the API named none.
	RequestID *string
}

// Model is the model that answered.
func (r *Response) Model() string { return str(r.Message.Get("model")) }

// StopReason is "" for null.
func (r *Response) StopReason() string { return str(r.Message.Get("stop_reason")) }

// Content is the list of content blocks.
func (r *Response) Content() []any {
	content, _ := r.Message.Get("content").([]any)
	return content
}

// ContainerID is response.container?.id, "" without one.
func (r *Response) ContainerID() string { return str(get(r.Message.Get("container"), "id")) }

// Usage is response.usage.
func (r *Response) Usage() *js.Object {
	usage, _ := r.Message.Get("usage").(*js.Object)
	return usage
}

// ResponseCostUSD is responseCostUsd: OpenRouter's own figure when it sent one,
// else the tokens at the model's prices.
func ResponseCostUSD(r *Response) float64 {
	if ProviderOf(r.Model()) == OpenRouter {
		if cost, ok := reportedCostUSD(r.Usage()); ok {
			return cost
		}
	}
	return PriceUsage(r.Model(), usageOf(r.Usage()))
}

func (p CallParams) object() *js.Object {
	o := js.NewObject("system", p.System, "tools", p.Tools, "messages", p.Messages)
	if p.Container != "" {
		o.Set("container", p.Container)
	}
	return o
}

// withoutImageData is the replacer of estimateInputTokens.
func withoutImageData(v any) any {
	switch x := v.(type) {
	case *js.Object:
		out := js.NewObject()
		image := x.Get("type") == "base64"
		x.Each(func(key string, value any) {
			if key == "data" && image {
				value = ""
			}
			out.Set(key, withoutImageData(value))
		})
		return out
	case []any:
		out := make([]any, len(x))
		for i, item := range x {
			out[i] = withoutImageData(item)
		}
		return out
	}
	return v
}

// EstimateInputTokens is estimateInputTokens.
func EstimateInputTokens(params CallParams, imageCount int) float64 {
	text := js.Stringify(withoutImageData(params.object()))
	return math.Ceil(float64(len(text))/2) + config.ToolUseOverheadTokens + float64(config.ImageTokenBound*imageCount)
}

// ServerToolAllowanceOf is serverToolAllowanceOf.
func ServerToolAllowanceOf(tools []any) ServerToolAllowance {
	var out ServerToolAllowance
	for _, tool := range tools {
		o, ok := tool.(*js.Object)
		if !ok {
			continue
		}
		kind := str(o.Get("type"))
		if kind == "" || !o.Has("max_uses") {
			continue
		}
		uses := numOrZero(o.Get("max_uses"))
		if strings.HasPrefix(kind, "web_search") {
			out.WebSearches += uses
		}
		if strings.HasPrefix(kind, "web_fetch") {
			limit := float64(WebFetchMaxContentTokens)
			if v := o.Get("max_content_tokens"); !js.IsNullish(v) {
				limit = num(v)
			}
			out.WebFetches += uses
			out.WebFetchTokens += float64(uses * WebFetchResultTokenBound(limit))
		}
	}
	return out
}

var spendLimitCodes = []any{"enforced_spend_limit_reached", "contract_spend_limit_reached"}

var outOfCreditMessage = regexp.MustCompile(`(?i)^(you have reached your specified (workspace )?API usage limits|your credit balance is too low)`)

var (
	promptTooLong = regexp.MustCompile(`(?i)prompt is too long`)
	aboutWebFetch = regexp.MustCompile(`(?i)web_?fetch`)
)

// apiErrorBody reads { type, message, details.error_code } off an error body.
func apiErrorBody(e *sdkError) (kind any, message string, code any) {
	var body any
	if e != nil {
		body = e.body
	}
	failure := get(body, "error")
	return get(failure, "type"), str(get(failure, "message")), get(get(failure, "details"), "error_code")
}

// The account cannot pay for calls: a billing error, the monthly cap of its tier
// (a 429 told apart by its code), or a limit set in the Console or used-up
// prepaid credit, both 400s that only their message names.
func isOutOfCredit(e *sdkError) bool {
	kind, message, code := apiErrorBody(e)
	return e.status == 402 || kind == "billing_error" || slices.Contains(spendLimitCodes, code) ||
		(e.status == 400 && outOfCreditMessage.MatchString(message))
}

func errorTopic(e *sdkError) string {
	_, message, _ := apiErrorBody(e)
	switch {
	case promptTooLong.MatchString(message):
		return TopicPromptTooLong
	case aboutWebFetch.MatchString(message):
		return TopicWebFetch
	}
	return ""
}

// ownError is the check for errors that are the call's own already.
func ownError(err error) error {
	var mapped *APIError
	if errors.Is(err, ErrAborted) {
		return ErrAborted
	}
	if errors.As(err, &mapped) {
		return mapped
	}
	return nil
}

// MapSDKError is mapSdkError: nil for an error that is none of the call's, which
// keeps its own.
func MapSDKError(err error) error {
	if mine := ownError(err); mine != nil {
		return mine
	}
	var e *sdkError
	if !errors.As(err, &e) {
		return nil
	}
	make := func(kind string, retryable bool) error {
		out := &APIError{Kind: kind, Status: e.status, RequestID: e.requestID(), Retryable: retryable,
			Topic: errorTopic(e), Detail: apiErrorDetail(e.body)}
		if retryable && e.header != nil {
			out.RetryAfterMs = RetryAfterMs(e.header, clock.Now())
		}
		return out
	}
	switch {
	case e.class == errAbort:
		return ErrAborted
	case e.class == errTimeout:
		return make(KindTimeout, true)
	case e.class == errConnection:
		return make(KindConnection, true)
	case e.class == errSDK:
		return &APIError{Kind: KindOther}
	case isOutOfCredit(e):
		return make(KindCreditsExhausted, false)
	case e.status == 429:
		return make(KindRateLimited, true)
	case e.status >= 500:
		return make(KindServer, true)
	case e.status == 401 || e.status == 403:
		return make(KindAuth, false)
	case e.status == 400 || e.status == 404 || e.status == 422:
		return make(KindInvalidRequest, false)
	}
	return make(KindOther, false)
}

func mapperFor(provider string) func(error) error {
	if provider == OpenRouter {
		return MapOpenRouterError
	}
	return MapSDKError
}

// settlementFor is settlementFor.
func settlementFor(response *Response, err error, sent bool, reservedUSD float64, provider string) Settlement {
	if response != nil {
		usage := response.Usage()
		return Settlement{
			Status:                   "succeeded",
			Model:                    response.Model(),
			CostUSD:                  ResponseCostUSD(response),
			InputTokens:              usage.Get("input_tokens"),
			OutputTokens:             usage.Get("output_tokens"),
			CacheReadInputTokens:     usage.Get("cache_read_input_tokens"),
			CacheCreationInputTokens: usage.Get("cache_creation_input_tokens"),
			RequestID:                response.RequestID,
		}
	}
	if !sent {
		return Settlement{Status: "failed", ErrorCode: "not_sent"}
	}
	var e *sdkError
	if errors.As(err, &e) && e.class == errStatus && e.status != 0 {
		code, id := KindOther, ""
		var mapped *APIError
		if errors.As(mapperFor(provider)(err), &mapped) {
			code, id = mapped.Kind, mapped.RequestID
		}
		if id == "" {
			id = e.requestID()
		}
		out := Settlement{Status: "failed", ErrorCode: code}
		if id != "" {
			out.RequestID = &id
		}
		return out
	}
	return Settlement{Status: "failed", CostUSD: reservedUSD, ErrorCode: "billing_unknown"}
}

// exchange is one request to the model and its answer, before OpenRouter's is
// brought into shape. requestID is nil for none.
type exchange struct {
	message   any
	requestID *string
}

func optionalString(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func send(signal context.Context, client sdkClient, openRouter bool, request *js.Object, stream *StreamOptions) (exchange, error) {
	if stream == nil {
		message, headers, err := client.create(signal, request)
		if err != nil {
			return exchange{}, err
		}
		if openRouter {
			return exchange{message, optionalString(generationID(headers))}, nil
		}
		id, ok := header(headers, "request-id")
		if !ok {
			return exchange{message: message}, nil
		}
		return exchange{message, &id}, nil
	}

	idle, total := stream.Idle, stream.Total
	if idle == 0 {
		idle = StreamIdleTimeout
	}
	if total == 0 {
		total = streamTotal(num(request.Get("max_tokens")))
	}
	deadline, cancel := context.WithCancel(signal)
	defer cancel()
	var timedOut atomic.Bool
	expire := func() {
		timedOut.Store(true)
		cancel()
	}
	idleTimer, totalTimer := time.AfterFunc(idle, expire), time.AfterFunc(total, expire)
	defer func() {
		idleTimer.Stop()
		totalTimer.Stop()
	}()
	alive := func() { idleTimer.Reset(idle) }
	handlers := Handlers{
		OnText: func(delta string) {
			alive()
			if stream.OnText != nil {
				stream.OnText(delta)
			}
		},
		OnBlock: func(block any) {
			alive()
			if stream.OnBlock != nil {
				stream.OnBlock(block)
			}
		},
		OnActivity: func() {
			alive()
			if stream.OnActivity != nil {
				stream.OnActivity()
			}
		},
	}
	message, billed, headers, err := client.stream(deadline, request, handlers)
	if err != nil {
		if timedOut.Load() && signal.Err() == nil {
			return exchange{}, &APIError{Kind: KindTimeout, Retryable: true}
		}
		return exchange{}, err
	}
	if openRouter {
		return exchange{withStreamedCost(message, billed), optionalString(generationID(headers))}, nil
	}
	id, ok := header(headers, "request-id")
	if !ok {
		return exchange{message: message}, nil
	}
	return exchange{message, &id}, nil
}

// The catalog entry an OpenRouter call needs: a model that is gone or disabled
// is not configured.
func openRouterEntry(ctx context.Context, model string) (*CatalogEntry, error) {
	entry, ok, err := FindCatalogModel(ctx, model)
	if err != nil {
		return nil, err
	}
	if !ok || !entry.Enabled {
		return nil, &GateError{Code: NotConfigured}
	}
	return &entry, nil
}

func blocked(ctx context.Context, data map[string]any) {
	report.Breadcrumb(ctx, "claude", "Claude call blocked", false, data)
}

var errNoMessage = fmt.Errorf("%w reading an answer that is no message", errTypeError)

// answer reads the response out of an exchange. An Anthropic answer that is no
// message fails as reading its usage would.
func answer(e exchange, entry *CatalogEntry, model string) (*Response, error) {
	if entry == nil {
		switch v := e.message; v {
		// Settling skips an answer that is falsy, so the call counts as unknown.
		case nil, js.Undef, "", false, 0.0:
			return nil, errTypeError
		}
		message, _ := e.message.(*js.Object)
		if _, ok := get(e.message, "usage").(*js.Object); !ok || !isString(message.Get("model")) {
			return nil, errNoMessage
		}
		return &Response{message, e.requestID}, nil
	}
	requestID := ""
	if e.requestID != nil {
		requestID = *e.requestID
	}
	message, err := fromOpenRouterMessage(e.message, requestID, model)
	if err != nil {
		return nil, err
	}
	return &Response{message, e.requestID}, nil
}

// Call is callClaude: it reserves the most the call can cost, sends it, and
// settles the reservation with what it cost. A GateError or ErrProcessorChanged
// means nothing was sent; a failure of the call is an *APIError or ErrAborted.
func Call(ctx context.Context, o CallOptions) (*Response, error) {
	signal := o.Signal
	if signal == nil {
		signal = context.Background()
	}
	provider := ProviderOf(o.Model)
	configured := Configured()
	if provider == OpenRouter {
		configured = OpenRouterConfigured()
	}
	if !configured {
		return nil, &GateError{Code: NotConfigured}
	}
	var entry *CatalogEntry
	if provider == OpenRouter {
		var err error
		if entry, err = openRouterEntry(ctx, o.Model); err != nil {
			return nil, err
		}
	}
	if entry != nil && o.ImageCount > 0 && !entry.SupportsImages {
		blocked(ctx, map[string]any{"reason": "images_unsupported", "model": o.Model, "provider": provider})
		return nil, &APIError{Kind: KindInvalidRequest, Topic: TopicImagesUnsupported}
	}
	cfg := app.Config()
	maxTokens := o.MaxTokens
	if maxTokens == 0 {
		maxTokens = config.TaskMaxTokens
	}
	request := js.NewObject("model", o.Model, "max_tokens", float64(maxTokens),
		"output_config", js.NewObject("effort", cfg.Claude.Effort),
		"system", o.Params.System, "tools", o.Params.Tools, "messages", o.Params.Messages)
	if o.Params.Container != "" {
		request.Set("container", o.Params.Container)
	}
	reserved := MaxCallCostUSD(o.Model, EstimateInputTokens(o.Params, o.ImageCount), float64(maxTokens),
		ServerToolAllowanceOf(o.Params.Tools))

	usageID, err := ReserveCall(ctx, ReserveInput{
		UserID: o.UserID, Feature: o.Feature, Model: o.Model,
		AITaskID: o.AITaskID, ChatConversationID: o.ChatConversationID,
		ReservedUSD: reserved, RequireClaudeProcessor: o.Feature == config.AITaskFeature,
	})
	if err != nil {
		var gate *GateError
		if errors.As(err, &gate) {
			blocked(ctx, map[string]any{"reason": gate.Code})
		} else if errors.Is(err, ErrProcessorChanged) {
			blocked(ctx, map[string]any{"reason": "processor_changed"})
		}
		return nil, err
	}

	var (
		sent     bool
		response *Response
		failure  error
	)
	// The reservation is settled however the call ends, also when the server
	// gives up on the request.
	defer func() {
		settling := context.WithoutCancel(ctx)
		if response == nil && errors.Is(failure, errNoMessage) {
			// The original fails on such an answer while settling too, and leaves
			// the reservation open.
			report.Error(settling, failure, report.Job("claude-settle"))
			return
		}
		if err := SettleCall(settling, usageID, settlementFor(response, failure, sent, reserved, provider)); err != nil {
			report.Error(settling, err, report.Job("claude-settle"))
		}
	}()

	response, failure = func() (*Response, error) {
		if signal.Err() != nil {
			return nil, ErrAborted
		}
		client := newSDKClient(cfg.Claude.BaseURL, cfg.Claude.APIKey, cfg.Claude.CustomHeaders)
		sending := request
		if entry != nil {
			client = newSDKClient(OpenRouterBaseURL, cfg.OpenRouterAPIKey, cfg.Claude.CustomHeaders)
			sending = ToOpenRouterRequest(request, *entry)
		}
		sent = true
		e, err := send(signal, client, entry != nil, sending, o.Stream)
		if err != nil {
			return nil, err
		}
		return answer(e, entry, o.Model)
	}()

	if failure == nil {
		reportRefusal(ctx, response, o.Feature)
		return response, nil
	}
	mapped := mapperFor(provider)(failure)
	if mapped == nil {
		return nil, failure
	}
	var apiErr *APIError
	if errors.As(mapped, &apiErr) && !apiErr.Retryable {
		reportFailure(ctx, apiErr, o, provider)
	}
	return nil, mapped
}

func reportFailure(ctx context.Context, e *APIError, o CallOptions, provider string) {
	switch {
	case o.ExpectedRejection != nil && o.ExpectedRejection(e):
		data := map[string]any{"kind": e.Kind, "status": e.Status, "model": o.Model, "provider": provider}
		if e.Detail != nil {
			data["apiErrorType"], data["apiErrorMessage"] = e.Detail.Type, e.Detail.Message
		}
		report.Breadcrumb(ctx, "claude", "Claude call rejected as expected", false, data)
	case e.Topic == TopicRefusal:
		report.Message(ctx, "Claude refused a request", report.Warning, report.Tag("model", o.Model),
			report.Tag("feature", o.Feature), report.Tag("category", "provider_block"), report.Tag("provider", provider))
	default:
		options := []report.Option{report.Tag("model", o.Model)}
		if provider != Anthropic {
			options = append(options, report.Tag("provider", provider))
		}
		if e.Detail != nil {
			options = append(options, report.Extra("apiErrorType", e.Detail.Type), report.Extra("apiErrorMessage", e.Detail.Message))
		}
		report.Error(ctx, &APIError{Kind: e.Kind, Status: e.Status, RequestID: e.RequestID}, options...)
	}
}
