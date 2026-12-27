package zod

import (
	"fmt"
	"math"
	"reflect"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// ParseInto parses v and decodes the result into a T. A result that does not
// fit T is a mistake in T, and panics.
func ParseInto[T any](name string, v any) (T, *Error) {
	var out T
	parsed, e := Parse(name, v)
	if e != nil {
		return out, e
	}
	if err := Decode(parsed, &out); err != nil {
		panic(fmt.Sprintf("zod: %s into %T: %v", name, out, err))
	}
	return out, nil
}

// Decode fills dst, a pointer, from a parsed value. Struct fields are matched by
// their json tag. A js.Opt field tells an absent (or undefined) property from
// null; a pointer is nil for both; any other field keeps its value for both.
func Decode(v any, dst any) error {
	rv := reflect.ValueOf(dst)
	if rv.Kind() != reflect.Pointer || rv.IsNil() {
		return fmt.Errorf("zod: Decode needs a pointer, not %T", dst)
	}
	return decode(v, rv.Elem(), "value")
}

var jsPackage = reflect.TypeOf(js.Undef).PkgPath()

func isOpt(t reflect.Type) bool {
	return t.Kind() == reflect.Struct && t.PkgPath() == jsPackage && strings.HasPrefix(t.Name(), "Opt[")
}

func decode(v any, dst reflect.Value, path string) error {
	t := dst.Type()
	if isOpt(t) {
		if js.IsUndefined(v) {
			return nil
		}
		dst.FieldByName("Set").SetBool(true)
		if v == nil {
			dst.FieldByName("Null").SetBool(true)
			return nil
		}
		return decode(v, dst.FieldByName("V"), path)
	}
	if t.Kind() == reflect.Interface && t.NumMethod() == 0 {
		if v != nil {
			dst.Set(reflect.ValueOf(v))
		}
		return nil
	}
	if js.IsNullish(v) {
		return nil
	}
	if reflect.TypeOf(v).AssignableTo(t) {
		dst.Set(reflect.ValueOf(v))
		return nil
	}
	mismatch := func() error { return fmt.Errorf("%s: cannot decode %T into %s", path, v, t) }
	switch t.Kind() {
	case reflect.Pointer:
		p := reflect.New(t.Elem())
		if err := decode(v, p.Elem(), path); err != nil {
			return err
		}
		dst.Set(p)
	case reflect.String:
		s, ok := v.(string)
		if !ok {
			return mismatch()
		}
		dst.SetString(s)
	case reflect.Bool:
		b, ok := v.(bool)
		if !ok {
			return mismatch()
		}
		dst.SetBool(b)
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		f, ok := v.(float64)
		if !ok || f != math.Trunc(f) || f < math.MinInt64 || f >= math.MaxInt64 || dst.OverflowInt(int64(f)) {
			return mismatch()
		}
		dst.SetInt(int64(f))
	case reflect.Float32, reflect.Float64:
		f, ok := v.(float64)
		if !ok {
			return mismatch()
		}
		dst.SetFloat(f)
	case reflect.Slice:
		list, ok := v.([]any)
		if !ok {
			return mismatch()
		}
		out := reflect.MakeSlice(t, len(list), len(list))
		for i, item := range list {
			if err := decode(item, out.Index(i), fmt.Sprintf("%s[%d]", path, i)); err != nil {
				return err
			}
		}
		dst.Set(out)
	case reflect.Map:
		o, ok := v.(*js.Object)
		if !ok || t.Key().Kind() != reflect.String {
			return mismatch()
		}
		out := reflect.MakeMapWithSize(t, o.Len())
		for _, key := range o.Keys() {
			item := reflect.New(t.Elem()).Elem()
			if err := decode(o.Get(key), item, path+"."+key); err != nil {
				return err
			}
			out.SetMapIndex(reflect.ValueOf(key).Convert(t.Key()), item)
		}
		dst.Set(out)
	case reflect.Struct:
		o, ok := v.(*js.Object)
		if !ok || t == reflect.TypeOf(time.Time{}) {
			return mismatch()
		}
		return decodeStruct(o, dst, path)
	default:
		return mismatch()
	}
	return nil
}

func decodeStruct(o *js.Object, dst reflect.Value, path string) error {
	t := dst.Type()
	for i := range t.NumField() {
		f := t.Field(i)
		name, _, _ := strings.Cut(f.Tag.Get("json"), ",")
		if f.Anonymous && name == "" && f.Type.Kind() == reflect.Struct {
			if err := decodeStruct(o, dst.Field(i), path); err != nil {
				return err
			}
			continue
		}
		if !f.IsExported() || name == "-" {
			continue
		}
		if name == "" {
			name = f.Name
		}
		if v, ok := o.Lookup(name); ok {
			if err := decode(v, dst.Field(i), path+"."+name); err != nil {
				return err
			}
		}
	}
	return nil
}
