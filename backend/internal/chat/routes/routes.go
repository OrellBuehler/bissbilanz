// Package routes is the assistant chat's REST API.
package routes

import (
	"context"
	"errors"
	"math"
	"net/http"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/chat"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	preferencesroutes "github.com/OrellBuehler/bissbilanz/backend/internal/preferences/routes"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

type handler func(e *web.Event, userID string) (*web.Response, error)

// route is chatRoute: first-party callers only (cookie session or a token with
// the account scope), uuid path ids, and chat error codes in the body.
func route(h handler) web.Handler {
	return api.AccountOwner(func(e *web.Event, userID string) (*web.Response, error) {
		if id, ok := e.Params["id"]; ok {
			if _, err := api.UUID(id); err != nil {
				return nil, err
			}
		}
		response, err := h(e, userID)
		var refused *chat.RequestError
		if errors.As(err, &refused) {
			return refused.Response(e.Ctx()), nil
		}
		return response, err
	})
}

func parsed(e *web.Event, schema string) (*js.Object, error) {
	return api.Parse[*js.Object](e, schema)
}

func query(e *web.Event, schema string, keys ...string) (*js.Object, error) {
	input := js.NewObject()
	for _, key := range keys {
		if value, ok := e.Query().Get(key); ok {
			input.Set(key, value)
		} else {
			input.Set(key, nil)
		}
	}
	return api.Check[*js.Object](schema, input)
}

func number(v any) float64 {
	n, _ := v.(float64)
	return n
}

func lastEventID(e *web.Event) float64 {
	raw, ok := e.LookupHeader("last-event-id")
	if !ok {
		return 0
	}
	value := js.ParseNumber(raw)
	if value != math.Trunc(value) || math.IsInf(value, 0) || value <= 0 {
		return 0
	}
	return value
}

func Routes(r *web.Router) {
	preferencesroutes.ClaudeCapabilities = chat.ClaudeCapabilities

	r.Handle("/api/chat/conversations", web.Methods{
		GET: route(func(e *web.Event, userID string) (*web.Response, error) {
			input, err := query(e, "chatConversationListQuerySchema", "limit", "offset")
			if err != nil {
				return nil, err
			}
			list, err := chat.ListConversations(e.Ctx(), userID, number(input.Get("limit")), number(input.Get("offset")))
			if err != nil {
				return nil, err
			}
			return web.JSON(list), nil
		}),
		POST: route(createConversation),
	})

	r.Handle("/api/chat/conversations/[id]", web.Methods{
		GET: route(func(e *web.Event, userID string) (*web.Response, error) {
			detail, err := chat.GetDetail(e.Ctx(), userID, e.Params["id"])
			if err != nil {
				return nil, err
			}
			return web.JSON(detail), nil
		}),
		PATCH: route(func(e *web.Event, userID string) (*web.Response, error) {
			input, err := parsed(e, "chatConversationUpdateSchema")
			if err != nil {
				return nil, err
			}
			var title *string
			if value, ok := input.Get("title").(string); ok {
				title = &value
			}
			conversation, err := chat.RenameConversation(e.Ctx(), userID, e.Params["id"], title)
			if err != nil {
				return nil, err
			}
			if conversation == nil {
				return nil, &chat.RequestError{Code: "conversation_not_found"}
			}
			return web.JSON(js.NewObject("conversation", conversation)), nil
		}),
		DELETE: route(func(e *web.Event, userID string) (*web.Response, error) {
			if err := chat.DeleteConversation(e.Ctx(), userID, e.Params["id"]); err != nil {
				return nil, err
			}
			return web.NoContent(), nil
		}),
	})

	r.Handle("/api/chat/conversations/[id]/events", web.Methods{GET: route(events)})

	// The message id is the idempotency key. Should a client still send an
	// Idempotency-Key, only an accepted message is stored for replay; a
	// rejection depends on the moment and is decided again.
	post := route(func(e *web.Event, userID string) (*web.Response, error) {
		input, err := parsed(e, "chatMessageCreateSchema")
		if err != nil {
			return nil, err
		}
		sent, err := chat.PostMessage(e.Ctx(), userID, e.Params["id"], input)
		if err != nil {
			return nil, err
		}
		return web.JSONStatus(202, js.NewObject("message", sent.Message, "run", sent.Run, "seq", sent.Seq)), nil
	})
	r.Handle("/api/chat/conversations/[id]/messages", web.Methods{
		POST: func(e *web.Event) (*web.Response, error) {
			response, err := post(e)
			if err == nil && response.Status != 202 {
				response.Once()
			}
			return response, err
		},
	})

	queue := route(func(e *web.Event, userID string) (*web.Response, error) {
		input, err := parsed(e, "chatMessageCreateSchema")
		if err != nil {
			return nil, err
		}
		sent, err := chat.QueueMessage(e.Ctx(), userID, e.Params["id"], input)
		if err != nil {
			return nil, err
		}
		return web.JSONStatus(202, sent), nil
	})
	// Never stored for replay: the same id sent again means "go on" for a
	// message that waits for the user.
	r.Handle("/api/chat/conversations/[id]/queue", web.Methods{
		POST: func(e *web.Event) (*web.Response, error) {
			response, err := queue(e)
			if err == nil {
				response.Once()
			}
			return response, err
		},
	})

	r.Handle("/api/chat/conversations/[id]/queue/[messageId]", web.Methods{
		DELETE: route(func(e *web.Event, userID string) (*web.Response, error) {
			messageID, err := api.UUID(e.Params["messageId"])
			if err != nil {
				return nil, err
			}
			if err := chat.RemoveQueuedMessage(e.Ctx(), userID, e.Params["id"], messageID); err != nil {
				return nil, err
			}
			return web.NoContent(), nil
		}),
	})

	r.Handle("/api/chat/runs/[id]/cancel", web.Methods{
		POST: route(func(e *web.Event, userID string) (*web.Response, error) {
			run, err := chat.CancelRun(e.Ctx(), userID, e.Params["id"])
			if err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("run", run)), nil
		}),
	})

	r.Handle("/api/chat/actions/[id]", web.Methods{
		POST: route(func(e *web.Event, userID string) (*web.Response, error) {
			input, err := parsed(e, "chatActionDecisionSchema")
			if err != nil {
				return nil, err
			}
			decision, _ := input.Get("decision").(string)
			result, err := chat.DecideAction(e.Ctx(), userID, e.Params["id"], decision)
			if err != nil {
				return nil, err
			}
			return web.JSON(result), nil
		}),
	})
}

func createConversation(e *web.Event, userID string) (*web.Response, error) {
	raw, err := e.Text()
	if err != nil {
		return nil, err
	}
	var body any = js.NewObject()
	if js.Trim(raw) != "" {
		if body, err = js.Parse([]byte(raw)); err != nil {
			return nil, api.Fail(400, "Invalid JSON body")
		}
	}
	input, err := api.Check[*js.Object]("chatConversationCreateSchema", body)
	if err != nil {
		return nil, err
	}
	var id, title *string
	if value, ok := input.Get("id").(string); ok {
		id = &value
	}
	if value, ok := input.Get("title").(string); ok {
		title = &value
	}
	conversation, created, err := chat.CreateConversation(e.Ctx(), userID, id, title)
	if err != nil {
		return nil, err
	}
	if conversation == nil {
		return nil, &chat.RequestError{Code: "conversation_exists"}
	}
	status := 200
	if created {
		status = 201
	}
	return web.JSONStatus(status, js.NewObject("conversation", conversation)), nil
}

func events(e *web.Event, userID string) (*web.Response, error) {
	if err := api.RateLimit("chat-events:"+userID, config.ChatEventsRateLimitPerMinute, api.Minute); err != nil {
		return nil, err
	}
	input, err := query(e, "chatEventsQuerySchema", "after", "limit")
	if err != nil {
		return nil, err
	}
	id := e.Params["id"]
	ctx := context.WithoutCancel(e.Ctx())
	if err := chat.PrepareEvents(ctx, userID, id); err != nil {
		return nil, err
	}
	after := max(number(input.Get("after")), lastEventID(e))

	if strings.Contains(e.Header("accept"), "text/event-stream") {
		return &web.Response{
			Status: 200,
			Header: http.Header{
				"Content-Type":      {"text/event-stream; charset=utf-8"},
				"Cache-Control":     {"no-cache, no-transform"},
				"X-Accel-Buffering": {"no"},
			},
			Stream: chat.EventStream(userID, id, after),
		}, nil
	}
	page, err := chat.EventsAfter(ctx, userID, id, after, int(number(input.Get("limit"))))
	if err != nil {
		return nil, err
	}
	return web.JSON(page), nil
}
