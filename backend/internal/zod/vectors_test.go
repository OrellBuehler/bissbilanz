package zod

import (
	"compress/gzip"
	"encoding/json"
	"os"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

func markUndefined(v any) any {
	switch x := v.(type) {
	case js.Undefined:
		return "$undefined"
	case []any:
		out := make([]any, len(x))
		for i, item := range x {
			out[i] = markUndefined(item)
		}
		return out
	case *js.Object:
		out := js.NewObject()
		x.Each(func(k string, item any) { out.Set(k, markUndefined(item)) })
		return out
	}
	return v
}

// The vectors are what Zod itself answered, written by backend/tools/zod-vectors.ts.
func TestVectors(t *testing.T) {
	file, err := os.Open("testdata/vectors.json.gz")
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	reader, err := gzip.NewReader(file)
	if err != nil {
		t.Fatal(err)
	}
	synthetic, err := os.ReadFile("testdata/synthetic.json")
	if err != nil {
		t.Fatal(err)
	}
	extra, err := js.Parse(synthetic)
	if err != nil {
		t.Fatal(err)
	}
	const always = "synthetic:strict.refine"
	refine("", func(any) bool { return false }, always)
	t.Cleanup(func() { delete(refines, always) })
	extra.(*js.Object).Each(func(name string, v any) {
		n, err := compile(v)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		schemas()[name] = n
		t.Cleanup(func() { delete(schemas(), name) })
	})
	// encoding/json loses lone surrogates, which the inputs hold as text.
	var vectors []struct {
		S, In, Out, Format, Message, Flatten, MCP string
	}
	var raw []json.RawMessage
	if err := json.NewDecoder(reader).Decode(&raw); err != nil {
		t.Fatal(err)
	}
	for _, r := range raw {
		parsed, err := js.Parse(r)
		if err != nil {
			t.Fatal(err)
		}
		o := parsed.(*js.Object)
		get := func(key string) string {
			s, _ := o.Get(key).(string)
			return s
		}
		vectors = append(vectors, struct{ S, In, Out, Format, Message, Flatten, MCP string }{
			get("s"), get("in"), get("out"), get("format"), get("message"), get("flatten"), get("mcp"),
		})
	}

	covered := map[string]int{}
	failed := map[string]int{}
	total := 0
	for _, v := range vectors {
		covered[v.S]++
		input, err := js.Parse([]byte(v.In))
		if err != nil {
			t.Fatalf("%s: %v", v.S, err)
		}
		out, e := Parse(v.S, input)
		var what, got, want string
		switch {
		case e == nil && v.Out == "":
			what, got, want = "accepted", string(js.Stringify(markUndefined(out))), v.Message
		case e == nil:
			what, got, want = "output", string(js.Stringify(markUndefined(out))), v.Out
		case v.Out != "":
			what, got, want = "rejected", e.Message(), v.Out
		case e.Message() != v.Message:
			what, got, want = "message", e.Message(), v.Message
		case string(js.Stringify(e.Format())) != v.Format:
			what, got, want = "format", string(js.Stringify(e.Format())), v.Format
		case string(js.Stringify(e.Flatten())) != v.Flatten:
			what, got, want = "flatten", string(js.Stringify(e.Flatten())), v.Flatten
		case v.MCP != "" && e.MCPMessage() != v.MCP:
			what, got, want = "mcp message", e.MCPMessage(), v.MCP
		}
		if got == want {
			continue
		}
		total++
		if failed[v.S]++; failed[v.S] <= 2 && total <= 25 {
			t.Errorf("%s %s: %s\n got  %.700s\n want %.700s", v.S, what, v.In, got, want)
		}
	}
	if total > 0 {
		t.Errorf("%d of %d vectors differ, in %d schemas", total, len(vectors), len(failed))
	}
	for name := range schemas() {
		if covered[name] < 60 {
			t.Errorf("%s has only %d vectors", name, covered[name])
		}
	}
}
