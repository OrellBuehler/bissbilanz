package mealplan

import (
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

type foodTerms struct{ labels, words []string }

const (
	orderPrefix = "order:"
	// maxEnding is what a compound may have after its last word.
	maxEnding = 2
)

var swissSources = []string{"schweizer nährwertdatenbank, blv", "swiss food composition database, fsvo"}

// collapse is replace(/\s+/g, ' ').
func collapse(s string) string {
	var b strings.Builder
	space := false
	for i := 0; i < len(s); {
		r, size := utf8.DecodeRuneInString(s[i:])
		// The bytes, not the rune: a lone surrogate is not valid UTF-8.
		char := s[i : i+size]
		i += size
		if js.IsSpace(r) {
			if !space {
				b.WriteByte(' ')
			}
			space = true
			continue
		}
		space = false
		b.WriteString(char)
	}
	return b.String()
}

// NormalizeText is normalizeText.
func NormalizeText(value string) string {
	return collapse(js.ToLower(js.Trim(norm.NFC.String(value))))
}

var separators = regexp.MustCompile(`[^\p{L}\p{N}]+`)

func words(name string) []string {
	return slices.DeleteFunc(separators.Split(name, -1), func(s string) bool { return s == "" })
}

func matchesWord(name string, tokens []string, term string) bool {
	if whole, ok := strings.CutPrefix(term, "="); ok {
		return slices.Contains(tokens, whole)
	}
	if strings.Contains(term, " ") {
		return strings.Contains(name, term)
	}
	if js.Len(term) <= 3 {
		return slices.Contains(tokens, term)
	}
	return slices.ContainsFunc(tokens, func(token string) bool {
		if strings.HasPrefix(token, term) {
			return true
		}
		last := strings.LastIndex(token, term)
		return last > 0 && js.Len(token[last+len(term):]) <= maxEnding
	})
}

type matcher struct {
	name           string
	tokens, labels []string
}

func matching(name string, labels []string) matcher {
	m := matcher{name: NormalizeText(name)}
	for _, label := range labels {
		m.labels = append(m.labels, NormalizeText(label))
	}
	m.tokens = words(m.name)
	return m
}

func (m matcher) byLabel(terms foodTerms) bool {
	return slices.ContainsFunc(terms.labels, func(label string) bool { return slices.Contains(m.labels, label) })
}

func (m matcher) byName(terms foodTerms) bool {
	return slices.ContainsFunc(terms.words, func(term string) bool { return matchesWord(m.name, m.tokens, term) })
}

var raw = regexp.MustCompile(`(?i),[\t\n\v\f\r \x{a0}\x{1680}\x{2000}-\x{200a}\x{2028}\x{2029}\x{202f}\x{205f}\x{3000}\x{feff}]*(roh|raw)$`)

// ShoppingName is shoppingName: a generic food without the "raw" of its database.
func ShoppingName(name string, brand *string) string {
	name = js.Trim(name)
	if brand == nil || *brand == "" || !slices.Contains(swissSources, NormalizeText(*brand)) {
		return name
	}
	return raw.ReplaceAllString(name, "")
}

func NameKey(name string) string   { return "name:" + NormalizeText(name) }
func BrandKey(brand string) string { return "brand:" + NormalizeText(brand) }

// OrderBrand is the brand of an "order:" category, "" for any other.
func OrderBrand(category string) string {
	brand, ok := strings.CutPrefix(category, orderPrefix)
	if !ok {
		return ""
	}
	return js.Trim(brand)
}

// KnownCategory is the department a stored category is shown in.
func KnownCategory(category string) string {
	if OrderBrand(category) != "" || slices.Contains(Departments, category) {
		return category
	}
	return "other"
}

// DepartmentOf is departmentOf.
func DepartmentOf(name string, labels []string) string {
	m := matching(name, labels)
	for _, matches := range []func(foodTerms) bool{m.byLabel, m.byName} {
		for _, group := range shoppingGroups {
			if matches(group.terms) {
				return group.department
			}
		}
	}
	return "other"
}

// IsPantryStaple is isPantryStaple.
func IsPantryStaple(name string, labels []string) bool {
	m := matching(name, labels)
	return m.byLabel(pantryStaples) || m.byName(pantryStaples)
}

// ShoppingCategory is shoppingCategory: what the user taught the list comes first.
func ShoppingCategory(food PlanFood, prefs map[string]ShoppingPref) string {
	taught := func(key string) string {
		if c := prefs[key].Category; c != nil {
			return *c
		}
		return ""
	}
	if c := taught(NameKey(ShoppingName(food.Name, food.Brand))); c != "" {
		return c
	}
	if food.Brand != nil && *food.Brand != "" {
		if c := taught(BrandKey(*food.Brand)); c != "" {
			return c
		}
		if brand := NormalizeText(*food.Brand); slices.Contains(orderBrands, brand) {
			return orderPrefix + brand
		}
	}
	return DepartmentOf(food.Name, food.Labels)
}
