package signin

// ID token verification as jose's jwtVerify with createRemoteJWKSet does it. An
// error that is a *joseError stands for a JOSEError; everything else does not.

import (
	"context"
	"crypto"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/elliptic"
	"crypto/mldsa"
	"crypto/rsa"
	_ "crypto/sha256"
	_ "crypto/sha512"
	"encoding/base64"
	"errors"
	"io"
	"math/big"
	"net"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/outbound"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

type joseError struct{ reason string }

func (e *joseError) Error() string { return e.reason }

func jose(reason string) error { return &joseError{reason} }

const (
	discoveryTTL = time.Hour
	jwksMaxAge   = 10 * time.Minute
	jwksCooldown = 30 * time.Second
	jwksTimeout  = 5 * time.Second
	fetchTimeout = 10 * time.Second
	joseAgent    = "jose/v6.3.1"
	responseMax  = 1 << 20
)

type jwsAlgorithm struct {
	kty, crv string
	hash     crypto.Hash
}

var jwsAlgorithms = map[string]jwsAlgorithm{
	"RS256": {"RSA", "", crypto.SHA256}, "RS384": {"RSA", "", crypto.SHA384}, "RS512": {"RSA", "", crypto.SHA512},
	"PS256": {"RSA", "", crypto.SHA256}, "PS384": {"RSA", "", crypto.SHA384}, "PS512": {"RSA", "", crypto.SHA512},
	"ES256": {"EC", "P-256", crypto.SHA256}, "ES384": {"EC", "P-384", crypto.SHA384}, "ES512": {"EC", "P-521", crypto.SHA512},
	"EdDSA": {"OKP", "Ed25519", 0}, "Ed25519": {"OKP", "Ed25519", 0},
	"ML-DSA-44": {"AKP", "", 0}, "ML-DSA-65": {"AKP", "", 0}, "ML-DSA-87": {"AKP", "", 0},
}

type jwksSet struct {
	mu   sync.Mutex
	keys []*js.Object
	at   time.Time
	// The fetch under way, which every caller that needs one waits for.
	pending *jwksFetch
}

type jwksFetch struct {
	done chan struct{}
	err  error
}

type discovery struct {
	jwksURI any
	expires time.Time
}

var joseCache = struct {
	sync.Mutex
	discovery map[string]discovery
	sets      map[string]*jwksSet
}{discovery: map[string]discovery{}, sets: map[string]*jwksSet{}}

// decodeBase64URL is Uint8Array.fromBase64 with the base64url alphabet.
func decodeBase64URL(s string) ([]byte, error) {
	s = strings.Map(func(r rune) rune {
		switch r {
		case ' ', '\t', '\n', '\f', '\r':
			return -1
		}
		return r
	}, s)
	if strings.HasSuffix(s, "=") {
		if len(s)%4 != 0 {
			return nil, errors.New("invalid base64url")
		}
		s = strings.TrimSuffix(strings.TrimSuffix(s, "="), "=")
	}
	if strings.ContainsAny(s, "=\r\n") {
		return nil, errors.New("invalid base64url")
	}
	return base64.RawURLEncoding.DecodeString(s)
}

// getJSON is fetch followed by response.json(), whatever the status.
func getJSON(ctx context.Context, target string, header http.Header) (any, error) {
	ctx, cancel := context.WithTimeout(ctx, fetchTimeout)
	defer cancel()
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, err
	}
	for name, values := range header {
		r.Header[name] = values
	}
	response, err := outbound.Client.Do(r)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	return readJSON(response.Body)
}

func readJSON(r io.Reader) (any, error) {
	b, err := io.ReadAll(io.LimitReader(r, responseMax))
	if err != nil {
		return nil, err
	}
	return js.Parse([]byte(js.DecodeText(b)))
}

func keysOf(ctx context.Context, issuer string) (*jwksSet, string, error) {
	joseCache.Lock()
	cached, ok := joseCache.discovery[issuer]
	joseCache.Unlock()
	if !ok || !cached.expires.After(clock.Now()) {
		document, err := getJSON(ctx, issuer+"/.well-known/openid-configuration", nil)
		if err != nil {
			return nil, "", err
		}
		if document == nil {
			return nil, "", errors.New("null is not an object")
		}
		cached = discovery{expires: clock.Now().Add(discoveryTTL)}
		if o, ok := document.(*js.Object); ok {
			cached.jwksURI = o.Get("jwks_uri")
		}
		joseCache.Lock()
		joseCache.discovery[issuer] = cached
		joseCache.Unlock()
	}
	text, ok := cached.jwksURI.(string)
	if !ok {
		return nil, "", errInvalidURL
	}
	u, ok := weburl.Parse(text)
	if !ok {
		return nil, "", errInvalidURL
	}
	joseCache.Lock()
	defer joseCache.Unlock()
	set := joseCache.sets[text]
	if set == nil {
		set = &jwksSet{}
		joseCache.sets[text] = set
	}
	return set, u.Href(), nil
}

// reload renews the key set. s is locked, but not while the key set is on its
// way: a token whose key is already known does not wait for it.
func (s *jwksSet) reload(ctx context.Context, target string) error {
	if f := s.pending; f != nil {
		s.mu.Unlock()
		defer s.mu.Lock()
		<-f.done
		return f.err
	}
	f := &jwksFetch{done: make(chan struct{})}
	s.pending = f
	s.mu.Unlock()
	keys, err := fetchKeys(context.WithoutCancel(ctx), target)
	s.mu.Lock()
	if err == nil {
		s.keys, s.at = keys, clock.Now()
	}
	f.err, s.pending = err, nil
	close(f.done)
	return err
}

func fetchKeys(ctx context.Context, target string) ([]*js.Object, error) {
	ctx, cancel := context.WithTimeout(ctx, jwksTimeout)
	defer cancel()
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, err
	}
	r.Header.Set("User-Agent", joseAgent)
	r.Header.Set("Accept", "application/json, application/jwk-set+json")
	timedOut := func(err error) bool {
		var netErr net.Error
		return errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &netErr) && netErr.Timeout())
	}
	response, err := outbound.NoRedirect.Do(r)
	if err != nil {
		if timedOut(err) {
			return nil, jose("request timed out")
		}
		return nil, err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, jose("Expected 200 OK from the JSON Web Key Set HTTP response")
	}
	body, err := readJSON(response.Body)
	if err != nil {
		return nil, jose("Failed to parse the JSON Web Key Set HTTP response as JSON")
	}
	object, ok := body.(*js.Object)
	if !ok {
		return nil, jose("JSON Web Key Set malformed")
	}
	list, ok := object.Get("keys").([]any)
	if !ok {
		return nil, jose("JSON Web Key Set malformed")
	}
	keys := make([]*js.Object, len(list))
	for i, v := range list {
		if keys[i], ok = v.(*js.Object); !ok {
			return nil, jose("JSON Web Key Set malformed")
		}
	}
	return keys, nil
}

func keyOpsAllow(jwk *js.Object) bool {
	v, present := jwk.Lookup("key_ops")
	if !present {
		return true
	}
	ops, ok := v.([]any)
	if !ok {
		return false
	}
	seen := map[string]bool{}
	for _, op := range ops {
		s, ok := op.(string)
		if !ok || seen[s] {
			return false
		}
		seen[s] = true
	}
	return seen["verify"]
}

func isUsableJWK(jwk, header *js.Object, alg string, entry jwsAlgorithm) bool {
	if ext, present := jwk.Lookup("ext"); present {
		if _, ok := ext.(bool); !ok {
			return false
		}
	}
	if !keyOpsAllow(jwk) || jwk.Get("kty") != entry.kty {
		return false
	}
	if kid, present := header.Lookup("kid"); present {
		s, ok := kid.(string)
		if v, _ := jwk.Get("kid").(string); !ok || !jwk.Has("kid") || v != s {
			return false
		}
	}
	if jwkAlg, present := jwk.Lookup("alg"); present {
		if jwkAlg != alg {
			return false
		}
	} else if entry.kty == "AKP" {
		return false
	}
	if use, present := jwk.Lookup("use"); present && use != "sig" {
		return false
	}
	return entry.crv == "" || jwk.Get("crv") == entry.crv
}

func (s *jwksSet) matching(header *js.Object, alg string, entry jwsAlgorithm) []*js.Object {
	var out []*js.Object
	for _, jwk := range s.keys {
		if isUsableJWK(jwk, header, alg, entry) {
			out = append(out, jwk)
		}
	}
	return out
}

func (s *jwksSet) find(ctx context.Context, target string, header *js.Object, alg string) (*js.Object, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	fresh := func(age time.Duration) bool { return !s.at.IsZero() && clock.Now().Before(s.at.Add(age)) }
	if !fresh(jwksMaxAge) {
		if err := s.reload(ctx, target); err != nil {
			return nil, err
		}
	}
	entry, ok := jwsAlgorithms[alg]
	if !ok {
		return nil, jose(`Unsupported "alg" value for a JSON Web Key Set`)
	}
	found := s.matching(header, alg, entry)
	if len(found) == 0 && !fresh(jwksCooldown) {
		if err := s.reload(ctx, target); err != nil {
			return nil, err
		}
		found = s.matching(header, alg, entry)
	}
	if len(found) != 1 {
		return nil, jose("no single matching key in the JSON Web Key Set")
	}
	return found[0], nil
}

var errKey = errors.New("invalid JSON Web Key")

func jwkBytes(jwk *js.Object, name string) ([]byte, error) {
	s, ok := jwk.Get(name).(string)
	if !ok {
		return nil, errKey
	}
	b, err := decodeBase64URL(s)
	if err != nil || len(b) == 0 {
		return nil, errKey
	}
	return b, nil
}

// importPublicJWK is importKey('jwk'): an error from it is not a JOSEError.
func importPublicJWK(jwk *js.Object, alg string, entry jwsAlgorithm) (crypto.PublicKey, error) {
	var public crypto.PublicKey
	switch entry.kty {
	case "RSA":
		n, err := jwkBytes(jwk, "n")
		if err != nil {
			return nil, err
		}
		e, err := jwkBytes(jwk, "e")
		if err != nil {
			return nil, err
		}
		exponent := new(big.Int).SetBytes(e)
		if exponent.BitLen() > 31 {
			return nil, errKey
		}
		public = &rsa.PublicKey{N: new(big.Int).SetBytes(n), E: int(exponent.Int64())}
	case "EC":
		x, err := jwkBytes(jwk, "x")
		if err != nil {
			return nil, err
		}
		y, err := jwkBytes(jwk, "y")
		if err != nil {
			return nil, err
		}
		curve, check := elliptic.P256(), ecdh.P256()
		switch entry.crv {
		case "P-384":
			curve, check = elliptic.P384(), ecdh.P384()
		case "P-521":
			curve, check = elliptic.P521(), ecdh.P521()
		}
		size := (curve.Params().BitSize + 7) / 8
		if len(x) != size || len(y) != size {
			return nil, errKey
		}
		if _, err := check.NewPublicKey(append(append([]byte{4}, x...), y...)); err != nil {
			return nil, errKey
		}
		public = &ecdsa.PublicKey{Curve: curve, X: new(big.Int).SetBytes(x), Y: new(big.Int).SetBytes(y)}
	case "OKP":
		x, err := jwkBytes(jwk, "x")
		if err != nil || len(x) != ed25519.PublicKeySize {
			return nil, errKey
		}
		public = ed25519.PublicKey(x)
	default:
		pub, err := jwkBytes(jwk, "pub")
		if err != nil {
			return nil, err
		}
		parameters := map[string]mldsa.Parameters{"ML-DSA-44": mldsa.MLDSA44(), "ML-DSA-65": mldsa.MLDSA65(), "ML-DSA-87": mldsa.MLDSA87()}[alg]
		key, err := mldsa.NewPublicKey(parameters, pub)
		if err != nil {
			return nil, errKey
		}
		public = key
	}
	if jwk.Has("d") || jwk.Has("priv") {
		if isPrivateKey(jwk, entry) {
			return nil, jose("JSON Web Key Set members must be public keys")
		}
		return nil, errKey
	}
	return public, nil
}

// isPrivateKey tells a complete private key, which jose refuses itself, from
// one the import already fails on.
func isPrivateKey(jwk *js.Object, entry jwsAlgorithm) bool {
	names := []string{"d"}
	switch entry.kty {
	case "RSA":
		names = []string{"d", "p", "q", "dp", "dq", "qi"}
	case "AKP":
		names = []string{"priv"}
	}
	for _, name := range names {
		if _, err := jwkBytes(jwk, name); err != nil {
			return false
		}
	}
	if d, _ := jwkBytes(jwk, "d"); entry.kty == "EC" || entry.kty == "OKP" {
		x, _ := jwkBytes(jwk, "x")
		return len(d) == len(x)
	}
	return true
}

var errModulus = errors.New("requires key modulusLength to be 2048 bits or larger")

func verifyJWS(public crypto.PublicKey, alg string, entry jwsAlgorithm, data, signature []byte) error {
	var digest []byte
	if entry.hash != 0 {
		h := entry.hash.New()
		h.Write(data)
		digest = h.Sum(nil)
	}
	ok := false
	switch key := public.(type) {
	case *rsa.PublicKey:
		if key.N.BitLen() < 2048 {
			return errModulus
		}
		if alg[0] == 'P' {
			ok = rsa.VerifyPSS(key, entry.hash, digest, signature, &rsa.PSSOptions{SaltLength: entry.hash.Size()}) == nil
		} else {
			ok = rsa.VerifyPKCS1v15(key, entry.hash, digest, signature) == nil
		}
	case *ecdsa.PublicKey:
		size := (key.Curve.Params().BitSize + 7) / 8
		ok = len(signature) == 2*size && ecdsa.Verify(key, digest,
			new(big.Int).SetBytes(signature[:size]), new(big.Int).SetBytes(signature[size:]))
	case ed25519.PublicKey:
		ok = ed25519.Verify(key, data, signature)
	case *mldsa.PublicKey:
		ok = mldsa.Verify(key, data, signature, nil) == nil
	}
	if !ok {
		return jose("signature verification failed")
	}
	return nil
}

func strictObject(b []byte) (*js.Object, bool) {
	if !utf8.Valid(b) {
		return nil, false
	}
	v, err := js.Parse([]byte(js.DecodeText(b)))
	if err != nil {
		return nil, false
	}
	o, ok := v.(*js.Object)
	return o, ok
}

type expectedClaims struct{ issuer, audience, nonce string }

// verifyIDToken checks signature and claims and returns the claims.
func verifyIDToken(ctx context.Context, token any, expected expectedClaims) (*js.Object, error) {
	set, target, err := keysOf(ctx, expected.issuer)
	if err != nil {
		return nil, err
	}
	compact, ok := token.(string)
	if !ok {
		return nil, jose("Compact JWS must be a string or Uint8Array")
	}
	parts := strings.Split(compact, ".")
	if len(parts) != 3 {
		return nil, jose("Invalid Compact JWS")
	}
	var header *js.Object
	if raw, err := decodeBase64URL(parts[0]); err == nil {
		header, ok = strictObject(raw)
	} else {
		ok = false
	}
	if !ok {
		return nil, jose("JWS Protected Header is invalid")
	}
	unencoded := false
	if crit, present := header.Lookup("crit"); present {
		list, ok := crit.([]any)
		b64, isBool := header.Get("b64").(bool)
		if !ok || len(list) == 0 || slices.ContainsFunc(list, func(v any) bool { return v != "b64" }) || !isBool {
			return nil, jose("unsupported critical header parameter")
		}
		unencoded = !b64
	}
	alg, _ := header.Get("alg").(string)
	if alg == "" {
		return nil, jose(`JWS "alg" (Algorithm) Header Parameter missing or invalid`)
	}
	jwk, err := set.find(ctx, target, header, alg)
	if err != nil {
		return nil, err
	}
	entry := jwsAlgorithms[alg]
	public, err := importPublicJWK(jwk, alg, entry)
	if err != nil {
		return nil, err
	}
	signature, err := decodeBase64URL(parts[2])
	if err != nil {
		return nil, jose("Failed to base64url decode the signature")
	}
	if err := verifyJWS(public, alg, entry, []byte(parts[0]+"."+parts[1]), signature); err != nil {
		return nil, err
	}
	if unencoded {
		return nil, jose("JWTs MUST NOT use unencoded payload")
	}
	payload, err := decodeBase64URL(parts[1])
	if err != nil {
		return nil, jose("Failed to base64url decode the payload")
	}
	claims, ok := strictObject(payload)
	if !ok {
		return nil, jose("JWT Claims Set must be a top-level JSON object")
	}
	return claims, checkClaims(claims, expected)
}

func checkClaims(claims *js.Object, expected expectedClaims) error {
	inAudience := func() bool {
		switch aud := claims.Get("aud").(type) {
		case string:
			return aud == expected.audience
		case []any:
			return slices.Contains(aud, any(expected.audience))
		}
		return false
	}
	if !claims.Has("iss") || !claims.Has("aud") || claims.Get("iss") != expected.issuer || !inAudience() {
		return jose("unexpected claim value")
	}
	number := func(name string) (float64, bool, error) {
		v, present := claims.Lookup(name)
		if !present {
			return 0, false, nil
		}
		n, ok := v.(float64)
		if !ok {
			return 0, false, jose(`"` + name + `" claim must be a number`)
		}
		return n, true, nil
	}
	now := float64(clock.Now().Unix())
	if _, _, err := number("iat"); err != nil {
		return err
	}
	if nbf, present, err := number("nbf"); err != nil || (present && nbf > now) {
		return jose(`"nbf" claim check failed`)
	}
	if exp, present, err := number("exp"); err != nil || (present && exp <= now) {
		return jose(`"exp" claim check failed`)
	}
	if claims.Get("nonce") != expected.nonce {
		return errors.New("Invalid nonce")
	}
	return nil
}
