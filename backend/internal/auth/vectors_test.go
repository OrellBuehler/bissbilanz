package auth

import (
	"context"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func TestRuleVectors(t *testing.T) {
	vectors.Replay(t, "username", func(args vectors.Args) (any, error) {
		key, ok := UsernameKey(args.Values()[0].(string))
		return vectors.OrNull(key, ok), nil
	})
	vectors.Replay(t, "returnAddress", func(args vectors.Args) (any, error) {
		address := ReturnAddress(args.Values()[0].(string))
		return vectors.OrNull(address, address != ""), nil
	})
}

func TestClientMetadataVectors(t *testing.T) {
	vectors.Replay(t, "clientURL", func(args vectors.Args) (any, error) {
		return IsClientIDMetadataURL(args.Values()[0].(string)), nil
	})
	vectors.Replay(t, "metadata", func(args vectors.Args) (any, error) {
		m := ParseClientIDMetadata(context.Background(), "https://app.example/client", args.Values()[0])
		if m == nil {
			return nil, nil
		}
		return js.NewObject("clientId", m.ClientID, "clientName", vectors.OrNull(deref(m.ClientName)),
			"clientUri", vectors.OrNull(deref(m.ClientURI)), "redirectUris", m.RedirectURIs), nil
	})
}

func deref(s *string) (string, bool) {
	if s == nil {
		return "", false
	}
	return *s, true
}
