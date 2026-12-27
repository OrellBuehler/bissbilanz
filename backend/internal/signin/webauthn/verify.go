package webauthn

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// Expected is what a ceremony's answer is checked against. Challenge spends the
// challenge it is asked about.
type Expected struct {
	Origin    string
	RPID      string
	Challenge func(challenge string) bool
}

// Registration is a passkey an authenticator has just made.
type Registration struct {
	CredentialID string
	PublicKey    []byte
	Counter      uint32
	Transports   any
	BackedUp     bool
}

// Assertion is what a verified sign-in says about its passkey.
type Assertion struct {
	Counter  uint32
	BackedUp bool
}

func isString(value any, expected string) bool {
	s, ok := value.(string)
	return ok && s == expected
}

func property(object any, key string) any {
	if o, ok := object.(*js.Object); ok {
		return o.Get(key)
	}
	return nil
}

func text64(response *js.Object, key string) (string, error) {
	value, ok := property(response.Get("response"), key).(string)
	if !ok {
		return "", fmt.Errorf("credential response %s is not a string", key)
	}
	return value, nil
}

func checkFrame(credential *js.Object) error {
	id, _ := credential.Get("id").(string)
	if id == "" {
		return errors.New("missing credential ID")
	}
	if !isString(credential.Get("rawId"), id) {
		return errors.New("credential ID was not base64url-encoded")
	}
	if !isString(credential.Get("type"), "public-key") {
		return errors.New(`unexpected credential type, expected "public-key"`)
	}
	return nil
}

// checkClientData checks what the browser says it signed, spending the challenge.
func checkClientData(encoded, kind string, expected Expected, bindings []string) error {
	parsed, err := js.Parse([]byte(js.DecodeText(fromBase64URL(encoded))))
	if err != nil {
		return err
	}
	data, ok := parsed.(*js.Object)
	if !ok {
		return errors.New("client data is not an object")
	}
	if !isString(data.Get("type"), kind) {
		return errors.New("unexpected response type")
	}
	challenge, ok := data.Get("challenge").(string)
	if !ok || !expected.Challenge(challenge) {
		return errors.New("unexpected response challenge")
	}
	if truthy(data.Get("topOrigin")) {
		return errors.New("a cross-origin ceremony is not expected")
	}
	if !isString(data.Get("origin"), expected.Origin) {
		return errors.New("unexpected response origin")
	}
	if binding := data.Get("tokenBinding"); truthy(binding) {
		switch binding.(type) {
		case *js.Object, []any:
		default:
			return errors.New("unexpected value for tokenBinding")
		}
		status, _ := property(binding, "status").(string)
		if !slices.Contains(bindings, status) {
			return errors.New("unexpected tokenBinding status")
		}
	}
	return nil
}

func checkAuthData(data *authData, expected Expected) error {
	if !bytes.Equal(data.rpIDHash, sum256([]byte(expected.RPID))) {
		return errors.New("unexpected RP ID hash")
	}
	if !data.flags.up {
		return errors.New("user presence was required, but user was not present")
	}
	if !data.flags.uv {
		return errors.New("user verification was required, but user could not be verified")
	}
	return nil
}

var errBackupFlags = errors.New("single-device credential indicated that it was backed up")

func credentialAlgorithm(publicKey []byte) (*cborMap, float64, error) {
	key, err := decodeMap(publicKey)
	if err != nil {
		return nil, 0, err
	}
	alg, ok := key.get(coseAlg).(float64)
	if !ok {
		return nil, 0, errors.New("credential public key was missing numeric alg")
	}
	return key, alg, nil
}

// VerifyRegistration checks the answer to registration options. A refusal is an
// error; false means the attestation signature did not verify.
func VerifyRegistration(ctx context.Context, credential *js.Object, expected Expected, roots Roots) (*Registration, bool, error) {
	if err := checkFrame(credential); err != nil {
		return nil, false, err
	}
	clientData, err := text64(credential, "clientDataJSON")
	if err != nil {
		return nil, false, err
	}
	if err := checkClientData(clientData, "webauthn.create", expected, []string{"present", "supported", "not-supported"}); err != nil {
		return nil, false, err
	}
	encoded, err := text64(credential, "attestationObject")
	if err != nil {
		return nil, false, err
	}
	object, err := decodeMap(fromBase64URL(encoded))
	if err != nil {
		return nil, false, err
	}
	raw, ok := object.get("authData").([]byte)
	if !ok {
		return nil, false, errAuthData
	}
	data, err := parseAuthData(raw)
	if err != nil {
		return nil, false, err
	}
	if err := checkAuthData(data, expected); err != nil {
		return nil, false, err
	}
	if data.credentialID == nil || data.publicKey == nil || data.aaguid == nil {
		return nil, false, errors.New("no credential was provided by the authenticator")
	}
	_, alg, err := credentialAlgorithm(data.publicKey)
	if err != nil {
		return nil, false, err
	}
	if !slices.Contains(supportedAlgorithms, alg) {
		return nil, false, errors.New("unexpected public key alg")
	}
	if roots == nil {
		roots = rootCertificates
	}
	format := object.get("fmt")
	name, _ := format.(string)
	verified, err := verifyStatement(ctx, format, attestation{
		statement:    object.get("attStmt"),
		authData:     raw,
		clientHash:   sum256(fromBase64URL(clientData)),
		rpIDHash:     data.rpIDHash,
		credentialID: data.credentialID,
		publicKey:    data.publicKey,
		aaguid:       data.aaguid,
		roots:        roots[name],
	})
	if err != nil || !verified {
		return nil, false, err
	}
	if !data.flags.be && data.flags.bs {
		return nil, false, errBackupFlags
	}
	return &Registration{
		CredentialID: toBase64URL(data.credentialID),
		PublicKey:    data.publicKey,
		Counter:      data.counter,
		Transports:   property(credential.Get("response"), "transports"),
		BackedUp:     data.flags.bs,
	}, true, nil
}

// VerifyAssertion checks a signature made with a stored passkey.
func VerifyAssertion(credential *js.Object, expected Expected, publicKey []byte, counter int64) (*Assertion, bool, error) {
	if err := checkFrame(credential); err != nil {
		return nil, false, err
	}
	clientData, err := text64(credential, "clientDataJSON")
	if err != nil {
		return nil, false, err
	}
	if err := checkClientData(clientData, "webauthn.get", expected, []string{"present", "supported", "notSupported"}); err != nil {
		return nil, false, err
	}
	encodedData, err := text64(credential, "authenticatorData")
	if err != nil || !isBase64URL(encodedData) {
		return nil, false, errors.New("authenticatorData was not a base64url string")
	}
	signature, err := text64(credential, "signature")
	if err != nil || !isBase64URL(signature) {
		return nil, false, errors.New("signature was not a base64url string")
	}
	if handle := property(credential.Get("response"), "userHandle"); truthy(handle) {
		if _, ok := handle.(string); !ok {
			return nil, false, errors.New("userHandle was not a string")
		}
	}
	raw := fromBase64URL(encodedData)
	data, err := parseAuthData(raw)
	if err != nil {
		return nil, false, err
	}
	if err := checkAuthData(data, expected); err != nil {
		return nil, false, err
	}
	signed := slices.Concat(raw, sum256(fromBase64URL(clientData)))
	if (data.counter > 0 || counter > 0) && int64(data.counter) <= counter {
		return nil, false, fmt.Errorf("response counter value %d was lower than expected %d", data.counter, counter)
	}
	key, _, err := credentialAlgorithm(publicKey)
	if err != nil {
		return nil, false, err
	}
	if !data.flags.be && data.flags.bs {
		return nil, false, errBackupFlags
	}
	verified, err := verifyWithKey(key, fromBase64URL(signature), signed, nil)
	if err != nil {
		return nil, false, err
	}
	return &Assertion{Counter: data.counter, BackedUp: data.flags.bs}, verified, nil
}
