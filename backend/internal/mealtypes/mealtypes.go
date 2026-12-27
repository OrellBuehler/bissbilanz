// Package mealtypes is the meals a user added to the four of every account.
package mealtypes

import (
	"context"
	"errors"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

type MealType = db.CustomMealTypesRow

func columns() db.Frag { return db.CustomMealTypes.Columns("") }

func own(userID, id string) db.Frag {
	return db.Where(db.F("id = ?", id), db.F("user_id = ?", userID))
}

func List(ctx context.Context, userID string) ([]MealType, error) {
	return db.All[MealType](ctx, app.DB(), db.F(
		"select ? from custom_meal_types where user_id = ? order by sort_order", columns(), userID))
}

func Create(ctx context.Context, userID string, payload any) (*MealType, error) {
	data, invalid := zod.ParseInto[*js.Object]("mealTypeCreateSchema", payload)
	if invalid != nil {
		return nil, invalid
	}
	row := js.NewObject("userId", userID, "name", data.Get("name"), "sortOrder", data.Get("sortOrder"))
	created, err := db.One[MealType](ctx, app.DB(), db.InsertInto(db.CustomMealTypes, row).Append(db.CustomMealTypes.Returning()))
	if err == nil && created == nil {
		return nil, errors.New("Failed to create meal type")
	}
	return created, err
}

func update(ctx context.Context, q db.Q, userID, id string, data *js.Object) (*MealType, error) {
	return db.One[MealType](ctx, q, db.F("update custom_meal_types set ? ? ?",
		db.UpdateSet(db.CustomMealTypes, data), own(userID, id), db.CustomMealTypes.Returning()))
}

// Update returns nil without such a meal type. A patch with nothing in it fails.
func Update(ctx context.Context, userID, id string, payload any) (*MealType, error) {
	data, invalid := zod.ParseInto[*js.Object]("mealTypeUpdateSchema", payload)
	if invalid != nil {
		return nil, invalid
	}
	return update(ctx, app.DB(), userID, id, data)
}

// parseRename is mealTypeRenameSchema: the create schema with an optional
// sortOrder. With a name that is the update schema; without one, the create
// schema names the same issues once it has a sortOrder.
func parseRename(payload any) (*js.Object, *zod.Error) {
	if o, ok := payload.(*js.Object); ok && !o.Has("name") {
		probe := o.Clone()
		if !probe.Has("sortOrder") {
			probe.Set("sortOrder", 0.0)
		}
		return zod.ParseInto[*js.Object]("mealTypeCreateSchema", probe)
	}
	return zod.ParseInto[*js.Object]("mealTypeUpdateSchema", payload)
}

// Rename is renameMealType: everything that refers to the meal by name follows,
// except diary entries. It returns nil without such a meal type.
func Rename(ctx context.Context, userID, id string, payload any) (*MealType, error) {
	data, invalid := parseRename(payload)
	if invalid != nil {
		return nil, invalid
	}
	name := data.Get("name").(string)
	var renamed *MealType
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		current, err := db.One[string](ctx, tx, db.F("select name from custom_meal_types ?", own(userID, id)))
		if err != nil || current == nil {
			return err
		}
		if renamed, err = update(ctx, tx, userID, id, data); err != nil || *current == name {
			return err
		}
		now := clock.Now()
		for _, statement := range []db.Frag{
			db.F("update reminders set meal_type = ?, updated_at = ? where user_id = ? and kind = ? and meal_type = ?",
				name, now, userID, "meal", *current),
			db.F("update planned_meals set meal_type = ?, updated_at = ? where user_id = ? and meal_type = ?",
				name, now, userID, *current),
			db.F("update favorite_meal_timeframes set meal_type = ?, updated_at = ? where user_id = ? and custom_meal_type_id = ?",
				name, now, userID, id),
			db.F("update user_preferences set meal_order = array_replace(meal_order, ?, ?), updated_at = ? where user_id = ? and ? = any(meal_order)",
				*current, name, now, userID, *current),
		} {
			if _, err := db.Exec(ctx, tx, statement); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return renamed, nil
}

// Delete answers 409 for a meal type a favourite time window still uses.
func Delete(ctx context.Context, userID, id string) error {
	_, err := db.Exec(ctx, app.DB(), db.F("delete from custom_meal_types ?", own(userID, id)))
	if pg := db.PgError(err); pg != nil && (pg.Code == "23503" || pg.Code == "23001") {
		return api.Fail(409, "Meal type is used in favorites meal timeframes and cannot be deleted")
	}
	return err
}
