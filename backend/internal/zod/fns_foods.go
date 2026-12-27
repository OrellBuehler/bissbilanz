package zod

import (
	"regexp"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

var httpURL = regexp.MustCompile(`^https?://`)

func relativeOrAbsoluteURL(v any) bool {
	s := str(v)
	return (strings.HasPrefix(s, "/") && !strings.HasPrefix(s, "//")) || httpURL.MatchString(s)
}

var _ = refine(
	"cf389da31ff6928434633f381c474d8f327047a9487511dccc2474076bb8ab35",
	relativeOrAbsoluteURL,
	"foodBulkItemSchema.imageUrl#1.refine")

func packageSelectsSomething(v any) bool {
	return prop(v, "all") == true || count(prop(v, "foodIds")) > 0 || count(prop(v, "recipeIds")) > 0 ||
		count(prop(v, "brands")) > 0 || count(prop(v, "labels")) > 0 || prop(v, "includeRecipes") == "all"
}

var _ = refine(
	"a2bb271201ca625c47a262e266188454c224b59fac0e25b839bcd7fb15f09d71",
	packageSelectsSomething,
	"foodPackageSelectionSchema.refine")

func batchHasLabels(v any) bool {
	labels := prop(prop(v, "payload"), "labels")
	switch prop(v, "action") {
	case "set_labels":
		_, ok := labels.([]any)
		return ok
	case "add_labels", "remove_labels":
		return count(labels) > 0
	}
	return true
}

var _ = refine(
	"531da1ba66aca3ae0688c291c9015e55649f31008cd773c3d2f65fb7f4029460",
	batchHasLabels,
	"foodBatchSchema.refine")

func duplicateRefs(v any, add func(*js.Object)) {
	for _, list := range []string{"foods", "recipes"} {
		seen := map[any]bool{}
		items, _ := prop(v, list).([]any)
		for i, item := range items {
			ref := str(prop(item, "ref"))
			if seen[ref] {
				add(custom("Duplicate ref", list, float64(i), "ref"))
			}
			seen[ref] = true
		}
	}
}

var _ = superRefine(
	"d3a7b0c15f0794a40d65424a2e9a191e3cb673100b615443f745f40b43381f06",
	duplicateRefs,
	"foodPackageManifestSchema.superRefine")

func exactlyOneAmount(v any) bool {
	return js.IsUndefined(prop(v, "servings")) != js.IsUndefined(prop(v, "grams"))
}

var _ = refine(
	"6947492b5d6b2b3501b5b0007dcd75a50e3625ac5b204be5decdaf423e171635",
	exactlyOneAmount,
	"mcp:create_recipe.includeRecipes[].refine")
