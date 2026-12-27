package recap

import (
	"strconv"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const FirstRecapYear = 2026

// UnlocksOn and SettlesOn are recapUnlocksOn and recapSettlesOn.
func UnlocksOn(year int) string { return strconv.Itoa(year) + "-12-31" }
func SettlesOn(year int) string { return strconv.Itoa(year+1) + "-01-07" }

// IsUnlocked is isRecapUnlocked.
func IsUnlocked(year int, today string) bool {
	return year >= FirstRecapYear && js.Compare(today, UnlocksOn(year)) >= 0
}

// IsSettled is isRecapSettled.
func IsSettled(year int, today string) bool { return js.Compare(today, SettlesOn(year)) > 0 }

// Announced is announcedRecapYear.
func Announced(today string) (int, bool) {
	year := int(js.ParseNumber(js.Slice(today, 0, 4)))
	if IsUnlocked(year, today) {
		return year, true
	}
	if js.Slice(today, 5, 7) == "01" && year-1 >= FirstRecapYear {
		return year - 1, true
	}
	return 0, false
}
