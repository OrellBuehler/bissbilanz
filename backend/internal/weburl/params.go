package weburl

import (
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

type Param struct{ Key, Value string }

// Params is URLSearchParams.
type Params []Param

func decodeForm(s string) string {
	return strings.ToValidUTF8(percentDecode(strings.ReplaceAll(s, "+", " ")), "\uFFFD")
}

// ParseParams is new URLSearchParams(query), with or without its question mark.
func ParseParams(query string) Params {
	query = strings.TrimPrefix(query, "?")
	var out Params
	for pair := range strings.SplitSeq(query, "&") {
		if pair == "" {
			continue
		}
		key, value, _ := strings.Cut(pair, "=")
		out = append(out, Param{decodeForm(key), decodeForm(value)})
	}
	return out
}

// Get returns the first value; ok is false where searchParams.get gives null.
func (p Params) Get(key string) (value string, ok bool) {
	for _, e := range p {
		if e.Key == key {
			return e.Value, true
		}
	}
	return "", false
}

// Value is the first value, or "" without one.
func (p Params) Value(key string) string {
	v, _ := p.Get(key)
	return v
}

func (p Params) Has(key string) bool {
	_, ok := p.Get(key)
	return ok
}

func (p Params) GetAll(key string) []string {
	out := []string{}
	for _, e := range p {
		if e.Key == key {
			out = append(out, e.Value)
		}
	}
	return out
}

func (p *Params) Append(key, value string) { *p = append(*p, Param{key, value}) }

func (p *Params) Set(key, value string) {
	set := false
	var out Params
	for _, e := range *p {
		if e.Key == key {
			if set {
				continue
			}
			e.Value, set = value, true
		}
		out = append(out, e)
	}
	if !set {
		out = append(out, Param{key, value})
	}
	*p = out
}

func (p *Params) Delete(key string) {
	*p = slices.DeleteFunc(slices.Clone(*p), func(e Param) bool { return e.Key == key })
}

// Object is Object.fromEntries(params): the last value of a key wins.
func (p Params) Object() *js.Object {
	o := js.NewObject()
	for _, e := range p {
		o.Set(e.Key, e.Value)
	}
	return o
}

// String is the application/x-www-form-urlencoded form.
func (p Params) String() string {
	var b strings.Builder
	write := func(s string) {
		s = js.ValidUTF8(s)
		for i := 0; i < len(s); i++ {
			switch c := s[i]; {
			case isAlpha(c), isDigit(c), c == '*', c == '-', c == '.', c == '_':
				b.WriteByte(c)
			case c == ' ':
				b.WriteByte('+')
			default:
				b.WriteByte('%')
				b.WriteByte(upperHex[c>>4])
				b.WriteByte(upperHex[c&15])
			}
		}
	}
	for i, e := range p {
		if i > 0 {
			b.WriteByte('&')
		}
		write(e.Key)
		b.WriteByte('=')
		write(e.Value)
	}
	return b.String()
}

func encode(s, keep string) string {
	s = js.ValidUTF8(s)
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		if isAlpha(c) || isDigit(c) || strings.IndexByte(keep, c) >= 0 {
			b.WriteByte(c)
			continue
		}
		b.WriteByte('%')
		b.WriteByte(upperHex[c>>4])
		b.WriteByte(upperHex[c&15])
	}
	return b.String()
}

const (
	unreservedMarks = "-_.!~*'()"
	reservedMarks   = ";/?:@&=+$,#"
)

// EncodeURIComponent writes a lone surrogate as U+FFFD, where the original throws.
func EncodeURIComponent(s string) string { return encode(s, unreservedMarks) }

// EncodeURI is encodeURI.
func EncodeURI(s string) string { return encode(s, unreservedMarks+reservedMarks) }

func decode(s, keep string) (string, bool) {
	if strings.IndexByte(s, '%') < 0 {
		return s, true
	}
	var b strings.Builder
	octet := func(i int) (byte, bool) {
		if i+2 >= len(s) || s[i] != '%' || unhex(s[i+1]) < 0 || unhex(s[i+2]) < 0 {
			return 0, false
		}
		return byte(unhex(s[i+1])<<4 | unhex(s[i+2])), true
	}
	for i := 0; i < len(s); {
		if s[i] != '%' {
			b.WriteByte(s[i])
			i++
			continue
		}
		c, ok := octet(i)
		if !ok {
			return "", false
		}
		if c < utf8.RuneSelf {
			if strings.IndexByte(keep, c) >= 0 {
				b.WriteString(s[i : i+3])
			} else {
				b.WriteByte(c)
			}
			i += 3
			continue
		}
		size := 0
		switch {
		case c&0xe0 == 0xc0:
			size = 2
		case c&0xf0 == 0xe0:
			size = 3
		case c&0xf8 == 0xf0:
			size = 4
		default:
			return "", false
		}
		buf := []byte{c}
		for k := 1; k < size; k++ {
			o, ok := octet(i + 3*k)
			if !ok {
				return "", false
			}
			buf = append(buf, o)
		}
		if r, n := utf8.DecodeRune(buf); r == utf8.RuneError && n <= 1 || n != size {
			return "", false
		}
		b.Write(buf)
		i += 3 * size
	}
	return b.String(), true
}

// DecodeURIComponent reports false where the original throws URIError.
func DecodeURIComponent(s string) (string, bool) { return decode(s, "") }

// DecodeURI is decodeURI.
func DecodeURI(s string) (string, bool) { return decode(s, reservedMarks) }
