package zod

import (
	"strconv"

	"github.com/OrellBuehler/bissbilanz/backend/internal/intl"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
)

func nutrientKey(v any) bool { return nutrients.IsKey(str(v)) }

var _ = refine(
	"680f40e2652e47907487fb2171a70fdaefcf0d873141a945c957b03593062ab6",
	nutrientKey,
	"preferencesUpdateSchema.visibleNutrients[].refine")

func customReferences(v any, add func(*js.Object)) {
	values, _ := v.(*js.Object)
	if values.Len() > len(nutrients.ReferenceKeys) {
		add(custom("At most " + strconv.Itoa(len(nutrients.ReferenceKeys)) + " values"))
		return
	}
	for _, key := range values.Keys() {
		value, _ := toNumber(values.Get(key))
		max, ok := nutrients.CustomReferenceMax(key)
		if !ok {
			add(customAt("Unknown nutrient key", key))
		} else if value > max {
			add(customAt("At most "+js.NumberString(max), key))
		}
	}
}

var _ = superRefine(
	"a1a187d5edb4039e6029e5ef5ccb6b7e0048ee680a80bc9783d0ad4b1cd31b1c",
	customReferences,
	"preferencesUpdateSchema.customNutrientReferences.superRefine")

func timeZone(v any) bool { return intl.IsTimeZone(str(v)) }

var _ = refine(
	"b87fdb4658025fd8f14143ff3c99da8b54f5053285380db0ffcdded3792cc8f8",
	timeZone,
	"preferencesUpdateSchema.timeZone#1.refine")
