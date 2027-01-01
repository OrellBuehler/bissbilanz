package chat

import (
	"context"
	"slices"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/chat/actions"
	"github.com/OrellBuehler/bissbilanz/backend/internal/claude"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
)

func gateCode(gate claude.GateState) string {
	if gate.BlockedBy == claude.UserBudgetExhausted || gate.BlockedBy == claude.GlobalBudgetExhausted {
		return "budget_exhausted"
	}
	return "chat_unavailable"
}

func listQueued(ctx context.Context, q db.Q, conversationID string) ([]db.ChatQueuedMessagesRow, error) {
	return db.All[db.ChatQueuedMessagesRow](ctx, q, db.F(
		"select ? from chat_queued_messages where conversation_id = ? order by created_at asc, id asc",
		columns(db.ChatQueuedMessages), conversationID))
}

type queueSizes struct {
	Messages   float64 `db:"messages"`
	Waiting    float64 `db:"waiting"`
	Images     float64 `db:"images"`
	ImageBytes float64 `db:"image_bytes"`
}

// queueSize is what a conversation's queue holds, and how many of its messages
// wait for a run rather than for the user.
func queueSize(ctx context.Context, q db.Q, conversationID string) (queueSizes, error) {
	row, err := db.One[queueSizes](ctx, q, db.F(`select count(*) as messages,
		count(*) filter (where hold_reason is null) as waiting,
		coalesce(sum(coalesce(array_length(image_urls, 1), 0)), 0) as images,
		coalesce(sum(image_bytes), 0) as image_bytes
		from chat_queued_messages where conversation_id = ?`, conversationID))
	if err != nil || row == nil {
		return queueSizes{}, err
	}
	return *row, nil
}

// queuedByUser counts queued messages against the daily limit before they run.
func queuedByUser(ctx context.Context, userID string) (float64, error) {
	row, err := db.One[float64](ctx, app.DB(), db.F("select count(*) from chat_queued_messages where user_id = ?", userID))
	if err != nil || row == nil {
		return 0, err
	}
	return *row, nil
}

// holdQueue makes the waiting messages of a conversation wait for the user and
// returns the events that say so.
func holdQueue(ctx context.Context, tx *db.Tx, conversationID, reason string) ([]event, error) {
	held, err := db.All[db.ChatQueuedMessagesRow](ctx, tx, db.F(
		"update chat_queued_messages set hold_reason = ? where conversation_id = ? and hold_reason is null ?",
		reason, conversationID, db.ChatQueuedMessages.Returning()))
	if err != nil {
		return nil, err
	}
	slices.SortStableFunc(held, func(a, b db.ChatQueuedMessagesRow) int {
		if d := a.CreatedAt.Truncate(time.Millisecond).Compare(b.CreatedAt.Truncate(time.Millisecond)); d != 0 {
			return d
		}
		return js.Compare(a.ID, b.ID)
	})
	events := make([]event, len(held))
	for i := range held {
		events[i] = js.NewObject("type", "message_queued", "queued", serializeQueued(&held[i]))
	}
	return events, nil
}

func nextWaiting(ctx context.Context, q db.Q, conversationID string) (*db.ChatQueuedMessagesRow, error) {
	return db.One[db.ChatQueuedMessagesRow](ctx, q, db.F(
		"select ? from chat_queued_messages where conversation_id = ? and hold_reason is null order by created_at asc, id asc limit ?",
		columns(db.ChatQueuedMessages), conversationID, 1))
}

func lockConversation(ctx context.Context, tx *db.Tx, id string) (*db.ChatConversationsRow, error) {
	return db.One[db.ChatConversationsRow](ctx, tx, db.F("select ? from chat_conversations where id = ? for update",
		columns(db.ChatConversations), id))
}

// startNextQueued turns the oldest waiting message into the conversation's next
// turn when no run is active and returns its run for the executor. When the
// gates are closed or the conversation is full, the whole queue waits for the
// user instead: a budget that comes back next month must not wake old messages.
func startNextQueued(ctx context.Context, conversationID string) (runID, userID string, err error) {
	candidate, err := nextWaiting(ctx, app.DB(), conversationID)
	if err != nil || candidate == nil {
		return "", "", err
	}
	if active, err := activeRun(ctx, app.DB(), conversationID); err != nil || active != nil {
		return "", "", err
	}
	gate, err := gateState(ctx, candidate.UserID)
	if err != nil {
		return "", "", err
	}
	timeZone, err := preferences.UserTimeZone(ctx, candidate.UserID)
	if err != nil {
		return "", "", err
	}
	approvals, err := actions.LoadApprovals(ctx, candidate.UserID)
	if err != nil {
		return "", "", err
	}
	var started *storedTurn
	err = app.DB().Tx(ctx, func(tx *db.Tx) error {
		conversation, err := lockConversation(ctx, tx, conversationID)
		if err != nil || conversation == nil {
			return err
		}
		if active, err := activeRun(ctx, tx, conversationID); err != nil || active != nil {
			return err
		}
		next, err := nextWaiting(ctx, tx, conversationID)
		if err != nil || next == nil {
			return err
		}
		images := []string{}
		if next.ImageURLs != nil {
			images = *next.ImageURLs
		}
		hold := ""
		if !gate.Available {
			hold = gateCode(gate)
		} else {
			room, err := hasRoom(ctx, tx, conversationID, len(images), next.ImageBytes, reservedRoom{})
			if err != nil {
				return err
			}
			if !room {
				hold = "conversation_too_long"
			}
		}
		if hold != "" {
			events, err := holdQueue(ctx, tx, conversationID, hold)
			if err != nil {
				return err
			}
			_, err = appendEvents(ctx, tx, conversationID, events)
			return err
		}
		settings := turnSettings{}
		if stored := object(next.Context); stored != nil {
			if date, ok := stored.Get("date").(string); ok {
				settings.Date = &date
			}
			if zone, ok := stored.Get("timezone").(string); ok {
				settings.Timezone = &zone
			}
			settings.Locale = stored.Get("locale")
			if written, ok := stored.Get("writtenAt").(string); ok {
				settings.WrittenAt = js.Some(written)
			}
		}
		started, err = storeTurn(ctx, tx, conversation, turn{
			id: next.ID, userID: next.UserID, text: next.Text, imageURLs: images, imageBytes: next.ImageBytes,
			context: settings, timeZone: timeZone, receivedAt: next.CreatedAt, approvals: approvals,
		})
		return err
	})
	if err != nil {
		return "", "", err
	}
	notifyConversation(conversationID)
	if started == nil {
		return "", "", nil
	}
	return started.run.ID, candidate.UserID, nil
}

// conversationsWithWaitingMessages are those whose queue should move: a restart
// can leave one behind.
func conversationsWithWaitingMessages(ctx context.Context) ([]string, error) {
	return db.All[string](ctx, app.DB(), db.Raw("select distinct conversation_id from chat_queued_messages where hold_reason is null"))
}
