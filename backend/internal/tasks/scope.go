package tasks

import (
	"context"
	"regexp"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

var uuidPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

type scopedTask struct {
	id, userID, date string
	createdEntryIDs  []string
}

// listTaskEntries decides what a correction may touch: the diary entries this
// task logged that still exist and are still on the task's day.
func listTaskEntries(ctx context.Context, q db.Q, task scopedTask) ([]db.FoodEntriesRow, error) {
	ledger, err := db.All[string](ctx, q, db.F("select entry_id from claude_task_ledger where task_id = ?", task.id))
	if err != nil {
		return nil, err
	}
	var ids []string
	for _, id := range append(slices.Clone(task.createdEntryIDs), ledger...) {
		if uuidPattern.MatchString(id) && !slices.Contains(ids, id) {
			ids = append(ids, id)
		}
	}
	if len(ids) == 0 {
		return nil, nil
	}
	return db.All[db.FoodEntriesRow](ctx, q, db.F("select ? from food_entries where user_id = ? and date = ? and ? order by eaten_at, id",
		db.FoodEntries.Columns(""), task.userID, task.date, db.In(db.Raw("id"), ids)))
}

// listTaskFoodIDs are the foods Claude created for this task that the user
// still has.
func listTaskFoodIDs(ctx context.Context, q db.Q, taskID, userID string) ([]string, error) {
	return db.All[string](ctx, q, db.F(`select claude_task_foods.food_id from claude_task_foods
		inner join foods on (foods.id = claude_task_foods.food_id and foods.user_id = ?)
		where claude_task_foods.task_id = ?`, userID, taskID))
}

func recordTaskFoods(ctx context.Context, q db.Q, taskID string, foodIDs []string) error {
	if len(foodIDs) == 0 {
		return nil
	}
	rows := make([]*js.Object, len(foodIDs))
	for i, id := range foodIDs {
		rows[i] = js.NewObject("taskId", taskID, "foodId", id)
	}
	_, err := db.Exec(ctx, q, db.InsertInto(db.ClaudeTaskFoods, rows...).Append(db.Raw("on conflict do nothing")))
	return err
}

// isFoodUsedOutsideTask says whether a diary entry outside the task, a recipe
// or a supplement uses the food.
func isFoodUsedOutsideTask(ctx context.Context, q db.Q, userID, foodID string, taskEntryIDs []string) (bool, error) {
	var others db.Frag
	if len(taskEntryIDs) > 0 {
		others = db.F("and not (?)", db.In(db.Raw("food_entries.id"), taskEntryIDs))
	}
	used, err := db.One[bool](ctx, q, db.F(`select (
			exists (select 1 from food_entries where food_entries.user_id = ? and food_entries.food_id = ? ?)
			or exists (select 1 from recipe_ingredients where recipe_ingredients.food_id = ?)
			or exists (select 1 from supplement_ingredients where supplement_ingredients.food_id = ?)
		) from foods where id = ? and user_id = ?`, userID, foodID, others, foodID, foodID, foodID, userID))
	return used != nil && *used, err
}
