// Package api is what the REST handlers share: errors and their answers,
// guards, request parsing and rate limits.
package api

import (
	"context"
	"errors"
	"log"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

// Error is ApiError. With RetryAfter it is a RateLimitError.
type Error struct {
	Status     int
	Message    string
	Details    any
	RetryAfter int
}

func (e *Error) Error() string { return e.Message }

// Fail is new ApiError(status, message).
func Fail(status int, message string) error { return &Error{Status: status, Message: message} }

// RateLimited is new RateLimitError(seconds, message); "" is its usual message.
func RateLimited(seconds int, message string) error {
	if message == "" {
		message = "Rate limit exceeded"
	}
	return &Error{Status: 429, Message: message, RetryAfter: seconds}
}

// RetryAfter is retryAfterSeconds(error).
func RetryAfter(err error) int {
	var e *Error
	if errors.As(err, &e) && e.RetryAfter > 0 {
		return e.RetryAfter
	}
	return 60
}

// RateLimitedResponse is rateLimitedResponse(error, body).
func RateLimitedResponse(ctx context.Context, err error, body any) *web.Response {
	seconds := RetryAfter(err)
	report.Breadcrumb(ctx, "rate-limit", err.Error(), true, map[string]any{"retryAfterSeconds": seconds})
	return web.JSONStatus(429, body).Set("Retry-After", strconv.Itoa(seconds))
}

// ErrorBody is { error: message }.
func ErrorBody(message string) *js.Object { return js.NewObject("error", message) }

func Unauthorized() *web.Response { return web.JSONStatus(401, ErrorBody("Unauthorized")) }

// NotFound names the resource, or is a plain "Not found" for "".
func NotFound(resource string) *web.Response {
	if resource == "" {
		return web.JSONStatus(404, ErrorBody("Not found"))
	}
	return web.JSONStatus(404, ErrorBody(resource+" not found"))
}

// Invalid is validationError(zodError).
func Invalid(err *zod.Error) *web.Response {
	return web.JSONStatus(400, js.NewObject("error", "Validation failed", "details", err.Format()))
}

// Respond is handleApiError. A *zod.Error stands for a ResultValidationError; a
// place where the original throws a bare ZodError must return something else.
func Respond(ctx context.Context, err error) *web.Response {
	var invalid *zod.Error
	if errors.As(err, &invalid) {
		return Invalid(invalid)
	}
	var e *Error
	if errors.As(err, &e) {
		if e.Status >= 500 {
			report.Error(ctx, err)
		}
		if e.RetryAfter > 0 {
			return RateLimitedResponse(ctx, err, ErrorBody(e.Message))
		}
		body := ErrorBody(e.Message)
		if e.Details != nil {
			body.Set("details", e.Details)
		}
		return web.JSONStatus(e.Status, body)
	}
	if pg := db.PgError(err); pg != nil && pg.Code == "23505" {
		if strings.Contains(pg.Constraint, "barcode") {
			return web.JSONStatus(409, ErrorBody("duplicate_barcode"))
		}
		return web.JSONStatus(409, ErrorBody("duplicate_entry"))
	}
	report.Error(ctx, err)
	log.Printf("Unhandled error: %v", err)
	return web.JSONStatus(500, ErrorBody("Internal server error"))
}

// Try wraps a handler whose original answers its errors with handleApiError.
func Try(h web.Handler) web.Handler {
	return func(e *web.Event) (*web.Response, error) {
		response, err := h(e)
		if err != nil {
			var redirect *web.RedirectError
			if errors.As(err, &redirect) {
				return nil, err
			}
			return Respond(e.Ctx(), err), nil
		}
		return response, nil
	}
}

// Body is parseJsonBody(request).
func Body(e *web.Event) (any, error) {
	v, err := e.JSON()
	if err != nil {
		report.Error(e.Ctx(), err, report.Warning)
		return nil, Fail(400, "Invalid JSON body")
	}
	return v, nil
}

// Parse reads the JSON body and validates it.
func Parse[T any](e *web.Event, schema string) (T, error) {
	var zero T
	body, err := Body(e)
	if err != nil {
		return zero, err
	}
	return Check[T](schema, body)
}

// Check is schema.safeParse with the error returned.
func Check[T any](schema string, v any) (T, error) {
	parsed, invalid := zod.ParseInto[T](schema, v)
	if invalid != nil {
		return parsed, invalid
	}
	return parsed, nil
}

// UserID is requireAuth(locals).
func UserID(e *web.Event) (string, error) {
	if e.Locals.User == nil {
		return "", Fail(401, "Unauthorized")
	}
	return e.Locals.User.ID, nil
}

// HasAccountAccess is hasAccountAccess(locals).
func HasAccountAccess(e *web.Event) bool {
	if e.Locals.TokenScopes == nil {
		return true
	}
	for _, scope := range e.Locals.TokenScopes {
		if scope == "account:manage" {
			return true
		}
	}
	return false
}

// Authed is Try and requireAuth.
func Authed(h func(e *web.Event, userID string) (*web.Response, error)) web.Handler {
	return Try(func(e *web.Event) (*web.Response, error) {
		userID, err := UserID(e)
		if err != nil {
			return nil, err
		}
		return h(e, userID)
	})
}

// AccountOwner is Try and requireAccountAccess.
func AccountOwner(h func(e *web.Event, userID string) (*web.Response, error)) web.Handler {
	return Authed(func(e *web.Event, userID string) (*web.Response, error) {
		if !HasAccountAccess(e) {
			return nil, Fail(403, "This action is not available to this token")
		}
		return h(e, userID)
	})
}

// Resource is what withAuthedResource adds to the event.
type Resource struct {
	UserID, ID string
	// EditedAt is the X-Client-Edited-At header, nil without a readable one.
	EditedAt *time.Time
}

// WithResource is withAuthedResource: Try, requireAuth and a uuid in [id].
func WithResource(h func(e *web.Event, r Resource) (*web.Response, error)) web.Handler {
	return Authed(func(e *web.Event, userID string) (*web.Response, error) {
		id, err := UUID(e.Params["id"])
		if err != nil {
			return nil, err
		}
		return h(e, Resource{userID, id, EditedAt(e)})
	})
}

// EditedAt is readClientEditedAt(request).
func EditedAt(e *web.Event) *time.Time {
	raw := e.Header("X-Client-Edited-At")
	if raw == "" {
		return nil
	}
	if at, ok := js.ParseDate(raw); ok {
		return &at
	}
	return nil
}

var (
	uuidPattern = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
	datePattern = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)
)

func IsUUID(value string) bool { return uuidPattern.MatchString(value) }

// UUID is requireUuid.
func UUID(value string) (string, error) {
	if !IsUUID(value) {
		return "", Fail(400, "Invalid ID format")
	}
	return value, nil
}

// Date is requireDate; name is what the message calls it, usually "date".
func Date(value, name string) (string, error) {
	if !datePattern.MatchString(value) {
		return "", Fail(400, "Invalid "+name+" format, expected YYYY-MM-DD")
	}
	return value, nil
}
