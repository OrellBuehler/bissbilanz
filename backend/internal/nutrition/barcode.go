package nutrition

import (
	"regexp"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

var (
	digits  = regexp.MustCompile(`^[0-9]+$`)
	inStore = regexp.MustCompile(`^(?:2[0-9]{12}|02[0-9]{11})$`)
)

func IsValidBarcode(barcode string) bool {
	code := js.Trim(barcode)
	return (len(code) == 13 || len(code) == 12 || len(code) == 8) && digits.MatchString(code)
}

// CanonicalBarcode is the key two codes of one product share, "" for none.
func CanonicalBarcode(barcode string) string {
	trimmed := js.Trim(barcode)
	compact := strings.Map(func(r rune) rune {
		if r == '-' || js.IsSpace(r) {
			return -1
		}
		return r
	}, trimmed)
	switch {
	case trimmed == "" || !digits.MatchString(compact):
		return trimmed
	case len(compact) <= 13:
		return strings.Repeat("0", 13-len(compact)) + compact
	case len(compact) == 14 && compact[0] == '0':
		return compact[1:]
	}
	return compact
}

// ProductBarcode is CanonicalBarcode, "" for codes shops print themselves.
func ProductBarcode(barcode string) string {
	if canonical := CanonicalBarcode(barcode); !inStore.MatchString(canonical) {
		return canonical
	}
	return ""
}
