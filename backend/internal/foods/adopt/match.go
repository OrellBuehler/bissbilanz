package adopt

import (
	"math"
	"slices"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/fooddata"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
	"github.com/OrellBuehler/bissbilanz/backend/internal/swissfoods"
)

// MatchFood is SwissMatchFood: what of a food decides its match.
type MatchFood struct {
	Name        string  `json:"name"`
	Brand       *string `json:"brand"`
	Barcode     *string `json:"barcode"`
	ServingSize float64 `json:"servingSize"`
	ServingUnit string  `json:"servingUnit"`
	Calories    float64 `json:"calories"`
	Protein     float64 `json:"protein"`
	Carbs       float64 `json:"carbs"`
	Fat         float64 `json:"fat"`
}

// ServingScale is swissServingScale: the factor from per 100 g to the serving,
// false for a serving not given by weight.
func ServingScale(servingSize float64, servingUnit string) (float64, bool) {
	return fooddata.ServingScale(servingSize, servingUnit)
}

func blank(s *string) bool { return s == nil || js.Trim(*s) == "" }

// IsCandidate is isSwissCandidate: only a generic food served by weight can
// take values from the Swiss database.
func IsCandidate(food MatchFood) bool {
	if !blank(food.Barcode) || !(blank(food.Brand) || swissfoods.IsSourceName(*food.Brand)) {
		return false
	}
	_, ok := ServingScale(food.ServingSize, food.ServingUnit)
	return ok
}

func segments(name string) []string {
	parts := []string{}
	for part := range strings.SplitSeq(foods.NormalizeName(name), ",") {
		if part = js.Trim(part); part != "" {
			parts = append(parts, part)
		}
	}
	return parts
}

type scored[T any] struct {
	item       T
	exact, raw bool
	extra      int
}

func isRaw(part string) bool {
	return slices.ContainsFunc(strings.FieldsFunc(part, js.IsSpace), func(word string) bool {
		return word == "roh" || word == "raw"
	})
}

func scoreName[T any](name, other string, item T) (scored[T], bool) {
	own, theirs := segments(name), segments(other)
	if len(own) == 0 || len(own) > len(theirs) {
		return scored[T]{}, false
	}
	for i, part := range own {
		if part != theirs[i] && !(foods.Similarity(part, theirs[i]) >= foods.SimilarNameThreshold) {
			return scored[T]{}, false
		}
	}
	extra := theirs[len(own):]
	return scored[T]{
		item:  item,
		exact: len(extra) == 0 && slices.Equal(own, theirs),
		raw:   slices.ContainsFunc(extra, isRaw),
		extra: len(extra),
	}, true
}

func flag(b bool) int {
	if b {
		return 1
	}
	return 0
}

func compare[T any](a, b scored[T]) int {
	if d := flag(b.exact) - flag(a.exact); d != 0 {
		return d
	}
	if d := flag(b.raw) - flag(a.raw); d != 0 {
		return d
	}
	return a.extra - b.extra
}

// byName scores the generic items whose name could be the food's, best first.
func byName[T any](name string, items []T, of func(T) (string, bool)) []scored[T] {
	out := []scored[T]{}
	for _, item := range items {
		other, generic := of(item)
		if !generic {
			continue
		}
		if s, ok := scoreName(name, other, item); ok {
			out = append(out, s)
		}
	}
	slices.SortStableFunc(out, compare[T])
	return out
}

// NameCandidates is swissNameCandidates: the matches worth loading.
func NameCandidates(name string, hits []swissfoods.Hit) []swissfoods.Hit {
	out := []swissfoods.Hit{}
	for _, s := range byName(name, hits, func(h swissfoods.Hit) (string, bool) { return h.Name, h.Generic }) {
		out = append(out, s.item)
	}
	return out
}

func nutrientsOf(record *db.SwissFoodsRow) *js.Object {
	if o, ok := record.Nutrients.(*js.Object); ok {
		return o
	}
	return js.NewObject()
}

// PickMatch is pickSwissMatch: the record that is this food, nil when none is
// a confident match.
func PickMatch(food MatchFood, records []*db.SwissFoodsRow) *db.SwissFoodsRow {
	if !IsCandidate(food) {
		return nil
	}
	scale, _ := ServingScale(food.ServingSize, food.ServingUnit)
	macros := fooddata.ServingMacros{Calories: food.Calories, Protein: food.Protein, Carbs: food.Carbs, Fat: food.Fat}
	passing := []scored[*db.SwissFoodsRow]{}
	for _, s := range byName(food.Name, records, func(r *db.SwissFoodsRow) (string, bool) { return r.Name, r.Generic }) {
		values := nutrientsOf(s.item)
		value := func(key string) *float64 {
			if n, ok := values.Get(key).(float64); ok {
				return &n
			}
			return nil
		}
		per := fooddata.Macros{Calories: value("calories"), Protein: value("protein"), Carbs: value("carbs"),
			Fat: value("fat"), Fiber: value("fiber")}
		if per.Calories != nil && fooddata.Compare(per, macros, scale).Matches {
			passing = append(passing, s)
		}
	}
	if len(passing) == 0 || (len(passing) > 1 && compare(passing[0], passing[1]) == 0) {
		return nil
	}
	return passing[0].item
}

// MergeNutrients is mergeSwissNutrients: the nutrients the food does not have,
// from the record scaled to its serving. food is the food as a JSON value.
func MergeNutrients(food *js.Object, record *db.SwissFoodsRow, scale float64) *js.Object {
	patch := js.NewObject()
	values := nutrientsOf(record)
	for _, key := range nutrients.AllKeys {
		switch have := food.Get(key).(type) {
		case nil, js.Undefined:
		case string:
			if js.Trim(have) != "" {
				continue
			}
		default:
			continue
		}
		value, ok := values.Get(key).(float64)
		if !ok || math.IsNaN(value) || math.IsInf(value, 0) || value < 0 {
			continue
		}
		patch.Set(key, js.Round(value*scale*10000)/10000)
	}
	return patch
}
