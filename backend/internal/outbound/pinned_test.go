package outbound

import (
	"net/netip"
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
