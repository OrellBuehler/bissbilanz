package chat

import (
	"context"
	"regexp"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/dates"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
)

var activeStatuses = db.ChatActiveRunStatusValues

var uuidPattern = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

func columns(t *db.Table) db.Frag { return t.Columns("") }

func conversationByID(ctx context.Context, q db.Q, userID, id string) (*db.ChatConversationsRow, error) {
	return db.One[db.ChatConversationsRow](ctx, q, db.F("select ? from chat_conversations where id = ? and user_id = ?",
		columns(db.ChatConversations), id, userID))
}

// ConversationListItem is a conversation with the run working on it.
type ConversationListItem struct {
	ConversationView
	ActiveRun *RunView `json:"activeRun"`
}

type ConversationList struct {
	Conversations []ConversationListItem `json:"conversations"`
	Total         float64                `json:"total"`
}

// ListConversations is listConversations.
func ListConversations(ctx context.Context, userID string, limit, offset float64) (*ConversationList, error) {
	rows, err := db.All[db.ChatConversationsRow](ctx, app.DB(), db.F(
		"select ? from chat_conversations where user_id = ? order by last_message_at desc, id desc limit ? offset ?",
		columns(db.ChatConversations), userID, limit, offset))
	if err != nil {
		return nil, err
	}
	total, err := db.One[float64](ctx, app.DB(), db.F("select count(*) from chat_conversations where user_id = ?", userID))
	if err != nil {
		return nil, err
	}
	ids := make([]string, len(rows))
	for i := range rows {
		ids[i] = rows[i].ID
	}
	runs, err := activeRunsOf(ctx, app.DB(), ids)
	if err != nil {
		return nil, err
	}
	out := &ConversationList{Conversations: []ConversationListItem{}}
	if total != nil {
		out.Total = *total
	}
	for i := range rows {
		item := ConversationListItem{ConversationView: serializeConversation(&rows[i])}
		if run, ok := runs[rows[i].ID]; ok {
			item.ActiveRun = &run
		}
		out.Conversations = append(out.Conversations, item)
	}
	return out, nil
}

func activeRunsOf(ctx context.Context, q db.Q, ids []string) (map[string]RunView, error) {
	out := map[string]RunView{}
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := db.All[db.ChatRunsRow](ctx, q, db.F("select ? from chat_runs where ? and ?", columns(db.ChatRuns),
		db.In(db.Raw("conversation_id"), ids), db.In(db.Raw("status"), activeStatuses)))
	if err != nil {
		return nil, err
	}
	for i := range rows {
		out[rows[i].ConversationID] = serializeRun(&rows[i])
	}
	return out, nil
}

func activeRun(ctx context.Context, q db.Q, conversationID string) (*db.ChatRunsRow, error) {
	return db.One[db.ChatRunsRow](ctx, q, db.F("select ? from chat_runs where conversation_id = ? and ?",
		columns(db.ChatRuns), conversationID, db.In(db.Raw("status"), activeStatuses)))
}

func listMessages(ctx context.Context, q db.Q, conversationID string) ([]db.ChatMessagesRow, error) {
	return db.All[db.ChatMessagesRow](ctx, q, db.F("select ? from chat_messages where conversation_id = ? order by created_at asc, id asc",
		columns(db.ChatMessages), conversationID))
}

func listPendingActions(ctx context.Context, q db.Q, conversationID string) ([]db.ChatToolCallsRow, error) {
	return db.All[db.ChatToolCallsRow](ctx, q, db.F(
		"select ? from chat_tool_calls where conversation_id = ? and action_status = ? order by created_at asc",
		columns(db.ChatToolCalls), conversationID, "pending"))
}

// CreateConversation is createConversation: a nil id lets the database choose.
// A nil conversation without an error means the id is someone else's.
func CreateConversation(ctx context.Context, userID string, id, title *string) (*ConversationView, bool, error) {
	values := js.NewObject("userId", userID, "title", title)
	if id != nil {
		values.Set("id", *id)
	}
	inserted, err := db.One[db.ChatConversationsRow](ctx, app.DB(), db.InsertInto(db.ChatConversations, values).
		Append(db.Raw(`on conflict ("id") do nothing`), db.ChatConversations.Returning()))
	if err != nil {
		return nil, false, err
	}
	if inserted != nil {
		view := serializeConversation(inserted)
		return &view, true, nil
	}
	if id == nil {
		return nil, false, nil
	}
	existing, err := conversationByID(ctx, app.DB(), userID, *id)
	if err != nil || existing == nil {
		return nil, false, err
	}
	view := serializeConversation(existing)
	return &view, false, nil
}

// RenameConversation is renameConversation, nil for a conversation of nobody.
func RenameConversation(ctx context.Context, userID, id string, title *string) (*ConversationView, error) {
	row, err := db.One[db.ChatConversationsRow](ctx, app.DB(), db.F(
		"update chat_conversations set ? where id = ? and user_id = ? ?",
		db.UpdateSet(db.ChatConversations, js.NewObject("title", title, "updatedAt", db.Raw("now()"))),
		id, userID, db.ChatConversations.Returning()))
	if err != nil || row == nil {
		return nil, err
	}
	view := serializeConversation(row)
	return &view, nil
}

func deleteConversationRow(ctx context.Context, userID, id string) error {
	_, err := db.Exec(ctx, app.DB(), db.F("delete from chat_conversations where id = ? and user_id = ?", id, userID))
	return err
}

func runForUser(ctx context.Context, userID, runID string) (*db.ChatRunsRow, error) {
	return db.One[db.ChatRunsRow](ctx, app.DB(), db.F("select ? from chat_runs where id = ? and user_id = ?",
		columns(db.ChatRuns), runID, userID))
}

func userToday(ctx context.Context, userID string) (string, error) {
	zone, err := preferences.UserTimeZone(ctx, userID)
	if err != nil {
		return "", err
	}
	return dates.Today(zone)
}

// entryDate is entryDate; id is a value of the model, possibly undefined.
func entryDate(ctx context.Context, userID string, id any) (*string, error) {
	text, ok := id.(string)
	if !ok || !uuidPattern.MatchString(text) {
		return nil, nil
	}
	return db.One[string](ctx, app.DB(), db.F("select date from food_entries where id = ? and user_id = ?", text, userID))
}

func isActiveStatus(status string) bool { return slices.Contains(activeStatuses, status) }
