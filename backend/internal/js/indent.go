package js

// Indent is JSON.stringify(v, null, 2) of a dynamic value: nil, bool, float64,
// string, time.Time, []any and *Object.
func Indent(v any) []byte { return AppendIndented(nil, v, "", "  ") }

// AppendIndented is JSON.stringify(v, null, unit) of a value that starts on a
// line indented by indent.
func AppendIndented(b []byte, v any, indent, unit string) []byte {
	inner := indent + unit
	switch x := v.(type) {
	case []any:
		if len(x) == 0 {
			return append(b, "[]"...)
		}
		b = append(b, '[')
		for i, item := range x {
			if i > 0 {
				b = append(b, ',')
			}
			b = append(append(b, '\n'), inner...)
			b = AppendIndented(b, item, inner, unit)
		}
		return append(append(append(b, '\n'), indent...), ']')
	case *Object:
		b = append(b, '{')
		wrote := false
		x.Each(func(key string, item any) {
			if IsUndefined(item) {
				return
			}
			if wrote {
				b = append(b, ',')
			}
			wrote = true
			b = append(append(b, '\n'), inner...)
			b = append(AppendJSON(b, key), ": "...)
			b = AppendIndented(b, item, inner, unit)
		})
		if wrote {
			b = append(append(b, '\n'), indent...)
		}
		return append(b, '}')
	}
	return AppendJSON(b, v)
}
