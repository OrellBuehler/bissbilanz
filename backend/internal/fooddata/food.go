// Package fooddata is $lib/server/fooddata-central.ts: lookups in USDA
// FoodData Central and the comparison of a record with a food.
package fooddata

import (
	"math"
	"slices"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
)

const SourceName = "USDA FoodData Central"

var DataTypes = []string{"Foundation", "SR Legacy", "Survey (FNDDS)"}

func preferred(dataType string) bool { return dataType == "Foundation" || dataType == "SR Legacy" }

// NutrientIDs names, in this order, the records' nutrients behind each key.
var NutrientIDs = []struct {
	Key string
	IDs []float64
}{
	{"saturatedFat", []float64{1258}},
	{"monounsaturatedFat", []float64{1292}},
	{"polyunsaturatedFat", []float64{1293}},
	{"transFat", []float64{1257}},
	{"cholesterol", []float64{1253}},
	{"sugar", []float64{2000, 1063}},
	{"addedSugars", []float64{1235}},
	{"sugarAlcohols", []float64{1086}},
	{"starch", []float64{1009}},
	{"sodium", []float64{1093}},
	{"potassium", []float64{1092}},
	{"calcium", []float64{1087}},
	{"iron", []float64{1089}},
	{"magnesium", []float64{1090}},
	{"phosphorus", []float64{1091}},
	{"zinc", []float64{1095}},
	{"copper", []float64{1098}},
	{"manganese", []float64{1101}},
	{"selenium", []float64{1103}},
	{"iodine", []float64{1100}},
	{"fluoride", []float64{1099}},
	{"chromium", []float64{1096}},
	{"molybdenum", []float64{1102}},
	{"chloride", []float64{1088}},
	{"vitaminA", []float64{1106}},
	{"vitaminC", []float64{1162}},
	{"vitaminD", []float64{1114}},
	{"vitaminE", []float64{1109}},
	{"vitaminK", []float64{1185}},
	{"vitaminB1", []float64{1165}},
	{"vitaminB2", []float64{1166}},
	{"vitaminB3", []float64{1167}},
	{"vitaminB5", []float64{1170}},
	{"vitaminB6", []float64{1175}},
	{"vitaminB7", []float64{1176}},
	{"vitaminB9", []float64{1190, 1177}},
	{"vitaminB12", []float64{1178}},
	{"caffeine", []float64{1057}},
	{"alcohol", []float64{1018}},
	{"water", []float64{1051}},
	{"salt", []float64{1149}},
}

var (
	energyKcalIDs = []float64{1008, 2048, 2047}
	proteinIDs    = []float64{1003}
	carbsIDs      = []float64{1005, 1050}
	fatIDs        = []float64{1004, 1085}
	fiberIDs      = []float64{1079, 2033}
)

var milligramsPerUnit = map[string]float64{
	"g": 1000, "mg": 1, "ug": 0.001, "mcg": 0.001, "µg": 0.001, "μg": 0.001,
}

var unitByKey = func() map[string]string {
	units := map[string]string{}
	for _, n := range nutrients.All {
		units[n.Key] = n.Unit
	}
	return units
}()

func round(value float64, places int) float64 {
	factor := math.Pow(10, float64(places))
	return js.Round(value*factor) / factor
}

// ConvertAmount is convertNutrientAmount; false where that gives null.
func ConvertAmount(amount float64, from, to string) (float64, bool) {
	source, known := milligramsPerUnit[js.ToLower(js.Trim(from))]
	target, ok := milligramsPerUnit[to]
	if !known || !ok || math.IsNaN(amount) || math.IsInf(amount, 0) || amount < 0 {
		return 0, false
	}
	return round(amount*source/target, 6), true
}

// Macros are per 100 g, nil where the record has no value.
type Macros struct {
	Calories *float64 `json:"calories"`
	Protein  *float64 `json:"protein"`
	Carbs    *float64 `json:"carbs"`
	Fat      *float64 `json:"fat"`
	Fiber    *float64 `json:"fiber"`
}

// Food is a record of the database.
type Food struct {
	FDCID       float64 `json:"fdcId"`
	Description string  `json:"description"`
	DataType    string  `json:"dataType"`
	Per100g     Macros  `json:"per100g"`
	// Nutrients maps nutrient keys to amounts per 100 g.
	Nutrients *js.Object `json:"nutrients"`
}

type row struct {
	unit   string
	amount float64
}

type record struct {
	id                    float64
	description, dataType string
	nutrients             []any
}

func field(o *js.Object, key string) any {
	v, _ := o.Lookup(key)
	return v
}

func finite(v any) (float64, bool) {
	f, ok := v.(float64)
	return f, ok && !math.IsNaN(f) && !math.IsInf(f, 0)
}

// rowOf reads a nutrient of a search result or of a record's detail.
func rowOf(item any) (float64, row, bool) {
	o, ok := item.(*js.Object)
	if !ok {
		return 0, row{}, false
	}
	id, hasID := finite(field(o, "nutrientId"))
	unit, hasUnit := field(o, "unitName").(string)
	amount, hasAmount := finite(field(o, "value"))
	if hasID && hasUnit && hasAmount {
		return id, row{unit, amount}, true
	}
	nutrient, ok := field(o, "nutrient").(*js.Object)
	if !ok {
		return 0, row{}, false
	}
	id, hasID = finite(field(nutrient, "id"))
	unit, hasUnit = field(nutrient, "unitName").(string)
	amount, hasAmount = finite(field(o, "amount"))
	return id, row{unit, amount}, hasID && hasUnit && hasAmount
}

// parseRecord is recordSchema; the issues name the fields that do not fit.
func parseRecord(v any, path string) (record, []string) {
	o, ok := v.(*js.Object)
	if !ok {
		return record{}, []string{strings.TrimSuffix(path, ".") + ": invalid_type"}
	}
	var r record
	var issues []string
	issue := func(name string) { issues = append(issues, path+name+": invalid_type") }
	if r.id, ok = finite(field(o, "fdcId")); !ok || !js.IsSafeInteger(r.id) {
		issue("fdcId")
	}
	if r.description, ok = field(o, "description").(string); !ok {
		issue("description")
	}
	if r.dataType, ok = field(o, "dataType").(string); !ok {
		issue("dataType")
	}
	if list, present := o.Lookup("foodNutrients"); present {
		if r.nutrients, ok = list.([]any); !ok {
			issue("foodNutrients")
		}
	}
	return r, issues
}

func toFood(r record) *Food {
	byID := map[float64]row{}
	for _, item := range r.nutrients {
		if id, found, ok := rowOf(item); ok {
			if _, known := byID[id]; !known {
				byID[id] = found
			}
		}
	}
	first := func(ids []float64, unit string) *float64 {
		for _, id := range ids {
			if found, ok := byID[id]; ok {
				if value, ok := ConvertAmount(found.amount, found.unit, unit); ok {
					return &value
				}
			}
		}
		return nil
	}
	var calories *float64
	for _, id := range energyKcalIDs {
		if found, ok := byID[id]; ok && js.ToLower(js.Trim(found.unit)) == "kcal" && found.amount >= 0 {
			calories = &found.amount
			break
		}
	}
	values := js.NewObject()
	for _, n := range NutrientIDs {
		if unit := unitByKey[n.Key]; unit != "" {
			if value := first(n.IDs, unit); value != nil {
				values.Set(n.Key, *value)
			}
		}
	}
	return &Food{
		FDCID:       r.id,
		Description: r.description,
		DataType:    r.dataType,
		Per100g: Macros{
			Calories: calories,
			Protein:  first(proteinIDs, "g"),
			Carbs:    first(carbsIDs, "g"),
			Fat:      first(fatIDs, "g"),
			Fiber:    first(fiberIDs, "g"),
		},
		Nutrients: values,
	}
}

// ServingScale is how many times 100 g a serving is, false unless it has a mass.
func ServingScale(servingSize float64, servingUnit string) (float64, bool) {
	return nutrition.Per100Scale(servingSize, servingUnit, "mass")
}

// ScaleNutrients gives the record's nutrients for one serving.
func ScaleNutrients(food *Food, scale float64) *js.Object {
	out := js.NewObject()
	food.Nutrients.Each(func(key string, value any) {
		amount, _ := value.(float64)
		out.Set(key, round(amount*scale, 4))
	})
	return out
}

// ServingMacros are a food's own values for one serving.
type ServingMacros struct {
	Calories float64 `json:"calories"`
	Protein  float64 `json:"protein"`
	Carbs    float64 `json:"carbs"`
	Fat      float64 `json:"fat"`
}

type Comparison struct {
	Matches          bool       `json:"matches"`
	Mismatched       []string   `json:"mismatched"`
	RecordPerServing *js.Object `json:"recordPerServing"`
}

const (
	calorieFloorKcal = 10
	calorieShare     = 0.25
	macroFloorG      = 1
	macroEnergyShare = 0.15
)

// Compare holds a record against a food at the given serving scale.
func Compare(per Macros, food ServingMacros, scale float64) Comparison {
	at := func(value *float64) *float64 {
		if value == nil {
			return nil
		}
		scaled := *value * scale
		return &scaled
	}
	calories, protein, carbs, fat, fiber := at(per.Calories), at(per.Protein), at(per.Carbs), at(per.Fat), at(per.Fiber)
	var netCarbs *float64
	if carbs != nil && fiber != nil {
		net := math.Max(0, *carbs-*fiber)
		netCarbs = &net
	}
	mismatched := []string{}
	var expectedCalories float64
	if calories != nil {
		expectedCalories = *calories
		if math.Abs(food.Calories-*calories) > math.Max(calorieFloorKcal, calorieShare**calories) {
			mismatched = append(mismatched, "calories")
		}
	}
	energy := math.Max(food.Calories, expectedCalories)
	for _, macro := range []struct {
		name  string
		high  *float64
		value float64
		kcal  float64
	}{{"protein", protein, food.Protein, 4}, {"carbs", carbs, food.Carbs, 4}, {"fat", fat, food.Fat, 9}} {
		if macro.high == nil {
			continue
		}
		high := *macro.high
		low := high
		if macro.name == "carbs" && netCarbs != nil {
			low = *netCarbs
		}
		var gap float64
		switch {
		case macro.value < low:
			gap = low - macro.value
		case macro.value > high:
			gap = macro.value - high
		}
		if gap > math.Max(macroFloorG, macroEnergyShare*energy/macro.kcal) {
			mismatched = append(mismatched, macro.name)
		}
	}
	shown := js.NewObject()
	for _, v := range []struct {
		key    string
		value  *float64
		places int
	}{{"calories", calories, 0}, {"protein", protein, 1}, {"carbs", carbs, 1}, {"fat", fat, 1},
		{"fiber", fiber, 1}, {"carbsWithoutFiber", netCarbs, 1}} {
		if v.value != nil {
			shown.Set(v.key, round(*v.value, v.places))
		}
	}
	return Comparison{Matches: len(mismatched) == 0, Mismatched: mismatched, RecordPerServing: shown}
}

func isDataType(dataType string) bool { return slices.Contains(DataTypes, dataType) }
