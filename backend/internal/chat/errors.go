package chat

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

var errorStatus = map[string]struct {
	status  int
	message string
}{
	"conversation_not_found":   {404, "Conversation not found"},
	"conversation_exists":      {409, "A conversation with this id already exists"},
	"message_id_conflict":      {409, "This message id is already used elsewhere"},
	"run_active":               {409, "The assistant is still answering in this conversation"},
	"conversation_too_long":    {409, "This conversation is too long; start a new one"},
	"daily_limit_reached":      {429, "At most " + js.NumberString(config.MaxChatMessagesPerDay) + " messages per day"},
	"chat_unavailable":         {403, "The assistant is not available for this account right now"},
	"budget_exhausted":         {403, "The assistant's budget is used up for this month"},
	"invalid_image":            {400, "An image is not one of your uploads"},
	"upload_quota_exceeded":    {409, "Your photo storage is full"},
	"run_not_found":            {404, "Run not found"},
	"run_not_active":           {409, "The run has already finished"},
	"action_not_found":         {404, "Action not found"},
	"action_not_pending":       {409, "The action was already decided"},
	"action_expired":           {409, "The action expired"},
	"images_unsupported":       {400, "The assistant model of this account cannot read photos; start a new chat without photos"},
	"queue_full":               {409, "At most " + js.NumberString(config.MaxQueuedMessagesPerChat) + " messages can wait in a conversation"},
	"queued_message_not_found": {404, "Queued message not found"},
	"message_started":          {409, "The assistant already started on this message"},
}

// RequestError is ChatRequestError: a refusal with a chat error code.
type RequestError struct {
	Code string
	// RetryAfter is in seconds, 0 when there is none.
	RetryAfter int
	Extra      *js.Object
}

func (e *RequestError) Error() string { return errorStatus[e.Code].message }

func refuse(code string) error { return &RequestError{Code: code} }

// Response is chatErrorResponse.
func (e *RequestError) Response(ctx context.Context) *web.Response {
	report.Breadcrumb(ctx, "chat", "Chat request rejected", false, map[string]any{"code": e.Code})
	body := js.NewObject("error", e.Error(), "code", e.Code)
	if e.Extra != nil {
		body.Assign(e.Extra)
	}
	status := errorStatus[e.Code].status
	if status == 429 {
		retry := e.RetryAfter
		if retry == 0 {
			retry = 60
		}
		return api.RateLimitedResponse(ctx, api.RateLimited(retry, ""), body)
	}
	return web.JSONStatus(status, body)
}
