package webauthn

import (
	"crypto"
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/elliptic"
	"crypto/mldsa"
	"crypto/rsa"
	_ "crypto/sha1"
	_ "crypto/sha512"
	"encoding/asn1"
	"errors"
	"fmt"
	"math"
	"math/big"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const (
	coseKty = float64(1)
	coseAlg = float64(3)
	coseCrv = float64(-1)
	coseX   = float64(-2)
	coseY   = float64(-3)
	coseN   = float64(-1)
	coseE   = float64(-2)
	cosePub = float64(-1)

	ktyOKP = float64(1)
	ktyEC2 = float64(2)
	ktyRSA = float64(3)
	ktyAKP = float64(7)
)

// Algorithms a passkey may use, in the order they are offered in.
var supportedAlgorithms = []float64{-48, -35, -8, -7, -257}

var coseHashes = map[float64]crypto.Hash{
	-65535: crypto.SHA1,
	-7:     crypto.SHA256, -37: crypto.SHA256, -257: crypto.SHA256,
	-35: crypto.SHA384, -38: crypto.SHA384, -258: crypto.SHA384,
	-36: crypto.SHA512, -39: crypto.SHA512, -259: crypto.SHA512, -8: crypto.SHA512,
}

var allAlgorithms = []float64{-7, -8, -35, -36, -37, -38, -39, -48, -49, -50, -257, -258, -259, -65535}

var errSignature = errors.New("could not verify signature")

func isCOSEAlg(value any) bool {
	alg, ok := value.(float64)
	return ok && slices.Contains(allAlgorithms, alg)
}

// truthy is JavaScript's truth of a decoded value.
func truthy(value any) bool {
	switch v := value.(type) {
	case nil, undefined, js.Undefined:
		return false
	case bool:
		return v
	case float64:
		return v != 0 && !math.IsNaN(v)
	case string:
		return v != ""
	case bigInteger:
		return v.negative || v.argument != 0
	}
	return true
}

func digest(hash crypto.Hash, data []byte) []byte {
	h := hash.New()
	h.Write(data)
	return h.Sum(nil)
}

func hashOf(alg any) (crypto.Hash, error) {
	number, ok := alg.(float64)
	hash, known := coseHashes[number]
	if !ok || !known {
		return 0, fmt.Errorf("could not map COSE alg value of %v to a hash", alg)
	}
	return hash, nil
}

func derInteger(value asn1.RawValue, length int) ([]byte, error) {
	b := value.Bytes
	switch {
	case len(b) <= length:
		return append(make([]byte, length-len(b)), b...), nil
	case len(b) == length+1 && b[0] == 0 && b[1]&0x80 != 0:
		return b[1:], nil
	}
	return nil, errors.New("invalid signature component length")
}

// verifyWithKey checks a signature with a COSE key, hashed by override where one is given.
func verifyWithKey(key *cborMap, signature, data []byte, override any) (bool, error) {
	alg := key.get(coseAlg)
	switch key.get(coseKty) {
	case ktyEC2:
		crv := key.get(coseCrv)
		var curve elliptic.Curve
		var size int
		switch crv {
		case float64(1):
			curve, size = elliptic.P256(), 32
		case float64(2):
			curve, size = elliptic.P384(), 48
		case float64(3):
			curve, size = elliptic.P521(), 66
		default:
			return false, fmt.Errorf("unexpected COSE crv value of %v", crv)
		}
		var der struct{ R, S asn1.RawValue }
		if _, err := asn1.Unmarshal(signature, &der); err != nil {
			return false, err
		}
		r, err := derInteger(der.R, size)
		if err != nil {
			return false, err
		}
		s, err := derInteger(der.S, size)
		if err != nil {
			return false, err
		}
		x, okX := key.get(coseX).([]byte)
		y, okY := key.get(coseY).([]byte)
		if !truthy(alg) || !okX || !okY || len(x) != size || len(y) != size {
			return false, errors.New("public key is incomplete (EC2)")
		}
		public, err := ecdsa.ParseUncompressedPublicKey(curve, slices.Concat([]byte{4}, x, y))
		if err != nil {
			return false, err
		}
		hash, err := hashOf(alg)
		if err == nil && truthy(override) {
			hash, err = hashOf(override)
		}
		if err != nil {
			return false, err
		}
		return ecdsa.Verify(public, digest(hash, data), new(big.Int).SetBytes(r), new(big.Int).SetBytes(s)), nil
	case ktyRSA:
		n, okN := key.get(coseN).([]byte)
		e, okE := key.get(coseE).([]byte)
		if !truthy(alg) || !okN || !okE {
			return false, errors.New("public key is incomplete (RSA)")
		}
		pss := false
		switch alg {
		case float64(-257), float64(-258), float64(-259), float64(-65535):
		case float64(-37), float64(-38), float64(-39):
			pss = true
		default:
			return false, fmt.Errorf("unexpected COSE alg value of %v (RSA)", alg)
		}
		hash, err := hashOf(alg)
		salt := 0
		if err == nil {
			salt = hash.Size()
		}
		if err == nil && truthy(override) {
			hash, err = hashOf(override)
		}
		if err != nil {
			return false, err
		}
		exponent := new(big.Int).SetBytes(e)
		if exponent.BitLen() > 31 {
			return false, errSignature
		}
		public := &rsa.PublicKey{N: new(big.Int).SetBytes(n), E: int(exponent.Int64())}
		if pss {
			return rsa.VerifyPSS(public, hash, digest(hash, data), signature, &rsa.PSSOptions{SaltLength: salt}) == nil, nil
		}
		return rsa.VerifyPKCS1v15(public, hash, digest(hash, data), signature) == nil, nil
	case ktyOKP:
		x, ok := key.get(coseX).([]byte)
		if !truthy(alg) || key.get(coseCrv) != float64(6) || !ok || len(x) != ed25519.PublicKeySize {
			return false, errors.New("public key is incomplete (OKP)")
		}
		return ed25519.Verify(x, data, signature), nil
	case ktyAKP:
		var parameters mldsa.Parameters
		switch alg {
		case float64(-48):
			parameters = mldsa.MLDSA44()
		case float64(-49):
			parameters = mldsa.MLDSA65()
		case float64(-50):
			parameters = mldsa.MLDSA87()
		default:
			return false, fmt.Errorf("unexpected COSE alg value of %v (AKP)", alg)
		}
		pub, ok := key.get(cosePub).([]byte)
		if !ok {
			return false, errors.New("public key is incomplete (AKP)")
		}
		public, err := mldsa.NewPublicKey(parameters, pub)
		if err != nil {
			return false, err
		}
		return mldsa.Verify(public, data, signature, nil) == nil, nil
	}
	return false, fmt.Errorf("signature verification with a key of kty %v is not supported", key.get(coseKty))
}

// pkcsKey is the uncompressed point of a COSE key.
func pkcsKey(publicKey []byte) ([]byte, error) {
	key, err := decodeMap(publicKey)
	if err != nil {
		return nil, err
	}
	x, ok := key.get(coseX).([]byte)
	if !ok {
		return nil, errors.New("COSE public key was missing x")
	}
	y, _ := key.get(coseY).([]byte)
	return slices.Concat([]byte{4}, x, y), nil
}
