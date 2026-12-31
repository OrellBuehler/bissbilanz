package webauthn

import (
	"crypto/rand"
	"errors"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// Descriptor names a stored passkey in a ceremony's options.
type Descriptor struct {
	ID         string
	Transports *[]string
}

// object builds a JSON object from keys and values in order.
func object(pairs ...any) *js.Object {
	out := js.NewObject()
	for i := 0; i+1 < len(pairs); i += 2 {
		out.Set(pairs[i].(string), pairs[i+1])
	}
	return out
}

func newChallenge() string {
	b := make([]byte, 32)
	rand.Read(b)
	return toBase64URL(b)
}

func descriptors(list []Descriptor) ([]any, error) {
	out := []any{}
	for _, item := range list {
		if !isBase64URL(item.ID) {
			return nil, errors.New("credential id is not a valid base64url string")
		}
		entry := object("id", strings.ReplaceAll(item.ID, "=", ""))
		if item.Transports != nil {
			transports := []any{}
			for _, transport := range *item.Transports {
				transports = append(transports, transport)
			}
			entry.Set("transports", transports)
		}
		entry.Set("type", "public-key")
		out = append(out, entry)
	}
	return out, nil
}

// RegistrationOptions asks for a new discoverable passkey with user
// verification. It also returns the challenge.
func RegistrationOptions(rpName, rpID string, userID []byte, userName string, exclude []Descriptor) (*js.Object, string, error) {
	excluded, err := descriptors(exclude)
	if err != nil {
		return nil, "", err
	}
	algorithms := []any{}
	for _, alg := range supportedAlgorithms {
		algorithms = append(algorithms, object("alg", alg, "type", "public-key"))
	}
	challenge := newChallenge()
	return object(
		"challenge", challenge,
		"rp", object("name", rpName, "id", rpID),
		"user", object("id", toBase64URL(userID), "name", userName, "displayName", userName),
		"pubKeyCredParams", algorithms,
		"timeout", float64(60000),
		"attestation", "none",
		"excludeCredentials", excluded,
		"authenticatorSelection", object("residentKey", "required", "userVerification", "required", "requireResidentKey", true),
		"extensions", object("credProps", true),
		"hints", []any{},
	), challenge, nil
}

// AuthenticationOptions asks for a signature with user verification.
func AuthenticationOptions(rpID string, allow []Descriptor) (*js.Object, string, error) {
	allowed, err := descriptors(allow)
	if err != nil {
		return nil, "", err
	}
	challenge := newChallenge()
	return object(
		"rpId", rpID,
		"challenge", challenge,
		"allowCredentials", allowed,
		"timeout", float64(60000),
		"userVerification", "required",
	), challenge, nil
}
