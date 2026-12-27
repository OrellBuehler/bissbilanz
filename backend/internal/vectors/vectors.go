// Package vectors replays, in tests, what backend/tools/vectors recorded from
// the TypeScript code.
package vectors

import (
	"encoding/json"
	"os"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

type vector struct {
	Args   json.RawMessage `json:"args"`
	Result json.RawMessage `json:"result"`
	Error  *string         `json:"error"`
}

// Replay calls fn with the arguments of every vector of a group in
// testdata/vectors.json, and compares its answer as JSON text, key order
// included. fn decodes its arguments with Args; an error it returns has to match
// the recorded one.
func Replay(t *testing.T, group string, fn func(args Args) (any, error)) {
	t.Helper()
	data, err := os.ReadFile("testdata/vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	var groups map[string][]vector
	if err := json.Unmarshal(data, &groups); err != nil {
		t.Fatal(err)
	}
	if len(groups[group]) == 0 {
		t.Fatalf("no vectors of the name %q", group)
	}
	t.Run(group, func(t *testing.T) {
		failed := 0
		for _, v := range groups[group] {
			got, want := "", string(v.Result)
			result, err := fn(Args{t, v.Args})
			switch {
			case err != nil:
				got = "error: " + err.Error()
			default:
				got = string(js.Stringify(result))
			}
			if v.Error != nil {
				want = "error: " + *v.Error
			}
			if got == want {
				continue
			}
			if failed++; failed <= 10 {
				t.Errorf("%s\n got %s\nwant %s", cut(string(v.Args)), cut(got), cut(want))
			}
		}
		if failed > 0 {
			t.Errorf("%d of %d differ", failed, len(groups[group]))
		}
	})
}

func cut(s string) string {
	if len(s) > 600 {
		return s[:600] + "…"
	}
	return s
}

type Args struct {
	t   *testing.T
	raw json.RawMessage
}

// Into decodes the arguments into pointers with encoding/json; missing ones stay.
func (a Args) Into(targets ...any) {
	a.t.Helper()
	if err := json.Unmarshal(a.raw, &targets); err != nil {
		a.t.Fatalf("%s: %v", a.raw, err)
	}
}

// Values are the arguments as js values (float64, string, *js.Object, []any …).
func (a Args) Values() []any {
	v, err := js.Parse(a.raw)
	if err != nil {
		a.t.Fatal(err)
	}
	return v.([]any)
}

// OrNull is a result that the original spells null.
func OrNull[T any](v T, ok bool) any {
	if !ok {
		return nil
	}
	return v
}
