package day

import "slices"

var allSections = []string{
	"fasting", "water", "activity", "notes", "day-properties", "chart", "streaks", "favorites",
	"recipe-suggestions", "supplements", "weight", "meal-breakdown", "top-foods", "sleep", "summary", "daylog",
}

// The workout card: kept where the user put it, never added.
const trainingSection = "training"

// Sections that go first when a stored order predates them; every other new one
// goes before the day log.
var leadingSections = []string{"fasting", "day-properties"}

// The cards that used to be the one "day-properties" card, which stays in the
// order for older clients.
var dayDetailSections = []string{"water", "activity", "notes"}

// NormalizeSectionOrder is normalizeSectionOrder.
func NormalizeSectionOrder(order []string) []string {
	result := []string{}
	for _, key := range order {
		if (slices.Contains(allSections, key) || key == trainingSection) && !slices.Contains(result, key) {
			result = append(result, key)
		}
	}
	leadingAt := 0
	for _, key := range allSections {
		if slices.Contains(result, key) {
			continue
		}
		detail := slices.Contains(dayDetailSections, key)
		if detail {
			if anchor := slices.Index(result, "day-properties"); anchor >= 0 {
				result = slices.Insert(result, anchor, key)
				continue
			}
		}
		if detail || slices.Contains(leadingSections, key) {
			result = slices.Insert(result, leadingAt, key)
			leadingAt++
			continue
		}
		if daylog := slices.Index(result, "daylog"); daylog >= 0 {
			result = slices.Insert(result, daylog, key)
		} else {
			result = append(result, key)
		}
	}
	return result
}

// DefaultSectionOrders are the orders an account can start with: the column
// default and the preferences default.
var DefaultSectionOrders = [][]string{
	{"chart", "favorites", "supplements", "weight", "daylog"},
	{
		"fasting", "water", "activity", "notes", "day-properties", "chart", "favorites", "recipe-suggestions",
		"supplements", "weight", "meal-breakdown", "top-foods", "sleep", "summary", "daylog",
	},
}

// TodaySectionOrder puts the meals after the headline unless the user arranged
// the sections.
func TodaySectionOrder(order []string) []string {
	normalized := NormalizeSectionOrder(order)
	untouched := slices.ContainsFunc(DefaultSectionOrders, func(defaults []string) bool {
		return slices.Equal(NormalizeSectionOrder(defaults), normalized)
	})
	if !untouched {
		return normalized
	}
	out := []string{"daylog"}
	for _, key := range normalized {
		if key != "daylog" {
			out = append(out, key)
		}
	}
	return out
}
