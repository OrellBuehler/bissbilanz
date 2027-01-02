package signin

import (
	"context"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/images"
)

// DeleteAccount removes the user, every row they own and their image files.
func DeleteAccount(ctx context.Context, userID string) error {
	var filenames []string
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		// Going by the image addresses of foods and recipes would be unsafe: a row
		// can carry the address of another user's image.
		owned, err := db.All[string](ctx, tx, db.F("select filename from uploads where user_id = ?", userID))
		if err != nil {
			return err
		}
		// Foods and recipes are referenced with ON DELETE RESTRICT, so the order matters.
		for _, stmt := range []db.Frag{
			db.F("delete from food_entries where user_id = ?", userID),
			db.F("delete from recipes where user_id = ?", userID),
			db.F("delete from supplements where user_id = ?", userID),
			db.F("delete from foods where user_id = ?", userID),
			db.F("delete from users where id = ?", userID),
		} {
			if _, err := db.Exec(ctx, tx, stmt); err != nil {
				return err
			}
		}
		filenames = nil
		for _, filename := range owned {
			if name, ok := images.UploadFilename("/uploads/" + filename); ok && !slices.Contains(filenames, name) {
				filenames = append(filenames, name)
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	images.DropUploadFiles(ctx, filenames)
	return nil
}

// DataRange is the earliest and latest dated row of a user, nil without any.
type DataRange struct {
	Earliest *string `json:"earliest" db:"earliest"`
	Latest   *string `json:"latest" db:"latest"`
}

// AccountDataRange cannot go by users.createdAt: dates are chosen by the client.
func AccountDataRange(ctx context.Context, userID string) (DataRange, error) {
	var out DataRange
	for _, source := range []struct{ table, column string }{
		{"food_entries", "date"}, {"sleep_entries", "entry_date"}, {"weight_entries", "entry_date"}, {"day_properties", "date"},
		{"training_sessions", "date"}, {"training_measurements", "date"},
	} {
		bounds, err := db.One[DataRange](ctx, app.DB(), db.F(
			"select min("+source.column+") as earliest, max("+source.column+") as latest from "+source.table+" where user_id = ?", userID))
		if err != nil {
			return DataRange{}, err
		}
		if bounds.Earliest != nil && (out.Earliest == nil || *bounds.Earliest < *out.Earliest) {
			out.Earliest = bounds.Earliest
		}
		if bounds.Latest != nil && (out.Latest == nil || *bounds.Latest > *out.Latest) {
			out.Latest = bounds.Latest
		}
	}
	return out, nil
}
