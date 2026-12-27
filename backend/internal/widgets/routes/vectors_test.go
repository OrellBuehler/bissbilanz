package routes

import (
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/day"
	"github.com/OrellBuehler/bissbilanz/backend/internal/dayproperties"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/mcp"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func TestVectors(t *testing.T) {
	vectors.Replay(t, "status", func(args vectors.Args) (any, error) {
		in := args.Values()[0].(*js.Object)
		var input struct {
			Entries []struct {
				Calories, Protein, Carbs, Fat, Fiber, Servings float64
				MealType                                       string
			}
			DayProperties *dayproperties.Properties
			Preferences   *struct {
				ActivityGoalAdjustment bool
				ActivityCreditPercent  float64
			}
		}
		args.Into(&input)
		entries := []mcp.StatusEntry{}
		for _, e := range input.Entries {
			entries = append(entries, mcp.StatusEntry(e))
		}
		goals, _ := in.Get("goals").(*js.Object)
		var adjustment *day.ActivityAdjustment
		if p := input.Preferences; p != nil {
			adjustment = &day.ActivityAdjustment{Enabled: p.ActivityGoalAdjustment, CreditPercent: p.ActivityCreditPercent}
		}
		return mcp.FormatDailyStatus(entries, goals, input.DayProperties, adjustment), nil
	})
}
