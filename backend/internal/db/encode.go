package db

import (
	"encoding/json"
	"fmt"
	"reflect"
	"strconv"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const oidBool = 16

func text(s string) param { return param{text: append([]byte{}, js.ValidUTF8(s)...)} }

func boolParam(b bool) param {
	if b {
		return param{text: []byte("t"), oid: oidBool}
	}
	return param{text: []byte("f"), oid: oidBool}
}

// deref follows pointers; a nil pointer, slice or map is nil.
func deref(v any) any {
	switch v.(type) {
	case nil, string, float64, bool, time.Time, *js.Object:
		if o, ok := v.(*js.Object); ok && o == nil {
			return nil
		}
		return v
	}
	rv := reflect.ValueOf(v)
	for rv.Kind() == reflect.Pointer {
		if rv.IsNil() {
			return nil
		}
		if _, ok := rv.Interface().(*js.Object); ok {
			return rv.Interface()
		}
		rv = rv.Elem()
	}
	if (rv.Kind() == reflect.Slice || rv.Kind() == reflect.Map) && rv.IsNil() {
		return nil
	}
	return rv.Interface()
}

// scalar is what postgres.js sends for a primitive or a Date.
func scalar(v any) (param, bool) {
	switch x := v.(type) {
	case string:
		return text(x), true
	case bool:
		return boolParam(x), true
	case float64:
		return text(js.NumberString(x)), true
	case time.Time:
		return text(js.ISOString(x)), true
	case json.Number:
		return text(x.String()), true
	}
	rv := reflect.ValueOf(v)
	switch rv.Kind() {
	case reflect.String:
		return text(rv.String()), true
	case reflect.Bool:
		return boolParam(rv.Bool()), true
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		return text(strconv.FormatInt(rv.Int(), 10)), true
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64:
		return text(strconv.FormatUint(rv.Uint(), 10)), true
	case reflect.Float32, reflect.Float64:
		return text(js.NumberString(rv.Float())), true
	}
	return param{}, false
}

// encodeArg encodes a parameter that belongs to no column: objects and []any
// become JSON text, other slices an array literal.
func encodeArg(arg any) (param, error) {
	v := deref(arg)
	switch x := v.(type) {
	case nil:
		return param{}, nil
	case js.Undefined:
		return param{}, fmt.Errorf("db: undefined parameter")
	case *js.Object, []any, map[string]any:
		return text(string(js.Stringify(x))), nil
	case []byte:
		return param{}, fmt.Errorf("db: []byte parameters are not supported")
	}
	if p, ok := scalar(v); ok {
		return p, nil
	}
	if reflect.ValueOf(v).Kind() == reflect.Slice {
		return arrayParam(v)
	}
	return param{}, fmt.Errorf("db: unsupported parameter %T", arg)
}

// encodeColumn is the column's mapToDriverValue followed by the postgres.js
// serializer of its type.
func encodeColumn(c Column, value any) (param, error) {
	v := deref(value)
	if v == nil {
		return param{}, nil
	}
	switch c.Kind {
	case KindJsonb:
		return text(string(js.Stringify(v))), nil
	case KindTimestamptz:
		if t, ok := v.(time.Time); ok {
			return text(js.ISOString(t)), nil
		}
		return param{}, fmt.Errorf("value.toISOString is not a function (%T)", v)
	case KindTextArray, KindIntArray:
		if reflect.ValueOf(v).Kind() == reflect.Slice {
			return arrayParam(v)
		}
		return param{}, fmt.Errorf("value.map is not a function (%T)", v)
	case KindBoolean:
		// postgres.js serialises everything but true as false for a boolean.
		return boolParam(v == true), nil
	}
	if p, ok := scalar(v); ok {
		return p, nil
	}
	// postgres.js sends '' + value, which unchecked input can make an array or
	// an object.
	switch v.(type) {
	case []any, *js.Object:
		if s, ok := js.ToString(v); ok {
			return text(s), nil
		}
	}
	return param{}, fmt.Errorf("unsupported value %T", value)
}

// arrayParam is Drizzle's makePgArray.
func arrayParam(v any) (param, error) {
	var b strings.Builder
	if err := writeArray(&b, reflect.ValueOf(v)); err != nil {
		return param{}, err
	}
	return text(b.String()), nil
}

func writeArray(b *strings.Builder, v reflect.Value) error {
	b.WriteByte('{')
	for i := range v.Len() {
		if i > 0 {
			b.WriteByte(',')
		}
		item := deref(v.Index(i).Interface())
		switch {
		case item == nil || js.IsUndefined(item):
			b.WriteString("null")
		case reflect.ValueOf(item).Kind() == reflect.Slice:
			if err := writeArray(b, reflect.ValueOf(item)); err != nil {
				return err
			}
		case reflect.ValueOf(item).Kind() == reflect.String:
			s := strings.ReplaceAll(reflect.ValueOf(item).String(), `\`, `\\`)
			b.WriteString(`"` + strings.ReplaceAll(s, `"`, `\"`) + `"`)
		default:
			// Drizzle writes an object bare, as its text.
			if o, isObject := item.(*js.Object); isObject {
				text, _ := js.ToString(o)
				b.WriteString(text)
				continue
			}
			p, ok := scalar(item)
			if !ok {
				return fmt.Errorf("db: unsupported array element %T", item)
			}
			if x, isBool := item.(bool); isBool {
				p.text = []byte(strconv.FormatBool(x))
			}
			b.Write(p.text)
		}
	}
	b.WriteByte('}')
	return nil
}
