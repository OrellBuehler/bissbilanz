package nutrition

import (
	"math"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// RecipeScaleFactor is the share of a recipe an amount of servings or grams is.
func RecipeScaleFactor(totalServings float64, cookedWeight *float64, amount float64, mode string) (float64, bool) {
	divisor := &totalServings
	if mode != "servings" {
		divisor = cookedWeight
	}
	if !(amount > 0) || divisor == nil || !(*divisor > 0) {
		return 0, false
	}
	return amount / *divisor, true
}

func ScaleQuantity(quantity, factor float64) float64 {
	return math.Max(0.01, js.Round(quantity*factor*100)/100)
}
