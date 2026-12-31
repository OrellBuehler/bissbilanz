package openfoodfacts

import (
	"math"
	"regexp"
	"slices"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

// Product is an Open Food Facts product, per 100 g.
type Product struct {
	Name, Brand                   string
	Calories, Protein, Carbs, Fat float64
	Fiber                         float64
	NutriScore                    *string
	NovaGroup                     *float64
	Additives                     []string
	IngredientsText, ImageURL     *string
	CategoriesTags                []string
	Quantity, ServingDescription  *string
	Barcode                       string
	// Nutrients holds every nutrient of the catalog, nil where unknown.
	Nutrients *js.Object
}

// ServingSize and ServingUnit are those of every product.
const (
	ServingSize = 100.0
	ServingUnit = "g"
)

// Object is the product as the API answers it.
func (p *Product) Object() *js.Object {
	o := js.NewObject(
		"name", p.Name,
		"brand", p.Brand,
		"servingSize", ServingSize,
		"servingUnit", ServingUnit,
		"calories", p.Calories,
		"protein", p.Protein,
		"carbs", p.Carbs,
		"fat", p.Fat,
		"fiber", p.Fiber,
		"nutriScore", p.NutriScore,
		"novaGroup", p.NovaGroup,
		"additives", p.Additives,
		"ingredientsText", p.IngredientsText,
		"imageUrl", p.ImageURL,
		"categoriesTags", p.CategoriesTags,
		"quantity", p.Quantity,
		"servingDescription", p.ServingDescription,
		"barcode", p.Barcode,
	)
	return o.Assign(p.Nutrients)
}

func (p *Product) AppendJSON(b []byte) []byte { return js.AppendJSON(b, p.Object()) }

var maxPer100g = map[string]float64{"g": 100, "mg": 100_000, "µg": 100_000_000}

const maxKcalPer100g = 1000

const maxTags = 100

func stripNul(s string) string { return strings.ReplaceAll(s, "\x00", "") }

// cleanText is nil for anything but a string.
func cleanText(v any, maxLength int) *string {
	s, ok := v.(string)
	if !ok {
		return nil
	}
	s = js.Slice(stripNul(s), 0, maxLength)
	return &s
}

func lenientTags(v any, maxLength int) []string {
	tags := []string{}
	list, _ := v.([]any)
	for _, entry := range list {
		s, ok := entry.(string)
		if !ok {
			continue
		}
		if s = stripNul(s); s != "" && js.Len(s) <= maxLength {
			tags = append(tags, s)
			if len(tags) == maxTags {
				break
			}
		}
	}
	return tags
}

var tabOrNewline = regexp.MustCompile(`[\t\n\r]`)

// imageURL is z.string().url().max(2000).
func imageURL(v any) *string {
	s, ok := v.(string)
	if !ok {
		return nil
	}
	s = js.Trim(s)
	if !weburl.CanParse(s) {
		return nil
	}
	s = tabOrNewline.ReplaceAllString(s, "")
	if js.Len(s) > 2000 {
		return nil
	}
	return &s
}

func nutriScore(v any) *string {
	if s, ok := v.(string); ok && slices.Contains([]string{"a", "b", "c", "d", "e"}, s) {
		return &s
	}
	return nil
}

// novaGroup is z.coerce.number().int().min(1).max(4), with its Number().
func novaGroup(v any, present bool) *float64 {
	if !present || v == nil {
		return nil
	}
	n := number(v)
	if n != math.Trunc(n) || n < 1 || n > 4 {
		return nil
	}
	return &n
}

// number is Number(v) of a parsed JSON value, NaN where it would throw.
func number(v any) float64 {
	switch x := v.(type) {
	case nil:
		return 0
	case bool:
		if x {
			return 1
		}
		return 0
	case float64:
		return x
	case string:
		return js.ParseNumber(x)
	case []any:
		parts := make([]string, len(x))
		for i, entry := range x {
			switch e := entry.(type) {
			case nil:
			case bool:
				parts[i] = "false"
				if e {
					parts[i] = "true"
				}
			case float64:
				parts[i] = js.NumberString(e)
			case string:
				parts[i] = e
			case []any:
				n := number(e)
				if math.IsNaN(n) {
					return n
				}
				parts[i] = js.NumberString(n)
				if len(e) == 0 {
					parts[i] = ""
				}
			default:
				return math.NaN()
			}
		}
		return js.ParseNumber(strings.Join(parts, ","))
	}
	return math.NaN()
}

func saneAmount(v any, max float64) (float64, bool) {
	f, ok := v.(float64)
	if !ok || math.IsNaN(f) || math.IsInf(f, 0) || f < 0 || f > max {
		return 0, false
	}
	return f, true
}

// parsedProduct reads what offProductSchema lets through of a product object.
func parsedProduct(p *js.Object, barcode string) *Product {
	nova, present := p.Lookup("nova_group")
	nutriments := js.NewObject()
	if record, ok := value(p, "nutriments").(*js.Object); ok {
		record.Each(func(key string, v any) {
			switch v.(type) {
			case float64, string:
				nutriments.Set(key, v)
			}
		})
	}
	amount := func(key string, max float64) float64 {
		v := value(nutriments, key)
		switch x := v.(type) {
		case nil:
			v = 0.0
		case string:
			v = js.ParseFloat(x)
		}
		f, _ := saneAmount(v, max)
		return f
	}
	text := func(key string, maxLength int) string {
		if s := cleanText(value(p, key), maxLength); s != nil {
			return *s
		}
		return ""
	}
	trimmed := func(key string) *string {
		s := cleanText(value(p, key), 100)
		if s == nil || js.Trim(*s) == "" {
			return nil
		}
		t := js.Trim(*s)
		return &t
	}

	result := &Product{
		Name:               text("product_name", 500),
		Brand:              text("brands", 500),
		Calories:           amount("energy-kcal_100g", maxKcalPer100g),
		Protein:            amount("proteins_100g", maxPer100g["g"]),
		Carbs:              amount("carbohydrates_100g", maxPer100g["g"]),
		Fat:                amount("fat_100g", maxPer100g["g"]),
		Fiber:              amount("fiber_100g", maxPer100g["g"]),
		NutriScore:         nutriScore(value(p, "nutriscore_grade")),
		NovaGroup:          novaGroup(nova, present),
		Additives:          lenientTags(value(p, "additives_tags"), 100),
		IngredientsText:    cleanText(value(p, "ingredients_text"), 10000),
		ImageURL:           imageURL(value(p, "image_front_url")),
		CategoriesTags:     lenientTags(value(p, "categories_tags"), 200),
		Quantity:           trimmed("quantity"),
		ServingDescription: trimmed("serving_size"),
		Barcode:            barcode,
	}

	extended := ExtractAll(nutriments)
	sane := js.NewObject()
	for _, n := range nutrients.All {
		if f, ok := saneAmount(value(extended, n.Key), maxPer100g[n.Unit]); ok {
			sane.Set(n.Key, f)
		} else {
			sane.Set(n.Key, nil)
		}
	}
	result.Nutrients = DropPlaceholderZeros(sane)
	return result
}

// parsed is what a product answer turned out to be: a product, none, or the
// issues of one that does not have the expected shape.
type parsed struct {
	product *Product
	issues  []string
}

func parseResponse(body any, barcode string) parsed {
	response, ok := body.(*js.Object)
	if !ok {
		return parsed{issues: []string{"(root): invalid_type"}}
	}
	status, ok := value(response, "status").(float64)
	if !ok || math.IsInf(status, 0) || math.IsNaN(status) {
		return parsed{issues: []string{"status: invalid_type"}}
	}
	if status != 1 {
		return parsed{}
	}
	product, ok := value(response, "product").(*js.Object)
	if !ok {
		return parsed{issues: []string{"(root): invalid_type"}}
	}
	return parsed{product: parsedProduct(product, barcode)}
}

// parseSearch gives the named products, none when the answer has another shape.
func parseSearch(body any) []*Product {
	response, ok := body.(*js.Object)
	if !ok {
		return []*Product{}
	}
	list, ok := value(response, "products").([]any)
	if !ok {
		return []*Product{}
	}
	products := []*Product{}
	for _, entry := range list {
		object, ok := entry.(*js.Object)
		if !ok {
			return []*Product{}
		}
		code, _ := value(object, "code").(string)
		if p := parsedProduct(object, code); p.Name != "" {
			products = append(products, p)
		}
	}
	return products
}
