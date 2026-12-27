package zod

import (
	"math"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// lengthOf is value.length, false when the value has none.
func lengthOf(v any) (any, bool) {
	switch x := v.(type) {
	case string:
		return float64(js.Len(x)), true
	case []any:
		return float64(len(x)), true
	case *js.Object:
		l, ok := x.Lookup("length")
		return l, ok && !js.IsUndefined(l)
	}
	return nil, false
}

// codePoints is util.codePointLength.
func codePoints(s string) int {
	units := js.Units(s)
	count := len(units)
	for i := 0; i < len(units)-1; i++ {
		if units[i]&0xfc00 == 0xd800 && units[i+1]&0xfc00 == 0xdc00 {
			count--
			i++
		}
	}
	return count
}

func originOf(v any) string {
	switch v.(type) {
	case []any:
		return "array"
	case string:
		return "string"
	}
	return "unknown"
}

func isLength(kind string) bool {
	return kind == "max_length" || kind == "min_length" || kind == "length_equals"
}

func runChecks(n *node, p *payload) {
	isAborted := aborted(p, 0)
	for _, ck := range n.checks {
		if isLength(ck.kind) {
			if explicitlyAborted(p) {
				continue
			}
			if _, ok := lengthOf(p.value); !ok {
				continue
			}
		} else if isAborted {
			continue
		}
		before := len(p.issues)
		apply(ck, p)
		if len(p.issues) == before {
			continue
		}
		for _, iss := range p.issues[before:] {
			if iss.stamp == nil {
				iss.stamp = &n.error
			}
		}
		if !isAborted {
			isAborted = aborted(p, before)
		}
	}
}

func checkIssue(ck *check, input any, pairs ...any) *issue {
	iss := &issue{o: js.NewObject(pairs...), input: input, error: &ck.error, cont: carriesOn}
	if ck.abort {
		iss.cont = stops
	}
	return iss
}

func apply(ck *check, p *payload) {
	input := p.value
	switch ck.kind {
	case "max_length", "min_length", "length_equals":
		raw, _ := lengthOf(input)
		length, _ := toNumber(raw)
		if s, ok := input.(string); ok {
			length = float64(codePoints(s))
		}
		limit := ck.value
		switch {
		case ck.kind == "max_length" && !(length <= limit):
			p.add(checkIssue(ck, input, "origin", originOf(input), "code", "too_big", "maximum", limit, "inclusive", true))
		case ck.kind == "min_length" && !(length >= limit):
			p.add(checkIssue(ck, input, "origin", originOf(input), "code", "too_small", "minimum", limit, "inclusive", true))
		case ck.kind == "length_equals" && length != limit:
			code, bound := "too_small", "minimum"
			if length > limit {
				code, bound = "too_big", "maximum"
			}
			p.add(checkIssue(ck, input, "origin", originOf(input), "code", code, bound, limit, "inclusive", true, "exact", true))
		}
	case "less_than", "greater_than":
		f, _ := toNumber(input)
		code, bound, ok := "too_big", "maximum", f < ck.value
		if ck.kind == "greater_than" {
			code, bound, ok = "too_small", "minimum", f > ck.value
		}
		if ok || (ck.inclusive && f == ck.value) {
			return
		}
		p.add(checkIssue(ck, input, "origin", "number", "code", code, bound, ck.value, "inclusive", ck.inclusive))
	case "multiple_of":
		f, _ := toNumber(input)
		if isMultiple(f, ck.value) {
			return
		}
		p.add(checkIssue(ck, input, "origin", "number", "code", "not_multiple_of", "divisor", ck.value))
	case "number_format":
		if ck.format != "safeint" {
			panic("zod: number format " + ck.format)
		}
		f, _ := input.(float64)
		if !js.IsInteger(f) {
			iss := checkIssue(ck, input, "expected", "int", "format", ck.format, "code", "invalid_type")
			iss.cont = stops
			p.add(iss)
			return
		}
		const note = "Integers must be within the safe integer range."
		if f > maxSafeInteger {
			p.add(checkIssue(ck, input, "code", "too_big", "maximum", float64(maxSafeInteger), "note", note, "origin", "int", "inclusive", true))
		} else if f < -maxSafeInteger {
			p.add(checkIssue(ck, input, "code", "too_small", "minimum", float64(-maxSafeInteger), "note", note, "origin", "int", "inclusive", true))
		}
	case "string_format":
		s, _ := input.(string)
		if ck.format == "url" {
			trimmed := js.Trim(s)
			if _, ok := parseURL(trimmed); !ok {
				p.add(checkIssue(ck, input, "code", "invalid_format", "format", "url"))
				return
			}
			p.value = stripTabAndNewline(trimmed)
			return
		}
		if ck.re.MatchString(s) {
			return
		}
		p.add(checkIssue(ck, input, "origin", "string", "code", "invalid_format", "format", ck.format, "pattern", ck.pattern))
	case "trim":
		if s, ok := input.(string); ok {
			p.value = js.Trim(s)
		}
	case "lowercase":
		if s, ok := input.(string); ok {
			p.value = js.ToLower(s)
		}
	case "refine":
		if ck.refine(input) {
			return
		}
		p.add(checkIssue(ck, input, "code", "custom", "path", append([]any{}, ck.path...)))
	case "super":
		ck.super(input, func(literal *js.Object) {
			iss := &issue{o: literal, input: input, error: &ck.error, cont: carriesOn}
			p.add(iss)
		})
	}
}

// isMultiple is util.floatSafeRemainder(value, step) === 0.
func isMultiple(value, step float64) bool {
	ratio := value / step
	rounded := js.Round(ratio)
	const epsilon = 0x1p-52
	return math.Abs(ratio-rounded) < 4*epsilon*math.Max(math.Abs(ratio), 1) || ratio == rounded
}
