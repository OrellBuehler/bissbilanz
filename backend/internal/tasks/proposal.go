package tasks

import (
	"context"
	"errors"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/aitasks"
	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

func object(v any) *js.Object {
	o, _ := v.(*js.Object)
	return o
}

func str(v any) string {
	s, _ := v.(string)
	return s
}

// orNull is v ?? null.
func orNull(v any) any {
	if js.IsNullish(v) {
		return nil
	}
	return v
}

func emptyProposal() *js.Object { return js.NewObject("summary", nil, "items", []any{}) }

// proposalOf is the stored proposal of a run, an empty one without one.
func proposalOf(r *run) *js.Object {
	if r == nil || r.Proposal == nil {
		return emptyProposal()
	}
	return object(r.Proposal)
}

func loadProposal(ctx context.Context, q db.Q, taskID string) (*js.Object, error) {
	r, err := loadRun(ctx, taskID, q)
	if err != nil {
		return nil, err
	}
	return proposalOf(r), nil
}

func proposalItems(proposal *js.Object) []any {
	items, _ := proposal.Get("items").([]any)
	return items
}

var publicRunStates = map[string]string{
	"queued": "queued", "running": "running", "retry_wait": "retrying", "proposed": "proposed", "blocked": "blocked",
}

// serializeProcessing is serializeClaudeProcessing: nil where the task has
// nothing to show.
func serializeProcessing(r *run, taskStatus string) any {
	if r == nil || taskStatus != "pending" {
		return nil
	}
	state, ok := publicRunStates[r.State]
	if !ok {
		return nil
	}
	var shown any
	if r.State == "proposed" && r.Proposal != nil {
		proposal := object(r.Proposal)
		items := []any{}
		for _, raw := range proposalItems(proposal) {
			item := object(raw).Clone()
			food := object(item.Get("food"))
			item.Delete("entry")
			item.Delete("food")
			var newFood any
			if food != nil {
				newFood = js.NewObject("name", food.Get("name"), "brand", orNull(food.Get("brand")),
					"servingSize", food.Get("servingSize"), "servingUnit", food.Get("servingUnit"))
			}
			items = append(items, item.Set("newFood", newFood))
		}
		shown = js.NewObject("summary", proposal.Get("summary"), "items", items)
	}
	return js.NewObject("state", state, "proposal", shown)
}

// staleProposal is StaleProposalError: an item of the proposal can no longer be
// logged.
type staleProposal struct {
	refusal *api.Error
	attempt int
	itemID  string
}

func (e *staleProposal) Error() string { return e.refusal.Error() }

func (e *staleProposal) Unwrap() error { return e.refusal }

// AcceptProposal is acceptProposal; nil itemIDs accept every item.
func AcceptProposal(ctx context.Context, userID, taskID string, itemIDs []string) (*db.AITasksRow, error) {
	task, err := acceptInTransaction(ctx, userID, taskID, itemIDs)
	var stale *staleProposal
	if errors.As(err, &stale) {
		if dropErr := dropStaleProposalItems(ctx, userID, taskID, stale.attempt, stale.itemID); dropErr != nil {
			report.Error(ctx, dropErr, report.Job("claude-proposal-stale"), report.Extra("taskId", taskID))
		}
	}
	return task, err
}

func lockTaskAndRun(ctx context.Context, tx *db.Tx, userID, taskID string) (status *string, r *run, err error) {
	status, err = db.One[string](ctx, tx, db.F("select status from ai_tasks where id = ? and user_id = ? for update", taskID, userID))
	if err != nil {
		return nil, nil, err
	}
	r, err = db.One[run](ctx, tx, db.F("select ? from claude_task_runs where task_id = ? and user_id = ? for update",
		db.ClaudeTaskRuns.Columns(""), taskID, userID))
	return status, r, err
}

func updateRun(ctx context.Context, q db.Q, taskID string, set *js.Object) error {
	_, err := db.Exec(ctx, q, db.F("update claude_task_runs set ? where task_id = ?", db.UpdateSet(db.ClaudeTaskRuns, set), taskID))
	return err
}

func acceptInTransaction(ctx context.Context, userID, taskID string, itemIDs []string) (*db.AITasksRow, error) {
	var newFoods []createdFood
	var completed *db.AITasksRow
	switched := false
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		status, err := db.One[string](ctx, tx, db.F("select status from ai_tasks where id = ? and user_id = ? for update", taskID, userID))
		if err != nil {
			return err
		}
		if status == nil {
			return api.Fail(404, "Not found")
		}
		r, err := db.One[run](ctx, tx, db.F("select ? from claude_task_runs where task_id = ? and user_id = ? for update",
			db.ClaudeTaskRuns.Columns(""), taskID, userID))
		if err != nil {
			return err
		}
		if r == nil {
			return api.Fail(404, "Not found")
		}
		if r.State != "proposed" {
			return api.Fail(409, "No proposal to accept")
		}
		if *status != "pending" {
			return api.Fail(409, "Task is no longer pending")
		}

		processor, err := db.One[*string](ctx, tx, db.F("select ai_task_processor from user_preferences where user_id = ?", userID))
		if err != nil {
			return err
		}
		if processor == nil || *processor == nil || **processor != "claude" {
			switched = true
			return updateRun(ctx, tx, taskID, js.NewObject("state", "superseded", "updatedAt", db.Raw("now()")))
		}

		proposal := proposalOf(r)
		items := proposalItems(proposal)
		selected := items
		if itemIDs != nil {
			if len(itemIDs) == 0 {
				return api.Fail(400, "itemIds must not be empty")
			}
			known := map[string]bool{}
			for _, item := range items {
				known[str(object(item).Get("id"))] = true
			}
			for _, id := range itemIDs {
				if !known[id] {
					return api.Fail(400, "Unknown itemIds")
				}
			}
			selected = nil
			for _, item := range items {
				if slices.Contains(itemIDs, str(object(item).Get("id"))) {
					selected = append(selected, item)
				}
			}
		}
		if len(selected) == 0 {
			return api.Fail(400, "Nothing to accept")
		}

		stale := func(err error, itemID string) error {
			var refused *api.Error
			if errors.As(err, &refused) && (refused.Status == 400 || refused.Status == 404) {
				return &staleProposal{&api.Error{Status: 409, Message: "Proposal can no longer be accepted: " + refused.Message},
					r.Attempt, itemID}
			}
			return err
		}

		createdIDs := map[string]string{}
		var entryIDs []string
		for _, raw := range selected {
			item := object(raw)
			itemID := str(item.Get("id"))
			entry := object(item.Get("entry"))
			if food := object(item.Get("food")); food != nil {
				provisional := str(entry.Get("foodId"))
				foodID := createdIDs[provisional]
				if foodID == "" {
					var existing *foods.Food
					if barcode := str(food.Get("barcode")); barcode != "" {
						if existing, err = foods.FindByBarcode(ctx, userID, barcode, tx); err != nil {
							return err
						}
					}
					if existing != nil {
						foodID = existing.ID
					} else {
						created, err := foods.Create(ctx, userID, food, tx, nil)
						if err != nil {
							return stale(err, itemID)
						}
						foodID = created.ID
						newFoods = append(newFoods, createdFood{created.ID, created.Barcode})
						if err := recordTaskFoods(ctx, tx, taskID, []string{foodID}); err != nil {
							return err
						}
					}
					createdIDs[provisional] = foodID
				}
				entry = entry.Clone().Set("foodId", foodID)
			}
			if _, err := foods.CreateEntry(ctx, userID, entry, nil, foods.EntryInternal{ID: itemID, Tx: tx}); err != nil {
				return stale(err, itemID)
			}
			entryIDs = append(entryIDs, itemID)
		}

		completed, err = aitasks.CompleteBy(ctx, tx, userID, taskID, str(proposal.Get("summary")), entryIDs, "claude")
		if err != nil {
			return err
		}
		if completed == nil {
			return api.Fail(409, "Task is no longer pending")
		}
		return updateRun(ctx, tx, taskID, js.NewObject("state", "succeeded", "updatedAt", db.Raw("now()")))
	})
	if err != nil {
		return nil, err
	}
	if switched {
		return nil, api.Fail(409, "AI task processor changed")
	}
	background := context.WithoutCancel(ctx)
	report.Go("claude-off-detail", func() { addOpenFoodFactsDetail(background, userID, newFoods) })
	return completed, nil
}

// findStaleItemIDs are the items that name a food, recipe or meal type the user
// no longer has.
func findStaleItemIDs(ctx context.Context, tx *db.Tx, userID string, items []any) (map[string]bool, error) {
	var foodIDs, recipeIDs []string
	for _, raw := range items {
		item := object(raw)
		entry := object(item.Get("entry"))
		if id := str(entry.Get("foodId")); id != "" && object(item.Get("food")) == nil && !slices.Contains(foodIDs, id) {
			foodIDs = append(foodIDs, id)
		}
		if id := str(entry.Get("recipeId")); id != "" && !slices.Contains(recipeIDs, id) {
			recipeIDs = append(recipeIDs, id)
		}
	}
	owned := func(table string, ids []string) ([]string, error) {
		if len(ids) == 0 {
			return nil, nil
		}
		return db.All[string](ctx, tx, db.F("select id from ? where user_id = ? and ?", db.Raw(table), userID, db.In(db.Raw("id"), ids)))
	}
	liveFoods, err := owned("foods", foodIDs)
	if err != nil {
		return nil, err
	}
	liveRecipes, err := owned("recipes", recipeIDs)
	if err != nil {
		return nil, err
	}
	mealTypeOK := map[string]bool{}
	stale := map[string]bool{}
	for _, raw := range items {
		item := object(raw)
		entry := object(item.Get("entry"))
		foodID, recipeID, mealType := str(entry.Get("foodId")), str(entry.Get("recipeId")), str(entry.Get("mealType"))
		ok := (foodID == "" || object(item.Get("food")) != nil || slices.Contains(liveFoods, foodID)) &&
			(recipeID == "" || slices.Contains(liveRecipes, recipeID))
		if ok && mealType != "" {
			valid, known := mealTypeOK[mealType]
			if !known {
				if valid, err = foods.ValidateMealType(ctx, userID, mealType, tx); err != nil {
					return nil, err
				}
				mealTypeOK[mealType] = valid
			}
			ok = valid
		}
		if !ok {
			stale[str(item.Get("id"))] = true
		}
	}
	return stale, nil
}

// dropStaleProposalItems removes what made accepting fail, and queues the task
// again when nothing is left.
func dropStaleProposalItems(ctx context.Context, userID, taskID string, seenAttempt int, failingItemID string) error {
	requeued := false
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		status, r, err := lockTaskAndRun(ctx, tx, userID, taskID)
		if err != nil {
			return err
		}
		if status == nil || *status != "pending" || r == nil || r.State != "proposed" || r.Attempt != seenAttempt {
			return nil
		}
		proposal := proposalOf(r)
		stale, err := findStaleItemIDs(ctx, tx, userID, proposalItems(proposal))
		if err != nil {
			return err
		}
		stale[failingItemID] = true
		items := []any{}
		for _, item := range proposalItems(proposal) {
			if !stale[str(object(item).Get("id"))] {
				items = append(items, item)
			}
		}
		if len(items) > 0 {
			return updateRun(ctx, tx, taskID, js.NewObject("proposal", proposal.Set("items", items), "updatedAt", db.Raw("now()")))
		}
		requeued = true
		return updateRun(ctx, tx, taskID, js.NewObject("state", "queued", "proposal", nil, "nextAttemptAt", nil, "updatedAt", db.Raw("now()")))
	})
	if err == nil && requeued {
		wakeRun(taskID, userID)
	}
	return err
}
