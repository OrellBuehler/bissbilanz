package zod

import (
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

func TestParseInto(t *testing.T) {
	type weight struct {
		WeightKg  float64        `json:"weightKg"`
		EntryDate string         `json:"entryDate"`
		Notes     js.Opt[string] `json:"notes"`
	}
	parse := func(pairs ...any) weight {
		w, e := ParseInto[weight]("weightCreateSchema", js.NewObject(pairs...))
		if e != nil {
			t.Fatal(e)
		}
		return w
	}
	w := parse("weightKg", "80.5", "entryDate", "2026-01-02", "extra", 1.0)
	if w.WeightKg != 80.5 || w.EntryDate != "2026-01-02" || w.Notes.Set {
		t.Errorf("%+v", w)
	}
	if w = parse("weightKg", 1.0, "entryDate", "2026-01-02", "notes", nil); !w.Notes.Set || !w.Notes.Null {
		t.Errorf("%+v", w)
	}
	var nested struct {
		A *int             `json:"a"`
		B []map[string]any `json:"b"`
		C struct{ D bool } `json:"c"`
	}
	in := js.NewObject("a", 3.0, "b", []any{js.NewObject("x", nil)}, "c", js.NewObject("D", true))
	if err := Decode(in, &nested); err != nil || *nested.A != 3 || len(nested.B) != 1 || !nested.C.D {
		t.Errorf("%+v %v", nested, err)
	}
	if err := Decode(js.NewObject("a", 1.5), &nested); err == nil {
		t.Error("fraction decoded into int")
	}
	if _, e := ParseInto[weight]("weightCreateSchema", nil); e == nil || e.Error() != e.Message() {
		t.Error("expected an error")
	}
}
