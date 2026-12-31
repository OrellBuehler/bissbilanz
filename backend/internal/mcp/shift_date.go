package mcp

import (
	"errors"

	"github.com/OrellBuehler/bissbilanz/backend/internal/dates"
)

// shiftDate is shiftDate for a day nobody has checked: the original throws a
// RangeError for one that cannot be read.
func shiftDate(date string, days int) (string, error) {
	if _, ok := dates.Parse(date); !ok {
		return "", errors.New("Invalid time value")
	}
	return dates.Shift(date, days), nil
}
