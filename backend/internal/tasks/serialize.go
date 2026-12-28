package tasks

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/aitasks"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// Serialize is serializeAiTasksWithRuns: the tasks as the API answers them, with
// what the server's processor is doing about each.
func Serialize(ctx context.Context, tasks []db.AITasksRow) ([]*js.Object, error) {
	ids := make([]string, len(tasks))
	threadTasks := make([]threadTask, len(tasks))
	for i, task := range tasks {
		ids[i] = task.ID
		threadTasks[i] = threadTask{task.ID, task.UserID, task.Status, task.ProcessedBy}
	}
	runs, err := listRunsByTaskIDs(ctx, ids)
	if err != nil {
		return nil, err
	}
	threads, err := loadThreads(ctx, threadTasks)
	if err != nil {
		return nil, err
	}
	byTask := map[string]*run{}
	for i := range runs {
		byTask[runs[i].TaskID] = &runs[i]
	}
	out := make([]*js.Object, len(tasks))
	for i, task := range tasks {
		var thread any
		if t := threads[task.ID]; t != nil {
			thread = t
		}
		out[i] = aitasks.Serialize(&task, serializeProcessing(byTask[task.ID], task.Status), thread)
	}
	return out, nil
}

// SerializeOne is serializeAiTaskWithRun.
func SerializeOne(ctx context.Context, task *db.AITasksRow) (*js.Object, error) {
	out, err := Serialize(ctx, []db.AITasksRow{*task})
	if err != nil {
		return nil, err
	}
	return out[0], nil
}
