package ownership

import "github.com/OrellBuehler/bissbilanz/backend/internal/db"

// IsEatenEntry is the condition that leaves out what a supplement log wrote. It
// names food_entries and foods, which must be left-joined.
func IsEatenEntry() db.Frag {
	return db.F("(food_entries.supplement_id is null and (foods.id is null or foods.kind <> ?))", "supplement")
}
