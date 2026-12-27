package mealplan

import (
	"cmp"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
)

const epsilon = 1e-6

func roundTenth(v float64) float64 { return js.Round(float64(v*10)) / 10 }
func roundUp(v float64) float64    { return math.Ceil(v - epsilon) }

func number(v float64) *float64 { return &v }

// nonZero is `value || null`.
func nonZero(v float64) *float64 {
	if v == 0 || math.IsNaN(v) {
		return nil
	}
	return &v
}

func equal[T comparable](a, b *T) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

type ShoppingInput struct {
	From, To string
	// Meals are the planned meals of the period and the ones that eat their leftovers.
	Meals   []PlannedMeal
	Foods   []PlanFood
	Recipes []PlanRecipe
	Prefs   []ShoppingPref
}

func cooksIn(in ShoppingInput) []PlannedMeal {
	var out []PlannedMeal
	for _, m := range in.Meals {
		if js.Compare(m.Date, in.From) >= 0 && js.Compare(m.Date, in.To) <= 0 && !m.Logged && m.LeftoverOfID == nil {
			out = append(out, m)
		}
	}
	return out
}

func cookedOf(meals []PlannedMeal, cook PlannedMeal) float64 {
	return max(orZero(cook.CookedServings), EatenServings(meals, cook))
}

type piece struct {
	food PlanFood
	use  ShoppingUse
	unit string
}

func baseUnit(unit string) string {
	if nutrition.Dimension(unit) == "mass" {
		return "g"
	}
	return "ml"
}

func pieces(in ShoppingInput) []piece {
	foods := map[string]PlanFood{}
	for _, f := range in.Foods {
		foods[f.ID] = f
	}
	recipes := map[string]PlanRecipe{}
	for _, r := range in.Recipes {
		recipes[r.ID] = r
	}
	var out []piece
	for _, cook := range cooksIn(in) {
		servings := cookedOf(in.Meals, cook)
		use := ShoppingUse{Date: cook.Date, MealType: cook.MealType}
		if cook.FoodID != nil {
			if food, ok := foods[*cook.FoodID]; ok {
				unit := baseUnit(food.ServingUnit)
				size := nutrition.ConvertQuantity(food.ServingSize, food.ServingUnit, unit)
				use.Amount = nonZero(roundTenth(float64(servings * size)))
				// A food kept per 100 g or per gram has no pack or piece to count.
				if size != 100 && size != 1 && js.IsInteger(servings) {
					use.Count = number(servings)
				}
				out = append(out, piece{food, use, unit})
				continue
			}
		}
		if cook.RecipeID == nil {
			continue
		}
		recipe, ok := recipes[*cook.RecipeID]
		if !ok || !(recipe.TotalServings > 0) {
			continue
		}
		for _, ingredient := range recipe.Ingredients {
			food, ok := foods[ingredient.FoodID]
			if !ok {
				continue
			}
			unit := baseUnit(ingredient.ServingUnit)
			converted := float64(nutrition.ConvertQuantity(ingredient.Quantity, ingredient.ServingUnit, unit) * servings)
			use := use
			use.Name = &recipe.Name
			use.Amount = nonZero(roundTenth(converted / recipe.TotalServings))
			out = append(out, piece{food, use, unit})
		}
	}
	return out
}

func pieceSize(use ShoppingUse) *float64 {
	if use.Count == nil || nonZero(*use.Count) == nil || use.Amount == nil || nonZero(*use.Amount) == nil {
		return nil
	}
	return number(roundTenth(*use.Amount / *use.Count))
}

// totals counts only while every use counts the same size.
func totals(uses []ShoppingUse) (amount, count *float64) {
	var first *float64
	counted := len(uses) > 0
	for i, use := range uses {
		size := pieceSize(use)
		if i == 0 {
			first = size
		}
		counted = counted && size != nil && equal(size, first)
	}
	sum := 0.0
	for _, use := range uses {
		sum += orZero(use.Amount)
	}
	if sum > 0 {
		amount = number(roundUp(sum))
	}
	if counted {
		n := 0.0
		for _, use := range uses {
			n += orZero(use.Count)
		}
		count = &n
	}
	return amount, count
}

func sameUse(a, b ShoppingUse) bool {
	return a.Date == b.Date && a.MealType == b.MealType && equal(a.Name, b.Name)
}

func sameItem(a, b ShoppingItem) bool {
	return a.Name == b.Name && equal(a.Amount, b.Amount) && equal(a.Count, b.Count) &&
		slices.EqualFunc(a.Uses, b.Uses, func(x, y ShoppingUse) bool {
			return sameUse(x, y) && equal(x.Amount, y.Amount) && equal(x.Count, y.Count)
		})
}

func unitText(unit *string) string {
	if unit == nil {
		return ""
	}
	return *unit
}

func mergeKey(key string, unit *string, category string) string {
	return key + "|" + unitText(unit) + "|" + category
}

func (i ShoppingItem) mergeKey() string { return mergeKey(i.Key, i.Unit, i.Category) }

// ShoppingNeed is one row the plan asks for.
type ShoppingNeed struct {
	Key      string        `json:"key"`
	Name     string        `json:"name"`
	Category string        `json:"category"`
	Unit     string        `json:"unit"`
	Amount   *float64      `json:"amount"`
	Count    *float64      `json:"count"`
	Uses     []ShoppingUse `json:"uses"`
	// Staple is offered under "I still have that", Pantry stays off the list.
	Staple bool `json:"staple"`
	Pantry bool `json:"pantry"`
}

func byKey(prefs []ShoppingPref) map[string]ShoppingPref {
	out := map[string]ShoppingPref{}
	for _, p := range prefs {
		out[p.Key] = p
	}
	return out
}

// ShoppingNeeds is shoppingNeeds: one row per food name, unit and department.
func ShoppingNeeds(in ShoppingInput) []ShoppingNeed {
	prefs := byKey(in.Prefs)
	needs := map[string]*ShoppingNeed{}
	var order []*ShoppingNeed
	for _, p := range pieces(in) {
		food, use := p.food, p.use
		name := ShoppingName(food.Name, food.Brand)
		pref := prefs[NameKey(name)]
		category := ShoppingCategory(food, prefs)
		key := NormalizeText(name)
		id := mergeKey(key, &p.unit, category)
		// Only an ingredient is a staple by itself: a food planned as such is the meal.
		staple := pref.Pantry != nil || (use.Name != nil && IsPantryStaple(food.Name, food.Labels))
		need := needs[id]
		if need == nil {
			need = &ShoppingNeed{
				Key: key, Name: name, Category: category, Unit: p.unit,
				Uses: []ShoppingUse{}, Staple: staple, Pantry: staple,
			}
			if pref.Name != nil {
				need.Name = *pref.Name
			}
			if pref.Pantry != nil {
				need.Pantry = *pref.Pantry
			}
			needs[id] = need
			order = append(order, need)
		}
		if !staple {
			need.Staple, need.Pantry = false, false
		}
		i := slices.IndexFunc(need.Uses, func(o ShoppingUse) bool { return sameUse(o, use) })
		if i >= 0 && equal(pieceSize(need.Uses[i]), pieceSize(use)) {
			known := &need.Uses[i]
			known.Amount = nonZero(roundTenth(orZero(known.Amount) + orZero(use.Amount)))
			if known.Count != nil {
				known.Count = number(*known.Count + orZero(use.Count))
			}
		} else {
			need.Uses = append(need.Uses, use)
		}
	}
	out := make([]ShoppingNeed, len(order))
	for i, need := range order {
		need.Amount, need.Count = totals(need.Uses)
		out[i] = *need
	}
	return out
}

type ShoppingChanges struct {
	Create []ShoppingItem `json:"create"`
	Update []ShoppingItem `json:"update"`
	Remove []string       `json:"remove"`
	// Open is how many items of the plan are open afterwards.
	Open int `json:"open"`
}

type RebuildInput struct {
	ShoppingInput
	Today string
	Items []ShoppingItem
	// IDs are for the items to create.
	IDs []string
}

// RebuildShoppingList is rebuildShoppingList.
func RebuildShoppingList(in RebuildInput) ShoppingChanges {
	var planned, ticked, unticked []ShoppingItem
	for _, item := range in.Items {
		if !item.FromPlan {
			continue
		}
		planned = append(planned, item)
		if item.Checked {
			ticked = append(ticked, item)
		} else {
			unticked = append(unticked, item)
		}
	}
	// The first of the unticked rows of a thing is the one that is kept.
	open := map[string]int{}
	for i := len(unticked) - 1; i >= 0; i-- {
		open[unticked[i].mergeKey()] = i
	}
	isOver := func(use ShoppingUse) bool {
		return js.Compare(use.Date, in.Today) < 0 && js.Compare(use.Date, in.From) < 0
	}

	wanted := map[string]*ShoppingItem{}
	var order []string
	add := func(item ShoppingItem, uses []ShoppingUse) {
		if len(uses) == 0 {
			return
		}
		id := item.mergeKey()
		known := wanted[id]
		if known == nil {
			item.Uses = nil
			known = &item
			wanted[id] = known
			order = append(order, id)
		}
		known.Uses = append(known.Uses, uses...)
	}

	for _, need := range ShoppingNeeds(in.ShoppingInput) {
		if need.Pantry {
			continue
		}
		var bought []ShoppingUse
		for _, item := range ticked {
			if item.Key == need.Key && item.Unit != nil && *item.Unit == need.Unit {
				bought = append(bought, item.Uses...)
			}
		}
		var uses []ShoppingUse
		for _, use := range need.Uses {
			had, sum := 0, 0.0
			for _, other := range bought {
				if sameUse(other, use) {
					had++
					sum += orZero(other.Amount)
				}
			}
			amount := roundTenth(orZero(use.Amount) - sum)
			switch {
			case had == 0:
				uses = append(uses, use)
			case amount <= 0:
			default:
				var count *float64
				if size := pieceSize(use); size != nil {
					if c := roundTenth(amount / *size); js.IsInteger(c) {
						count = &c
					}
				}
				use.Amount, use.Count = &amount, count
				uses = append(uses, use)
			}
		}
		add(ShoppingItem{
			Key: need.Key, Name: need.Name, Category: need.Category, Unit: &need.Unit,
			Amount: need.Amount, Count: need.Count, FromPlan: true,
		}, uses)
	}
	for _, item := range unticked {
		var known []ShoppingUse
		if w := wanted[item.mergeKey()]; w != nil {
			known = w.Uses
		}
		var kept []ShoppingUse
		for _, use := range item.Uses {
			if (js.Compare(use.Date, in.From) < 0 || js.Compare(use.Date, in.To) > 0) && !isOver(use) &&
				!slices.ContainsFunc(known, func(o ShoppingUse) bool { return sameUse(o, use) }) {
				kept = append(kept, use)
			}
		}
		add(item, kept)
	}

	changes := ShoppingChanges{Create: []ShoppingItem{}, Update: []ShoppingItem{}, Remove: []string{}, Open: len(order)}
	for _, key := range order {
		next := *wanted[key]
		uses := slices.Clone(next.Uses)
		slices.SortStableFunc(uses, func(a, b ShoppingUse) int { return js.Compare(a.Date, b.Date) })
		next.Uses = uses
		next.Amount, next.Count = totals(uses)
		i, found := open[key]
		if !found {
			next.ID = ""
			if n := len(changes.Create); n < len(in.IDs) {
				next.ID = in.IDs[n]
			}
			changes.Create = append(changes.Create, next)
			continue
		}
		next.ID = unticked[i].ID
		if !sameItem(unticked[i], next) {
			changes.Update = append(changes.Update, next)
		}
	}
	untickedAt := 0
	for _, item := range planned {
		var remove bool
		if item.Checked {
			remove = !slices.ContainsFunc(item.Uses, func(u ShoppingUse) bool { return !isOver(u) })
		} else {
			_, isWanted := wanted[item.mergeKey()]
			i, found := open[item.mergeKey()]
			remove = !isWanted || !found || i != untickedAt
			untickedAt++
		}
		if remove {
			changes.Remove = append(changes.Remove, item.ID)
		}
	}
	return changes
}

type ShoppingGroup struct {
	Category string         `json:"category"`
	Items    []ShoppingItem `json:"items"`
}

// GroupShoppingItems is groupShoppingItems: orders first, then the way through
// the shop.
func GroupShoppingItems(items []ShoppingItem) []ShoppingGroup {
	at := map[string]int{}
	groups := []ShoppingGroup{}
	for _, item := range items {
		category := KnownCategory(item.Category)
		i, seen := at[category]
		if !seen {
			i = len(groups)
			at[category] = i
			groups = append(groups, ShoppingGroup{Category: category})
		}
		groups[i].Items = append(groups[i].Items, item)
	}
	rank := func(category string) int {
		if OrderBrand(category) != "" {
			return -1
		}
		return slices.Index(Departments, category)
	}
	slices.SortStableFunc(groups, func(a, b ShoppingGroup) int {
		return cmp.Or(rank(a.Category)-rank(b.Category), js.Compare(a.Category, b.Category))
	})
	return groups
}

var units = map[string]struct {
	unit   string
	factor float64
}{"g": {"g", 1}, "kg": {"g", 1000}, "ml": {"ml", 1}, "dl": {"ml", 100}, "l": {"ml", 1000}}

var (
	// The unit and the times sign are read only before a space, which RE2 cannot
	// look ahead to: the space is matched with them. Letters are spelt out in both
	// cases, as (?i) would take the Kelvin sign for a k.
	quantified   = regexp.MustCompile(`^([0-9]{1,4}(?:[.,][0-9]{1,2})?) ?(?:([kK][gG]|[gG]|[mM][lL]|[dD][lL]|[lL]) |[xX×] )?([^ ].*)$`)
	spacedNumber = regexp.MustCompile(`^[0-9.,]+ ?[xX×]? `)
)

type ParsedText struct {
	Name   string   `json:"name"`
	Amount *float64 `json:"amount"`
	Unit   *string  `json:"unit"`
	Count  *float64 `json:"count"`
}

// ParseShoppingText reads "500 g Mehl", "2 Zitronen" or "3x Milch".
func ParseShoppingText(text string) (ParsedText, bool) {
	input := collapse(js.Trim(text))
	if input == "" {
		return ParsedText{}, false
	}
	plain := ParsedText{Name: input}
	match := quantified.FindStringSubmatch(input)
	if match == nil {
		return plain, true
	}
	quantity, err := strconv.ParseFloat(strings.Replace(match[1], ",", ".", 1), 64)
	separated := match[2] != "" || spacedNumber.MatchString(input)
	if err != nil || !separated || !(quantity > 0) {
		return plain, true
	}
	if match[2] != "" {
		unit := units[js.ToLower(match[2])]
		return ParsedText{Name: match[3], Amount: number(roundUp(float64(quantity * unit.factor))), Unit: &unit.unit}, true
	}
	return ParsedText{Name: match[3], Count: &quantity}, true
}

// OwnShoppingItem is ownShoppingItem, an item the user types in.
func OwnShoppingItem(text, id string, prefs []ShoppingPref) (ShoppingItem, bool) {
	parsed, ok := ParseShoppingText(text)
	if !ok {
		return ShoppingItem{}, false
	}
	food := PlanFood{Name: parsed.Name, ServingSize: 1, ServingUnit: "g"}
	return ShoppingItem{
		ID: id, Name: parsed.Name, Key: NormalizeText(parsed.Name), Amount: parsed.Amount, Unit: parsed.Unit,
		Count: parsed.Count, Category: ShoppingCategory(food, byKey(prefs)), Uses: []ShoppingUse{},
	}, true
}
