package tasks

import (
	"context"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/claude"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/fooddata"
	"github.com/OrellBuehler/bissbilanz/backend/internal/meals"
	"github.com/OrellBuehler/bissbilanz/backend/internal/mealtypes"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
)

// userSetup is what a run and a correction both read about the task's owner.
type userSetup struct {
	timeZone  string
	mealTypes []string
	photos    []*string
	models    []string
}

func loadUserSetup(ctx context.Context, userID string, task *db.AITasksRow) (*userSetup, error) {
	timeZone, err := preferences.UserTimeZone(ctx, userID)
	if err != nil {
		return nil, err
	}
	custom, err := mealtypes.List(ctx, userID)
	if err != nil {
		return nil, err
	}
	setup := &userSetup{timeZone: timeZone, mealTypes: slices.Clone(meals.DefaultMealTypes)}
	for _, mealType := range custom {
		setup.mealTypes = append(setup.mealTypes, mealType.Name)
	}
	var urls []string
	if task.PhotoURLs != nil {
		urls = *task.PhotoURLs
	}
	if setup.photos, err = LoadPhotos(ctx, userID, urls); err != nil {
		return nil, err
	}
	return setup, nil
}

func (s *userSetup) loadModels(ctx context.Context, userID string) error {
	access, err := db.One[claude.ModelChoice](ctx, app.DB(), db.F(
		"select model, fallback_models, task_model, task_fallback_models from claude_access where user_id = ?", userID))
	if err != nil {
		return err
	}
	s.models, err = claude.LoadModelList(ctx, app.DB(), access, claude.TaskModels)
	return err
}

func countImages(content []any) int {
	count := 0
	for _, block := range content {
		if blockType(block) == "image" {
			count++
		}
	}
	return count
}

// runTools are the tools a request declares: the server tools of the model and
// the given own ones.
func runTools(model string, options claude.AssistantOptions, own func(nutrientDatabase, createFoods bool) []any) []any {
	return append(slices.Clone(claude.TaskServerTools(model, options.WebResearch)),
		own(fooddata.Configured(), options.CreateFoods)...)
}
