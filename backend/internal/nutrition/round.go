// Package nutrition holds the arithmetic of macros and servings.
package nutrition

import (
	"reflect"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
)

// RoundMacro rounds calories to whole numbers and all else to one decimal.
func RoundMacro(key string, value float64) float64 {
	if key == "calories" {
		return js.Round(value)
	}
	return js.Round(value*10) / 10
}

func Round2(value float64) float64 { return js.Round(value*100) / 100 }

func isRounded(key string) bool {
	switch key {
	case "calories", "protein", "carbs", "fat", "fiber", "servingSize":
		return true
	}
	return nutrients.IsKey(key)
}

// Round is roundNutrition: every nutrition number in v, however deep, rounded.
// Slices, pointers and objects are changed in place; use what it returns.
func Round[T any](v T) T {
	at := reflect.New(reflect.TypeFor[T]()).Elem()
	at.Set(reflect.ValueOf(&v).Elem())
	round("", at)
	return at.Interface().(T)
}

func roundValue(key string, v any) any {
	switch v := v.(type) {
	case float64:
		if isRounded(key) {
			return RoundMacro(key, v)
		}
		return v
	case nil, string, bool, time.Time, js.Undefined:
		return v
	case *js.Object:
		for _, k := range v.Keys() {
			v.Set(k, roundValue(k, v.Get(k)))
		}
		return v
	}
	at := reflect.New(reflect.TypeOf(v)).Elem()
	at.Set(reflect.ValueOf(v))
	round(key, at)
	return at.Interface()
}

var timeType = reflect.TypeFor[time.Time]()

func round(key string, v reflect.Value) {
	switch v.Kind() {
	case reflect.Float64, reflect.Float32:
		if isRounded(key) {
			v.SetFloat(RoundMacro(key, v.Float()))
		}
	case reflect.Interface:
		if !v.IsNil() {
			v.Set(reflect.ValueOf(roundValue(key, v.Elem().Interface())))
		}
	case reflect.Pointer:
		if v.IsNil() {
			return
		}
		if o, ok := v.Interface().(*js.Object); ok {
			roundValue("", o)
			return
		}
		round(key, v.Elem())
	case reflect.Slice, reflect.Array:
		if e := v.Type().Elem().Kind(); e == reflect.Float64 || e == reflect.String || e == reflect.Uint8 {
			return
		}
		for i := range v.Len() {
			round("", v.Index(i))
		}
	case reflect.Struct:
		if v.Type() == timeType {
			return
		}
		for i := range v.NumField() {
			field := v.Type().Field(i)
			name, _, _ := strings.Cut(field.Tag.Get("json"), ",")
			switch {
			case (!field.IsExported() && !field.Anonymous) || name == "-":
			case field.Anonymous && name == "":
				round(key, v.Field(i))
			case strings.HasPrefix(field.Type.Name(), "Opt["):
				round(name, v.Field(i).FieldByName("V"))
			default:
				round(name, v.Field(i))
			}
		}
	}
}
