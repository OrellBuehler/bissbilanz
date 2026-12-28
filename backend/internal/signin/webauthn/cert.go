package webauthn

import (
	"bytes"
	"context"
	"crypto"
	"crypto/ecdsa"
	"crypto/ed25519"
	"crypto/mldsa"
	"crypto/rsa"
	"crypto/sha1"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/asn1"
	"encoding/binary"
	"encoding/pem"
	"errors"
	"io"
	"math/big"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf16"

	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/outbound"
)

var (
	oidCountry          = asn1.ObjectIdentifier{2, 5, 4, 6}
	oidOrganization     = asn1.ObjectIdentifier{2, 5, 4, 10}
	oidUnit             = asn1.ObjectIdentifier{2, 5, 4, 11}
	oidCommonName       = asn1.ObjectIdentifier{2, 5, 4, 3}
	oidSubjectKeyID     = asn1.ObjectIdentifier{2, 5, 29, 14}
	oidKeyUsage         = asn1.ObjectIdentifier{2, 5, 29, 15}
	oidSubjectAltName   = asn1.ObjectIdentifier{2, 5, 29, 17}
	oidBasicConstraints = asn1.ObjectIdentifier{2, 5, 29, 19}
	oidCRLDistribution  = asn1.ObjectIdentifier{2, 5, 29, 31}
	oidAuthorityKeyID   = asn1.ObjectIdentifier{2, 5, 29, 35}
	oidExtendedKeyUsage = asn1.ObjectIdentifier{2, 5, 29, 37}

	oidECPublicKey = asn1.ObjectIdentifier{1, 2, 840, 10045, 2, 1}
	oidRSA         = asn1.ObjectIdentifier{1, 2, 840, 113549, 1, 1, 1}
	oidPSS         = asn1.ObjectIdentifier{1, 2, 840, 113549, 1, 1, 10}
	oidEd25519     = asn1.ObjectIdentifier{1, 3, 101, 112}
)

var signatureHashes = map[string]crypto.Hash{
	"1.2.840.10045.4.1":     crypto.SHA1,
	"1.2.840.10045.4.3.2":   crypto.SHA256,
	"1.2.840.10045.4.3.3":   crypto.SHA384,
	"1.2.840.10045.4.3.4":   crypto.SHA512,
	"1.2.840.113549.1.1.5":  crypto.SHA1,
	"1.2.840.113549.1.1.11": crypto.SHA256,
	"1.2.840.113549.1.1.12": crypto.SHA384,
	"1.2.840.113549.1.1.13": crypto.SHA512,
}

type relativeNameSET []struct {
	Type  asn1.ObjectIdentifier
	Value asn1.RawValue
}

type name []relativeNameSET

type tbsCertificate struct {
	Raw       asn1.RawContent
	Version   int `asn1:"optional,explicit,default:0,tag:0"`
	Serial    asn1.RawValue
	Algorithm pkix.AlgorithmIdentifier
	Issuer    asn1.RawValue
	Validity  struct{ NotBefore, NotAfter time.Time }
	Subject   asn1.RawValue
	PublicKey struct {
		Raw       asn1.RawContent
		Algorithm pkix.AlgorithmIdentifier
		Key       asn1.BitString
	}
	IssuerID   asn1.BitString   `asn1:"optional,tag:1"`
	SubjectID  asn1.BitString   `asn1:"optional,tag:2"`
	Extensions []pkix.Extension `asn1:"optional,explicit,tag:3"`
}

type signed struct {
	Raw       asn1.RawContent
	TBS       asn1.RawValue
	Algorithm pkix.AlgorithmIdentifier
	Signature asn1.BitString
}

type certificate struct {
	der       []byte
	tbs       tbsCertificate
	algorithm pkix.AlgorithmIdentifier
	signature []byte
	issuer    name
	subject   name
}

func parseName(raw asn1.RawValue) (name, error) {
	var out name
	_, err := asn1.Unmarshal(raw.FullBytes, &out)
	return out, err
}

func parseCertificate(der []byte) (*certificate, error) {
	var outer signed
	if _, err := asn1.Unmarshal(der, &outer); err != nil {
		return nil, err
	}
	c := &certificate{der: outer.Raw, algorithm: outer.Algorithm, signature: outer.Signature.RightAlign()}
	if _, err := asn1.Unmarshal(outer.TBS.FullBytes, &c.tbs); err != nil {
		return nil, err
	}
	var err error
	if c.issuer, err = parseName(c.tbs.Issuer); err != nil {
		return nil, err
	}
	if c.subject, err = parseName(c.tbs.Subject); err != nil {
		return nil, err
	}
	return c, nil
}

func (c *certificate) extension(id asn1.ObjectIdentifier) *pkix.Extension {
	for i := range c.tbs.Extensions {
		if c.tbs.Extensions[i].Id.Equal(id) {
			return &c.tbs.Extensions[i]
		}
	}
	return nil
}

func text(value asn1.RawValue) string {
	switch value.Tag {
	case asn1.TagBMPString:
		units := make([]uint16, len(value.Bytes)/2)
		for i := range units {
			units[i] = binary.BigEndian.Uint16(value.Bytes[2*i:])
		}
		return string(utf16.Decode(units))
	case 28:
		var out strings.Builder
		for i := 0; i+4 <= len(value.Bytes); i += 4 {
			out.WriteRune(rune(binary.BigEndian.Uint32(value.Bytes[i:])))
		}
		return out.String()
	case asn1.TagUTF8String:
		return string(value.Bytes)
	}
	runes := make([]rune, len(value.Bytes))
	for i, b := range value.Bytes {
		runes[i] = rune(b)
	}
	return string(runes)
}

// attribute reads the first attribute of each relative name, the last one winning.
func (n name) attribute(id asn1.ObjectIdentifier) string {
	out := ""
	for _, relative := range n {
		if len(relative) > 0 && relative[0].Type.Equal(id) {
			out = text(relative[0].Value)
		}
	}
	return out
}

type basicConstraints struct {
	CA         bool     `asn1:"optional"`
	PathLength *big.Int `asn1:"optional"`
}

func (c *certificate) basicConstraints() (*basicConstraints, error) {
	ext := c.extension(oidBasicConstraints)
	if ext == nil {
		return nil, nil
	}
	var fields []asn1.RawValue
	if _, err := asn1.Unmarshal(ext.Value, &fields); err != nil {
		return nil, err
	}
	out := &basicConstraints{}
	for _, field := range fields {
		switch field.Tag {
		case asn1.TagBoolean:
			out.CA = len(field.Bytes) > 0 && field.Bytes[0] != 0
		case asn1.TagInteger:
			out.PathLength = new(big.Int).SetBytes(field.Bytes)
			if len(field.Bytes) > 0 && field.Bytes[0]&0x80 != 0 {
				out.PathLength.Sub(out.PathLength, new(big.Int).Lsh(big.NewInt(1), uint(len(field.Bytes))*8))
			}
		}
	}
	return out, nil
}

// keyCertSign says whether there is a key usage extension and whether it allows signing certificates.
func (c *certificate) keyCertSign() (present, set bool) {
	ext := c.extension(oidKeyUsage)
	if ext == nil {
		return false, false
	}
	var bits asn1.BitString
	if _, err := asn1.Unmarshal(ext.Value, &bits); err != nil {
		return true, false
	}
	return true, bits.At(5) == 1
}

func (c *certificate) subjectKeyID() []byte {
	ext := c.extension(oidSubjectKeyID)
	if ext == nil {
		return nil
	}
	var id []byte
	if _, err := asn1.Unmarshal(ext.Value, &id); err != nil {
		return nil
	}
	return id
}

type authorityKeyID struct {
	keyID []byte
	// certID says the issuer is named by its own issuer and serial number.
	certID bool
}

func authorityKeyIDOf(extensions []pkix.Extension) authorityKeyID {
	var out authorityKeyID
	for _, ext := range extensions {
		if !ext.Id.Equal(oidAuthorityKeyID) {
			continue
		}
		var fields []asn1.RawValue
		if _, err := asn1.Unmarshal(ext.Value, &fields); err != nil {
			break
		}
		for _, field := range fields {
			switch field.Tag {
			case 0:
				out.keyID = field.Bytes
			case 1, 2:
				out.certID = true
			}
		}
		break
	}
	return out
}

func publicKey(c *certificate) (crypto.PublicKey, error) {
	switch c.tbs.PublicKey.Algorithm.Algorithm.String() {
	case "2.16.840.1.101.3.4.3.17":
		return mldsa.NewPublicKey(mldsa.MLDSA44(), c.tbs.PublicKey.Key.RightAlign())
	case "2.16.840.1.101.3.4.3.18":
		return mldsa.NewPublicKey(mldsa.MLDSA65(), c.tbs.PublicKey.Key.RightAlign())
	case "2.16.840.1.101.3.4.3.19":
		return mldsa.NewPublicKey(mldsa.MLDSA87(), c.tbs.PublicKey.Key.RightAlign())
	}
	return x509.ParsePKIXPublicKey(c.tbs.PublicKey.Raw)
}

// signedBy checks a certificate's or a revocation list's signature with issuer's key.
func signedBy(issuer *certificate, algorithm pkix.AlgorithmIdentifier, tbs, signature []byte) bool {
	key, err := publicKey(issuer)
	if err != nil {
		return false
	}
	oid := algorithm.Algorithm
	switch public := key.(type) {
	case ed25519.PublicKey:
		return oid.Equal(oidEd25519) && ed25519.Verify(public, tbs, signature)
	case *mldsa.PublicKey:
		return mldsa.Verify(public, tbs, signature, nil) == nil
	case *ecdsa.PublicKey:
		hash, ok := signatureHashes[oid.String()]
		return ok && strings.HasPrefix(oid.String(), "1.2.840.10045.") && ecdsa.VerifyASN1(public, digest(hash, tbs), signature)
	case *rsa.PublicKey:
		if oid.Equal(oidPSS) {
			hash, salt, ok := pssParameters(algorithm)
			return ok && rsa.VerifyPSS(public, hash, digest(hash, tbs), signature, &rsa.PSSOptions{SaltLength: salt}) == nil
		}
		hash, ok := signatureHashes[oid.String()]
		return ok && strings.HasPrefix(oid.String(), "1.2.840.113549.") && rsa.VerifyPKCS1v15(public, hash, digest(hash, tbs), signature) == nil
	}
	return false
}

func pssParameters(algorithm pkix.AlgorithmIdentifier) (crypto.Hash, int, bool) {
	var parameters struct {
		Hash       pkix.AlgorithmIdentifier `asn1:"explicit,optional,tag:0"`
		MGF        pkix.AlgorithmIdentifier `asn1:"explicit,optional,tag:1"`
		SaltLength int                      `asn1:"explicit,optional,default:20,tag:2"`
	}
	if _, err := asn1.Unmarshal(algorithm.Parameters.FullBytes, &parameters); err != nil {
		return 0, 0, false
	}
	hashes := map[string]crypto.Hash{
		"2.16.840.1.101.3.4.2.1": crypto.SHA256,
		"2.16.840.1.101.3.4.2.2": crypto.SHA384,
		"2.16.840.1.101.3.4.2.3": crypto.SHA512,
	}
	hash, ok := hashes[parameters.Hash.Algorithm.String()]
	if parameters.Hash.Algorithm == nil {
		hash, ok = crypto.SHA1, true
	}
	return hash, parameters.SaltLength, ok
}

func (c *certificate) verifiedBy(issuer *certificate) bool {
	return signedBy(issuer, c.algorithm, c.tbs.Raw, c.signature)
}

func (c *certificate) selfSigned() bool {
	return bytes.Equal(c.tbs.Subject.FullBytes, c.tbs.Issuer.FullBytes) && c.verifiedBy(c)
}

func (c *certificate) within(now time.Time) bool {
	return !c.tbs.Validity.NotBefore.After(now) && !c.tbs.Validity.NotAfter.Before(now)
}

func findIssuer(c *certificate, candidates []*certificate) *certificate {
	if c.selfSigned() {
		return nil
	}
	authority := authorityKeyIDOf(c.tbs.Extensions)
	for _, item := range candidates {
		if !bytes.Equal(item.tbs.Subject.FullBytes, c.tbs.Issuer.FullBytes) {
			continue
		}
		if len(authority.keyID) > 0 {
			if id := item.subjectKeyID(); id != nil && !bytes.Equal(id, authority.keyID) {
				continue
			}
		} else if authority.certID && item.extension(oidSubjectAltName) != nil {
			continue
		}
		if c.verifiedBy(item) {
			return item
		}
	}
	return nil
}

func equalCertificates(a, b *certificate) bool { return bytes.Equal(a.der, b.der) }

var errPath = errors.New("x5c could not be chained to any specified trust anchor")

func buildChain(leaf *certificate, candidates []*certificate) ([]*certificate, error) {
	chain := []*certificate{leaf}
	for current := findIssuer(leaf, candidates); current != nil; current = findIssuer(current, candidates) {
		if slices.ContainsFunc(chain, func(item *certificate) bool { return equalCertificates(item, current) }) {
			return nil, errors.New("cannot build a certificate chain: circular dependency")
		}
		chain = append(chain, current)
	}
	return chain, nil
}

// validatePath checks that the certificates chain up to one of the anchors.
// Without anchors there is nothing to check.
func validatePath(ctx context.Context, certificates [][]byte, anchors [][]byte) error {
	if len(anchors) == 0 {
		return nil
	}
	now := clock.Now()
	var valid []*certificate
	for _, der := range anchors {
		anchor, err := parseCertificate(der)
		if err != nil {
			return err
		}
		if anchor.within(now) {
			valid = append(valid, anchor)
		}
	}
	if len(valid) == 0 {
		return errors.New("no specified trust anchor was valid for verifying x5c")
	}
	var parsed []*certificate
	for _, der := range certificates {
		c, err := parseCertificate(der)
		if err != nil {
			return err
		}
		parsed = append(parsed, c)
	}
	if len(parsed) == 0 {
		return errPath
	}
	var chain []*certificate
	for _, anchor := range valid {
		all := append(slices.Clone(parsed), anchor)
		unique := map[string]bool{}
		for _, c := range all {
			unique[string(c.der)] = true
		}
		if len(unique) != len(all) {
			return errors.New("invalid certificate path: found duplicate certificates")
		}
		built, err := buildChain(parsed[0], append(slices.Clone(parsed[1:]), anchor))
		if err != nil {
			return err
		}
		if equalCertificates(built[len(built)-1], anchor) {
			chain = built
			break
		}
		if len(built) > 1 && built[len(built)-2].verifiedBy(anchor) {
			built[len(built)-1] = anchor
			chain = built
			break
		}
	}
	if chain == nil {
		return errPath
	}
	for _, c := range chain {
		if !c.within(clock.Now()) {
			return errors.New("found certificate out of validity period")
		}
	}
	leafConstraints, err := chain[0].basicConstraints()
	if err != nil {
		return err
	}
	if leafConstraints != nil && leafConstraints.CA {
		return errors.New("leaf certificate contained basicConstraints.ca: true")
	}
	if _, set := chain[0].keyCertSign(); set {
		return errors.New("leaf certificate included the keyCertSign bit in KeyUsages")
	}
	for i := 1; i < len(chain); i++ {
		constraints, err := chain[i].basicConstraints()
		if err != nil {
			return err
		}
		if constraints == nil || !constraints.CA {
			return errors.New("certificate in the chain is not a certificate authority")
		}
		if present, set := chain[i].keyCertSign(); present && !set {
			return errors.New("certificate in the chain did not include the keyCertSign bit")
		}
		if constraints.PathLength != nil && constraints.PathLength.Cmp(big.NewInt(int64(i-1))) < 0 {
			return errors.New("certificate in the chain exceeds its path length")
		}
	}
	for i, c := range chain {
		var issuer *certificate
		if i < len(chain)-1 {
			issuer = chain[i+1]
		} else if c.selfSigned() {
			issuer = c
		}
		if issuer == nil {
			continue
		}
		revoked, err := isRevoked(ctx, c, issuer)
		if err != nil {
			return err
		}
		if revoked {
			return errors.New("found revoked certificate in certificate path")
		}
	}
	return nil
}

type revocations struct {
	serials    []string
	nextUpdate time.Time
}

var revocationCache sync.Map

func distributionPoints(c *certificate) []string {
	ext := c.extension(oidCRLDistribution)
	if ext == nil {
		return nil
	}
	var points []struct {
		Name struct {
			FullName []asn1.RawValue `asn1:"optional,tag:0"`
		} `asn1:"optional,tag:0"`
	}
	if _, err := asn1.Unmarshal(ext.Value, &points); err != nil {
		return nil
	}
	var urls []string
	for _, point := range points {
		for _, general := range point.Name.FullName {
			if general.Class == asn1.ClassContextSpecific && general.Tag == 6 && len(general.Bytes) > 0 {
				urls = append(urls, string(general.Bytes))
			}
		}
	}
	return urls
}

type revocationList struct {
	Version    int `asn1:"optional"`
	Algorithm  pkix.AlgorithmIdentifier
	Issuer     asn1.RawValue
	ThisUpdate time.Time
	NextUpdate time.Time `asn1:"optional"`
	Revoked    []struct {
		Serial     asn1.RawValue
		Date       time.Time
		Extensions []pkix.Extension `asn1:"optional"`
	} `asn1:"optional"`
	Extensions []pkix.Extension `asn1:"optional,explicit,tag:0"`
}

func fetch(ctx context.Context, target string) ([]byte, error) {
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, err
	}
	response, err := outbound.Client.Do(r)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	return io.ReadAll(io.LimitReader(response.Body, 32<<20))
}

// isRevoked looks the certificate up in the revocation lists it names. A list
// that cannot be fetched or read is passed over.
func isRevoked(ctx context.Context, c, issuer *certificate) (bool, error) {
	if len(c.tbs.Extensions) == 0 {
		return false, nil
	}
	issuerID := issuer.subjectKeyID()
	fromExtension := len(issuerID) > 0
	if !fromExtension {
		// RFC 5280 names a key by its SHA-1; nothing is trusted because of it.
		// nosemgrep: go.lang.security.audit.crypto.use_of_weak_crypto.use-of-sha1
		sum := sha1.Sum(issuer.tbs.PublicKey.Key.RightAlign())
		issuerID = sum[:]
	}
	if id := authorityKeyIDOf(c.tbs.Extensions).keyID; fromExtension && len(id) > 0 && !bytes.Equal(id, issuerID) {
		return false, errors.New("certificate's AuthorityKeyIdentifier did not match issuer's SubjectKeyIdentifier")
	}
	serial := string(c.tbs.Serial.Bytes)
	for _, url := range distributionPoints(c) {
		key := string(issuerID) + "|" + url
		if cached, ok := revocationCache.Load(key); ok && cached.(revocations).nextUpdate.After(clock.Now()) {
			return slices.Contains(cached.(revocations).serials, serial), nil
		}
		data, err := fetch(ctx, url)
		if err != nil {
			continue
		}
		if block, _ := pem.Decode(data); block != nil {
			data = block.Bytes
		}
		var outer signed
		var list revocationList
		if _, err := asn1.Unmarshal(data, &outer); err != nil {
			continue
		}
		if _, err := asn1.Unmarshal(outer.TBS.FullBytes, &list); err != nil {
			continue
		}
		if !signedBy(issuer, outer.Algorithm, outer.TBS.FullBytes, outer.Signature.RightAlign()) {
			return false, errors.New("revocation list failed signature verification")
		}
		if id := authorityKeyIDOf(list.Extensions).keyID; fromExtension && len(id) > 0 && !bytes.Equal(id, issuerID) {
			return false, errors.New("revocation list names another authority key")
		}
		// The original's parser reads no entries from a list without nextUpdate.
		if list.NextUpdate.IsZero() {
			continue
		}
		var serials []string
		for _, entry := range list.Revoked {
			serials = append(serials, string(entry.Serial.Bytes))
		}
		revocationCache.Store(key, revocations{serials, list.NextUpdate})
		if slices.Contains(serials, serial) {
			return true, nil
		}
	}
	return false, nil
}
