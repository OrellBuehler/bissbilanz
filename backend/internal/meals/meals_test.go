package meals

import (
	"reflect"
	"testing"
)

func TestNormalizeAndOrder(t *testing.T) {
	for in, want := range map[string]string{"SNACK": "Snacks", "lunch": "Lunch", "Brunch": "Brunch", "": ""} {
		if got := Normalize(in); got != want {
			t.Errorf("Normalize(%q) = %q", in, got)
		}
	}
	got := Order([]string{"Late", "Lunch", "Late", "Early"}, []string{"Early", "Dinner"})
	want := []string{"Early", "Dinner", "Breakfast", "Lunch", "Snacks", "Late"}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("Order = %v", got)
	}
}

func TestTimeframes(t *testing.T) {
	cases := map[string][]TimeframeInput{
		MissingMealType: {{" ", "01:00", "02:00"}},
		InvalidTime:     {{"A", "24:00", "02:00"}},
		InvalidRange:    {{"A", "02:00", "02:00"}},
		Overlap:         {{"A", "01:00", "03:00"}, {"B", "02:00", "04:00"}},
		"":              {{"B", "03:00", "04:00"}, {"A", "01:00", "03:00"}},
	}
	for want, in := range cases {
		out, code := ValidateTimeframes(in)
		if code != want {
			t.Errorf("%v: %q", in, code)
		}
		if want == "" && out[0].MealType != "A" {
			t.Errorf("not sorted: %v", out)
		}
	}
}
