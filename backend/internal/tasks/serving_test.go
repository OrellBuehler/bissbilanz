package tasks

// The vectors of backend/tools/vectors/tasks.ts.

import (
	"os"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/fooddata"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

func TestServingVectors(t *testing.T) {
	data, err := os.ReadFile("testdata/vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	parsed, err := js.Parse(data)
	if err != nil {
		t.Fatal(err)
	}
	vectors := object(parsed)
	cases := func(name string) []any { list, _ := vectors.Get(name).([]any); return list }
	for _, raw := range cases("measure") {
		c := object(raw)
		input := c.Get("args").([]any)[0].(string)
		var got any
		if m := parseMeasure(&input); m != nil {
			got = js.NewObject("amount", m.Amount, "unit", m.Unit)
		}
		if g, w := string(js.Stringify(got)), string(js.Stringify(c.Get("result"))); g != w {
			t.Errorf("parseMeasure(%q) = %s, want %s", input, g, w)
		}
	}
	for _, raw := range cases("check") {
		c := object(raw)
		args := c.Get("args").([]any)
		food, options := object(args[0]), object(args[2])
		got := checkAgainstOff(servingFood{
			ServingMacros: fooddata.ServingMacros{
				Calories: num(food.Get("calories")), Protein: num(food.Get("protein")),
				Carbs: num(food.Get("carbs")), Fat: num(food.Get("fat")),
			},
			servingSize: num(food.Get("servingSize")),
			servingUnit: str(food.Get("servingUnit")),
		}, offHintOf(object(args[1])), options.Get("realServings") == true, options.Get("checkValues") == true)
		want, _ := c.Get("result").(string)
		if got != want {
			t.Errorf("checkAgainstOff(%s)\n got %q\nwant %q", js.Stringify(args), got, want)
		}
	}
}
