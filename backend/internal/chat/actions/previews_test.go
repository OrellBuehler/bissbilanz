package actions

import (
	"context"
	"slices"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// Lines of shapes the MCP schemas reject, so no request reaches them; the
// expected ones are those of chat-previews.test.ts.
func TestLinesOfOtherShapes(t *testing.T) {
	names := map[string]string{"r": "Porridge", "f": "Vitamin D"}
	check := func(got []string, want ...string) {
		t.Helper()
		if !slices.Equal(got, want) {
			t.Errorf("got %q, want %q", got, want)
		}
	}
	check(itemLines([]any{js.NewObject("recipeId", "r")}, includedRecipeLine(names, "en"), names, "en"),
		"1. “Porridge”")
	check(stepLines([]any{"loose text"}, nil, names, "en"),
		"Steps: the current 0 are replaced by these 1:", "1. loose text")
	check(itemLines([]any{js.NewObject("foodId", "f", "food", js.NewObject("name", "Both"))},
		supplementIngredientLine(names, "en"), names, "en"), "1. “Vitamin D” food name Both")
	check(timeframeLines("all", nil, "en"), "favoriteMealTimeframes: all")
}

func TestLookupsSkipInvalidKeys(t *testing.T) {
	ctx := context.Background()
	for _, date := range []any{"today", 7.0, js.Undef} {
		if day, err := LoadDayDetails(ctx, "u", date); day != nil || err != nil {
			t.Errorf("day details of %v: %v, %v", date, day, err)
		}
	}
	for _, id := range []any{"x", js.Undef} {
		if labels, err := LoadAssistantLabels(ctx, "u", "foods", id); len(labels) != 0 || err != nil {
			t.Errorf("labels of %v: %v, %v", id, labels, err)
		}
	}
}
