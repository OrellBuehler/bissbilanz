package chat

import (
	"context"
	"errors"
	"math"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/chat/actions"
	"github.com/OrellBuehler/bissbilanz/backend/internal/claude"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/images"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

func requireConversation(ctx context.Context, userID, conversationID string) error {
	conversation, err := conversationByID(ctx, app.DB(), userID, conversationID)
	if err != nil {
		return err
	}
	if conversation == nil {
		return refuse("conversation_not_found")
	}
	return nil
}

// Detail is a conversation with everything a client needs to show it.
type Detail struct {
	Conversation   ConversationView `json:"conversation"`
	Messages       []MessageView    `json:"messages"`
	PendingActions []ActionView     `json:"pendingActions"`
	QueuedMessages []QueuedView     `json:"queuedMessages"`
	ActiveRun      *RunView         `json:"activeRun"`
	LastSeq        int              `json:"lastSeq"`
	Capability     Capability       `json:"capability"`
}

const snapshot = "set transaction isolation level repeatable read read only"

// GetDetail is getConversationDetail.
func GetDetail(ctx context.Context, userID, conversationID string) (*Detail, error) {
	if err := requireConversation(ctx, userID, conversationID); err != nil {
		return nil, err
	}
	if err := reconcileConversation(ctx, conversationID); err != nil {
		return nil, err
	}
	detail := &Detail{
		Messages: []MessageView{}, PendingActions: []ActionView{}, QueuedMessages: []QueuedView{},
		Capability: capabilitySafe(ctx, userID),
	}
	// One snapshot: lastSeq, the messages and the active run always agree, so a
	// detail never shows no active run beside a message still in progress.
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		if _, err := db.Exec(ctx, tx, db.Raw(snapshot)); err != nil {
			return err
		}
		found, err := conversationByID(ctx, tx, userID, conversationID)
		if err != nil {
			return err
		}
		if found == nil {
			return refuse("conversation_not_found")
		}
		rows, err := listMessages(ctx, tx, conversationID)
		if err != nil {
			return err
		}
		pending, err := listPendingActions(ctx, tx, conversationID)
		if err != nil {
			return err
		}
		queued, err := listQueued(ctx, tx, conversationID)
		if err != nil {
			return err
		}
		run, err := activeRun(ctx, tx, conversationID)
		if err != nil {
			return err
		}
		owner, err := userLocale(ctx, tx, userID)
		if err != nil {
			return err
		}
		var liveParts []any
		if run != nil && run.AssistantMessageID != nil {
			events, err := db.All[db.ChatEventsRow](ctx, tx, db.F(
				"select ? from chat_events where conversation_id = ? and run_id = ? and seq <= ? order by seq asc",
				columns(db.ChatEvents), conversationID, run.ID, found.NextSeq))
			if err != nil {
				return err
			}
			liveParts = foldParts(toRecords(events))
			if liveParts == nil {
				liveParts = []any{}
			}
		}

		detail.Conversation = serializeConversation(found)
		detail.LastSeq = found.NextSeq
		for i := range rows {
			view := serializeMessage(&rows[i])
			if liveParts != nil && rows[i].ID == *run.AssistantMessageID {
				view.Parts = liveParts
			}
			detail.Messages = append(detail.Messages, view)
		}
		locale := actions.ToLocale(owner)
		for i := range pending {
			detail.PendingActions = append(detail.PendingActions, serializeAction(&pending[i], locale))
		}
		for i := range queued {
			detail.QueuedMessages = append(detail.QueuedMessages, serializeQueued(&queued[i]))
		}
		if run != nil {
			view := serializeRun(run)
			detail.ActiveRun = &view
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return detail, nil
}

// EventPage is what the events route answers a client that polls.
type EventPage struct {
	Events    []*js.Object `json:"events"`
	NextAfter any          `json:"nextAfter"`
	LastSeq   any          `json:"lastSeq"`
	HasMore   bool         `json:"hasMore"`
	ActiveRun *RunView     `json:"activeRun"`
}

// PrepareEvents is what comes before the events of a conversation are read,
// by a poll or a stream.
func PrepareEvents(ctx context.Context, userID, conversationID string) error {
	if err := requireConversation(ctx, userID, conversationID); err != nil {
		return err
	}
	return reconcileConversation(ctx, conversationID)
}

// EventsAfter reads one page of events in one snapshot: a page never reports no
// active run while that run's last events are missing from it.
func EventsAfter(ctx context.Context, userID, conversationID string, after float64, limit int) (*EventPage, error) {
	page := &EventPage{Events: []*js.Object{}, NextAfter: after, LastSeq: after}
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		if _, err := db.Exec(ctx, tx, db.Raw(snapshot)); err != nil {
			return err
		}
		events, err := listEvents(ctx, tx, conversationID, after, limit+1)
		if err != nil {
			return err
		}
		conversation, err := conversationByID(ctx, tx, userID, conversationID)
		if err != nil {
			return err
		}
		run, err := activeRun(ctx, tx, conversationID)
		if err != nil {
			return err
		}
		page.HasMore = len(events) > limit
		page.Events = append(page.Events, events[:min(len(events), limit)]...)
		if n := len(page.Events); n > 0 {
			page.NextAfter = page.Events[n-1].Get("seq")
		}
		if conversation != nil {
			page.LastSeq = conversation.NextSeq
		}
		if run != nil {
			view := serializeRun(run)
			page.ActiveRun = &view
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return page, nil
}

// DeleteConversation is deleteConversation.
func DeleteConversation(ctx context.Context, userID, conversationID string) error {
	if err := requireConversation(ctx, userID, conversationID); err != nil {
		return err
	}
	// Emptied first: the end of the run stopped below would start the next queued message.
	if _, err := db.Exec(ctx, app.DB(), db.F("delete from chat_queued_messages where conversation_id = ?", conversationID)); err != nil {
		return err
	}
	run, err := activeRun(ctx, app.DB(), conversationID)
	if err != nil {
		return err
	}
	if run != nil && isRunningHere(run.ID) {
		stopRun(run.ID, "deleted")
	}
	return deleteConversationRow(ctx, userID, conversationID)
}

const maxPhotoBytes = 4 * 1024 * 1024

func base64Length(bytes int) int { return (bytes + 2) / 3 * 4 }

// readImages reads the user's uploads to attach: theirs, on disk, small enough
// to send.
func readImages(ctx context.Context, userID string, names []string) ([][]byte, error) {
	var filenames []string
	for _, name := range names {
		if name = strings.TrimPrefix(name, "/uploads/"); !slices.Contains(filenames, name) {
			filenames = append(filenames, name)
		}
	}
	var read [][]byte
	for _, source := range filenames {
		owned := images.FilenamePattern.MatchString(source)
		if owned {
			var err error
			if owned, err = images.OwnsUpload(ctx, userID, source); err != nil {
				return nil, err
			}
		}
		if !owned {
			return nil, refuse("invalid_image")
		}
		data, err := os.ReadFile(filepath.Join(images.UploadDir(), source))
		if err != nil {
			report.Breadcrumb(ctx, "chat", "Chat image upload is not readable", false, map[string]any{"error": err.Error()})
			return nil, refuse("invalid_image")
		}
		if len(data) > maxPhotoBytes {
			return nil, refuse("invalid_image")
		}
		read = append(read, data)
	}
	return read, nil
}

// Sent is the answer to a message: stored with its run, or waiting in the queue.
type Sent struct {
	Queued  *QueuedView  `json:"queued"`
	Message *MessageView `json:"message"`
	Run     *RunView     `json:"run"`
	Seq     *int         `json:"seq"`
}

func replay(ctx context.Context, row *db.ChatMessagesRow) (*Sent, error) {
	run, err := db.One[db.ChatRunsRow](ctx, app.DB(), db.F("select ? from chat_runs where user_message_id = ?",
		columns(db.ChatRuns), row.ID))
	if err != nil {
		return nil, err
	}
	if run == nil {
		return nil, errors.New("A stored chat message has no run")
	}
	message, view, seq := serializeMessage(row), serializeRun(run), 0
	if row.CreatedSeq != nil {
		seq = *row.CreatedSeq
	}
	return &Sent{Message: &message, Run: &view, Seq: &seq}, nil
}

func messageByID(ctx context.Context, q db.Q, userID, conversationID, id string) (*db.ChatMessagesRow, error) {
	row, err := db.One[db.ChatMessagesRow](ctx, q, db.F("select ? from chat_messages where id = ?", columns(db.ChatMessages), id))
	if err != nil || row == nil {
		return nil, err
	}
	if row.UserID != userID || row.ConversationID != conversationID || row.Role != "user" {
		return nil, refuse("message_id_conflict")
	}
	return row, nil
}

func queuedRow(ctx context.Context, q db.Q, userID, conversationID, id string) (*db.ChatQueuedMessagesRow, error) {
	row, err := db.One[db.ChatQueuedMessagesRow](ctx, q, db.F("select ? from chat_queued_messages where id = ?",
		columns(db.ChatQueuedMessages), id))
	if err != nil || row == nil {
		return nil, err
	}
	if row.UserID != userID || row.ConversationID != conversationID {
		return nil, refuse("message_id_conflict")
	}
	return row, nil
}

// PostMessage stores the user's message and queues the run that answers it.
// The message id is the idempotency key: sending it again returns the stored
// message and its run and never starts a second one. Photos are copied into
// uploads of the chat, so later edits elsewhere never change what the
// transcript replays. A run waiting for a confirmation is cancelled by the new
// message (its pending action is declined), but only once the message passed
// every check. input is a parsed chatMessageCreateSchema.
func PostMessage(ctx context.Context, userID, conversationID string, input *js.Object) (*Sent, error) {
	if err := requireConversation(ctx, userID, conversationID); err != nil {
		return nil, err
	}
	known, err := messageByID(ctx, app.DB(), userID, conversationID, str(input.Get("id")))
	if err != nil {
		return nil, err
	}
	if known != nil {
		return replay(ctx, known)
	}
	sent, err := acceptMessage(ctx, userID, conversationID, input, false)
	if err != nil {
		return nil, err
	}
	if sent.Queued != nil {
		return nil, errors.New("A message sent to run now was queued")
	}
	return sent, nil
}

// QueueMessage is PostMessage for a client that lets the user write on while
// the assistant works: when a run is active, or messages already wait, the
// message joins the queue and the server starts it in its turn, whether or not
// the client is still there. Sending the id of a message that waits for the
// user (it has a holdReason) lets it go on.
func QueueMessage(ctx context.Context, userID, conversationID string, input *js.Object) (*Sent, error) {
	if err := requireConversation(ctx, userID, conversationID); err != nil {
		return nil, err
	}
	id := str(input.Get("id"))
	started := func() (*Sent, error) {
		known, err := messageByID(ctx, app.DB(), userID, conversationID, id)
		if err != nil || known == nil {
			return nil, err
		}
		return replay(ctx, known)
	}
	if already, err := started(); err != nil || already != nil {
		return already, err
	}

	row, err := queuedRow(ctx, app.DB(), userID, conversationID, id)
	if err != nil {
		return nil, err
	}
	if row != nil {
		if row.HoldReason != nil && *row.HoldReason != "" {
			if err := releaseQueued(ctx, row); err != nil {
				return nil, err
			}
		}
		continueQueue(ctx, conversationID)
		if running, err := started(); err != nil || running != nil {
			return running, err
		}
		waiting, err := queuedRow(ctx, app.DB(), userID, conversationID, id)
		if err != nil {
			return nil, err
		}
		if waiting == nil {
			return nil, refuse("queued_message_not_found")
		}
		view := serializeQueued(waiting)
		return &Sent{Queued: &view}, nil
	}

	sent, err := acceptMessage(ctx, userID, conversationID, input, true)
	if err != nil {
		return nil, err
	}
	if sent.Queued != nil {
		continueQueue(ctx, conversationID)
	}
	return sent, nil
}

func releaseQueued(ctx context.Context, row *db.ChatQueuedMessagesRow) error {
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		if _, err := lockConversation(ctx, tx, row.ConversationID); err != nil {
			return err
		}
		released, err := db.One[db.ChatQueuedMessagesRow](ctx, tx, db.F("update chat_queued_messages set ? where id = ? ?",
			db.UpdateSet(db.ChatQueuedMessages, js.NewObject("holdReason", nil)), row.ID, db.ChatQueuedMessages.Returning()))
		if err != nil || released == nil {
			return err
		}
		_, err = appendEvents(ctx, tx, row.ConversationID, []event{
			js.NewObject("type", "message_queued", "queued", serializeQueued(released)),
		})
		return err
	})
	if err != nil {
		return err
	}
	notifyConversation(row.ConversationID)
	return nil
}

// RemoveQueuedMessage is removeQueuedMessage.
func RemoveQueuedMessage(ctx context.Context, userID, conversationID, messageID string) error {
	if err := requireConversation(ctx, userID, conversationID); err != nil {
		return err
	}
	var removed *db.ChatQueuedMessagesRow
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		if _, err := lockConversation(ctx, tx, conversationID); err != nil {
			return err
		}
		row, err := db.One[db.ChatQueuedMessagesRow](ctx, tx, db.F(
			"delete from chat_queued_messages where id = ? and conversation_id = ? ?",
			messageID, conversationID, db.ChatQueuedMessages.Returning()))
		if err != nil || row == nil {
			return err
		}
		removed = row
		_, err = appendEvents(ctx, tx, conversationID, []event{
			js.NewObject("type", "queue_removed", "messageId", messageID),
		})
		return err
	})
	if err != nil {
		return err
	}
	if removed == nil {
		message, err := db.One[string](ctx, app.DB(), db.F("select id from chat_messages where id = ? and conversation_id = ?",
			messageID, conversationID))
		if err != nil {
			return err
		}
		if message != nil {
			return refuse("message_started")
		}
		return refuse("queued_message_not_found")
	}
	notifyConversation(conversationID)
	if removed.ImageURLs != nil {
		images.UnlinkUploads(ctx, *removed.ImageURLs, userID)
	}
	return nil
}

func acceptMessage(ctx context.Context, userID, conversationID string, input *js.Object, mayWait bool) (*Sent, error) {
	gate, err := gateState(ctx, userID)
	if err != nil {
		return nil, err
	}
	capability := toCapability(gate)
	if !gate.Available {
		return nil, &RequestError{Code: gateCode(gate), Extra: js.NewObject("capability", capability)}
	}
	names := []string{}
	for _, name := range list(input.Get("imageFilenames")) {
		names = append(names, str(name))
	}
	// Every run replays the photos the conversation already holds, so a model that
	// cannot read them fails every run: refuse the message now instead.
	if gate.Model != "" && !claude.SupportOf(gate.Model).Images {
		photos := len(names) > 0
		if !photos {
			size, err := transcriptSize(ctx, app.DB(), conversationID)
			if err != nil {
				return nil, err
			}
			photos = size.ImageBytes > 0
		}
		if photos {
			return nil, refuse("images_unsupported")
		}
	}
	id, text := str(input.Get("id")), wellFormedText(str(input.Get("text")))
	photos, err := readImages(ctx, userID, names)
	if err != nil {
		return nil, err
	}

	now := clock.Now().Truncate(time.Millisecond)
	window, err := db.One[struct {
		Count  float64    `db:"count"`
		Oldest *time.Time `db:"oldest"`
	}](ctx, app.DB(), db.F("select count(*) as count, min(created_at) as oldest from chat_message_log where user_id = ? and created_at > ?",
		userID, now.Add(-config.ChatDayWindow)))
	if err != nil {
		return nil, err
	}
	var reserved float64
	if mayWait {
		if reserved, err = queuedByUser(ctx, userID); err != nil {
			return nil, err
		}
	}
	if window.Count+reserved >= config.MaxChatMessagesPerDay {
		retryAfter := 60
		if window.Oldest != nil {
			left := window.Oldest.Truncate(time.Millisecond).Add(config.ChatDayWindow).Sub(clock.Now().Truncate(time.Millisecond))
			retryAfter = max(1, int(math.Ceil(left.Seconds())))
		}
		return nil, &RequestError{Code: "daily_limit_reached", RetryAfter: retryAfter}
	}

	owner, err := db.One[*string](ctx, app.DB(), db.F("select locale from users where id = ?", userID))
	if err != nil {
		return nil, err
	}
	timeZone, err := preferences.UserTimeZone(ctx, userID)
	if err != nil {
		return nil, err
	}
	approvals, err := actions.LoadApprovals(ctx, userID)
	if err != nil {
		return nil, err
	}
	given := object(input.Get("context"))
	settings := turnSettings{Locale: "en"}
	if date, ok := given.Get("date").(string); ok {
		settings.Date = &date
	}
	if zone, ok := given.Get("timezone").(string); ok {
		settings.Timezone = &zone
	}
	if locale, ok := given.Get("locale").(string); ok {
		settings.Locale = locale
	} else if owner != nil && *owner != nil {
		settings.Locale = **owner
	}
	if written, ok := given.Get("writtenAt").(string); ok {
		settings.WrittenAt = js.Some(written)
	}

	copyBytes, imageBytes := 0, 0
	for _, data := range photos {
		copyBytes += len(data)
		imageBytes += base64Length(len(data))
	}
	if copyBytes > 0 {
		used, err := foods.UsedUploadBytes(ctx, userID)
		if err != nil {
			return nil, err
		}
		if used+float64(copyBytes) > float64(app.Config().UploadQuotaBytes) {
			return nil, refuse("upload_quota_exceeded")
		}
	}

	var copies []string
	var sent *Sent
	var replayOf *db.ChatMessagesRow
	var runID string
	imageURLs := []string{}
	err = func() error {
		for _, data := range photos {
			filename, err := images.WriteUploadFile(data)
			if err != nil {
				return err
			}
			copies = append(copies, filename)
			imageURLs = append(imageURLs, "/uploads/"+filename)
		}
		return app.DB().Tx(ctx, func(tx *db.Tx) error {
			locked, err := db.One[db.ChatConversationsRow](ctx, tx, db.F(
				"select ? from chat_conversations where id = ? and user_id = ? for update",
				columns(db.ChatConversations), conversationID, userID))
			if err != nil {
				return err
			}
			if locked == nil {
				return refuse("conversation_not_found")
			}
			if replayOf, err = messageByID(ctx, tx, userID, conversationID, id); err != nil || replayOf != nil {
				return err
			}
			if mayWait {
				waiting, err := queuedRow(ctx, tx, userID, conversationID, id)
				if err != nil {
					return err
				}
				if waiting != nil {
					view := serializeQueued(waiting)
					sent = &Sent{Queued: &view}
					return nil
				}
			}

			active, err := activeRun(ctx, tx, conversationID)
			if err != nil {
				return err
			}
			working := active != nil && active.Status != "awaiting_confirmation"
			var queue queueSizes
			if mayWait {
				if queue, err = queueSize(ctx, tx, conversationID); err != nil {
					return err
				}
			}
			waits := mayWait && (working || queue.Waiting > 0)
			if working && !waits {
				return refuse("run_active")
			}
			if waits && queue.Messages >= config.MaxQueuedMessagesPerChat {
				return refuse("queue_full")
			}
			room, err := hasRoom(ctx, tx, conversationID, len(copies), imageBytes,
				reservedRoom{messages: queue.Messages, images: queue.Images, imageBytes: queue.ImageBytes})
			if err != nil {
				return err
			}
			if !room {
				return refuse("conversation_too_long")
			}
			if active != nil && !waits {
				if _, err := finalizeRunInTx(ctx, tx, active, finalizeOptions{
					ending: ending{"cancelled", "superseded"}, actionStatus: "cancelled", onlyIf: []string{"awaiting_confirmation"},
				}, capability); err != nil {
					return err
				}
			}

			for i, filename := range copies {
				if _, err := db.Exec(ctx, tx, db.InsertInto(db.Uploads, js.NewObject(
					"filename", filename, "userId", userID, "sizeBytes", len(photos[i])))); err != nil {
					return err
				}
			}
			if waits {
				var urls any
				if len(imageURLs) > 0 {
					urls = imageURLs
				}
				row, err := db.One[db.ChatQueuedMessagesRow](ctx, tx, db.InsertInto(db.ChatQueuedMessages, js.NewObject(
					"id", id, "conversationId", conversationID, "userId", userID, "text", text,
					"imageUrls", urls, "imageBytes", imageBytes, "context", settings,
				)).Append(db.ChatQueuedMessages.Returning()))
				if err != nil {
					return err
				}
				view := serializeQueued(row)
				seq, err := appendEvents(ctx, tx, conversationID, []event{
					js.NewObject("type", "message_queued", "queued", view),
				})
				if err != nil {
					return err
				}
				sent = &Sent{Queued: &view, Seq: &seq}
				return nil
			}
			stored, err := storeTurn(ctx, tx, locked, turn{
				id: id, userID: userID, text: text, imageURLs: imageURLs, imageBytes: imageBytes,
				context: settings, timeZone: timeZone, receivedAt: clock.Now(), approvals: approvals,
			})
			if err != nil {
				return err
			}
			run := serializeRun(&stored.run)
			runID = stored.run.ID
			sent = &Sent{Message: &stored.message, Run: &run, Seq: &stored.seq}
			return nil
		})
	}()
	if err != nil {
		images.DropUploadFiles(ctx, copies)
		return nil, err
	}

	if replayOf != nil {
		images.DropUploadFiles(ctx, copies)
		return replay(ctx, replayOf)
	}
	if sent.Queued != nil {
		if sent.Seq == nil {
			images.DropUploadFiles(ctx, copies)
		} else {
			notifyConversation(conversationID)
		}
		return sent, nil
	}
	notifyConversation(conversationID)
	enqueueRun(runID, userID)
	return sent, nil
}

// Decision is the answer to a confirmation.
type Decision struct {
	Action ActionView `json:"action"`
	Run    RunView    `json:"run"`
}

func toolCallByID(ctx context.Context, q db.Q, id, suffix string) (*db.ChatToolCallsRow, error) {
	return db.One[db.ChatToolCallsRow](ctx, q, db.F("select ? from chat_tool_calls where id = ?"+suffix,
		columns(db.ChatToolCalls), id))
}

// DecideAction is decideAction; decision is "approve" or "reject".
func DecideAction(ctx context.Context, userID, actionID, decision string) (*Decision, error) {
	found, err := db.One[db.ChatToolCallsRow](ctx, app.DB(), db.F("select ? from chat_tool_calls where id = ? and user_id = ?",
		columns(db.ChatToolCalls), actionID, userID))
	if err != nil {
		return nil, err
	}
	if found == nil || found.ActionStatus == nil {
		return nil, refuse("action_not_found")
	}
	owner, err := userLocale(ctx, app.DB(), userID)
	if err != nil {
		return nil, err
	}
	locale := actions.ToLocale(owner)

	var refused string
	var action *db.ChatToolCallsRow
	var run *db.ChatRunsRow
	err = app.DB().Tx(ctx, func(tx *db.Tx) error {
		if _, err := lockConversation(ctx, tx, found.ConversationID); err != nil {
			return err
		}
		current, err := toolCallByID(ctx, tx, actionID, " for update")
		if err != nil {
			return err
		}
		switch {
		case current == nil:
			refused = "action_not_found"
		case current.ActionStatus == nil || *current.ActionStatus != "pending":
			refused = "action_not_pending"
		case current.ExpiresAt != nil && !current.ExpiresAt.Truncate(time.Millisecond).After(clock.Now().Truncate(time.Millisecond)):
			refused = "action_expired"
		}
		if refused != "" {
			return nil
		}
		run, err = db.One[db.ChatRunsRow](ctx, tx, db.F("update chat_runs set ? where id = ? and status = ? ?",
			db.UpdateSet(db.ChatRuns, js.NewObject("status", "queued", "updatedAt", db.Raw("now()"))),
			current.RunID, "awaiting_confirmation", db.ChatRuns.Returning()))
		if err != nil {
			return err
		}
		if run == nil {
			refused = "action_not_pending"
			return nil
		}
		status := "rejected"
		if decision == "approve" {
			status = "approved"
		}
		action, err = db.One[db.ChatToolCallsRow](ctx, tx, db.F("update chat_tool_calls set ? where id = ? ?",
			db.UpdateSet(db.ChatToolCalls, js.NewObject("actionStatus", status, "decidedAt", db.Raw("now()"))),
			actionID, db.ChatToolCalls.Returning()))
		if err != nil {
			return err
		}
		if run.AssistantMessageID != nil && *run.AssistantMessageID != "" && current.PartIndex != nil {
			_, err = appendEvents(ctx, tx, current.ConversationID, []event{js.NewObject(
				"type", "action_resolved", "runId", run.ID, "messageId", *run.AssistantMessageID,
				"partIndex", *current.PartIndex, "actionId", actionID, "status", status,
			)})
		}
		return err
	})
	if err != nil {
		return nil, err
	}

	if refused != "" {
		if refused == "action_expired" {
			if _, err := finalizeRun(ctx, found.RunID, expiredConfirmation); err != nil {
				return nil, err
			}
		}
		latest, err := toolCallByID(ctx, app.DB(), actionID, "")
		if err != nil {
			return nil, err
		}
		failure := &RequestError{Code: refused, Extra: js.NewObject()}
		if latest != nil {
			failure.Extra.Set("action", serializeAction(latest, locale))
		}
		return nil, failure
	}
	notifyConversation(found.ConversationID)
	enqueueRun(run.ID, userID)
	return &Decision{Action: serializeAction(action, locale), Run: serializeRun(run)}, nil
}

// CancelRun is cancelRun.
func CancelRun(ctx context.Context, userID, runID string) (*RunView, error) {
	run, err := runForUser(ctx, userID, runID)
	if err != nil {
		return nil, err
	}
	if run == nil {
		return nil, refuse("run_not_found")
	}
	if !isActiveStatus(run.Status) {
		return nil, &RequestError{Code: "run_not_active", Extra: js.NewObject("run", serializeRun(run))}
	}
	stopRun(runID, "cancel")
	if _, err := finalizeRun(ctx, runID, finalizeOptions{ending: ending{"cancelled", "user_cancelled"}}); err != nil {
		return nil, err
	}
	latest, err := runForUser(ctx, userID, runID)
	if err != nil {
		return nil, err
	}
	if latest == nil {
		return nil, refuse("run_not_found")
	}
	view := serializeRun(latest)
	return &view, nil
}
