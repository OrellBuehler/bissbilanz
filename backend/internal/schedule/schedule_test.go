package schedule

import (
	"encoding/json"
	"os"
	"reflect"
	"testing"
)

type input struct {
	Rule         *string `json:"rule"`
	StartDate    *string `json:"startDate"`
	Day          string  `json:"day"`
	From         string  `json:"from"`
	ScheduleType string  `json:"scheduleType"`
	ScheduleDays []int   `json:"scheduleDays"`
	ScheduleRule *string `json:"scheduleRule"`
}

func TestSharedFixture(t *testing.T) {
	data, err := os.ReadFile("../../../tests/fixtures/shared/supplement-schedule.json")
	if err != nil {
		t.Fatal(err)
	}
	var fixture struct {
		Cases []struct {
			Fn       string          `json:"fn"`
			Name     string          `json:"name"`
			Input    input           `json:"input"`
			Expected json.RawMessage `json:"expected"`
		} `json:"cases"`
	}
	if err := json.Unmarshal(data, &fixture); err != nil {
		t.Fatal(err)
	}
	if len(fixture.Cases) == 0 {
		t.Fatal("no cases")
	}
	text := func(v string, ok bool) any {
		if !ok {
			return nil
		}
		return v
	}
	for _, c := range fixture.Cases {
		in := c.Input
		var rule Rule
		ruled := false
		if in.Rule != nil {
			rule, ruled = Parse(*in.Rule)
		}
		var got any
		switch c.Fn {
		case "normalizeScheduleRule":
			if in.Rule == nil {
				got = nil
			} else {
				v, ok := Normalize(*in.Rule)
				got = text(v, ok)
			}
		case "isScheduleDue":
			got = ruled && IsDue(rule, in.StartDate, in.Day)
		case "scheduleRuleFromLegacy":
			r, ok := FromLegacy(in.ScheduleType, in.ScheduleDays)
			got = text(Format(r), ok)
		case "legacyScheduleFromRule":
			if ruled {
				legacy := ToLegacy(rule)
				got = map[string]any{"scheduleType": legacy.ScheduleType, "scheduleDays": legacy.ScheduleDays}
			}
		case "supplementScheduleRule":
			v, ok := Resolved(Supplement{ScheduleRule: in.ScheduleRule, ScheduleType: in.ScheduleType, ScheduleDays: in.ScheduleDays})
			got = text(v, ok)
		case "nextScheduleDay":
			var v string
			ok := false
			if ruled {
				v, ok = NextDay(rule, in.StartDate, in.From)
			}
			got = text(v, ok)
		default:
			t.Fatalf("unknown function %s", c.Fn)
		}
		actual, _ := json.Marshal(got)
		var a, b any
		_ = json.Unmarshal(actual, &a)
		_ = json.Unmarshal(c.Expected, &b)
		if !reflect.DeepEqual(a, b) {
			t.Errorf("%s/%s: got %s, want %s", c.Fn, c.Name, actual, c.Expected)
		}
	}
}
