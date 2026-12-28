package mcp

import (
	"strconv"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const maxRangeDays = 366

// guardDateRange is guardDateRange: the answer for a range no query should run
// over, else nil. A day that is no date passes, as NaN compares false.
func guardDateRange(startDate, endDate string) *js.Object {
	start, startOK := js.ParseDate(startDate)
	end, endOK := js.ParseDate(endDate)
	if !startOK || !endOK {
		return nil
	}
	diff := js.Millis(end) - js.Millis(start)
	if diff < 0 {
		return js.NewObject("error", "startDate must be before endDate")
	}
	if diff > maxRangeDays*86_400_000 {
		return js.NewObject("error", "Date range exceeds maximum of "+strconv.Itoa(maxRangeDays)+" days")
	}
	return nil
}
