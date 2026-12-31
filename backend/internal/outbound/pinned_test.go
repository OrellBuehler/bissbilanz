package outbound

import (
	"net/netip"
	"os"
	"strings"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func TestVectors(t *testing.T) {
	vectors.Replay(t, "public", func(args vectors.Args) (any, error) {
		var addr netip.Addr
		args.Into(&addr)
		return IsPublic(addr), nil
	})
}

func TestUserAgentIsProductionBun(t *testing.T) {
	version, err := os.ReadFile("../../../.bun-version")
	if err != nil {
		t.Fatal(err)
	}
	if want := "Bun/" + strings.TrimSpace(string(version)); fetchHeaders["User-Agent"] != want {
		t.Errorf("the image runs %s, requests say %s", want, fetchHeaders["User-Agent"])
	}
}
