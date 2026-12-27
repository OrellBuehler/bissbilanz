package zod

import (
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

func startNotAfterEnd(v any) bool {
	return js.Compare(str(prop(v, "startDate")), str(prop(v, "endDate"))) <= 0
}

var _ = refine(
	"26220d6e33fe221197c04a50517530fe552c3193bf4e43a914d92c08f783d051",
	startNotAfterEnd,
	"analyticsDateRangeSchema.refine")

func atMost366Days(v any) bool {
	return parsedDates(prop(v, "startDate"), prop(v, "endDate"), func(start, end float64) bool {
		return end-start <= 366*24*60*60*1000
	})
}

var _ = refine(
	"98c055e142715e438c41d9a1db0c8522c595e2f16b08f066792eb9ff4768af22",
	atMost366Days,
	"analyticsDateRangeSchema#1.refine")

func monthOneToTwelve(v any) bool {
	parts := strings.Split(str(v), "-")
	if len(parts) < 2 {
		return false
	}
	m := js.ParseInt(parts[1])
	return m >= 1 && m <= 12
}

var _ = refine(
	"1fbba9d03c5d45cf2ba5030c321fe9504b405adc71cdcb73c923ecbdc6b44b18",
	monthOneToTwelve,
	"mcp:get_calendar_stats.month#1.refine")
