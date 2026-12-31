package claude

import (
	"errors"
	"regexp"
	"strconv"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// The codes of a GateError.
const (
	NotConfigured         = "not_configured"
	Disabled              = "disabled"
	NoAccess              = "no_access"
	UserBudgetExhausted   = "user_budget_exhausted"
	GlobalBudgetExhausted = "global_budget_exhausted"
)

// GateError is ClaudeGateError: Claude may not be called.
type GateError struct {
	Code string
	// RequiredUSD is set when a budget did not cover the reservation.
	RequiredUSD *float64
}

func (e *GateError) Error() string { return "Claude is not available: " + e.Code }

var (
	// ErrProcessorChanged is ClaudeProcessorChangedError.
	ErrProcessorChanged = errors.New("The user no longer routes AI tasks to Claude")
	// ErrAborted is ClaudeAbortedError.
	ErrAborted = errors.New("Claude call aborted")
	// ErrLeaseLost is LeaseLostError.
	ErrLeaseLost = errors.New("Task run lease lost")
)

// The kinds of an APIError. credits_exhausted: the provider account has no
// credit left or reached a spend limit. no_provider: no provider serves the
// model within the routing rules.
const (
	KindTimeout          = "timeout"
	KindConnection       = "connection"
	KindRateLimited      = "rate_limited"
	KindServer           = "server"
	KindInvalidRequest   = "invalid_request"
	KindAuth             = "auth"
	KindCreditsExhausted = "credits_exhausted"
	KindNoProvider       = "no_provider"
	KindOther            = "other"
)

// The topics of an APIError. images_unsupported never reaches the API.
const (
	TopicPromptTooLong     = "prompt_too_long"
	TopicWebFetch          = "web_fetch"
	TopicImagesUnsupported = "images_unsupported"
	TopicRefusal           = "refusal"
)

// ErrorDetail is the API's error type and scrubbed message, for Sentry only.
type ErrorDetail struct{ Type, Message string }

// APIError is ClaudeApiError.
type APIError struct {
	Kind string
	// Status is 0 without an answer.
	Status    int
	RequestID string
	Retryable bool
	Topic     string
	// RetryAfterMs is how long the API asked to wait, nil if it did not say.
	RetryAfterMs *float64
	Detail       *ErrorDetail
}

func (e *APIError) Error() string {
	s := "Claude API error: " + e.Kind
	if e.Status != 0 {
		s += " (" + strconv.Itoa(e.Status) + ")"
	}
	if e.RequestID != "" {
		s += " request_id=" + e.RequestID
	}
	return s
}

// Extra is apiErrorExtra: what Sentry gets besides the message.
func (e *APIError) Extra() *js.Object {
	if e.Detail == nil {
		return js.NewObject()
	}
	return js.NewObject("apiErrorType", e.Detail.Type, "apiErrorMessage", e.Detail.Message)
}

const detailMaxChars = 300

var (
	scrubKey    = regexp.MustCompile(`\bsk-[\w-]+`)
	scrubURL    = regexp.MustCompile("\\b[A-Za-z][\\w+.-]*://[^\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff`\"']*")
	scrubQuoted = regexp.MustCompile("`([^`]*)`")
	shortName   = regexp.MustCompile(`^[\w.-]{1,64}$`)
	scrubString = regexp.MustCompile(`"[^"]*"|'[^']*'`)
	scrubToken  = regexp.MustCompile(`[A-Za-z0-9+/=]{48,}`)
)

// ScrubAPIErrorMessage is scrubApiErrorMessage: the API's message names
// positions, ids and tool names, but a value it quotes can echo the request.
func ScrubAPIErrorMessage(message string) string {
	s := scrubKey.ReplaceAllLiteralString(message, "sk-…")
	s = scrubURL.ReplaceAllLiteralString(s, "…")
	s = scrubQuoted.ReplaceAllStringFunc(s, func(quoted string) string {
		if shortName.MatchString(quoted[1 : len(quoted)-1]) {
			return quoted
		}
		return "`…`"
	})
	s = scrubString.ReplaceAllLiteralString(s, `"…"`)
	s = scrubToken.ReplaceAllLiteralString(s, "…")
	if js.Len(s) > detailMaxChars {
		return js.Slice(s, 0, detailMaxChars-1) + "…"
	}
	return s
}

// apiErrorDetail reads the error of an API error body { error: { type, message } }.
func apiErrorDetail(body any) *ErrorDetail {
	error, ok := get(body, "error").(*js.Object)
	if !ok {
		return nil
	}
	kind, hasKind := error.Get("error_type").(string)
	if !hasKind {
		kind, hasKind = error.Get("type").(string)
	}
	text := ""
	if message, ok := error.Get("message").(string); ok {
		text = ScrubAPIErrorMessage(message)
	}
	// An empty string is falsy, so it counts only next to a message.
	if kind == "" && text == "" {
		return nil
	}
	if !hasKind {
		kind = "unknown"
	}
	return &ErrorDetail{Type: kind, Message: text}
}
