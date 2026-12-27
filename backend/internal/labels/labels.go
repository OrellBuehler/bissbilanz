// Package labels normalises the general English nouns foods are labelled with.
package labels

import (
	"regexp"
	"slices"
	"strings"
	"unicode"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"golang.org/x/text/unicode/norm"
)

const (
	MaxPerFood    = 20
	MaxLength     = 40
	MaxWords      = 3
	MaxBatchItems = 100
)

var (
	apostrophes = regexp.MustCompile("['\u2018\u2019\u02bc]")
	separators  = regexp.MustCompile(`[^a-z0-9]+`)
	singular    = regexp.MustCompile(`(?:ss|us|is)$`)
	esPlural    = regexp.MustCompile(`(?:ches|shes|xes|zes|sses)$`)
)

// Normalize is normalizeLabel, "" for a label nothing can match.
func Normalize(raw string) string {
	folded := js.ToLower(strings.Map(func(r rune) rune {
		if unicode.Is(unicode.M, r) {
			return -1
		}
		return r
	}, norm.NFD.String(raw)))
	for _, r := range folded {
		if unicode.IsLetter(r) && (r < 'a' || r > 'z') {
			return ""
		}
	}
	words := strings.Fields(separators.ReplaceAllString(apostrophes.ReplaceAllString(folded, ""), " "))
	if len(words) == 0 || len(words) > MaxWords {
		return ""
	}
	for i, word := range words {
		words[i] = singularize(word)
	}
	if label := strings.Join(words, " "); len(label) <= MaxLength {
		return label
	}
	return ""
}

func singularize(word string) string {
	switch {
	case len(word) <= 3 || singular.MatchString(word):
		return word
	case strings.HasSuffix(word, "ies") && len(word) > 4:
		return word[:len(word)-3] + "y"
	case esPlural.MatchString(word), strings.HasSuffix(word, "oes"):
		return word[:len(word)-2]
	}
	return strings.TrimSuffix(word, "s")
}

// NormalizeAll drops what cannot be matched and what repeats, and keeps MaxPerFood.
func NormalizeAll(raw []string) []string {
	out := []string{}
	for _, value := range raw {
		if label := Normalize(value); label != "" && !slices.Contains(out, label) {
			out = append(out, label)
		}
		if len(out) >= MaxPerFood {
			break
		}
	}
	return out
}
