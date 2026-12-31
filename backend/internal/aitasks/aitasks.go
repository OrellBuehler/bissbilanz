// Package aitasks is the store of the AI task queue: meals a user described or
// photographed for an assistant to log.
package aitasks

import (
	"context"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/contract"
	"github.com/OrellBuehler/bissbilanz/backend/internal/dates"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/images"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

// MaxPhotos is MAX_AI_TASK_PHOTOS: a meal can be several photos.
const MaxPhotos = 10

const cleanupAge = 30 * 24 * time.Hour

// Serialize is serializeAiTask, the response shape of a task. photoUrl mirrors
// the first photo and processedBy never carries "claude", for shipped builds.
func Serialize(task *db.AITasksRow, claudeProcessing, claudeThread any) *js.Object {
	o, _ := js.Parse(js.Stringify(task))
	set := o.(*js.Object)
	urls := photos(task)
	var first any
	if len(urls) > 0 {
		first = urls[0]
	}
	set.Set("photoUrls", urls)
	set.Set("photoUrl", first)
	set.Set("processedBy", contract.LegacyProcessedBy(task.ProcessedBy))
	set.Set("processedByKind", task.ProcessedBy)
	set.Set("claudeProcessing", claudeProcessing)
	set.Set("claudeThread", claudeThread)
	return set
}

func photos(task *db.AITasksRow) []string {
	if task == nil || task.PhotoURLs == nil {
		return []string{}
	}
	return *task.PhotoURLs
}

// mergePhotoURLs joins the legacy single photoUrl with photoUrls.
func mergePhotoURLs(input *js.Object) []string {
	merged := []string{}
	add := func(v any) {
		if url, ok := v.(string); ok && !slices.Contains(merged, url) {
			merged = append(merged, url)
		}
	}
	if url, _ := input.Get("photoUrl").(string); url != "" {
		add(url)
	}
	list, _ := input.Get("photoUrls").([]any)
	for _, url := range list {
		add(url)
	}
	return merged[:min(len(merged), MaxPhotos)]
}

// ListOptions narrows List. Empty and nil fields do not filter.
type ListOptions struct {
	Status        string
	Acknowledged  *bool
	Limit, Offset *int
}

// List is listAiTasks: the newest tasks first and how many match.
func List(ctx context.Context, userID string, options ListOptions) ([]db.AITasksRow, int, error) {
	limit, offset := 100, 0
	if options.Limit != nil {
		limit = *options.Limit
	}
	if options.Offset != nil {
		offset = *options.Offset
	}
	where := []db.Frag{db.F("user_id = ?", userID)}
	if options.Status != "" {
		where = append(where, db.F("status = ?", options.Status))
	}
	if options.Acknowledged != nil {
		if *options.Acknowledged {
			where = append(where, db.Raw("acknowledged_at is not null"))
		} else {
			where = append(where, db.Raw("acknowledged_at is null"))
		}
	}
	condition := db.Join(" and ", where...)
	tasks, err := db.All[db.AITasksRow](ctx, app.DB(), db.F(
		"select ? from ai_tasks where ? order by created_at desc limit ? offset ?",
		db.AITasks.Columns(""), condition, limit, offset))
	if err != nil {
		return nil, 0, err
	}
	total, err := db.One[int](ctx, app.DB(), db.F("select count(*) from ai_tasks where ?", condition))
	if err != nil || total == nil {
		return tasks, 0, err
	}
	return tasks, *total, nil
}

// readError is Drizzle's DrizzleQueryError of the read of one task, whose text,
// the statement and the parameters, reaches a client of get_ai_task.
type readError struct {
	params []string
	err    error
}

func (e *readError) Error() string {
	columns := make([]string, len(db.AITasks.Cols))
	for i, c := range db.AITasks.Cols {
		columns[i] = strconv.Quote(c.Name)
	}
	return "Failed query: select " + strings.Join(columns, ", ") +
		` from "ai_tasks" where ("ai_tasks"."id" = $1 and "ai_tasks"."user_id" = $2) limit $3` +
		"\nparams: " + strings.Join(e.params, ",")
}

func (e *readError) Unwrap() error { return e.err }

// Get is getAiTask, nil when the user has no such task.
func Get(ctx context.Context, userID, id string) (*db.AITasksRow, error) {
	task, err := db.One[db.AITasksRow](ctx, app.DB(), db.F(
		"select ? from ai_tasks where id = ? and user_id = ? limit 1", db.AITasks.Columns(""), id, userID))
	if err != nil && db.IsDatabaseError(err) {
		err = &readError{[]string{id, userID, "1"}, err}
	}
	return task, err
}

// defaultEatenAt takes the creation time for a task of today: it was queued
// while eating. A back-dated task keeps none.
func defaultEatenAt(ctx context.Context, userID string, input *js.Object) (any, error) {
	if at, _ := input.Get("eatenAt").(string); at != "" {
		t, _ := js.ParseDate(at)
		return t, nil
	}
	zone, err := preferences.UserTimeZone(ctx, userID)
	if err != nil {
		return nil, err
	}
	today, err := dates.Today(zone)
	if err != nil {
		return nil, err
	}
	if input.Get("date") == today {
		return clock.Now(), nil
	}
	return nil, nil
}

func parse(ctx context.Context, userID, schema string, payload any) (*js.Object, error) {
	input, invalid := zod.ParseInto[*js.Object](schema, payload)
	if invalid != nil {
		return nil, invalid
	}
	if mealType, _ := input.Get("mealType").(string); mealType != "" {
		ok, err := foods.ValidateMealType(ctx, userID, mealType, nil)
		if err != nil {
			return nil, err
		}
		if !ok {
			return nil, api.Fail(400, "Invalid meal type: "+mealType)
		}
	}
	return input, nil
}

// Create is createAiTask.
func Create(ctx context.Context, userID string, payload any) (*db.AITasksRow, error) {
	input, err := parse(ctx, userID, "aiTaskCreateSchema", payload)
	if err != nil {
		return nil, err
	}
	eatenAt, err := defaultEatenAt(ctx, userID, input)
	if err != nil {
		return nil, err
	}
	return db.One[db.AITasksRow](ctx, app.DB(), db.F("? ?", db.InsertInto(db.AITasks, js.NewObject(
		"userId", userID,
		"description", input.Get("description"),
		"photoUrls", mergePhotoURLs(input),
		"date", input.Get("date"),
		"mealType", input.Get("mealType"),
		"eatenAt", eatenAt,
		"source", input.Get("source"),
	)), db.AITasks.Returning()))
}

// write runs an update of one task and returns it, nil when no row matched.
func write(ctx context.Context, q db.Q, set *js.Object, where db.Frag) (*db.AITasksRow, error) {
	return db.One[db.AITasksRow](ctx, q, db.F("update ai_tasks set ? where ? ?",
		db.UpdateSet(db.AITasks, set), where, db.AITasks.Returning()))
}

func owned(userID, id string) db.Frag { return db.F("id = ? and user_id = ?", id, userID) }

// Update is updateAiTask.
func Update(ctx context.Context, userID, id string, payload any, clientEditedAt *time.Time) (*db.AITasksRow, error) {
	input, err := parse(ctx, userID, "aiTaskUpdateSchema", payload)
	if err != nil {
		return nil, err
	}
	// acknowledged is a read receipt, not a column.
	set := js.NewObject()
	for _, key := range input.Keys() {
		if v := input.Get(key); key != "acknowledged" && key != "eatenAt" && !js.IsUndefined(v) {
			set.Set(key, v)
		}
	}
	var previous []string
	if set.Has("photoUrls") {
		task, err := Get(ctx, userID, id)
		if err != nil {
			return nil, err
		}
		previous = photos(task)
	}
	now := clock.Now()
	if at, ok := input.Lookup("eatenAt"); ok && !js.IsUndefined(at) {
		if s, _ := at.(string); s != "" {
			t, _ := js.ParseDate(s)
			set.Set("eatenAt", t)
		} else {
			set.Set("eatenAt", nil)
		}
	}
	switch set.Get("status") {
	case "completed":
		set.Set("completedAt", now)
		set.Set("acknowledgedAt", now)
	case "dismissed":
		// The user's own dismissal is seen already; a device processor's is not.
		set.Set("dismissedAt", now)
		if by, _ := set.Get("processedBy").(string); by != "" {
			set.Set("acknowledgedAt", nil)
		} else {
			set.Set("acknowledgedAt", now)
		}
	}
	switch input.Get("acknowledged") {
	case true:
		set.Set("acknowledgedAt", now)
	case false:
		set.Set("acknowledgedAt", nil)
	}
	set.Set("updatedAt", lww.Stamp(clientEditedAt))

	updated, err := write(ctx, app.DB(), set,
		db.Join(" and ", owned(userID, id), lww.Guard("updated_at", clientEditedAt)))
	if err != nil {
		return nil, err
	}
	if updated != nil && set.Get("photoUrls") != nil {
		kept := photos(updated)
		images.UnlinkUploads(ctx, slices.DeleteFunc(slices.Clone(previous), func(url string) bool {
			return slices.Contains(kept, url)
		}), userID)
	}
	return updated, nil
}

// DismissOptions are the options of dismissAiTaskByAgent.
type DismissOptions struct {
	OnlyIfPending   bool
	Tx              db.Q
	CreatedEntryIDs []string
}

// DismissByAgent is dismissAiTaskByAgent. It leaves acknowledgedAt empty, so
// each device tells the user once, with the agent's reason.
func DismissByAgent(ctx context.Context, userID, id, reason, processedBy string, options DismissOptions) (*db.AITasksRow, error) {
	q := options.Tx
	if q == nil {
		q = app.DB()
	}
	now := clock.Now()
	set := js.NewObject("status", "dismissed", "resultSummary", reason, "dismissedAt", now,
		"acknowledgedAt", nil, "processedBy", processedBy, "updatedAt", now)
	if len(options.CreatedEntryIDs) > 0 {
		set.Set("createdEntryIds", options.CreatedEntryIDs)
	}
	where := owned(userID, id)
	if options.OnlyIfPending {
		where = db.F("? and status = 'pending'", where)
	}
	return write(ctx, q, set, where)
}

// CompleteBy is completeAiTaskBy, for a processor that logged the entries
// itself. Only a pending task is touched.
func CompleteBy(ctx context.Context, tx db.Q, userID, id, resultSummary string, entryIDs []string, processedBy string) (*db.AITasksRow, error) {
	now := clock.Now()
	return write(ctx, tx, js.NewObject("status", "completed", "completedAt", now, "acknowledgedAt", now,
		"processedBy", processedBy, "createdEntryIds", entryIDs, "resultSummary", resultSummary, "updatedAt", now),
		db.F("? and status = 'pending'", owned(userID, id)))
}

// Acknowledge marks resolved tasks as seen, all of them with nil ids. A read
// receipt is no edit, so it never loses to one.
func Acknowledge(ctx context.Context, userID string, ids []string) (int, error) {
	if ids != nil && len(ids) == 0 {
		return 0, nil
	}
	where := db.F("user_id = ? and acknowledged_at is null", userID)
	if ids != nil {
		where = db.F("? and ?", where, db.In(db.Raw("id"), ids))
	}
	updated, err := db.Exec(ctx, app.DB(), db.F("update ai_tasks set ? where ?",
		db.UpdateSet(db.AITasks, js.NewObject("acknowledgedAt", clock.Now())), where))
	return int(updated), err
}

// Delete is deleteAiTask.
func Delete(ctx context.Context, userID, id string) (bool, error) {
	task, err := db.One[db.AITasksRow](ctx, app.DB(), db.F(
		"delete from ai_tasks where ? ?", owned(userID, id), db.AITasks.Returning()))
	if err != nil || task == nil {
		return false, err
	}
	images.UnlinkUploads(ctx, photos(task), userID)
	return true, nil
}

// Cleanup deletes resolved tasks 30 days after their last change, or after the
// last message about them, whichever is later.
func Cleanup(ctx context.Context) error {
	cutoff := clock.Now().Add(-cleanupAge)
	deleted, err := db.All[struct {
		PhotoURLs *[]string `db:"photo_urls"`
		UserID    string    `db:"user_id"`
	}](ctx, app.DB(), db.F(`delete from ai_tasks where status in ('completed', 'dismissed') and updated_at < ?
		and not exists (select 1 from claude_task_messages where task_id = ai_tasks.id and created_at >= ?)
		returning photo_urls, user_id`, cutoff, cutoff))
	if err != nil {
		return err
	}
	for _, row := range deleted {
		if row.PhotoURLs != nil {
			images.UnlinkUploads(ctx, *row.PhotoURLs, row.UserID)
		}
	}
	return nil
}
