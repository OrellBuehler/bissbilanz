package claude

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
)

// AssistantOptions are what a user lets the server-side assistant do; each
// option shapes its system prompt or tool list.
type AssistantOptions struct {
	ResearchNutrients bool `json:"researchNutrients"`
	WebResearch       bool `json:"webResearch"`
	RealServings      bool `json:"realServings"`
	CreateFoods       bool `json:"createFoods"`
}

// DefaultAssistantOptions is DEFAULT_ASSISTANT_OPTIONS.
var DefaultAssistantOptions = AssistantOptions{ResearchNutrients: true, WebResearch: true, RealServings: true, CreateFoods: true}

// AssistantOptionColumns selects the options from user_preferences under the
// names of AssistantOptionsRow.
const AssistantOptionColumns = `ai_research_nutrients as research_nutrients, ai_web_research as web_research, ` +
	`ai_real_servings as real_servings, ai_task_create_foods as create_foods`

// AssistantOptionsRow is a row of AssistantOptionColumns, with nil for a user
// without preferences.
type AssistantOptionsRow struct {
	ResearchNutrients *bool `db:"research_nutrients"`
	WebResearch       *bool `db:"web_research"`
	RealServings      *bool `db:"real_servings"`
	CreateFoods       *bool `db:"create_foods"`
}

// ResolveAssistantOptions is resolveAssistantOptions; row may be nil.
func ResolveAssistantOptions(row *AssistantOptionsRow) AssistantOptions {
	out := DefaultAssistantOptions
	if row == nil {
		return out
	}
	set := func(to *bool, value *bool) {
		if value != nil {
			*to = *value
		}
	}
	set(&out.ResearchNutrients, row.ResearchNutrients)
	set(&out.WebResearch, row.WebResearch)
	set(&out.RealServings, row.RealServings)
	set(&out.CreateFoods, row.CreateFoods)
	return out
}

// LoadAssistantOptions is loadAssistantOptions.
func LoadAssistantOptions(ctx context.Context, userID string) (AssistantOptions, error) {
	row, err := db.One[AssistantOptionsRow](ctx, app.DB(), db.F(
		"select "+AssistantOptionColumns+" from user_preferences where user_id = ?", userID))
	return ResolveAssistantOptions(row), err
}
