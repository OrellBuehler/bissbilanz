package mcp

import (
	"context"
	"encoding/base64"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/aitasks"
	"github.com/OrellBuehler/bissbilanz/backend/internal/claude"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/images"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

func init() {
	Register(
		Tool{"list_ai_tasks", listAiTasks},
		Tool{"get_ai_task", getAiTask},
		Tool{"complete_ai_task", completeAiTask},
		Tool{"dismiss_ai_task", dismissAiTask},
	)
}

var aiTaskPhotoName = regexp.MustCompile(`^[a-f0-9-]+\.webp$`)

const (
	deviceProcessorNote = "The user has routed queued tasks to their iPhone's on-device model, so do not process them unless the user explicitly asks in this conversation."
	claudeProcessorNote = "The user has routed queued tasks to automatic server-side processing by Claude, so do not process them unless the user explicitly asks in this conversation."
)

func aiTaskView(t *db.AITasksRow) *js.Object {
	count := 0
	if t.PhotoURLs != nil {
		count = len(*t.PhotoURLs)
	}
	return js.NewObject("id", t.ID, "status", t.Status, "description", t.Description, "photoCount", count,
		"date", t.Date, "mealType", t.MealType, "eatenAt", t.EatenAt, "source", t.Source,
		"resultSummary", t.ResultSummary, "createdEntryIds", t.CreatedEntryIDs, "createdAt", t.CreatedAt,
		"completedAt", t.CompletedAt, "dismissedAt", t.DismissedAt, "processedBy", t.ProcessedBy)
}

func aiTaskNote(ctx context.Context, userID string) (string, error) {
	prefs, err := preferences.Get(ctx, userID)
	switch {
	case err != nil || prefs == nil:
		return "", err
	case prefs.AITaskProcessor == "device":
		return deviceProcessorNote, nil
	case prefs.AITaskProcessorKind == "claude" && claude.CapabilitySafe(ctx, userID).Available:
		return claudeProcessorNote, nil
	}
	return "", nil
}

func listAiTasks(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	options := aitasks.ListOptions{Status: "pending"}
	if status, ok := a.Get("status").(string); ok {
		options.Status = status
	}
	if v, ok := a.Get("limit").(float64); ok {
		limit := int(v)
		options.Limit = &limit
	}
	if v, ok := a.Get("offset").(float64); ok {
		offset := int(v)
		options.Offset = &offset
	}
	tasks, total, err := aitasks.List(ctx, userID, options)
	if err != nil {
		return nil, wrap("list ai tasks", err)
	}
	out := js.NewObject()
	if options.Status == "pending" {
		note, err := aiTaskNote(ctx, userID)
		if err != nil {
			return nil, wrap("list ai tasks", err)
		}
		if note != "" {
			out.Set("note", note)
		}
	}
	views := make([]any, len(tasks))
	for i := range tasks {
		views[i] = aiTaskView(&tasks[i])
	}
	out.Set("tasks", views)
	out.Set("total", total)
	return out, nil
}

// getAiTask answers the task as text, followed by its photos in order.
func getAiTask(ctx context.Context, userID string, args any) (any, error) {
	id, _ := args.(*js.Object).Get("id").(string)
	task, err := aitasks.Get(ctx, userID, id)
	if err != nil {
		return failure(db.ClientText(err)), nil
	}
	if task == nil {
		return failure("AI task not found"), nil
	}
	content := []Content{Text(string(js.Indent(plain(aiTaskView(task)))))}
	if task.PhotoURLs != nil {
		for _, url := range *task.PhotoURLs {
			content = append(content, aiTaskPhoto(ctx, strings.TrimPrefix(url, "/uploads/")))
		}
	}
	return &Result{Content: content}, nil
}

func aiTaskPhoto(ctx context.Context, filename string) Content {
	if aiTaskPhotoName.MatchString(filename) {
		data, err := os.ReadFile(filepath.Join(images.UploadDir(), filename))
		if err == nil {
			return Content{Type: "image", Data: base64.StdEncoding.EncodeToString(data), MimeType: "image/webp"}
		}
		report.Error(ctx, err, report.Warning, report.Tag("source", "mcp"))
	}
	return Text("A photo is unavailable.")
}

// aiTaskWritten answers a write of one task.
func aiTaskWritten(ctx context.Context, task *db.AITasksRow, err error) any {
	switch {
	case err != nil:
		return resultError(ctx, err)
	case task == nil:
		return js.NewObject("error", "AI task not found")
	}
	return js.NewObject("success", true, "task", aiTaskView(task))
}

func completeAiTask(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	id, _ := a.Get("id").(string)
	input := js.NewObject("status", "completed", "resultSummary", a.Get("resultSummary"))
	if entryIDs := a.Get("entryIds"); !js.IsUndefined(entryIDs) {
		input.Set("createdEntryIds", entryIDs)
	}
	input.Set("processedBy", "assistant")
	task, err := aitasks.Update(ctx, userID, id, input, nil)
	return aiTaskWritten(ctx, task, err), nil
}

func dismissAiTask(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	id, _ := a.Get("id").(string)
	reason, _ := a.Get("reason").(string)
	task, err := aitasks.DismissByAgent(ctx, userID, id, reason, "assistant", aitasks.DismissOptions{})
	return aiTaskWritten(ctx, task, err), nil
}
