package webauthn

import (
	"crypto/sha256"
	"encoding/base64"
	"strings"
	"unicode/utf16"
)

const (
	standardAlphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
	urlAlphabet      = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
)

// lenientDecode is @hexagon/base64's toArrayBuffer: no input is refused, and a
// character outside the alphabet counts as zero.
func lenientDecode(data, alphabet string) []byte {
	units := utf16.Encode([]rune(data))
	n := len(units)
	length := n * 3 / 4
	if n > 0 && units[n-1] == '=' {
		length = (n*3 - 4) / 4
		if n > 1 && units[n-2] == '=' {
			length = (n*3 - 8) / 4
		}
	}
	out := make([]byte, max(length, 0))
	sextet := func(i int) int {
		if i >= n || units[i] > 255 {
			return 0
		}
		return max(strings.IndexByte(alphabet, byte(units[i])), 0)
	}
	p := 0
	put := func(b int) {
		if p < len(out) {
			out[p] = byte(b)
		}
		p++
	}
	for i := 0; i < n; i += 4 {
		a, b, c, d := sextet(i), sextet(i+1), sextet(i+2), sextet(i+3)
		put(a<<2 | b>>4)
		put((b&15)<<4 | c>>2)
		put((c&3)<<6 | d&63)
	}
	return out
}

func fromBase64URL(data string) []byte { return lenientDecode(data, urlAlphabet) }

func toBase64URL(data []byte) string { return base64.RawURLEncoding.EncodeToString(data) }

func only(data, alphabet string) bool {
	return strings.Trim(data, alphabet) == ""
}

// isBase64URL accepts padding anywhere.
func isBase64URL(data string) bool {
	return only(strings.ReplaceAll(data, "=", ""), urlAlphabet)
}

func isBase64(data string) bool {
	body := strings.TrimRight(data, "=")
	return len(data)-len(body) <= 3 && only(body, standardAlphabet+"-")
}

func sum256(data []byte) []byte {
	sum := sha256.Sum256(data)
	return sum[:]
}
