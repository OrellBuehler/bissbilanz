// Package routes answers /api/foods, /api/recipes, /api/entries and
// /api/favorites.
package routes

import (
	"regexp"

	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

// Routes registers the food, recipe, diary and favorite routes.
func Routes(r *web.Router) {
	foodRoutes(r)
}

var (
	barcodePattern = regexp.MustCompile(`^\d{8,13}$`)
)
