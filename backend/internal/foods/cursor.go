package foods

import (
	"encoding/base64"
	"regexp"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// Cursor is a position over (server_modified_at, id). The timestamp keeps the
// microseconds of PostgreSQL, which a Date would lose.
type Cursor struct {
	Timestamp string `json:"timestamp"`
	ID        string `json:"id"`
}

var cursorPattern = regexp.MustCompile(`(?i)^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)\|([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$`)

// EncodeCursor is encodeFoodCursor.
func EncodeCursor(c Cursor) string {
	return base64.RawURLEncoding.EncodeToString([]byte(c.Timestamp + "|" + c.ID))
}

// DecodeCursor is decodeFoodCursor.
func DecodeCursor(cursor string) (Cursor, bool) {
	match := cursorPattern.FindStringSubmatch(string(looseBase64(cursor)))
	if match == nil {
		return Cursor{}, false
	}
	if _, ok := js.ParseDate(match[1]); !ok {
		return Cursor{}, false
	}
	return Cursor{Timestamp: match[1], ID: strings.ToLower(match[2])}, true
}

// looseBase64 is Buffer.from(text, 'base64url') of Bun: every UTF-16 unit counts
// by its low byte, what is not in either alphabet is skipped and `=` ends it.
func looseBase64(text string) []byte {
	var out []byte
	bits, n := uint32(0), 0
	for _, unit := range js.Units(text) {
		var v uint32
		switch c := byte(unit); {
		case c >= 'A' && c <= 'Z':
			v = uint32(c - 'A')
		case c >= 'a' && c <= 'z':
			v = uint32(c-'a') + 26
		case c >= '0' && c <= '9':
			v = uint32(c-'0') + 52
		case c == '+' || c == '-':
			v = 62
		case c == '/' || c == '_':
			v = 63
		case c == '=':
			return out
		default:
			continue
		}
		bits, n = bits<<6|v, n+6
		if n >= 8 {
			n -= 8
			out = append(out, byte(bits>>n))
		}
	}
	return out
}
