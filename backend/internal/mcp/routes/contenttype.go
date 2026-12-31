package routes

import (
	"regexp"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const token = "[!#$%&'*+.^_`|~0-9A-Za-z-]+"

var (
	mediaType = regexp.MustCompile("^" + token + "/" + token + "$")
	parameter = regexp.MustCompile(`^; *` + token + ` *= *("(?:[\x{0b}\x{20}\x{21}\x{23}-\x{5b}\x{5d}-\x{7e}\x{80}-\x{ff}]|\\[\x{0b}\x{20}-\x{ff}])*"|` + token + `) *`)
)

// wellFormed is whether content-type's parse() takes the header.
func wellFormed(header string) bool {
	index := strings.IndexByte(header, ';')
	if index < 0 {
		return mediaType.MatchString(js.Trim(header))
	}
	if !mediaType.MatchString(js.Trim(header[:index])) {
		return false
	}
	for rest := header[index:]; rest != ""; {
		match := parameter.FindString(rest)
		if match == "" {
			return false
		}
		rest = rest[len(match):]
	}
	return true
}

// isJSONContentType is the SDK's isJsonContentType.
func isJSONContentType(header string) bool {
	before, _, _ := strings.Cut(header, ";")
	essence := js.ToLower(js.Trim(before))
	if essence != "application/json" {
		return false
	}
	return wellFormed(header) || !strings.Contains(js.Slice(header, js.Len(essence)), ",")
}
