package claude

import (
	"slices"
	"testing"
)

func TestAccessEvents(t *testing.T) {
	var got []string
	stopFirst := OnAccessChanged(func(c AccessChange) { got = append(got, "first "+c.UserID) })
	stopSecond := OnAccessChanged(func(AccessChange) { panic("broken listener") })
	stopThird := OnAccessChanged(func(AccessChange) { got = append(got, "third") })
	defer stopThird()
	defer stopSecond()
	EmitAccessChanged(AccessChange{UserID: "u"})
	stopFirst()
	stopFirst()
	EmitAccessChanged(AccessChange{})
	if want := []string{"first u", "third", "third"}; !slices.Equal(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}
