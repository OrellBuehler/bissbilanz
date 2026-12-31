package chat

import (
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/chat/actions"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// The views are what the API and the events carry of a row, in the key order
// of the original.

type MessageView struct {
	ID             string  `json:"id"`
	ConversationID string  `json:"conversationId"`
	Role           string  `json:"role"`
	Status         string  `json:"status"`
	Reason         *string `json:"reason"`
	RunID          *string `json:"runId"`
	Parts          any     `json:"parts"`
	CreatedAt      string  `json:"createdAt"`
	UpdatedAt      string  `json:"updatedAt"`
}

type RunView struct {
	ID                 string           `json:"id"`
	ConversationID     string           `json:"conversationId"`
	UserMessageID      string           `json:"userMessageId"`
	AssistantMessageID *string          `json:"assistantMessageId"`
	Status             string           `json:"status"`
	Reason             *string          `json:"reason"`
	Changed            []string         `json:"changed"`
	Changes            []actions.Change `json:"changes"`
	CreatedAt          string           `json:"createdAt"`
	StartedAt          *string          `json:"startedAt"`
	FinishedAt         *string          `json:"finishedAt"`
}

type ActionView struct {
	ID             string  `json:"id"`
	ConversationID string  `json:"conversationId"`
	RunID          string  `json:"runId"`
	MessageID      *string `json:"messageId"`
	ToolUseID      string  `json:"toolUseId"`
	Name           string  `json:"name"`
	Label          string  `json:"label"`
	Status         string  `json:"status"`
	Preview        any     `json:"preview"`
	ExpiresAt      *string `json:"expiresAt"`
	DecidedAt      *string `json:"decidedAt"`
	CreatedAt      string  `json:"createdAt"`
}

type QueuedView struct {
	ID             string   `json:"id"`
	ConversationID string   `json:"conversationId"`
	Text           string   `json:"text"`
	ImageURLs      []string `json:"imageUrls"`
	HoldReason     *string  `json:"holdReason"`
	CreatedAt      string   `json:"createdAt"`
}

type ConversationView struct {
	ID            string  `json:"id"`
	Title         *string `json:"title"`
	CreatedAt     string  `json:"createdAt"`
	UpdatedAt     string  `json:"updatedAt"`
	LastMessageAt string  `json:"lastMessageAt"`
	LastSeq       int     `json:"lastSeq"`
}

func iso(t *time.Time) *string {
	if t == nil {
		return nil
	}
	s := js.ISOString(*t)
	return &s
}

func serializeMessage(row *db.ChatMessagesRow) MessageView {
	parts := row.Parts
	if parts == nil {
		parts = []any{}
	}
	return MessageView{
		ID: row.ID, ConversationID: row.ConversationID, Role: row.Role, Status: row.Status, Reason: row.Reason,
		RunID: row.RunID, Parts: parts, CreatedAt: js.ISOString(row.CreatedAt), UpdatedAt: js.ISOString(row.UpdatedAt),
	}
}

func serializeRun(row *db.ChatRunsRow) RunView {
	changes := actions.ParseChanges(row.Changes)
	view := RunView{
		ID: row.ID, ConversationID: row.ConversationID, UserMessageID: row.UserMessageID,
		AssistantMessageID: row.AssistantMessageID, Status: row.Status, Reason: row.Reason,
		Changed: actions.ChangedDomains(changes), Changes: changes,
		CreatedAt: js.ISOString(row.CreatedAt), StartedAt: iso(row.StartedAt), FinishedAt: iso(row.FinishedAt),
	}
	if view.Changed == nil {
		view.Changed = []string{}
	}
	if view.Changes == nil {
		view.Changes = []actions.Change{}
	}
	return view
}

func serializeAction(row *db.ChatToolCallsRow, locale string) ActionView {
	status := "pending"
	if row.ActionStatus != nil {
		status = *row.ActionStatus
	}
	preview := row.Preview
	if preview == nil {
		preview = js.NewObject("summary", "", "details", []any{})
	}
	return ActionView{
		ID: row.ID, ConversationID: row.ConversationID, RunID: row.RunID, MessageID: row.MessageID,
		ToolUseID: row.ToolUseID, Name: row.ToolName, Label: actions.ToolLabel(row.ToolName, locale),
		Status: status, Preview: preview, ExpiresAt: iso(row.ExpiresAt), DecidedAt: iso(row.DecidedAt),
		CreatedAt: js.ISOString(row.CreatedAt),
	}
}

func serializeConversation(row *db.ChatConversationsRow) ConversationView {
	return ConversationView{
		ID: row.ID, Title: row.Title, CreatedAt: js.ISOString(row.CreatedAt), UpdatedAt: js.ISOString(row.UpdatedAt),
		LastMessageAt: js.ISOString(row.LastMessageAt), LastSeq: row.NextSeq,
	}
}

func serializeQueued(row *db.ChatQueuedMessagesRow) QueuedView {
	urls := []string{}
	if row.ImageURLs != nil {
		urls = *row.ImageURLs
	}
	return QueuedView{
		ID: row.ID, ConversationID: row.ConversationID, Text: row.Text, ImageURLs: urls,
		HoldReason: row.HoldReason, CreatedAt: js.ISOString(row.CreatedAt),
	}
}
