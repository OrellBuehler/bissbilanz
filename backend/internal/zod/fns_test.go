package zod

import (
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

func TestClosures(t *testing.T) {
	parsed, err := js.Parse(schemasJSON)
	if err != nil {
		t.Fatal(err)
	}
	used := map[string]string{}
	var walk func(v any)
	walk = func(v any) {
		switch x := v.(type) {
		case []any:
			for _, item := range x {
				walk(item)
			}
		case *js.Object:
			if name, ok := x.Get("fn").(string); ok {
				used[name] = x.Get("src").(string)
			}
			x.Each(func(_ string, item any) { walk(item) })
		}
	}
	walk(parsed)

	registered := map[string]string{}
	for name, f := range refines {
		registered[name] = f.sha
	}
	for name, f := range supers {
		registered[name] = f.sha
	}
	for name, f := range transforms {
		registered[name] = f.sha
	}
	for name, sha := range used {
		switch got, ok := registered[name]; {
		case !ok:
			t.Errorf("%s has no Go function", name)
		case got != sha:
			t.Errorf("%s changed in TypeScript: ported from %s, now %s", name, got, sha)
		}
	}
	for name := range registered {
		if _, ok := used[name]; !ok {
			t.Errorf("%s is registered but no schema uses it", name)
		}
	}
}
