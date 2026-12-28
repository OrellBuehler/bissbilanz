package webauthn

import (
	"bytes"
	"context"
	"crypto"
	"crypto/x509/pkix"
	"encoding/asn1"
	"encoding/base64"
	"encoding/binary"
	"encoding/pem"
	"errors"
	"slices"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// Roots holds the trust anchors by attestation format, as PEM.
type Roots map[string][]string

type attestation struct {
	statement    any
	authData     []byte
	clientHash   []byte
	rpIDHash     []byte
	credentialID []byte
	publicKey    []byte
	aaguid       []byte
	roots        []string
}

func refused(reason string) error { return errors.New(reason) }

func toPEM(der []byte) string {
	text := base64.StdEncoding.EncodeToString(der)
	var out strings.Builder
	out.WriteString("-----BEGIN CERTIFICATE-----\n")
	for i := 0; i < len(text); i += 64 {
		out.WriteString(text[i:min(i+64, len(text))] + "\n")
	}
	out.WriteString("-----END CERTIFICATE-----\n")
	return out.String()
}

// certificateBytes reads a certificate given as bytes or as base64 text.
func certificateBytes(value any) ([]byte, error) {
	switch v := value.(type) {
	case []byte:
		return v, nil
	case string:
		if isBase64URL(v) {
			return fromBase64URL(v), nil
		}
		if isBase64(v) {
			return lenientDecode(v, standardAlphabet), nil
		}
	}
	return nil, errors.New("certificate is not a valid base64 or base64url string")
}

func certificateList(values []any) ([][]byte, error) {
	out := make([][]byte, len(values))
	for i, value := range values {
		der, err := certificateBytes(value)
		if err != nil {
			return nil, err
		}
		out[i] = der
	}
	return out, nil
}

func anchorBytes(pems []string) [][]byte {
	out := make([][]byte, 0, len(pems))
	for _, text := range pems {
		block, _ := pem.Decode([]byte(text))
		if block == nil {
			out = append(out, nil)
			continue
		}
		out = append(out, block.Bytes)
	}
	return out
}

func checkPath(ctx context.Context, x5c []any, roots []string) error {
	if len(roots) == 0 {
		return nil
	}
	list, err := certificateList(x5c)
	if err != nil {
		return err
	}
	return validatePath(ctx, list, anchorBytes(roots))
}

func leafOf(x5c []any) (*certificate, error) {
	if len(x5c) == 0 {
		return nil, refused("x5c is empty")
	}
	der, ok := x5c[0].([]byte)
	if !ok {
		return nil, refused("x5c does not hold certificates")
	}
	c, err := parseCertificate(der)
	if err != nil {
		return nil, err
	}
	if _, err := c.basicConstraints(); err != nil {
		return nil, err
	}
	return c, nil
}

// certificateKey is a certificate's public key in COSE form.
func certificateKey(c *certificate) (*cborMap, error) {
	info := c.tbs.PublicKey
	algorithm := info.Algorithm.Algorithm
	key := &cborMap{}
	set := func(label float64, value any) {
		key.keys, key.values = append(key.keys, label), append(key.values, value)
	}
	switch {
	case algorithm.Equal(oidECPublicKey):
		var curve asn1.ObjectIdentifier
		if _, err := asn1.Unmarshal(info.Algorithm.Parameters.FullBytes, &curve); err != nil {
			return nil, err
		}
		var crv, alg float64
		switch curve.String() {
		case "1.2.840.10045.3.1.7":
			crv, alg = 1, -7
		case "1.3.132.0.34":
			crv, alg = 2, -35
		case "1.3.132.0.35":
			crv, alg = 3, -36
		default:
			return nil, refused("certificate public key contained an unexpected curve")
		}
		point := info.Key.RightAlign()
		if len(point) == 0 || point[0] != 4 {
			return nil, refused("compressed public keys are not handled")
		}
		half := (len(point) - 1) / 2
		set(coseKty, ktyEC2)
		set(coseAlg, alg)
		set(coseCrv, crv)
		set(coseX, point[1:1+half])
		set(coseY, point[1+half:])
	case algorithm.Equal(oidRSA):
		var public struct{ Modulus, Exponent asn1.RawValue }
		if _, err := asn1.Unmarshal(info.Key.RightAlign(), &public); err != nil {
			return nil, err
		}
		set(coseKty, ktyRSA)
		set(coseAlg, float64(-257))
		set(coseN, public.Modulus.Bytes)
		set(coseE, public.Exponent.Bytes)
	default:
		alg, ok := map[string]float64{
			"2.16.840.1.101.3.4.3.17": -48,
			"2.16.840.1.101.3.4.3.18": -49,
			"2.16.840.1.101.3.4.3.19": -50,
		}[algorithm.String()]
		if !ok {
			return nil, refused("certificate public key contained an unexpected algorithm")
		}
		set(coseKty, ktyAKP)
		set(coseAlg, alg)
		set(cosePub, info.Key.RightAlign())
	}
	return key, nil
}

func verifyWithCertificate(value any, signature, data []byte, override any) (bool, error) {
	der, ok := value.([]byte)
	if !ok {
		return false, refused("x5c does not hold certificates")
	}
	c, err := parseCertificate(der)
	if err != nil {
		return false, err
	}
	key, err := certificateKey(c)
	if err != nil {
		return false, err
	}
	return verifyWithKey(key, signature, data, override)
}

var oidAAGUID = asn1.ObjectIdentifier{1, 3, 6, 1, 4, 1, 45724, 1, 1, 4}

func checkAAGUIDExtension(c *certificate, aaguid []byte) error {
	ext := c.extension(oidAAGUID)
	if ext == nil {
		return nil
	}
	if ext.Critical {
		return refused("id-fido-gen-ce-aaguid extension was marked critical")
	}
	var value []byte
	if _, err := asn1.Unmarshal(ext.Value, &value); err != nil {
		return err
	}
	if !bytes.Equal(aaguid, value) {
		return refused("id-fido-gen-ce-aaguid does not match the authenticator")
	}
	return nil
}

// signatureOf reads the sig and alg of a statement.
func signatureOf(statement *cborMap) ([]byte, any, error) {
	sig, ok := statement.get("sig").([]byte)
	if !ok {
		return nil, nil, refused("no attestation signature")
	}
	alg := statement.get("alg")
	if !isCOSEAlg(alg) {
		return nil, nil, refused("attestation statement contained an invalid alg")
	}
	return sig, alg, nil
}

func x5cOf(statement *cborMap) ([]any, error) {
	list, ok := statement.get("x5c").([]any)
	if !ok {
		return nil, refused("no attestation certificate")
	}
	return list, nil
}

func verifyPacked(ctx context.Context, a attestation, statement *cborMap) (bool, error) {
	sig, alg, err := signatureOf(statement)
	if err != nil {
		return false, err
	}
	data := slices.Concat(a.authData, a.clientHash)
	if !truthy(statement.get("x5c")) {
		key, err := decodeMap(a.publicKey)
		if err != nil {
			return false, err
		}
		if alg != key.get(coseAlg) {
			return false, refused("statement algorithm differs from the credential's")
		}
		return verifyWithKey(key, sig, data, alg)
	}
	x5c, err := x5cOf(statement)
	if err != nil {
		return false, err
	}
	leaf, err := leafOf(x5c)
	if err != nil {
		return false, err
	}
	constraints, _ := leaf.basicConstraints()
	switch {
	case leaf.subject.attribute(oidUnit) != "Authenticator Attestation":
		return false, refused(`certificate OU was not "Authenticator Attestation"`)
	case leaf.subject.attribute(oidCommonName) == "":
		return false, refused("certificate CN was empty")
	case leaf.subject.attribute(oidOrganization) == "":
		return false, refused("certificate O was empty")
	case js.Len(leaf.subject.attribute(oidCountry)) != 2:
		return false, refused("certificate C was not a two-character code")
	case constraints != nil && constraints.CA:
		return false, refused("certificate basic constraints CA was not false")
	case leaf.tbs.Version != 2:
		return false, refused("certificate version was not 3")
	case !leaf.within(clock.Now()):
		return false, refused("certificate is not within its validity")
	}
	if err := checkAAGUIDExtension(leaf, a.aaguid); err != nil {
		return false, err
	}
	if err := checkPath(ctx, x5c, a.roots); err != nil {
		return false, err
	}
	return verifyWithCertificate(x5c[0], sig, data, alg)
}

func verifyU2F(ctx context.Context, a attestation, statement *cborMap) (bool, error) {
	point, err := pkcsKey(a.publicKey)
	if err != nil {
		return false, err
	}
	data := slices.Concat([]byte{0}, a.rpIDHash, a.clientHash, a.credentialID, point)
	x5c, err := x5cOf(statement)
	if err != nil {
		return false, err
	}
	sig, ok := statement.get("sig").([]byte)
	if !ok {
		return false, refused("no attestation signature")
	}
	if len(a.aaguid) == 0 || len(bytes.Trim(a.aaguid, "\x00")) != 0 {
		return false, refused("AAGUID was not the expected value")
	}
	if err := checkPath(ctx, x5c, a.roots); err != nil {
		return false, err
	}
	if len(x5c) == 0 {
		return false, refused("x5c is empty")
	}
	return verifyWithCertificate(x5c[0], sig, data, float64(-7))
}

var oidAppleNonce = asn1.ObjectIdentifier{1, 2, 840, 113635, 100, 8, 2}

func verifyApple(ctx context.Context, a attestation, statement *cborMap) (bool, error) {
	x5c, err := x5cOf(statement)
	if err != nil {
		return false, err
	}
	if err := checkPath(ctx, x5c, a.roots); err != nil {
		return false, err
	}
	leaf, err := leafOf(x5c)
	if err != nil {
		return false, err
	}
	ext := leaf.extension(oidAppleNonce)
	if ext == nil {
		return false, refused("credCert is missing the nonce extension")
	}
	if !bytes.Equal(sum256(slices.Concat(a.authData, a.clientHash)), slice(ext.Value, 6, len(ext.Value))) {
		return false, refused("credCert nonce was not the expected value")
	}
	point, err := pkcsKey(a.publicKey)
	if err != nil {
		return false, err
	}
	if !bytes.Equal(point, leaf.tbs.PublicKey.Key.RightAlign()) {
		return false, refused("credential public key differs from credCert's")
	}
	return true, nil
}

// jsonOfBase64URL parses one part of a JSON web token.
func jsonOfBase64URL(part string) (*js.Object, error) {
	value, err := js.Parse([]byte(js.DecodeText(fromBase64URL(part))))
	if err != nil {
		return nil, err
	}
	if value == nil {
		return nil, refused("token part is null")
	}
	if object, ok := value.(*js.Object); ok {
		return object, nil
	}
	return js.NewObject(), nil
}

func checkTimestamp(value any, present bool) error {
	if !present {
		return nil
	}
	var stamp, limit float64
	switch v := value.(type) {
	case string:
		stamp, limit = js.ParseNumber(v), js.ParseNumber(v+"60000")
	case float64:
		stamp, limit = v, v+60000
	case bool:
		if v {
			stamp = 1
		}
		limit = stamp + 60000
	case nil:
		limit = 60000
	default:
		return nil
	}
	now := float64(clock.Now().UnixMilli())
	if stamp > now {
		return refused("payload timestamp is in the future")
	}
	if limit < now {
		return refused("payload timestamp has expired")
	}
	return nil
}

func verifySafetyNet(ctx context.Context, a attestation, statement *cborMap) (bool, error) {
	if !truthy(statement.get("ver")) {
		return false, refused("no ver value in attestation")
	}
	response, ok := statement.get("response").([]byte)
	if !ok {
		return false, refused("no response in the attestation statement")
	}
	parts := strings.Split(js.DecodeText(response), ".")
	if len(parts) < 3 {
		return false, refused("response is not a token")
	}
	header, err := jsonOfBase64URL(parts[0])
	if err != nil {
		return false, err
	}
	payload, err := jsonOfBase64URL(parts[1])
	if err != nil {
		return false, err
	}
	stamp, present := payload.Lookup("timestampMs")
	if err := checkTimestamp(stamp, present); err != nil {
		return false, err
	}
	if payload.Get("nonce") != base64.StdEncoding.EncodeToString(sum256(slices.Concat(a.authData, a.clientHash))) {
		return false, refused("could not verify payload nonce")
	}
	if !truthy(payload.Get("ctsProfileMatch")) {
		return false, refused("could not verify device integrity")
	}
	x5c, ok := header.Get("x5c").([]any)
	if !ok || len(x5c) == 0 {
		return false, refused("token names no certificate")
	}
	first, ok := x5c[0].(string)
	if !ok {
		return false, refused("token names no certificate")
	}
	der := lenientDecode(first, standardAlphabet)
	leaf, err := leafOf([]any{der})
	if err != nil {
		return false, err
	}
	if leaf.subject.attribute(oidCommonName) != "attest.android.com" {
		return false, refused(`certificate common name was not "attest.android.com"`)
	}
	if err := checkPath(ctx, x5c, a.roots); err != nil {
		return false, err
	}
	return verifyWithCertificate(der, fromBase64URL(parts[2]), []byte(parts[0]+"."+parts[1]), statement.get("alg"))
}

var oidKeyDescription = asn1.ObjectIdentifier{1, 3, 6, 1, 4, 1, 11129, 2, 1, 17}

type keyDescription struct {
	Version          asn1.RawValue
	SecurityLevel    asn1.RawValue
	KeymasterVersion asn1.RawValue
	KeymasterLevel   asn1.RawValue
	Challenge        []byte
	UniqueID         []byte
	Software         []asn1.RawValue
	TEE              []asn1.RawValue
}

func allApplications(list []asn1.RawValue) bool {
	return slices.ContainsFunc(list, func(item asn1.RawValue) bool {
		return item.Class == asn1.ClassContextSpecific && item.Tag == 600
	})
}

func verifyAndroidKey(ctx context.Context, a attestation, statement *cborMap) (bool, error) {
	x5c, err := x5cOf(statement)
	if err != nil {
		return false, err
	}
	sig, alg, err := signatureOf(statement)
	if err != nil {
		return false, err
	}
	leaf, err := leafOf(x5c)
	if err != nil {
		return false, err
	}
	point, err := pkcsKey(a.publicKey)
	if err != nil {
		return false, err
	}
	if !bytes.Equal(point, leaf.tbs.PublicKey.Key.RightAlign()) {
		return false, refused("credential public key differs from the leaf certificate's")
	}
	ext := leaf.extension(oidKeyDescription)
	if ext == nil {
		return false, refused("certificate did not contain a key description")
	}
	var description keyDescription
	if _, err := asn1.Unmarshal(ext.Value, &description); err != nil {
		return false, err
	}
	if !bytes.Equal(description.Challenge, a.clientHash) {
		return false, refused("attestation challenge was not the client data hash")
	}
	if allApplications(description.TEE) || allApplications(description.Software) {
		return false, refused(`key description contained "allApplications"`)
	}
	if len(a.roots) == 0 {
		return false, refused("no root certificates are set for android-key")
	}
	list, err := certificateList(x5c)
	if err != nil {
		return false, err
	}
	root := list[len(list)-1]
	if !slices.Contains(a.roots, toPEM(root)) {
		return false, refused("x5c root certificate was not a known root certificate")
	}
	if err := validatePath(ctx, list[:len(list)-1], [][]byte{root}); err != nil {
		return false, err
	}
	return verifyWithCertificate(x5c[0], sig, slices.Concat(a.authData, a.clientHash), alg)
}

// tpmReader reads a TPM structure. Fixed fields past the end are an error,
// sized ones are cut short.
type tpmReader struct {
	data    []byte
	pointer int
	failed  bool
}

func (r *tpmReader) fixed(size int) []byte {
	if r.pointer+size > len(r.data) {
		r.failed = true
		return make([]byte, size)
	}
	out := r.data[r.pointer : r.pointer+size]
	r.pointer += size
	return out
}

func (r *tpmReader) u16() uint16 { return binary.BigEndian.Uint16(r.fixed(2)) }

func (r *tpmReader) u32() uint32 { return binary.BigEndian.Uint32(r.fixed(4)) }

func (r *tpmReader) skip(size int) []byte {
	out := slice(r.data, r.pointer, r.pointer+size)
	r.pointer += size
	return out
}

func (r *tpmReader) sized() []byte { return r.skip(int(r.u16())) }

const (
	tpmRSA       = 0x0001
	tpmSHA256    = 0x000b
	tpmSHA384    = 0x000c
	tpmSHA512    = 0x000d
	tpmNull      = 0x0010
	tpmECDSA     = 0x0018
	tpmECDAA     = 0x001a
	tpmECSchnorr = 0x001c
	tpmECC       = 0x0023
	tpmCertify   = 0x8017
	tpmMagic     = 0xff544347
)

type pubArea struct {
	kind     uint16
	exponent uint32
	curve    uint16
	unique   []byte
}

func parsePubArea(data []byte) (pubArea, error) {
	r := &tpmReader{data: data}
	out := pubArea{kind: r.u16()}
	r.u16()
	r.u32()
	r.sized()
	switch out.kind {
	case tpmRSA:
		r.u16()
		r.u16()
		r.u16()
		out.exponent = r.u32()
		out.unique = r.sized()
	case tpmECC:
		r.u16()
		switch r.u16() {
		case tpmECDSA, tpmECSchnorr:
			r.u16()
		case tpmECDAA:
			r.u16()
			r.u16()
		}
		out.curve = r.u16()
		r.u16()
		out.unique = slices.Concat(r.sized(), r.sized())
	default:
		return out, refused("unexpected pubArea type")
	}
	if r.failed {
		return out, refused("pubArea is too short")
	}
	return out, nil
}

type certInfo struct {
	magic     uint32
	kind      uint16
	extraData []byte
	nameAlg   uint16
	name      []byte
}

func parseCertInfo(data []byte) (certInfo, error) {
	r := &tpmReader{data: data}
	out := certInfo{magic: r.u32(), kind: r.u16()}
	r.sized()
	out.extraData = r.sized()
	r.skip(8)
	r.u32()
	r.u32()
	r.skip(1)
	r.skip(8)
	out.name = r.sized()
	if len(out.name) < 2 {
		return out, refused("certInfo is too short")
	}
	out.nameAlg = binary.BigEndian.Uint16(out.name)
	r.sized()
	if r.failed {
		return out, refused("certInfo is too short")
	}
	return out, nil
}

var tpmCurves = map[uint16]float64{0x0003: 1, 0x0004: 2, 0x0005: 3, 0x0010: 1, 0x0020: 1}

var tpmManufacturers = []string{
	"414D4400", "414E5400", "41544D4C", "4252434D", "4353434F", "464C5953", "524F4343", "474F4F47",
	"48504900", "48504500", "48495349", "49424D00", "49465800", "494E5443", "4C454E00", "4D534654",
	"4E534D20", "4E545A00", "4E534700", "4E544300", "51434F4D", "534D534E", "53454345", "534E5300",
	"534D5343", "53544D20", "54584E00", "57454300", "5345414C", "FFFFF1D0",
}

func knownManufacturer(id string) bool {
	if len(id) < 3 {
		return false
	}
	return slices.Contains(tpmManufacturers, strings.ToUpper(js.Slice(id, 3, js.Len(id))))
}

// tpmNames reads the manufacturer, model and version out of the directory name
// that has to lead the subject alternative names.
func tpmNames(ext *pkix.Extension) (manufacturer, model, version string, err error) {
	var names []asn1.RawValue
	if _, err = asn1.Unmarshal(ext.Value, &names); err != nil {
		return
	}
	var directory name
	if len(names) > 0 && names[0].Class == asn1.ClassContextSpecific && names[0].Tag == 4 {
		if _, err = asn1.Unmarshal(names[0].Bytes, &directory); err != nil {
			return
		}
	}
	if len(directory) == 0 || len(directory[0]) == 0 {
		err = refused("subjectAltName directoryName was empty")
		return
	}
	for _, relative := range directory {
		for _, attribute := range relative {
			switch attribute.Type.String() {
			case "2.23.133.2.1":
				manufacturer = text(attribute.Value)
			case "2.23.133.2.2":
				model = text(attribute.Value)
			case "2.23.133.2.3":
				version = text(attribute.Value)
			}
		}
	}
	return
}

func verifyTPM(ctx context.Context, a attestation, statement *cborMap) (bool, error) {
	if statement.get("ver") != "2.0" {
		return false, refused(`ver was not "2.0"`)
	}
	sig, alg, err := signatureOf(statement)
	if err != nil {
		return false, err
	}
	x5c, err := x5cOf(statement)
	if err != nil {
		return false, err
	}
	rawArea, ok := statement.get("pubArea").([]byte)
	if !ok {
		return false, refused("attestation statement did not contain pubArea")
	}
	rawInfo, ok := statement.get("certInfo").([]byte)
	if !ok {
		return false, refused("attestation statement did not contain certInfo")
	}
	area, err := parsePubArea(rawArea)
	if err != nil {
		return false, err
	}
	key, err := decodeMap(a.publicKey)
	if err != nil {
		return false, err
	}
	switch area.kind {
	case tpmRSA:
		n, okN := key.get(coseN).([]byte)
		e, okE := key.get(coseE).([]byte)
		if key.get(coseKty) != ktyRSA || !okN || !okE || !bytes.Equal(area.unique, n) {
			return false, refused("pubArea does not match the credential public key")
		}
		exponent := area.exponent
		if exponent == 0 {
			exponent = 65537
		}
		var digits [3]byte
		copy(digits[:], e)
		sum := uint32(digits[0]) | uint32(digits[1])<<8 | uint32(digits[2])<<16
		if len(e) < 3 || exponent != sum {
			return false, refused("unexpected public key exponent")
		}
	case tpmECC:
		x, okX := key.get(coseX).([]byte)
		y, okY := key.get(coseY).([]byte)
		crv := key.get(coseCrv)
		if key.get(coseKty) != ktyEC2 || !truthy(key.get(coseAlg)) || !truthy(crv) || !okX || !okY ||
			!bytes.Equal(area.unique, slices.Concat(x, y)) {
			return false, refused("pubArea does not match the credential public key")
		}
		if mapped, ok := tpmCurves[area.curve]; !ok || crv != mapped {
			return false, refused("pubArea curve does not match the public key's")
		}
	}
	info, err := parseCertInfo(rawInfo)
	if err != nil {
		return false, err
	}
	if info.magic != tpmMagic {
		return false, refused("unexpected magic value")
	}
	if info.kind != tpmCertify {
		return false, refused("unexpected certInfo type")
	}
	nameHash, ok := map[uint16]crypto.Hash{tpmSHA256: crypto.SHA256, tpmSHA384: crypto.SHA384, tpmSHA512: crypto.SHA512}[info.nameAlg]
	if !ok {
		return false, refused("unexpected attested name alg")
	}
	if !bytes.Equal(info.name, slices.Concat(info.name[:2], digest(nameHash, rawArea))) {
		return false, refused("attested name comparison failed")
	}
	hash, err := hashOf(alg)
	if err != nil {
		return false, err
	}
	if !bytes.Equal(info.extraData, digest(hash, slices.Concat(a.authData, a.clientHash))) {
		return false, refused("certInfo extra data did not match the attestation")
	}
	leaf, err := leafOf(x5c)
	if err != nil {
		return false, err
	}
	constraints, _ := leaf.basicConstraints()
	switch {
	case constraints != nil && constraints.CA:
		return false, refused("certificate basic constraints CA was not false")
	case leaf.tbs.Version != 2:
		return false, refused("certificate version was not 3")
	case leaf.subject.attribute(oidCountry)+leaf.subject.attribute(oidOrganization)+
		leaf.subject.attribute(oidUnit)+leaf.subject.attribute(oidCommonName) != "":
		return false, refused("certificate subject was not empty")
	case !leaf.within(clock.Now()):
		return false, refused("certificate is not within its validity")
	case leaf.extension(oidSubjectAltName) == nil:
		return false, refused("certificate did not contain subjectAltName")
	}
	manufacturer, model, version, err := tpmNames(leaf.extension(oidSubjectAltName))
	if err != nil {
		return false, err
	}
	if manufacturer == "" || model == "" || version == "" {
		return false, refused("certificate contained incomplete subjectAltName data")
	}
	usageExtension := leaf.extension(oidExtendedKeyUsage)
	if usageExtension == nil {
		return false, refused("certificate did not contain ExtendedKeyUsage")
	}
	var usages []asn1.ObjectIdentifier
	if _, err := asn1.Unmarshal(usageExtension.Value, &usages); err != nil {
		return false, err
	}
	if !knownManufacturer(manufacturer) {
		return false, refused("could not match TPM manufacturer")
	}
	if len(usages) == 0 || usages[0].String() != "2.23.133.8.3" {
		return false, refused("unexpected extKeyUsage")
	}
	if err := checkAAGUIDExtension(leaf, a.aaguid); err != nil {
		return false, err
	}
	if err := checkPath(ctx, x5c, a.roots); err != nil {
		return false, err
	}
	return verifyWithCertificate(x5c[0], sig, rawInfo, alg)
}

// verifyStatement runs the check of an attestation format.
func verifyStatement(ctx context.Context, format any, a attestation) (bool, error) {
	statement, isMap := a.statement.(*cborMap)
	if format == "none" {
		// The original reads its size, which fails where there is nothing.
		if a.statement == nil || a.statement == (undefined{}) {
			return false, refused("no attestation statement")
		}
		if isMap && len(statement.keys) > 0 {
			return false, refused("none attestation had an attestation statement")
		}
		return true, nil
	}
	formats := map[any]func(context.Context, attestation, *cborMap) (bool, error){
		"fido-u2f":          verifyU2F,
		"packed":            verifyPacked,
		"android-safetynet": verifySafetyNet,
		"android-key":       verifyAndroidKey,
		"tpm":               verifyTPM,
		"apple":             verifyApple,
	}
	name, _ := format.(string)
	verify, ok := formats[name]
	if !ok {
		return false, refused("unsupported attestation format")
	}
	if !isMap {
		return false, refused("attestation statement is not a map")
	}
	return verify(ctx, a, statement)
}
