package chat

import (
	"context"
	"regexp"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/chat/actions"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// turnSettings is the context a message was sent with, as it is stored.
type turnSettings struct {
	Date     *string `json:"date"`
	Timezone *string `json:"timezone"`
	Locale   any     `json:"locale"`
	// Only on a message that waited on the device before it was sent.
	WrittenAt js.Opt[string] `json:"writtenAt"`
}

const (
	lateAfter  = time.Minute
	lateAtMost = 90 * 24 * time.Hour
)

// writtenLate is when the user wrote a message that waited on their device; nil
// for one sent right away.
func (s turnSettings) writtenLate(receivedAt time.Time) *time.Time {
	if !s.WrittenAt.Set {
		return nil
	}
	written, ok := js.ParseDate(s.WrittenAt.V)
	if !ok {
		return nil
	}
	age := receivedAt.Truncate(time.Millisecond).Sub(written)
	if age < lateAfter || age > lateAtMost {
		return nil
	}
	return &written
}

type turn struct {
	id, userID, text string
	imageURLs        []string
	imageBytes       int
	context          turnSettings
	// The user's time zone preference and the moment the server took the message.
	timeZone   string
	receivedAt time.Time
	approvals  actions.Approvals
}

type storedTurn struct {
	message MessageView
	run     db.ChatRunsRow
	seq     int
}

var whitespaceRun = regexp.MustCompile(`[\x09\x0a\x0b\x0c\x0d \x{a0}\x{1680}\x{2000}-\x{200a}\x{2028}\x{2029}\x{202f}\x{205f}\x{3000}\x{feff}]+`)

func autoTitle(text string) string {
	flat := js.Trim(whitespaceRun.ReplaceAllString(text, " "))
	if js.Len(flat) <= config.AutoTitleChars {
		return flat
	}
	return js.TrimEnd(js.Slice(flat, 0, config.AutoTitleChars-1)) + "…"
}

type reservedRoom struct {
	messages, images, imageBytes float64
}

// hasRoom says whether the conversation can take one more message with these
// photos, beside what is reserved.
func hasRoom(ctx context.Context, q db.Q, conversationID string, images, imageBytes int, reserved reservedRoom) (bool, error) {
	sent, err := db.One[struct {
		Messages float64 `db:"messages"`
		Images   float64 `db:"images"`
	}](ctx, q, db.F(
		"select count(*) as messages, coalesce(sum(coalesce(array_length(image_urls, 1), 0)), 0) as images from chat_messages where conversation_id = ? and role = ?",
		conversationID, "user"))
	if err != nil {
		return false, err
	}
	size, err := transcriptSize(ctx, q, conversationID)
	if err != nil {
		return false, err
	}
	return sent.Messages+reserved.messages < config.MaxUserMessagesPerConversation &&
		size.Bytes < config.MaxConversationBytes &&
		sent.Images+reserved.images+float64(images) <= config.MaxImagesPerConversation &&
		size.ImageBytes+reserved.imageBytes+float64(imageBytes) <= config.MaxConversationImageBytes, nil
}

// storeTurn stores a message as the conversation's next user turn, with a
// queued run to answer it. The caller holds the lock on the conversation and
// has checked that no run is active.
func storeTurn(ctx context.Context, tx *db.Tx, conversation *db.ChatConversationsRow, t turn) (*storedTurn, error) {
	parts := []any{}
	uploads := []string{}
	for _, url := range t.imageURLs {
		parts = append(parts, js.NewObject("type", "image", "url", url))
		uploads = append(uploads, js.Slice(url, len("/uploads/")))
	}
	parts = append(parts, js.NewObject("type", "text", "text", t.text))
	locale, _ := t.context.Locale.(string)
	now, arrivedAt := t.receivedAt, (*time.Time)(nil)
	if written := t.context.writtenLate(t.receivedAt); written != nil {
		arrived := clock.Now()
		now, arrivedAt = *written, &arrived
	}
	content := buildUserContent(ctx, t.text, uploads, turnContext{
		now: now, arrivedAt: arrivedAt, timeZone: t.timeZone, viewedDate: t.context.Date,
		deviceTimeZone: t.context.Timezone, locale: locale, approvals: t.approvals,
	})
	if _, err := db.Exec(ctx, tx, db.InsertInto(db.ChatMessageLog, js.NewObject("userId", t.userID))); err != nil {
		return nil, err
	}
	var imageURLs any
	if len(t.imageURLs) > 0 {
		imageURLs = t.imageURLs
	}
	message, err := db.One[db.ChatMessagesRow](ctx, tx, db.InsertInto(db.ChatMessages, js.NewObject(
		"id", t.id, "conversationId", conversation.ID, "userId", t.userID, "role", "user", "status", "completed",
		"parts", parts, "imageUrls", imageURLs, "context", t.context,
	)).Append(db.ChatMessages.Returning()))
	if err != nil {
		return nil, err
	}
	if err := appendRaw(ctx, tx, conversation.ID, nil, []rawMessage{{role: "user", content: content, imageBytes: t.imageBytes}}); err != nil {
		return nil, err
	}
	run, err := db.One[db.ChatRunsRow](ctx, tx, db.InsertInto(db.ChatRuns, js.NewObject(
		"conversationId", conversation.ID, "userId", t.userID, "userMessageId", message.ID, "status", "queued",
	)).Append(db.ChatRuns.Returning()))
	if err != nil {
		return nil, err
	}
	if _, err := db.Exec(ctx, tx, db.F("update chat_messages set ? where id = ?",
		db.UpdateSet(db.ChatMessages, js.NewObject("runId", run.ID)), message.ID)); err != nil {
		return nil, err
	}
	set := js.NewObject("lastMessageAt", db.Raw("now()"), "updatedAt", db.Raw("now()"))
	if conversation.Title == nil {
		set.Set("title", autoTitle(t.text))
	}
	if _, err := db.Exec(ctx, tx, db.F("update chat_conversations set ? where id = ?",
		db.UpdateSet(db.ChatConversations, set), conversation.ID)); err != nil {
		return nil, err
	}
	view := serializeMessage(message)
	view.RunID = &run.ID
	seq, err := appendEvents(ctx, tx, conversation.ID, []event{
		js.NewObject("type", "message_created", "message", view, "run", serializeRun(run)),
	})
	if err != nil {
		return nil, err
	}
	if _, err := db.Exec(ctx, tx, db.F("update chat_messages set ? where id = ?",
		db.UpdateSet(db.ChatMessages, js.NewObject("createdSeq", float64(seq))), message.ID)); err != nil {
		return nil, err
	}
	if _, err := db.Exec(ctx, tx, db.F("delete from chat_queued_messages where id = ? and conversation_id = ?",
		t.id, conversation.ID)); err != nil {
		return nil, err
	}
	return &storedTurn{message: view, run: *run, seq: seq}, nil
}
