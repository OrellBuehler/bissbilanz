package zod

import (
	"math"
	"slices"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const maxSafeInteger = 1<<53 - 1

// Parse is schema.safeParse(v). The name is the TypeScript export name,
// "mcp:<tool>" or "mcp-prompt:<prompt>"; an unknown one panics. The MCP SDK
// calls safeParseAsync, which answers the same for these schemas: none has an
// asynchronous closure.
func Parse(name string, v any) (any, *Error) {
	n, ok := schemas()[name]
	if !ok {
		panic("zod: unknown schema " + name)
	}
	p := run(n, &payload{value: v})
	if len(p.issues) > 0 {
		e := &Error{}
		for _, iss := range p.issues {
			e.Issues = append(e.Issues, iss.finalize())
		}
		return nil, e
	}
	return p.value, nil
}

type payload struct {
	value   any
	issues  []*issue
	aborted bool
}

func (p *payload) add(iss *issue) { p.issues = append(p.issues, iss) }

// aborted is util.aborted: any issue that does not explicitly continue.
func aborted(p *payload, from int) bool {
	if p.aborted {
		return true
	}
	for _, iss := range p.issues[from:] {
		if iss.cont != carriesOn {
			return true
		}
	}
	return false
}

func explicitlyAborted(p *payload) bool {
	if p.aborted {
		return true
	}
	return slices.ContainsFunc(p.issues, func(iss *issue) bool { return iss.cont == stops })
}

func run(n *node, p *payload) *payload {
	r := parse(n, p)
	if len(n.checks) > 0 {
		runChecks(n, r)
	}
	return r
}

func typeIssue(n *node, expected string, input any) *issue {
	return newIssue(n, input, "expected", expected, "code", "invalid_type")
}

func isObject(v any) bool {
	switch v.(type) {
	case *js.Object, time.Time:
		return true
	}
	return false
}

// Arrays and objects are copied, so that a caller cannot change a default.
func clone(v any) any {
	switch x := v.(type) {
	case []any:
		return slices.Clone(x)
	case *js.Object:
		return x.Clone()
	}
	return v
}

func parse(n *node, p *payload) *payload {
	switch n.t {
	case "string":
		if n.coerce {
			if s, ok := js.ToString(p.value); ok {
				p.value = s
			}
		}
		if _, ok := p.value.(string); !ok {
			p.add(typeIssue(n, "string", p.value))
		}
	case "number":
		if n.coerce {
			if f, ok := toNumber(p.value); ok {
				p.value = f
			}
		}
		f, ok := p.value.(float64)
		if !ok || math.IsNaN(f) || math.IsInf(f, 0) {
			iss := typeIssue(n, "number", p.value)
			if ok {
				received := "NaN"
				if !math.IsNaN(f) {
					received = js.NumberString(f)
				}
				iss.o.Set("received", received)
			}
			p.add(iss)
		}
	case "boolean":
		if n.coerce {
			p.value = truthy(p.value)
		}
		if _, ok := p.value.(bool); !ok {
			p.add(typeIssue(n, "boolean", p.value))
		}
	case "unknown", "any":
	case "never":
		p.add(typeIssue(n, "never", p.value))
	case "enum", "literal":
		if !contains(n.values, p.value) {
			p.add(newIssue(n, p.value, "code", "invalid_value", "values", n.values))
		}
	case "optional":
		if js.IsUndefined(p.value) {
			if n.inner.optin != "defaulted" {
				return p
			}
			r := run(n.inner, &payload{value: p.value})
			p.value = r.value
			if len(r.issues) > 0 {
				p.value = js.Undef
			}
			return p
		}
		return run(n.inner, p)
	case "nullable":
		if p.value == nil {
			return p
		}
		return run(n.inner, p)
	case "default":
		if js.IsUndefined(p.value) {
			p.value = clone(n.def)
			return p
		}
		r := run(n.inner, p)
		if js.IsUndefined(r.value) {
			r.value = clone(n.def)
		}
		return r
	case "prefault":
		if js.IsUndefined(p.value) {
			p.value = clone(n.def)
		}
		return run(n.inner, p)
	case "transform":
		p.value = n.transform(p.value)
	case "pipe":
		left := run(n.in, p)
		if slices.ContainsFunc(left.issues, func(iss *issue) bool { return iss.code() != "unrecognized_keys" }) {
			left.aborted = true
			return left
		}
		return run(n.out, &payload{value: left.value, issues: left.issues})
	case "stringbool":
		parseStringbool(n, p)
	case "object":
		parseObject(n, p)
	case "array":
		parseArray(n, p)
	case "record":
		parseRecord(n, p)
	case "union":
		return parseUnion(n, p)
	}
	return p
}

func contains(values []any, v any) bool {
	switch v.(type) {
	case string, float64, bool, nil, js.Undefined:
		return slices.Contains(values, v)
	}
	return false
}

func parseStringbool(n *node, p *payload) {
	s, ok := p.value.(string)
	if !ok {
		p.add(typeIssue(n, "string", p.value))
		p.aborted = true
		return
	}
	switch lower := js.ToLower(s); {
	case slices.Contains(n.truthy, lower):
		p.value = true
	case slices.Contains(n.falsy, lower):
		p.value = false
	default:
		values := []any{}
		for _, v := range append(append([]string{}, n.truthy...), n.falsy...) {
			values = append(values, v)
		}
		iss := newIssue(n, s, "code", "invalid_value", "expected", "stringbool", "values", values)
		iss.cont = stops
		p.add(iss)
		p.aborted = true
		p.value = js.NewObject()
	}
}

func prefixed(p *payload, key any, issues []*issue) {
	for _, iss := range issues {
		iss.prefix(key)
		p.add(iss)
	}
}

func parseObject(n *node, p *payload) {
	if !isObject(p.value) {
		p.add(typeIssue(n, "object", p.value))
		return
	}
	input, _ := p.value.(*js.Object)
	out := js.NewObject()
	p.value = out

	handle := func(el *node, key string, r *payload) {
		present := input.Has(key)
		if !present && el.optout && el.optin == "optional" {
			return
		}
		if len(r.issues) > 0 {
			if el.optin != "" && el.optout && !present {
				return
			}
			prefixed(p, key, r.issues)
		}
		if !present && el.optin == "" {
			if len(r.issues) == 0 {
				p.add(&issue{o: js.NewObject("code", "invalid_type", "expected", "nonoptional", "path", []any{key}), input: js.Undef})
			}
			return
		}
		if js.IsUndefined(r.value) {
			if present || (el.optin == "defaulted" && !el.optout) {
				out.Set(key, js.Undef)
			}
			return
		}
		out.Set(key, r.value)
	}

	visit := func(el *node, key string) {
		handle(el, key, run(el, &payload{value: input.Get(key)}))
	}
	for _, f := range n.shape {
		if f.key != "__proto__" {
			visit(f.node, f.key)
		}
	}
	if n.catchall != nil {
		var unrecognized []any
		for _, key := range input.Keys() {
			if n.keys[key] {
				continue
			}
			if n.catchall.t == "never" {
				unrecognized = append(unrecognized, key)
			} else if key != "__proto__" {
				visit(n.catchall, key)
			}
		}
		if len(unrecognized) > 0 {
			iss := newIssue(n, input, "code", "unrecognized_keys", "keys", unrecognized)
			iss.cont = carriesOn
			p.add(iss)
		}
	}
}

// tooLong fails an array over the limit of its leading length checks before any
// element is parsed, as Zod does.
func tooLong(n *node, p *payload, size int) bool {
	for _, ck := range n.checks {
		if !isLength(ck.kind) {
			break
		}
		if ck.kind == "min_length" || float64(size) <= ck.value {
			continue
		}
		before := len(p.issues)
		apply(ck, p)
		p.issues[before].cont = stops
		p.issues[before].stamp = &n.error
		return true
	}
	return false
}

func parseArray(n *node, p *payload) {
	input, ok := p.value.([]any)
	if !ok {
		p.add(typeIssue(n, "array", p.value))
		return
	}
	if tooLong(n, p, len(input)) {
		return
	}
	out := make([]any, len(input))
	p.value = out
	for i, item := range input {
		r := run(n.inner, &payload{value: item})
		if len(r.issues) > 0 {
			prefixed(p, float64(i), r.issues)
		}
		out[i] = r.value
	}
}

func parseRecord(n *node, p *payload) {
	input, ok := p.value.(*js.Object)
	if !ok {
		p.add(typeIssue(n, "record", p.value))
		return
	}
	out := js.NewObject()
	p.value = out
	for _, key := range input.Keys() {
		if key == "__proto__" {
			continue
		}
		k := run(n.key, &payload{value: key})
		if len(k.issues) > 0 {
			nested := []any{}
			for _, iss := range k.issues {
				nested = append(nested, iss.finalize())
			}
			p.add(newIssue(n, key, "code", "invalid_key", "origin", "record", "issues", nested, "path", []any{key}))
			continue
		}
		outKey, _ := k.value.(string)
		if outKey == "__proto__" {
			continue
		}
		r := run(n.inner, &payload{value: input.Get(key)})
		if len(r.issues) > 0 {
			prefixed(p, key, r.issues)
		}
		out.Set(outKey, r.value)
	}
}

func parseUnion(n *node, p *payload) *payload {
	if len(n.options) == 1 {
		return run(n.options[0], p)
	}
	if n.discriminator != "" {
		return parseDiscriminated(n, p)
	}
	results := make([]*payload, 0, len(n.options))
	for _, option := range n.options {
		r := run(option, &payload{value: p.value})
		if len(r.issues) == 0 {
			return r
		}
		results = append(results, r)
	}
	var open []*payload
	for _, r := range results {
		if !aborted(r, 0) {
			open = append(open, r)
		}
	}
	if len(open) == 1 {
		return open[0]
	}
	errors := []any{}
	for _, r := range results {
		nested := []any{}
		for _, iss := range r.issues {
			nested = append(nested, iss.finalize())
		}
		errors = append(errors, nested)
	}
	p.add(newIssue(n, p.value, "code", "invalid_union", "errors", errors))
	return p
}

func parseDiscriminated(n *node, p *payload) *payload {
	input, ok := p.value.(*js.Object)
	if !ok {
		if !isObject(p.value) {
			p.add(newIssue(n, p.value, "code", "invalid_type", "expected", "object"))
			return p
		}
	}
	tag := input.Get(n.discriminator)
	var options []any
	for i, tags := range n.tags {
		if contains(tags, tag) {
			return run(n.options[i], p)
		}
		options = append(options, tags...)
	}
	p.add(newIssue(n, input, "code", "invalid_union", "errors", []any{}, "note", "No matching discriminator",
		"discriminator", n.discriminator, "options", options, "path", []any{n.discriminator}))
	return p
}
