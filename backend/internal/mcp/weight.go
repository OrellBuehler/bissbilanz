package mcp

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weight"
)

func init() {
	Register(
		Tool{"log_weight", logWeight},
		Tool{"get_weight", getWeight},
		Tool{"update_weight", updateWeight},
		Tool{"delete_weight", deleteWeight},
	)
}

// wrap is wrapError for a failure nobody wrote a message for.
func wrap(op string, err error) error {
	return &UserError{Message: "Failed to " + op, Cause: err}
}

// resultError is errorPayload for the error of a service: what safe() would
// say of it, as the payload of a successful handler.
func resultError(ctx context.Context, err error) any { return safe(ctx, nil, err).Structured }

func logWeight(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	previous, err := weight.Latest(ctx, userID)
	if err != nil {
		return nil, wrap("log weight", err)
	}
	entry, err := weight.Create(ctx, userID,
		js.NewObject("weightKg", a.Get("weightKg"), "entryDate", a.Get("date"), "notes", a.Get("notes")), nil)
	if err != nil {
		return resultError(ctx, err), nil
	}
	var change any
	if previous != nil {
		change = js.NewObject("previousKg", previous.WeightKg, "previousDate", previous.EntryDate,
			"deltaKg", js.Round((entry.WeightKg-previous.WeightKg)*100)/100)
	}
	return js.NewObject("success", true, "entryId", entry.ID, "weightKg", entry.WeightKg, "date", entry.EntryDate, "change", change), nil
}

func getWeight(ctx context.Context, userID string, args any) (any, error) {
	a := args.(*js.Object)
	from, _ := a.Get("from").(string)
	to, _ := a.Get("to").(string)
	if from != "" || to != "" {
		if from == "" || to == "" {
			return js.NewObject("error", `Provide both "from" and "to" for a date range, or omit both for latest weight`), nil
		}
		points, err := weight.WithTrend(ctx, userID, from, to)
		if err != nil {
			return nil, wrap("get weight", err)
		}
		return points, nil
	}
	latest, err := weight.Latest(ctx, userID)
	if err != nil {
		return nil, wrap("get weight", err)
	}
	if latest == nil {
		return js.NewObject("error", "No weight entries found"), nil
	}
	return latest, nil
}

func updateWeight(ctx context.Context, userID string, args any) (any, error) {
	rest := args.(*js.Object).Clone()
	id := rest.Get("weightId").(string)
	rest.Delete("weightId")
	entry, err := weight.Update(ctx, userID, id, rest, nil)
	if err != nil {
		return resultError(ctx, err), nil
	}
	if entry == nil {
		return js.NewObject("error", "Weight entry not found"), nil
	}
	return js.NewObject("success", true, "weightId", id), nil
}

func deleteWeight(ctx context.Context, userID string, args any) (any, error) {
	id, _ := args.(*js.Object).Get("weightId").(string)
	deleted, err := weight.Delete(ctx, userID, id)
	if err != nil {
		return nil, wrap("delete weight", err)
	}
	if !deleted {
		return js.NewObject("error", "Weight entry not found"), nil
	}
	return js.NewObject("success", true), nil
}
