package mcp

import (
	"strconv"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const maxRangeDays = 366

// guardDateRange is the answer for a range that is backwards or too long, nil
// for any other, one with a day that cannot be read included.
func guardDateRange(startDate, endDate string) any {
	start, okStart := js.ParseDate(startDate)
	end, okEnd := js.ParseDate(endDate)
	if !okStart || !okEnd {
		return nil
	}
	switch diff := js.Millis(end) - js.Millis(start); {
	case diff < 0:
		return js.NewObject("error", "startDate must be before endDate")
	case diff > maxRangeDays*86_400_000:
		return js.NewObject("error", "Date range exceeds maximum of "+strconv.Itoa(maxRangeDays)+" days")
	}
	return nil
}
