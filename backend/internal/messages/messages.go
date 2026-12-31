// Package messages holds the translated texts the server sends itself.
package messages

import (
	"fmt"
	"strings"
)

// Locale is the locale a user's setting stands for: en unless it is a known one.
func Locale(value *string) string {
	if value != nil && *value == "de" {
		return "de"
	}
	return "en"
}

// Has reports whether the server has a text of this name.
func Has(key string) bool { return texts[key] != nil }

// Text is Paraglide's m.key(params, { locale }); pairs are names and values.
func Text(locale, key string, pairs ...string) string {
	text, ok := texts[key][locale]
	if !ok {
		panic(fmt.Sprintf("messages: no text %s in %s; run backend/tools/export-messages.ts", key, locale))
	}
	if len(pairs) == 0 {
		return text
	}
	replace := make([]string, len(pairs))
	for i := 0; i < len(pairs); i += 2 {
		replace[i], replace[i+1] = "{"+pairs[i]+"}", pairs[i+1]
	}
	return strings.NewReplacer(replace...).Replace(text)
}
