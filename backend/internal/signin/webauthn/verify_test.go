package webauthn

import (
	"compress/gzip"
	"context"
	"encoding/base64"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/outbound"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

type lists map[string]string

func (l lists) RoundTrip(r *http.Request) (*http.Response, error) {
	encoded, ok := l[r.URL.String()]
	if !ok {
		return nil, errors.New("offline")
	}
	body, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return nil, err
	}
	return &http.Response{StatusCode: http.StatusOK, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(string(body)))}, nil
}

var expected = Expected{
	Origin:    "https://vectors.example",
	RPID:      "vectors.example",
	Challenge: func(challenge string) bool { return challenge == "dmVjdG9yIGNoYWxsZW5nZQ" },
}

func decoded(t *testing.T, credential string) *js.Object {
	t.Helper()
	unzipped, err := gzip.NewReader(base64.NewDecoder(base64.StdEncoding, strings.NewReader(credential)))
	if err != nil {
		t.Fatal(err)
	}
	text, err := io.ReadAll(unzipped)
	if err != nil {
		t.Fatal(err)
	}
	value, err := js.Parse(text)
	if err != nil {
		t.Fatal(err)
	}
	return value.(*js.Object)
}

func TestRegistrationVectors(t *testing.T) {
	previous := outbound.Client.Transport
	t.Cleanup(func() {
		outbound.Client.Transport = previous
		clock.Shift(0)
	})
	vectors.Replay(t, "registration", func(args vectors.Args) (any, error) {
		var credential string
		var roots Roots
		var crls lists
		var now int64
		args.Into(&credential, &roots, &crls, &now)
		clock.Shift(time.Until(time.UnixMilli(now)))
		outbound.Client.Transport = crls
		if len(roots) == 0 {
			roots = nil
		}
		registration, verified, err := VerifyRegistration(context.Background(), decoded(t, credential), expected, roots)
		if err != nil || !verified {
			return "refused", nil
		}
		return []any{registration.CredentialID, toBase64URL(registration.PublicKey), float64(registration.Counter), registration.BackedUp}, nil
	})
}

func TestAssertionVectors(t *testing.T) {
	vectors.Replay(t, "assertion", func(args vectors.Args) (any, error) {
		var credential string
		var publicKey string
		var counter int64
		args.Into(&credential, &publicKey, &counter)
		assertion, verified, err := VerifyAssertion(decoded(t, credential), expected, fromBase64URL(publicKey), counter)
		if err != nil || !verified {
			return "refused", nil
		}
		return []any{float64(assertion.Counter), assertion.BackedUp}, nil
	})
}
