package js

import (
	"errors"
	"fmt"
	"math"
	"reflect"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"golang.org/x/text/encoding/unicode"
)

// JSONAppender is a type that writes its own JSON.
type JSONAppender interface {
	AppendJSON(b []byte) []byte
}

// Stringify is JSON.stringify. Structs are written in field order under their
// json tag, embedded structs in place (like object spread), nil pointers and nil
// maps as null, nil slices as [], and an Opt field is left out while it is unset.
func Stringify(v any) []byte { return AppendJSON(nil, v) }

func AppendJSON(b []byte, v any) []byte {
	switch x := v.(type) {
	case nil, Undefined:
		return append(b, "null"...)
	case bool:
		if x {
			return append(b, "true"...)
		}
		return append(b, "false"...)
	case float64:
		return appendJSONNumber(b, x)
	case int:
		return appendJSONNumber(b, float64(x))
	case int64:
		return appendJSONNumber(b, float64(x))
	case int32:
		return appendJSONNumber(b, float64(x))
	case string:
		return appendJSONString(b, x)
	case time.Time:
		return appendJSONString(b, ISOString(x))
	case []any:
		b = append(b, '[')
		start := len(b)
		for i, item := range x {
			if i > 0 {
				b = append(b, ',')
			}
			b = AppendJSON(Reserve(b, start, i, len(x)), item)
		}
		return append(b, ']')
	case *Object:
		if x == nil {
			return append(b, "null"...)
		}
		b = append(b, '{')
		first := true
		for _, k := range x.keys {
			value := x.vals[k]
			if omitted(value) {
				continue
			}
			if !first {
				b = append(b, ',')
			}
			first = false
			b = appendJSONString(b, k)
			b = append(b, ':')
			b = AppendJSON(b, value)
		}
		return append(b, '}')
	case JSONAppender:
		if rv := reflect.ValueOf(v); rv.Kind() == reflect.Pointer && rv.IsNil() {
			return append(b, "null"...)
		}
		return x.AppendJSON(b)
	case optional:
		set, null, value := x.optState()
		if !set || null {
			return append(b, "null"...)
		}
		return AppendJSON(b, value)
	}
	return appendReflect(b, reflect.ValueOf(v))
}

// Reserve makes room for the rest of a long list from the size of its first
// items, which started at start: growing step by step holds a big answer twice.
// One long item among the first must not make it a hundred times too much.
func Reserve(b []byte, start, done, total int) []byte {
	if done == 32 || done == 512 || done == 8192 {
		room := cap(b) - len(b)
		if rest := (len(b) - start) / done * min(total-done, 16*done); rest > room+room/16 {
			return slices.Grow(b, rest+rest/8)
		}
	}
	return b
}

func omitted(v any) bool {
	if _, ok := v.(Undefined); ok {
		return true
	}
	if o, ok := v.(optional); ok {
		set, _, _ := o.optState()
		return !set
	}
	return false
}

func appendJSONNumber(b []byte, f float64) []byte {
	if math.IsNaN(f) || math.IsInf(f, 0) {
		return append(b, "null"...)
	}
	return AppendNumber(b, f)
}

type structField struct {
	name     string
	index    []int
	optional bool
}

var structFields sync.Map

var optionalType = reflect.TypeFor[optional]()

func fieldsOf(t reflect.Type) []structField {
	if cached, ok := structFields.Load(t); ok {
		return cached.([]structField)
	}
	var out []structField
	at := map[string]int{}
	var walk func(t reflect.Type, prefix []int)
	walk = func(t reflect.Type, prefix []int) {
		for i := 0; i < t.NumField(); i++ {
			f := t.Field(i)
			index := append(append([]int{}, prefix...), i)
			tag := f.Tag.Get("json")
			if f.Anonymous && tag == "" {
				et := f.Type
				if et.Kind() == reflect.Pointer {
					et = et.Elem()
				}
				if et.Kind() == reflect.Struct {
					walk(et, index)
					continue
				}
			}
			if !f.IsExported() || tag == "-" {
				continue
			}
			name := strings.Split(tag, ",")[0]
			if name == "" {
				panic(fmt.Sprintf("js: field %s.%s has no json tag", t, f.Name))
			}
			field := structField{name: name, index: index, optional: f.Type.Implements(optionalType)}
			// Object spread: a later key replaces the value but keeps the position.
			if j, ok := at[name]; ok {
				out[j] = field
				continue
			}
			at[name] = len(out)
			out = append(out, field)
		}
	}
	walk(t, nil)
	structFields.Store(t, out)
	return out
}

func appendReflect(b []byte, v reflect.Value) []byte {
	switch v.Kind() {
	case reflect.Pointer, reflect.Interface:
		if v.IsNil() {
			return append(b, "null"...)
		}
		return AppendJSON(b, v.Elem().Interface())
	case reflect.Struct:
		b = append(b, '{')
		first := true
		for _, f := range fieldsOf(v.Type()) {
			fv, err := v.FieldByIndexErr(f.index)
			if err != nil {
				continue
			}
			value := fv.Interface()
			if omitted(value) {
				continue
			}
			if !first {
				b = append(b, ',')
			}
			first = false
			b = appendJSONString(b, f.name)
			b = append(b, ':')
			b = AppendJSON(b, value)
		}
		return append(b, '}')
	case reflect.Slice, reflect.Array:
		b = append(b, '[')
		start := len(b)
		for i := 0; i < v.Len(); i++ {
			if i > 0 {
				b = append(b, ',')
			}
			b = AppendJSON(Reserve(b, start, i, v.Len()), v.Index(i).Interface())
		}
		return append(b, ']')
	case reflect.String:
		return appendJSONString(b, v.String())
	case reflect.Bool:
		return AppendJSON(b, v.Bool())
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		return appendJSONNumber(b, float64(v.Int()))
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64:
		return appendJSONNumber(b, float64(v.Uint()))
	case reflect.Float32, reflect.Float64:
		return appendJSONNumber(b, v.Float())
	}
	// A Go map has no key order, so it is refused: use *Object.
	panic(fmt.Sprintf("js: cannot stringify %s", v.Type()))
}

const hexDigits = "0123456789abcdef"

func appendJSONString(b []byte, s string) []byte {
	b = append(b, '"')
	start := 0
	for i := 0; i < len(s); {
		c := s[i]
		if c >= utf8.RuneSelf {
			r, size := decodeRune(s[i:])
			if r >= 0xD800 && r <= 0xDFFF {
				b = append(b, s[start:i]...)
				b = append(b, '\\', 'u', hexDigits[r>>12&0xF], hexDigits[r>>8&0xF], hexDigits[r>>4&0xF], hexDigits[r&0xF])
				start = i + size
			}
			i += size
			continue
		}
		if c >= 0x20 && c != '"' && c != '\\' {
			i++
			continue
		}
		b = append(b, s[start:i]...)
		switch c {
		case '"', '\\':
			b = append(b, '\\', c)
		case '\b':
			b = append(b, '\\', 'b')
		case '\f':
			b = append(b, '\\', 'f')
		case '\n':
			b = append(b, '\\', 'n')
		case '\r':
			b = append(b, '\\', 'r')
		case '\t':
			b = append(b, '\\', 't')
		default:
			b = append(b, '\\', 'u', '0', '0', hexDigits[c>>4], hexDigits[c&0xF])
		}
		i++
		start = i
	}
	b = append(b, s[start:]...)
	return append(b, '"')
}

var ErrJSON = errors.New("invalid JSON")

// Parse is JSON.parse of a decoded body: strict JSON, the last of two equal keys wins.
func Parse(data []byte) (any, error) {
	p := parser{s: DecodeText(data)}
	v, err := p.value(0)
	if err != nil {
		return nil, err
	}
	p.space()
	if p.i != len(p.s) {
		return nil, ErrJSON
	}
	return v, nil
}

// DecodeText is what Response.text() makes of the bytes: UTF-8 without its byte
// order mark, malformed sequences replaced by U+FFFD.
func DecodeText(data []byte) string {
	if len(data) >= 3 && data[0] == 0xEF && data[1] == 0xBB && data[2] == 0xBF {
		data = data[3:]
	}
	if utf8.Valid(data) {
		return string(data)
	}
	out, err := unicode.UTF8.NewDecoder().Bytes(data)
	if err != nil {
		return strings.ToValidUTF8(string(data), "\uFFFD")
	}
	return string(out)
}

type parser struct {
	s string
	i int
}

const maxDepth = 10000

func (p *parser) space() {
	for p.i < len(p.s) {
		switch p.s[p.i] {
		case ' ', '\t', '\n', '\r':
			p.i++
		default:
			return
		}
	}
}

func (p *parser) literal(word string, v any) (any, error) {
	if !strings.HasPrefix(p.s[p.i:], word) {
		return nil, ErrJSON
	}
	p.i += len(word)
	return v, nil
}

func (p *parser) value(depth int) (any, error) {
	if depth > maxDepth {
		return nil, ErrJSON
	}
	p.space()
	if p.i >= len(p.s) {
		return nil, ErrJSON
	}
	switch c := p.s[p.i]; c {
	case 'n':
		return p.literal("null", nil)
	case 't':
		return p.literal("true", true)
	case 'f':
		return p.literal("false", false)
	case '"':
		return p.str()
	case '[':
		p.i++
		out := []any{}
		p.space()
		if p.i < len(p.s) && p.s[p.i] == ']' {
			p.i++
			return out, nil
		}
		for {
			v, err := p.value(depth + 1)
			if err != nil {
				return nil, err
			}
			out = append(out, v)
			p.space()
			if p.i >= len(p.s) {
				return nil, ErrJSON
			}
			p.i++
			switch p.s[p.i-1] {
			case ',':
			case ']':
				return out, nil
			default:
				return nil, ErrJSON
			}
		}
	case '{':
		p.i++
		out := NewObject()
		p.space()
		if p.i < len(p.s) && p.s[p.i] == '}' {
			p.i++
			return out, nil
		}
		for {
			p.space()
			if p.i >= len(p.s) || p.s[p.i] != '"' {
				return nil, ErrJSON
			}
			key, err := p.str()
			if err != nil {
				return nil, err
			}
			p.space()
			if p.i >= len(p.s) || p.s[p.i] != ':' {
				return nil, ErrJSON
			}
			p.i++
			v, err := p.value(depth + 1)
			if err != nil {
				return nil, err
			}
			out.Set(key.(string), v)
			p.space()
			if p.i >= len(p.s) {
				return nil, ErrJSON
			}
			p.i++
			switch p.s[p.i-1] {
			case ',':
			case '}':
				return out, nil
			default:
				return nil, ErrJSON
			}
		}
	default:
		if c == '-' || (c >= '0' && c <= '9') {
			return p.number()
		}
		return nil, ErrJSON
	}
}

func (p *parser) digits() bool {
	start := p.i
	for p.i < len(p.s) && p.s[p.i] >= '0' && p.s[p.i] <= '9' {
		p.i++
	}
	return p.i > start
}

func (p *parser) number() (any, error) {
	start := p.i
	if p.s[p.i] == '-' {
		p.i++
	}
	if p.i < len(p.s) && p.s[p.i] == '0' {
		p.i++
	} else if !p.digits() {
		return nil, ErrJSON
	}
	if p.i < len(p.s) && p.s[p.i] == '.' {
		p.i++
		if !p.digits() {
			return nil, ErrJSON
		}
	}
	if p.i < len(p.s) && (p.s[p.i] == 'e' || p.s[p.i] == 'E') {
		p.i++
		if p.i < len(p.s) && (p.s[p.i] == '+' || p.s[p.i] == '-') {
			p.i++
		}
		if !p.digits() {
			return nil, ErrJSON
		}
	}
	return decimalValue(p.s[start:p.i]), nil
}

func (p *parser) hex4() (rune, bool) {
	if p.i+4 > len(p.s) {
		return 0, false
	}
	var r rune
	for _, c := range []byte(p.s[p.i : p.i+4]) {
		switch {
		case c >= '0' && c <= '9':
			c -= '0'
		case c >= 'a' && c <= 'f':
			c -= 'a' - 10
		case c >= 'A' && c <= 'F':
			c -= 'A' - 10
		default:
			return 0, false
		}
		r = r<<4 | rune(c)
	}
	p.i += 4
	return r, true
}

func (p *parser) str() (any, error) {
	p.i++
	start := p.i
	for p.i < len(p.s) {
		c := p.s[p.i]
		if c == '"' {
			s := p.s[start:p.i]
			p.i++
			return s, nil
		}
		if c == '\\' {
			break
		}
		if c < 0x20 {
			return nil, ErrJSON
		}
		p.i++
	}
	b := []byte(p.s[start:p.i])
	for p.i < len(p.s) {
		c := p.s[p.i]
		p.i++
		switch {
		case c == '"':
			return string(b), nil
		case c < 0x20:
			return nil, ErrJSON
		case c != '\\':
			b = append(b, c)
			continue
		}
		if p.i >= len(p.s) {
			return nil, ErrJSON
		}
		e := p.s[p.i]
		p.i++
		switch e {
		case '"', '\\', '/':
			b = append(b, e)
		case 'b':
			b = append(b, '\b')
		case 'f':
			b = append(b, '\f')
		case 'n':
			b = append(b, '\n')
		case 'r':
			b = append(b, '\r')
		case 't':
			b = append(b, '\t')
		case 'u':
			r, ok := p.hex4()
			if !ok {
				return nil, ErrJSON
			}
			if r >= 0xD800 && r < 0xDC00 && strings.HasPrefix(p.s[p.i:], `\u`) {
				at := p.i
				p.i += 2
				lo, ok := p.hex4()
				if !ok {
					return nil, ErrJSON
				}
				if lo >= 0xDC00 && lo < 0xE000 {
					r = 0x10000 + (r-0xD800)<<10 + (lo - 0xDC00)
				} else {
					p.i = at
				}
			}
			b = appendWTF8(b, r)
		default:
			return nil, ErrJSON
		}
	}
	return nil, ErrJSON
}
