package foodpackage

import (
	"regexp"
	"strings"
	"time"
	"unicode"

	"golang.org/x/text/unicode/norm"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

const maxNameRunes = 80

var (
	windowsReserved = regexp.MustCompile(`(?i)^(con|prn|aux|nul|com[0-9]|lpt[0-9])$`)
	underscores     = regexp.MustCompile(`_{2,}`)
	alphanumeric    = regexp.MustCompile(`[A-Za-z0-9]`)
)

var transliteration = map[rune]string{
	'ä': "ae", 'ö': "oe", 'ü': "ue", 'Ä': "Ae", 'Ö': "Oe", 'Ü': "Ue", 'ß': "ss", 'æ': "ae", 'Æ': "AE",
	'œ': "oe", 'Œ': "OE", 'ø': "o", 'Ø': "O", 'đ': "d", 'Đ': "D", 'ł': "l", 'Ł': "L",
}

// sanitizeBase makes a name safe as a file name on every system; empty if
// nothing is left.
func sanitizeBase(name string) string {
	var out []rune
	space := false
	for _, r := range name {
		if unicode.In(r, unicode.Cc, unicode.Cf, unicode.Zl, unicode.Zp) || strings.ContainsRune("/\\<>:\"|?*'`´‘’“”„", r) {
			r = ' '
		}
		if js.IsSpace(r) {
			if space {
				continue
			}
			space, r = true, ' '
		} else {
			space = false
		}
		out = append(out, r)
	}
	// Windows drops trailing dots and spaces; a leading dot hides the file.
	cleaned := strings.Trim(js.Trim(string(capped(out, maxNameRunes))), ". ")
	if windowsReserved.MatchString(cleaned) {
		return cleaned + "_"
	}
	return cleaned
}

// asciiName is the plain version for the legacy filename parameter.
func asciiName(name string) string {
	var b strings.Builder
	for _, r := range name {
		if to, ok := transliteration[r]; ok {
			b.WriteString(to)
		} else {
			b.WriteRune(r)
		}
	}
	out := strings.Map(func(r rune) rune {
		switch {
		case r >= 0x300 && r <= 0x36f:
			return -1
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9', strings.ContainsRune(" ._()+,&@!#=~^-", r):
			return r
		}
		return '_'
	}, norm.NFD.String(b.String()))
	return js.Trim(strings.TrimLeft(underscores.ReplaceAllString(out, "_"), "._ "))
}

func genericBase(date time.Time) string { return "bissbilanz-foods-" + js.ISOString(date)[:10] }

// packageFilename names the download after the recipe or food when the package
// is about exactly one of them.
func packageFilename(recipes, foods []string, date time.Time) string {
	base := ""
	switch {
	case len(recipes) == 1 && len(foods) == 0:
		base = sanitizeBase(recipes[0])
	case len(recipes) == 0 && len(foods) == 1:
		base = sanitizeBase(foods[0])
	}
	if base == "" {
		base = genericBase(date)
	}
	return base + extension
}

var rfc5987 = strings.NewReplacer("'", "%27", "(", "%28", ")", "%29", "*", "%2A")

func contentDisposition(filename string, date time.Time) string {
	usable := asciiName(strings.TrimSuffix(filename, extension))
	if !alphanumeric.MatchString(usable) {
		usable = genericBase(date)
	}
	return `attachment; filename="` + usable + extension + `"; filename*=UTF-8''` +
		rfc5987.Replace(weburl.EncodeURIComponent(filename))
}
