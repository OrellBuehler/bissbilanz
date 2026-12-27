package js

import (
	"encoding/hex"
	"math"
	"os"
	"sort"
	"strconv"
	"testing"
)

func vectors(t *testing.T) *Object {
	t.Helper()
	data, err := os.ReadFile("testdata/vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	v, err := Parse(data)
	if err != nil {
		t.Fatal(err)
	}
	return v.(*Object)
}

func rows(v any) [][]any {
	var out [][]any
	for _, r := range v.([]any) {
		out = append(out, r.([]any))
	}
	return out
}

func TestNumbers(t *testing.T) {
	for _, r := range rows(vectors(t).Get("numbers")) {
		in := r[0].(string)
		f, _ := strconv.ParseFloat(in, 64)
		check := func(what, got, want string) {
			if got != want {
				t.Errorf("%s(%s) = %s, want %s", what, in, got, want)
			}
		}
		check("String", NumberString(f), r[1].(string))
		check("stringify", string(Stringify(f)), r[2].(string))
		round := Round(f)
		check("round", NumberString(round), r[3].(string))
		if (round == 0 && math.Signbit(round)) != r[4].(bool) {
			t.Errorf("round(%s) has the wrong sign of zero", in)
		}
		for i, digits := range []int{0, 1, 2, 6} {
			check("toFixed"+strconv.Itoa(digits), ToFixed(f, digits), r[5+i].(string))
		}
	}
}

func TestDates(t *testing.T) {
	for _, r := range rows(vectors(t).Get("dates")) {
		got, ok := ParseDate(r[0].(string))
		if r[1] == nil {
			if ok {
				t.Errorf("ParseDate(%q) = %s, want NaN", r[0], got)
			}
			continue
		}
		if !ok || Millis(got) != r[1].(float64) {
			t.Errorf("ParseDate(%q) = %v %v, want %v", r[0], ISOString(got), ok, r[2])
			continue
		}
		if ISOString(got) != r[2].(string) {
			t.Errorf("ISOString(%q) = %s, want %s", r[0], ISOString(got), r[2])
		}
	}
}

func TestToNumber(t *testing.T) {
	for _, r := range rows(vectors(t).Get("toNumber")) {
		in := r[0].(string)
		for i, got := range []float64{ParseNumber(in), ParseFloat(in), ParseInt(in)} {
			if NumberString(got) != r[1+i].(string) {
				t.Errorf("%s(%q) = %s, want %s", []string{"Number", "parseFloat", "parseInt"}[i], in, NumberString(got), r[1+i])
			}
		}
	}
}

func TestStrings(t *testing.T) {
	var all []string
	for _, item := range vectors(t).Get("strings").([]any) {
		o := item.(*Object)
		var units []uint16
		for _, u := range o.Get("units").([]any) {
			units = append(units, uint16(u.(float64)))
		}
		s := FromUnits(units)
		all = append(all, s)
		for what, got := range map[string]string{
			"json":  string(Stringify(s)),
			"lower": string(Stringify(ToLower(s))),
			"upper": string(Stringify(ToUpper(s))),
			"utf8":  hex.EncodeToString([]byte(ValidUTF8(s))),
		} {
			if got != o.Get(what).(string) {
				t.Errorf("%s(%s) = %s, want %s", what, o.Get("json"), got, o.Get(what))
			}
		}
		if Len(s) != int(o.Get("length").(float64)) {
			t.Errorf("Len(%s) = %d", o.Get("json"), Len(s))
		}
		if FromUnits(Units(s)) != s {
			t.Errorf("Units(%s) does not round-trip", o.Get("json"))
		}
	}
	all = append(all, "z", "Z", "a", "é", "\uffff", "\U00010000")
	sort.SliceStable(all, func(i, j int) bool { return Compare(all[i], all[j]) < 0 })
	for i, want := range vectors(t).Get("sorted").([]any) {
		if got := string(Stringify(all[i])); got != want {
			t.Errorf("sorted[%d] = %s, want %s", i, got, want)
		}
	}
}

func TestJSON(t *testing.T) {
	v := vectors(t)
	for _, r := range rows(v.Get("json")) {
		got, err := Parse([]byte(r[0].(string)))
		if err != nil || string(Stringify(got)) != r[1].(string) {
			t.Errorf("Parse(%s) = %s %v, want %s", r[0], Stringify(got), err, r[1])
		}
	}
	for _, text := range v.Get("badJson").([]any) {
		if got, err := Parse([]byte(text.(string))); err == nil {
			t.Errorf("Parse(%q) = %s, want an error", text, Stringify(got))
		}
	}
}

func TestStringifyStructs(t *testing.T) {
	type base struct {
		ID   string   `json:"id"`
		Name *string  `json:"name"`
		Note Opt[int] `json:"note"`
	}
	type row struct {
		base
		Labels []string `json:"labels"`
		Name   string   `json:"name"`
		N      Opt[int] `json:"n"`
	}
	got := string(Stringify(row{base: base{ID: "x"}, Name: "y", N: Null[int]()}))
	if want := `{"id":"x","name":"y","labels":[],"n":null}`; got != want {
		t.Errorf("got %s, want %s", got, want)
	}
}
