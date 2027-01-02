package foods

import (
	"context"
	"log"
	"regexp"
	"slices"
	"strings"

	"golang.org/x/text/unicode/norm"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
)

// DuplicateFood is what names a food in a duplicate group.
type DuplicateFood struct {
	ID      string  `json:"id" db:"id"`
	Name    string  `json:"name" db:"name"`
	Brand   *string `json:"brand" db:"brand"`
	Barcode *string `json:"barcode" db:"barcode"`
}

// MacroRow is a food with what the similarity strategy compares.
type MacroRow struct {
	DuplicateFood
	ServingSize float64 `json:"servingSize" db:"serving_size"`
	ServingUnit string  `json:"servingUnit" db:"serving_unit"`
	Calories    float64 `json:"calories" db:"calories"`
	Protein     float64 `json:"protein" db:"protein"`
	Carbs       float64 `json:"carbs" db:"carbs"`
	Fat         float64 `json:"fat" db:"fat"`
}

type DuplicateGroup struct {
	Reason string          `json:"reason"`
	Key    string          `json:"key"`
	Foods  []DuplicateFood `json:"foods"`
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// whitespace is \s of JavaScript.
var whitespace = regexp.MustCompile(`[\t\n\v\f\r \x{a0}\x{1680}\x{2000}-\x{200a}\x{2028}\x{2029}\x{202f}\x{205f}\x{3000}\x{feff}]+`)

// NormalizeName is normalize of food-duplicates.ts: lower case, single spaces
// and no diacritics.
func NormalizeName(value string) string {
	if value == "" {
		return ""
	}
	folded := whitespace.ReplaceAllString(js.Trim(js.ToLower(value)), " ")
	return strings.Map(func(r rune) rune {
		if r >= 0x300 && r <= 0x36f {
			return -1
		}
		return r
	}, norm.NFD.String(folded))
}

// levenshtein counts in UTF-16 units.
func levenshtein(a, b []uint16) int {
	if slices.Equal(a, b) {
		return 0
	}
	if len(a) == 0 {
		return len(b)
	}
	if len(b) == 0 {
		return len(a)
	}
	prev, curr := make([]int, len(b)+1), make([]int, len(b)+1)
	for j := range prev {
		prev[j] = j
	}
	for i := 1; i <= len(a); i++ {
		curr[0] = i
		for j := 1; j <= len(b); j++ {
			cost := 1
			if a[i-1] == b[j-1] {
				cost = 0
			}
			curr[j] = min(curr[j-1]+1, prev[j]+1, prev[j-1]+cost)
		}
		prev, curr = curr, prev
	}
	return prev[len(b)]
}

func ratio(a, b []uint16) float64 {
	return 1 - float64(levenshtein(a, b))/float64(max(len(a), len(b)))
}

// Similarity is similarity: 1 for equal names, 0 for nothing in common.
func Similarity(a, b string) float64 {
	na, nb := js.Units(NormalizeName(a)), js.Units(NormalizeName(b))
	if len(na) == 0 && len(nb) == 0 {
		return 1
	}
	return ratio(na, nb)
}

// couldMeet rules out pairs whose lengths alone keep them under the threshold.
func couldMeet(a, b []uint16, threshold float64) bool {
	longest := max(len(a), len(b))
	if longest == 0 {
		return true
	}
	apart := max(len(a)-len(b), len(b)-len(a))
	return 1-float64(apart)/float64(longest) >= threshold
}

const (
	barcodeNameThreshold = 0.4
	// SimilarNameThreshold is SIMILAR_NAME_THRESHOLD.
	SimilarNameThreshold = 0.82

	macroRelativeTolerance = 0.1
	macroAbsoluteTolerance = 0.05
)

// barcodeNamesSimilar asks that every food of a barcode has a similar peer.
func barcodeNamesSimilar(group []DuplicateFood) bool {
	for _, a := range group {
		if !slices.ContainsFunc(group, func(b DuplicateFood) bool {
			return b.ID != a.ID && Similarity(a.Name, b.Name) >= barcodeNameThreshold
		}) {
			return false
		}
	}
	return true
}

type barcodeSplit struct {
	barcode string
	foods   []DuplicateFood
}

// splitByBarcode makes one set per product barcode, each with the foods without
// one.
func splitByBarcode(items []DuplicateFood) []barcodeSplit {
	codes := make([]string, len(items))
	distinct := []string{}
	for i, food := range items {
		codes[i] = nutrition.ProductBarcode(deref(food.Barcode))
		if codes[i] != "" && !slices.Contains(distinct, codes[i]) {
			distinct = append(distinct, codes[i])
		}
	}
	if len(distinct) <= 1 {
		return []barcodeSplit{{"", items}}
	}
	parts := make([]barcodeSplit, len(distinct))
	for p, barcode := range distinct {
		parts[p].barcode = barcode
		for i, food := range items {
			if codes[i] == barcode || codes[i] == "" {
				parts[p].foods = append(parts[p].foods, food)
			}
		}
	}
	return parts
}

type macroProfile struct{ calories, protein, carbs, fat float64 }

// perBaseUnit is the macros per gram or millilitre, false when the serving
// gives none.
func perBaseUnit(f MacroRow) (macroProfile, bool) {
	base := "g"
	if nutrition.Dimension(f.ServingUnit) != "mass" {
		base = "ml"
	}
	factor, ok := nutrition.ConversionFactor(f.ServingUnit, base)
	if !ok {
		return macroProfile{}, false
	}
	size := f.ServingSize * factor
	if size <= 0 {
		return macroProfile{}, false
	}
	return macroProfile{f.Calories / size, f.Protein / size, f.Carbs / size, f.Fat / size}, true
}

func nearlyEqual(a, b float64) bool {
	tolerance := max(macroAbsoluteTolerance, macroRelativeTolerance*max(abs(a), abs(b)))
	return abs(a-b) <= tolerance
}

func abs(f float64) float64 { return max(f, -f) }

func profilesSimilar(a, b macroProfile) bool {
	return nearlyEqual(a.calories, b.calories) && nearlyEqual(a.protein, b.protein) &&
		nearlyEqual(a.carbs, b.carbs) && nearlyEqual(a.fat, b.fat)
}

// MacrosSimilar is macrosSimilar.
func MacrosSimilar(a, b MacroRow) bool {
	if nutrition.Dimension(a.ServingUnit) != nutrition.Dimension(b.ServingUnit) {
		return false
	}
	pa, okA := perBaseUnit(a)
	pb, okB := perBaseUnit(b)
	return okA && okB && profilesSimilar(pa, pb)
}

// The pairwise scan only looks at neighbouring cells of a grid whose cells are
// wide enough to hold every nearly equal pair.
const (
	gridCellWidth = 1.25
	gridMax       = 250
	linearLimit   = 0.5
	linearUnits   = linearLimit / macroAbsoluteTolerance
)

var logStep = js.Log(1 / (1 - float64(macroRelativeTolerance)))

func gridCell(value float64) int {
	position := value / macroAbsoluteTolerance
	if !(value < linearLimit) {
		position = linearUnits + js.Log(value/linearLimit)/logStep
	}
	cell := position / gridCellWidth
	if cell >= gridMax {
		return gridMax
	}
	// position is negative only below zero, which floors to the first cell.
	return max(0, int(cell))
}

// scanBudgetMs is SIMILAR_SCAN_BUDGET_MS.
const scanBudgetMs = 5000

// brandsCompatible lets one brand contain the other or be spelt almost alike.
func brandsCompatible(a, b string) bool {
	if a == b || strings.Contains(a, b) || strings.Contains(b, a) {
		return true
	}
	return ratio(js.Units(a), js.Units(b)) >= SimilarNameThreshold
}

type component struct {
	barcode string
	brands  []string
}

// disjointSet is a union-find that never puts two product barcodes or two
// incompatible brands into one cluster.
type disjointSet struct {
	parent     map[string]string
	components map[string]component
	compatible map[[2]string]bool
}

func (d *disjointSet) find(id string) string {
	p, ok := d.parent[id]
	if !ok || p == id {
		return id
	}
	root := d.find(p)
	d.parent[id] = root
	return root
}

func (d *disjointSet) brandsMatch(a, b string) bool {
	key := [2]string{a, b}
	if b < a {
		key = [2]string{b, a}
	}
	result, ok := d.compatible[key]
	if !ok {
		result = brandsCompatible(a, b)
		d.compatible[key] = result
	}
	return result
}

func (d *disjointSet) union(a, b string) {
	ra, rb := d.find(a), d.find(b)
	if ra == rb {
		return
	}
	ca, cb := d.components[ra], d.components[rb]
	if ca.barcode != "" && cb.barcode != "" && ca.barcode != cb.barcode {
		return
	}
	for _, x := range ca.brands {
		for _, y := range cb.brands {
			if !d.brandsMatch(x, y) {
				return
			}
		}
	}
	d.parent[ra] = rb
	delete(d.components, ra)
	joined := component{barcode: cb.barcode, brands: slices.Clone(ca.brands)}
	if joined.barcode == "" {
		joined.barcode = ca.barcode
	}
	for _, brand := range cb.brands {
		if !slices.Contains(joined.brands, brand) {
			joined.brands = append(joined.brands, brand)
		}
	}
	d.components[rb] = joined
}

// GroupBySimilarNameAndMacros is groupBySimilarNameAndMacros: foods whose names
// and macros are both nearly the same, in the order of the rows.
func GroupBySimilarNameAndMacros(rows []MacroRow) []DuplicateGroup {
	return groupSimilar(rows, scanBudgetMs)
}

func groupSimilar(rows []MacroRow, budgetMs int64) []DuplicateGroup {
	names := make([][]uint16, len(rows))
	profiles := make([]macroProfile, len(rows))
	set := &disjointSet{map[string]string{}, map[string]component{}, map[[2]string]bool{}}
	cells := map[[5]int][]int{}
	coords := make([]*[5]int, len(rows))
	for i, row := range rows {
		names[i] = js.Units(NormalizeName(row.Name))
		set.parent[row.ID] = row.ID
		c := component{barcode: nutrition.ProductBarcode(deref(row.Barcode))}
		if brand := NormalizeName(deref(row.Brand)); brand != "" {
			c.brands = []string{brand}
		}
		set.components[row.ID] = c
		if len(names[i]) == 0 {
			continue
		}
		profile, ok := perBaseUnit(row)
		if !ok {
			continue
		}
		profiles[i] = profile
		dimension := 1
		if nutrition.Dimension(row.ServingUnit) == "mass" {
			dimension = 0
		}
		at := [5]int{dimension, gridCell(profile.calories), gridCell(profile.protein),
			gridCell(profile.carbs), gridCell(profile.fat)}
		coords[i] = &at
		key := [5]int{at[0], at[1] + 1, at[2] + 1, at[3] + 1, at[4] + 1}
		cells[key] = append(cells[key], i)
	}

	deadline := clock.Millis() + budgetMs
	for i := range rows {
		at := coords[i]
		if at == nil {
			continue
		}
		if i%64 == 0 && clock.Millis() > deadline {
			log.Printf("[food-duplicates] similar-name scan stopped at row %d of %d", i, len(rows))
			break
		}
		// The 81 neighbouring cells, the last macro changing fastest.
		for n := range 81 {
			key := [5]int{at[0], at[1] + n/27, at[2] + n/9%3, at[3] + n/3%3, at[4] + n%3}
			for _, j := range cells[key] {
				if j <= i || !couldMeet(names[i], names[j], SimilarNameThreshold) ||
					!profilesSimilar(profiles[i], profiles[j]) || ratio(names[i], names[j]) < SimilarNameThreshold {
					continue
				}
				set.union(rows[i].ID, rows[j].ID)
			}
		}
	}

	clusters := map[string][]DuplicateFood{}
	order := []string{}
	for _, row := range rows {
		root := set.find(row.ID)
		if _, ok := clusters[root]; !ok {
			order = append(order, root)
		}
		clusters[root] = append(clusters[root], row.DuplicateFood)
	}
	groups := []DuplicateGroup{}
	for _, root := range order {
		items := clusters[root]
		if len(items) < 2 {
			continue
		}
		ids := make([]string, len(items))
		for i, f := range items {
			ids[i] = f.ID
		}
		slices.SortFunc(ids, js.Compare)
		groups = append(groups, DuplicateGroup{"similar", strings.Join(ids, ","), items})
	}
	return groups
}

// groupsBy collects foods under a key, keys in the order they first appear.
type groupsBy struct {
	order []string
	items map[string][]DuplicateFood
}

func (g *groupsBy) add(key string, food DuplicateFood) {
	if g.items == nil {
		g.items = map[string][]DuplicateFood{}
	}
	if _, ok := g.items[key]; !ok {
		g.order = append(g.order, key)
	}
	g.items[key] = append(g.items[key], food)
}

// DuplicateGroups groups foods by barcode, by name and brand, and by similar
// name and macros. A food may be in several groups.
func DuplicateGroups(all []MacroRow) []DuplicateGroup {
	var byBarcode, byNameBrand groupsBy
	for _, food := range all {
		if key := nutrition.ProductBarcode(deref(food.Barcode)); key != "" {
			byBarcode.add(key, food.DuplicateFood)
		}
		if key := NormalizeName(food.Name) + "|" + NormalizeName(deref(food.Brand)); key != "|" {
			byNameBrand.add(key, food.DuplicateFood)
		}
	}
	groups := []DuplicateGroup{}
	for _, key := range byBarcode.order {
		if items := byBarcode.items[key]; len(items) >= 2 && barcodeNamesSimilar(items) {
			groups = append(groups, DuplicateGroup{"barcode", key, items})
		}
	}
	for _, key := range byNameBrand.order {
		items := byNameBrand.items[key]
		if len(items) < 2 {
			continue
		}
		parts := splitByBarcode(items)
		for _, part := range parts {
			if len(part.foods) < 2 {
				continue
			}
			name := key
			if len(parts) > 1 {
				name = key + "|" + part.barcode
			}
			groups = append(groups, DuplicateGroup{"name_brand", name, part.foods})
		}
	}
	return append(groups, GroupBySimilarNameAndMacros(all)...)
}

// FindDuplicateGroups is findDuplicateGroups.
func FindDuplicateGroups(ctx context.Context, userID string) ([]DuplicateGroup, error) {
	all, err := db.All[MacroRow](ctx, app.DB(), db.F(`select id, name, brand, barcode, serving_size, serving_unit,
		calories, protein, carbs, fat from foods where foods.user_id = ? and foods.kind = ?
		order by created_at, id`, userID, "food"))
	if err != nil {
		return nil, err
	}
	return DuplicateGroups(all), nil
}
