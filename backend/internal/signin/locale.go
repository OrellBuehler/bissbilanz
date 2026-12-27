package signin

import (
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

var (
	weightName   = regexp.MustCompile(`(?i)^q(?:[\s\v\x{a0}\x{feff}]|=|$)`)
	weightPrefix = regexp.MustCompile(`(?i)^q[\s\v\x{a0}\x{feff}]*=[\s\v\x{a0}\x{feff}]*`)
	qvalue       = regexp.MustCompile(`^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$`)
)

// splitOutsideQuotes splits on a separator that is not inside a quoted string. A
// quote that is never closed does not count.
func splitOutsideQuotes(value string, separator byte) []string {
	var parts []string
	start, quote := 0, -1
	for i := 0; i < len(value); i++ {
		switch c := value[i]; {
		case quote != -1 && c == '\\':
			i++
		case c == '"':
			if quote == -1 {
				quote = i
			} else {
				quote = -1
			}
		case quote == -1 && c == separator:
			parts = append(parts, value[start:i])
			start = i + 1
		}
	}
	if quote == -1 {
		return append(parts, value[start:])
	}
	tail := strings.Split(value[quote:], string(separator))
	return append(append(parts, value[start:quote]+tail[0]), tail[1:]...)
}

// HeaderLocale is Paraglide's choice from an Accept-Language header, "" when it
// names none of the app's languages.
func HeaderLocale(header string) string {
	type language struct {
		tag string
		q   float64
	}
	var languages []language
	for _, item := range splitOutsideQuotes(header, ',') {
		parts := splitOutsideQuotes(item, ';')
		for i := range parts {
			parts[i] = js.Trim(parts[i])
		}
		q := "1"
		for _, param := range parts[1:] {
			if weightName.MatchString(param) {
				q = weightPrefix.ReplaceAllString(param, "")
				break
			}
		}
		if !qvalue.MatchString(q) {
			continue
		}
		if n, _ := strconv.ParseFloat(q, 64); n > 0 {
			languages = append(languages, language{parts[0], n})
		}
	}
	slices.SortStableFunc(languages, func(a, b language) int {
		switch {
		case a.q > b.q:
			return -1
		case a.q < b.q:
			return 1
		}
		return 0
	})
	for _, l := range languages {
		base, _, _ := strings.Cut(l.tag, "-")
		for _, tag := range []string{l.tag, base} {
			for _, locale := range []string{"en", "de"} {
				if js.ToLower(tag) == locale {
					return locale
				}
			}
		}
	}
	return ""
}

// PathFor is a path in the language of locale.
func PathFor(path string, locale string) string {
	if locale == "de" {
		return "/de" + path
	}
	return path
}
