package mcp

import (
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/meals"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

var mealTypes = meals.DefaultMealTypes

// promptArgs are the arguments of a prompt, all of them strings.
type promptArgs struct{ o *js.Object }

func (a promptArgs) get(key string) (string, bool) {
	v, ok := a.o.Get(key).(string)
	return v, ok
}

// value is the argument, or "" without it.
func (a promptArgs) value(key string) string {
	v, _ := a.get(key)
	return v
}

// or is `argument ?? fallback`.
func (a promptArgs) or(key, fallback string) string {
	if v, ok := a.get(key); ok {
		return v
	}
	return fallback
}

// when is `argument ? text : ”`.
func (a promptArgs) when(key, before, after string) string {
	if v := a.value(key); v != "" {
		return before + v + after
	}
	return ""
}

var prompts = map[string]func(promptArgs) []string{
	"log_meal":         logMeal,
	"daily_review":     dailyReview,
	"label_foods":      labelFoods,
	"process_ai_tasks": processAITasks,
	"weekly_review":    weeklyReview,
	"meal_plan":        mealPlan,
}

// prompt answers prompts/get, or with the message of its McpError.
func prompt(name string, raw any) (*js.Object, int, string) {
	if listed("prompts", name) == nil {
		if isInherited(name) {
			return nil, 2, "Prompt " + name + " disabled"
		}
		return nil, 2, "Prompt " + name + " not found"
	}
	args, order := promptArgs{js.NewObject()}, 2
	if schema := "mcp-prompt:" + name; zod.Has(schema) {
		if js.IsUndefined(raw) {
			raw = js.NewObject()
		}
		parsed, invalid := zod.Parse(schema, raw)
		if invalid != nil {
			return nil, 3, "Invalid arguments for prompt " + name + ": " + invalid.MCPMessage()
		}
		args.o, order = parsed.(*js.Object), 4
	}
	content := js.NewObject("type", "text", "text", strings.Join(prompts[name](args), "\n"))
	message := js.NewObject("role", "user", "content", content)
	return js.NewObject("messages", []any{message}), order, ""
}
