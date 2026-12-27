package nutrients

import "testing"

func TestCatalog(t *testing.T) {
	if len(All) != len(AllKeys) {
		t.Fatalf("%d definitions, %d keys", len(All), len(AllKeys))
	}
	for i, d := range All {
		if d.Key != AllKeys[i] || !IsKey(d.Key) {
			t.Errorf("key %d: %s, %s", i, d.Key, AllKeys[i])
		}
	}
	if IsKey("calories") || IsKey("constructor") {
		t.Error("unknown key accepted")
	}
	if max, ok := CustomReferenceMax("manganese"); !ok || max != 230 {
		t.Errorf("manganese: %v %v", max, ok)
	}
}
