// Package zod validates request values exactly as the Zod schemas of the
// TypeScript backend did: the same parsed output, issues and messages. The
// schemas are exported to schemas.json by backend/tools/export-schemas.ts; their
// closures are ported by hand in fns_*.go.
//
// Values are the dynamic values of package js.
package zod

import (
	_ "embed"
	"fmt"
	"regexp"
	"strings"
	"sync"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

//go:embed schemas.json
var schemasJSON []byte

type check struct {
	kind      string
	value     float64
	inclusive bool
	abort     bool
	error     string
	format    string
	pattern   string
	re        *regexp.Regexp
	path      []any
	refine    func(any) bool
	super     func(any, func(*js.Object))
}

type field struct {
	key  string
	node *node
}

type node struct {
	t        string
	error    string
	coerce   bool
	checks   []*check
	shape    []field
	keys     map[string]bool
	catchall *node
	// element of an array, inner of a wrapper, value of a record
	inner, key, in, out *node
	values              []any
	options             []*node
	discriminator       string
	tags                [][]any
	def                 any
	transform           func(any) any
	truthy, falsy       []string

	// Zod's optin ("", "optional" or "defaulted") and optout === "optional".
	optin  string
	optout bool
}

func text(o *js.Object, key string) string {
	s, _ := o.Get(key).(string)
	return s
}

func flag(o *js.Object, key string) bool {
	b, _ := o.Get(key).(bool)
	return b
}

func list(o *js.Object, key string) []any {
	l, _ := o.Get(key).([]any)
	return l
}

func strs(o *js.Object, key string) []string {
	var out []string
	for _, v := range list(o, key) {
		out = append(out, v.(string))
	}
	return out
}

func compileCheck(o *js.Object) (*check, error) {
	c := &check{
		kind: text(o, "c"), inclusive: flag(o, "inclusive"), abort: flag(o, "abort"),
		error: text(o, "error"), format: text(o, "format"),
	}
	c.value, _ = o.Get("value").(float64)
	if o.Has("source") {
		source, flags := text(o, "source"), text(o, "flags")
		if flags != "" {
			return nil, fmt.Errorf("regex flags %q are not supported", flags)
		}
		c.pattern = "/" + source + "/" + flags
		re, err := compileRegex(source)
		if err != nil {
			return nil, err
		}
		c.re = re
	}
	if p, ok := o.Get("path").([]any); ok {
		c.path = p
	}
	switch c.kind {
	case "refine":
		f, ok := refines[text(o, "fn")]
		if !ok {
			return nil, fmt.Errorf("no Go function for %q", text(o, "fn"))
		}
		c.refine = f.fn
	case "super":
		f, ok := supers[text(o, "fn")]
		if !ok {
			return nil, fmt.Errorf("no Go function for %q", text(o, "fn"))
		}
		c.super = f.fn
	case "max_length", "min_length", "length_equals", "less_than", "greater_than", "multiple_of",
		"number_format", "string_format", "trim", "lowercase":
	default:
		return nil, fmt.Errorf("unknown check %q", c.kind)
	}
	return c, nil
}

// compileRegex translates the parts of a JavaScript pattern RE2 reads differently.
func compileRegex(source string) (*regexp.Regexp, error) {
	const space = `\t\n\x0b\x0c\r \x{a0}\x{1680}\x{2000}-\x{200a}\x{2028}\x{2029}\x{202f}\x{205f}\x{3000}\x{feff}`
	var b strings.Builder
	class := false
	for i := 0; i < len(source); i++ {
		switch c := source[i]; {
		case c == '\\' && i+1 < len(source):
			i++
			switch {
			case source[i] == 's' && class:
				b.WriteString(space)
			case source[i] == 's':
				b.WriteString("[" + space + "]")
			case source[i] == 'S' && !class:
				b.WriteString("[^" + space + "]")
			case source[i] == 'S':
				return nil, fmt.Errorf("\\S inside a class: %s", source)
			default:
				b.WriteByte('\\')
				b.WriteByte(source[i])
			}
		case c == '[' && !class:
			class = true
			b.WriteByte(c)
		case c == ']':
			class = false
			b.WriteByte(c)
		case c == '.' && !class:
			b.WriteString(`[^\n\r\x{2028}\x{2029}]`)
		default:
			b.WriteByte(c)
		}
	}
	return regexp.Compile(b.String())
}

func compile(v any) (*node, error) {
	o, ok := v.(*js.Object)
	if !ok {
		return nil, fmt.Errorf("not a schema: %v", v)
	}
	n := &node{
		t: text(o, "t"), error: text(o, "error"), coerce: flag(o, "coerce"),
		values: list(o, "values"), discriminator: text(o, "discriminator"),
		truthy: strs(o, "truthy"), falsy: strs(o, "falsy"),
	}
	child := func(key string, dst **node) error {
		if !o.Has(key) {
			return nil
		}
		c, err := compile(o.Get(key))
		*dst = c
		return err
	}
	for _, c := range list(o, "checks") {
		ck, err := compileCheck(c.(*js.Object))
		if err != nil {
			return nil, err
		}
		n.checks = append(n.checks, ck)
	}
	if o.Has("shape") {
		n.keys = map[string]bool{}
		for _, pair := range list(o, "shape") {
			p := pair.([]any)
			c, err := compile(p[1])
			if err != nil {
				return nil, err
			}
			key := p[0].(string)
			n.shape = append(n.shape, field{key, c})
			n.keys[key] = true
		}
	}
	for _, key := range []struct {
		name string
		dst  **node
	}{
		{"catchall", &n.catchall}, {"inner", &n.inner}, {"element", &n.inner},
		{"key", &n.key}, {"in", &n.in}, {"out", &n.out},
	} {
		if err := child(key.name, key.dst); err != nil {
			return nil, err
		}
	}
	if n.t == "record" {
		if err := child("value", &n.inner); err != nil {
			return nil, err
		}
	}
	for _, option := range list(o, "options") {
		c, err := compile(option)
		if err != nil {
			return nil, err
		}
		n.options = append(n.options, c)
	}
	for _, tags := range list(o, "tags") {
		n.tags = append(n.tags, tags.([]any))
	}
	if o.Has("default") {
		n.def = o.Get("default")
	}

	switch n.t {
	case "optional":
		n.optin, n.optout = "optional", true
		if n.inner.optin == "defaulted" {
			n.optin = "defaulted"
		}
	case "nullable":
		n.optin, n.optout = n.inner.optin, n.inner.optout
	case "default", "prefault":
		n.optin = "defaulted"
	case "transform":
		n.optin = "optional"
		f, ok := transforms[text(o, "fn")]
		if !ok {
			return nil, fmt.Errorf("no Go function for %q", text(o, "fn"))
		}
		n.transform = f.fn
	case "pipe":
		n.optin, n.optout = n.in.optin, n.out.optout
	case "union":
		for _, option := range n.options {
			if option.optin == "defaulted" || (option.optin != "" && n.optin == "") {
				n.optin = option.optin
			}
			n.optout = n.optout || option.optout
		}
	case "string", "number", "boolean", "unknown", "any", "never", "object", "array", "record",
		"enum", "literal", "stringbool":
	default:
		return nil, fmt.Errorf("unknown schema type %q", n.t)
	}
	return n, nil
}

var schemas = sync.OnceValue(func() map[string]*node {
	parsed, err := js.Parse(schemasJSON)
	if err != nil {
		panic(err)
	}
	out := map[string]*node{}
	parsed.(*js.Object).Each(func(name string, v any) {
		n, err := compile(v)
		if err != nil {
			panic(fmt.Sprintf("zod: schema %s: %v", name, err))
		}
		out[name] = n
	})
	return out
})

// Has reports whether a schema of this name was exported.
func Has(name string) bool {
	_, ok := schemas()[name]
	return ok
}
