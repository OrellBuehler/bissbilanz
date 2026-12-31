// Package dayproperties is what a day carries besides its entries: the fasting
// mark, a note, water and activity.
package dayproperties

import (
	"context"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
)

type Properties struct {
	Date                   string  `json:"date" db:"date"`
	IsFastingDay           bool    `json:"isFastingDay" db:"is_fasting_day"`
	Notes                  *string `json:"notes" db:"notes"`
	WaterMl                *int    `json:"waterMl" db:"water_ml"`
	ActivityCalories       *int    `json:"activityCalories" db:"activity_calories"`
	ActivityCaloriesSource *string `json:"activityCaloriesSource" db:"activity_calories_source"`
	ActivityNote           *string `json:"activityNote" db:"activity_note"`
}

const columns = "date, is_fasting_day, notes, water_ml, activity_calories, activity_calories_source, activity_note"

// Empty reports a row that carries nothing; the source of the activity calories
// alone is no data.
func (p *Properties) Empty() bool {
	return !p.IsFastingDay && p.Notes == nil && p.WaterMl == nil && p.ActivityCalories == nil && p.ActivityNote == nil
}

// Get is nil for a day without properties.
func Get(ctx context.Context, userID, date string) (*Properties, error) {
	return db.One[Properties](ctx, app.DB(), db.F(
		"select ? from day_properties where user_id = ? and date = ? limit 1", db.Raw(columns), userID, date))
}

func Range(ctx context.Context, userID, startDate, endDate string) ([]Properties, error) {
	return db.All[Properties](ctx, app.DB(), db.F(
		"select ? from day_properties where user_id = ? and date >= ? and date <= ?",
		db.Raw(columns), userID, startDate, endDate))
}

// Set stores a patch checked by dayPropertiesSetSchema, without its date: a
// missing key keeps the stored value, null clears it. It returns nil when a
// newer edit is stored.
func Set(ctx context.Context, userID, date string, patch *js.Object, editedAt *time.Time) (*Properties, error) {
	stamp := lww.Stamp(editedAt)
	changes := js.NewObject()
	for _, key := range []string{"isFastingDay", "notes", "waterMl", "activityCalories", "activityCaloriesSource", "activityNote"} {
		if v, ok := patch.Lookup(key); ok {
			changes.Set(key, v)
		}
	}
	// Activity calories set without a source were edited by hand; clearing them
	// clears the source.
	if v, ok := changes.Lookup("activityCalories"); ok && !changes.Has("activityCaloriesSource") {
		if v == nil {
			changes.Set("activityCaloriesSource", nil)
		} else {
			changes.Set("activityCaloriesSource", "manual")
		}
	}
	row := js.NewObject("userId", userID, "date", date, "isFastingDay", false).Assign(changes).Set("updatedAt", stamp)
	set := changes.Clone().Set("updatedAt", stamp)
	stored, err := db.One[Properties](ctx, app.DB(), db.InsertInto(db.DayProperties, row).Append(
		db.F("on conflict (user_id, date) do update set ?", db.UpdateSet(db.DayProperties, set)),
		db.Where(lww.Guard("day_properties.updated_at", editedAt)),
		db.F("returning ?", db.Raw(columns))))
	if err != nil || stored == nil {
		return nil, err
	}
	// The server holds the merge, so it drops a day that carries nothing, guarded
	// on the stamp so that a later edit stays.
	if stored.Empty() {
		if _, err := db.Exec(ctx, app.DB(), db.F(
			"delete from day_properties where user_id = ? and date = ? and updated_at = ?", userID, date, stamp)); err != nil {
			return nil, err
		}
	}
	return stored, nil
}

type DeleteResult string

const (
	Deleted DeleteResult = "deleted"
	Missing DeleteResult = "missing"
	Stale   DeleteResult = "stale"
)

// Delete loses against an edit newer than the client's time.
func Delete(ctx context.Context, userID, date string, editedAt *time.Time) (DeleteResult, error) {
	if at := lww.Clamp(editedAt); at != nil {
		stored, err := db.One[*time.Time](ctx, app.DB(), db.F(
			"select updated_at from day_properties where user_id = ? and date = ? limit 1", userID, date))
		if err != nil {
			return "", err
		}
		if stored != nil && *stored != nil && (*stored).After(*at) {
			return Stale, nil
		}
	}
	n, err := db.Exec(ctx, app.DB(), db.F("delete from day_properties where user_id = ? and date = ?", userID, date))
	if err != nil {
		return "", err
	}
	if n == 0 {
		return Missing, nil
	}
	return Deleted, nil
}

func dates(ctx context.Context, f db.Frag) (map[string]bool, error) {
	rows, err := db.All[string](ctx, app.DB(), f)
	if err != nil {
		return nil, err
	}
	set := make(map[string]bool, len(rows))
	for _, date := range rows {
		set[date] = true
	}
	return set, nil
}

// FastingDays are the days of a range marked as fasting days.
func FastingDays(ctx context.Context, userID, startDate, endDate string) (map[string]bool, error) {
	return dates(ctx, db.F(
		"select date from day_properties where user_id = ? and is_fasting_day = ? and date >= ? and date <= ?",
		userID, true, startDate, endDate))
}

// FastingDaysForDates is getFastingDaysForDates.
func FastingDaysForDates(ctx context.Context, userID string, days []string) (map[string]bool, error) {
	if len(days) == 0 {
		return map[string]bool{}, nil
	}
	return dates(ctx, db.F("select date from day_properties where user_id = ? and is_fasting_day = ? and ?",
		userID, true, db.In(db.Raw("date"), days)))
}

// NotedDays are the days of a range with a note that is not blank.
func NotedDays(ctx context.Context, userID, startDate, endDate string) ([]string, error) {
	return db.All[string](ctx, app.DB(), db.F(
		"select date from day_properties where user_id = ? and notes is not null and btrim(notes) <> ? and date >= ? and date <= ?",
		userID, "", startDate, endDate))
}
