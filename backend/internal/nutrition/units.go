package nutrition

import "slices"

type unit struct {
	dimension    string
	unitsPerBase float64
}

// Units are the serving units in the order of the API's enum.
var Units = []string{"g", "kg", "ml", "cl", "l", "oz", "lb", "fl_oz", "cup", "tbsp", "tsp"}

var unitBase = map[string]unit{
	"g":     {"mass", 1},
	"kg":    {"mass", 1000},
	"oz":    {"mass", 28.349523125},
	"lb":    {"mass", 453.59237},
	"ml":    {"volume", 1},
	"cl":    {"volume", 10},
	"l":     {"volume", 1000},
	"fl_oz": {"volume", 29.5735295625},
	"cup":   {"volume", 240},
	"tbsp":  {"volume", 15},
	"tsp":   {"volume", 5},
}

func IsUnit(name string) bool { return unitBase[name].dimension != "" }

// Dimension is mass or volume.
func Dimension(unit string) string { return unitBase[unit].dimension }

func SameDimension(a, b string) bool { return Dimension(a) == Dimension(b) }

// BaseUnits is a quantity in grams or milliliters.
func BaseUnits(quantity float64, unit string) float64 { return quantity * unitBase[unit].unitsPerBase }

// ConversionFactor turns an amount in from into one in to; false between mass and volume.
func ConversionFactor(from, to string) (float64, bool) {
	if !SameDimension(from, to) {
		return 0, false
	}
	return unitBase[from].unitsPerBase / unitBase[to].unitsPerBase, true
}

// Per100Scale is the factor from values per 100 g or ml to one serving.
func Per100Scale(servingSize float64, servingUnit string, dimensions ...string) (float64, bool) {
	if servingUnit == "cup" || servingUnit == "tbsp" || servingUnit == "tsp" || !(servingSize > 0) {
		return 0, false
	}
	dimension := Dimension(servingUnit)
	if !slices.Contains(dimensions, dimension) {
		return 0, false
	}
	base := "ml"
	if dimension == "mass" {
		base = "g"
	}
	factor, ok := ConversionFactor(servingUnit, base)
	return servingSize * factor / 100, ok
}

// ConvertQuantity is convertQuantityForMacros: units that do not convert count as equal.
func ConvertQuantity(quantity float64, from, to string) float64 {
	if factor, ok := ConversionFactor(from, to); ok {
		return quantity * factor
	}
	return quantity
}
