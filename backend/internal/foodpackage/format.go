// Package foodpackage is the .bissbilanz file, a zip of foods and recipes to
// share: its export, the preview and import of one, and the import of plain food
// rows.
package foodpackage

import (
	"strings"

	"golang.org/x/text/unicode/norm"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const (
	packageFormat  = "bissbilanz.food-package"
	packageVersion = 1
	manifestName   = "bissbilanz-foods.json"
	extension      = ".bissbilanz"

	maxPackageBytes = 200 * 1024 * 1024
	maxExportBytes  = 50 * 1024 * 1024
	maxFoods        = 25000
	maxRecipes      = 1000
	maxRecipeSteps  = 50
	maxManifest     = 40 * 1024 * 1024
	maxImageEntry   = 5 * 1024 * 1024
	// maxInflated bounds the images held in memory at once, one batch.
	maxInflated   = 300 * 1024 * 1024
	maxZipEntries = maxFoods + maxRecipes*(1+maxRecipeSteps) + 16

	maxThumbnails   = 300
	maxSamples      = 50
	maxPreviewItems = 2000
	maxIssues       = 100
)

func tooLarge() error {
	return &api.Error{
		Status:  400,
		Message: "File must be " + js.NumberString(maxPackageBytes/1024/1024) + "MB or smaller",
		Details: js.NewObject("code", []any{"package_too_large"}, "maxBytes", []any{js.NumberString(maxPackageBytes)}),
	}
}

// normalize is the identity of a name: case, accents and whitespace aside.
func normalize(value string) string {
	words := strings.FieldsFunc(js.ToLower(value), js.IsSpace)
	return strings.Map(func(r rune) rune {
		if r >= 0x300 && r <= 0x36f {
			return -1
		}
		return r
	}, norm.NFD.String(strings.Join(words, " ")))
}

func foodKey(name string, brand *string) string {
	return normalize(name) + "\x00" + normalize(deref(brand))
}

func trimmed(value *string) *string {
	if value == nil {
		return nil
	}
	if t := js.Trim(*value); t != "" {
		return &t
	}
	return nil
}

func deref(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}

func capped[T any](items []T, max int) []T { return items[:min(len(items), max)] }

// collect runs a lookup for each thousand of values and joins the results.
func collect[T any](values []string, run func(part []string) ([]T, error)) ([]T, error) {
	var out []T
	for i := 0; i < len(values); i += 1000 {
		part, err := run(values[i:min(i+1000, len(values))])
		if err != nil {
			return nil, err
		}
		out = append(out, part...)
	}
	return out, nil
}

func unique(values []string) []string {
	seen := make(map[string]bool, len(values))
	var out []string
	for _, v := range values {
		if !seen[v] {
			seen[v] = true
			out = append(out, v)
		}
	}
	return out
}
