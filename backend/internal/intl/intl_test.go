package intl

import (
	"encoding/json"
	"os"
	"testing"
	"time"
)

func TestVectors(t *testing.T) {
	var vectors struct {
		Pairs [][3]any `json:"pairs"`
		Zones [][2]any `json:"zones"`
	}
	data, err := os.ReadFile("testdata/vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(data, &vectors); err != nil {
		t.Fatal(err)
	}
	failed := 0
	for _, p := range vectors.Pairs {
		a, b, want := p[0].(string), p[1].(string), int(p[2].(float64))
		if got := LocaleCompare(a, b); got != want {
			if failed++; failed < 40 {
				t.Errorf("LocaleCompare(%q, %q) = %d, want %d", a, b, got, want)
			}
		}
	}
	t.Logf("%d of %d pairs differ", failed, len(vectors.Pairs))
	for _, z := range vectors.Zones {
		at, err := Zone(z[0].(string))
		if err != nil {
			t.Errorf("Zone(%q): %v", z[0], err)
			continue
		}
		for _, sample := range z[1].([]any) {
			ms, want := int64(sample.([]any)[0].(float64)), sample.([]any)[1].(string)
			if got := time.UnixMilli(ms).In(at).Format("2006-01-02 15:04:05"); got != want {
				t.Errorf("%s at %d: got %s, want %s", z[0], ms, got, want)
			}
		}
	}
}
