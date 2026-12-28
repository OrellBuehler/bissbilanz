// Package widgets keeps the iOS home screen widgets up to date: the widget
// extension's installations and the WidgetKit pushes over APNs.
package widgets

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"errors"
	"log"
	"math"
	"net"
	"slices"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgconn"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/outbound"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

type APNsConfig struct{ KeyID, TeamID, PrivateKey, BundleID string }

// Config is apnsConfig: nil unless every piece of the APNs key material is present.
func Config() *APNsConfig {
	c := APNsConfig(app.Config().APNs)
	if c.KeyID == "" || c.TeamID == "" || c.PrivateKey == "" || c.BundleID == "" {
		return nil
	}
	return &c
}

var origins = map[string]string{
	"sandbox":    "https://api.sandbox.push.apple.com",
	"production": "https://api.push.apple.com",
}

type Request struct {
	Origin, Path string
	Headers      map[string]string
	Body         string
}

// Response of APNs; Reason is "" without one.
type Response struct {
	Status int
	Reason string
}

// Apple rejects a provider token older than an hour and one refreshed more often
// than every 20 minutes, so one is reused for 40 minutes.
const (
	providerTokenTTL    = 40 * time.Minute
	providerTokenMinAge = 20 * time.Minute
)

// A widget reload is worth nothing after an hour: the next one carries newer data.
const pushExpirationSeconds = 60 * 60

// keyError carries the name the original's error has, which is all that is logged.
type keyError struct{ name, message string }

func (e *keyError) Error() string { return e.message }

const (
	pemLabel = " PRIVATE KEY-----"
	pemBegin = "-----BEGIN" + pemLabel
	pemEnd   = "-----END" + pemLabel
)

// importKey is jose's importPKCS8 for ES256.
func importKey(text string) (*ecdsa.PrivateKey, error) {
	// Env vars carry the .p8 with escaped newlines.
	text = strings.ReplaceAll(text, `\n`, "\n")
	if !strings.HasPrefix(text, pemBegin) {
		return nil, &keyError{"TypeError", `"pkcs8" must be PKCS#8 formatted string`}
	}
	text = strings.ReplaceAll(strings.ReplaceAll(text, pemBegin, ""), pemEnd, "")
	text = strings.Map(func(r rune) rune {
		if js.IsSpace(r) {
			return -1
		}
		return r
	}, text)
	der, err := base64.RawStdEncoding.DecodeString(strings.TrimRight(text, "="))
	if err != nil {
		return nil, &keyError{"SyntaxError", err.Error()}
	}
	parsed, err := x509.ParsePKCS8PrivateKey(der)
	if err != nil {
		return nil, &keyError{"DataError", err.Error()}
	}
	key, ok := parsed.(*ecdsa.PrivateKey)
	if !ok || key.Curve != elliptic.P256() {
		return nil, &keyError{"DataError", "the key is not an ES256 key"}
	}
	return key, nil
}

// CheckKey is checkApnsKey: a key that is not a .p8 shows up at deploy time
// instead of at the first push. It never logs the key itself.
func CheckKey(c APNsConfig) bool {
	_, err := importKey(c.PrivateKey)
	if err == nil {
		return true
	}
	kind := errorCode(err)
	log.Printf("[widget-push] APNS_PRIVATE_KEY is not a usable .p8 key (%s)", kind)
	report.Message(background, "APNS_PRIVATE_KEY is not a usable .p8 key", report.Severe, report.Job("widget-push"), report.Extra("kind", kind))
	return false
}

type providerTokens struct {
	config APNsConfig
	now    func() time.Time

	mu       sync.Mutex
	key      func() (*ecdsa.PrivateKey, error)
	token    string
	issuedAt time.Time
}

func newProviderTokens(c APNsConfig, now func() time.Time) *providerTokens {
	return &providerTokens{config: c, now: now,
		key: sync.OnceValues(func() (*ecdsa.PrivateKey, error) { return importKey(c.PrivateKey) })}
}

func (p *providerTokens) Get() (string, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.token != "" && p.now().Sub(p.issuedAt) < providerTokenTTL {
		return p.token, nil
	}
	issuedAt := p.now()
	token, err := p.sign(issuedAt)
	if err != nil {
		return "", err
	}
	p.token, p.issuedAt = token, issuedAt
	return token, nil
}

// Invalidate: APNs called the token expired, so a new one is signed, but never
// sooner than Apple allows.
func (p *providerTokens) Invalidate() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.token != "" && p.now().Sub(p.issuedAt) >= providerTokenMinAge {
		p.token = ""
	}
}

func (p *providerTokens) sign(issuedAt time.Time) (string, error) {
	key, err := p.key()
	if err != nil {
		return "", err
	}
	encode := base64.RawURLEncoding.EncodeToString
	input := encode(js.AppendJSON(nil, js.NewObject("alg", "ES256", "kid", p.config.KeyID))) + "." +
		encode(js.AppendJSON(nil, js.NewObject("iss", p.config.TeamID, "iat", seconds(issuedAt))))
	sum := sha256.Sum256([]byte(input))
	r, s, err := ecdsa.Sign(rand.Reader, key, sum[:])
	if err != nil {
		return "", err
	}
	signature := make([]byte, 64)
	r.FillBytes(signature[:32])
	s.FillBytes(signature[32:])
	return input + "." + encode(signature), nil
}

// seconds is Math.floor(millis / 1000).
func seconds(t time.Time) float64 { return math.Floor(float64(t.UnixMilli()) / 1000) }

func buildPush(c APNsConfig, environment, deviceToken, providerToken string, now time.Time) Request {
	return Request{
		Origin: origins[environment],
		Path:   "/3/device/" + deviceToken,
		Headers: map[string]string{
			"authorization":   "bearer " + providerToken,
			"apns-push-type":  "widgets",
			"apns-topic":      c.BundleID + ".push-type.widgets",
			"apns-priority":   "5",
			"apns-expiration": strconv.FormatInt(int64(seconds(now))+pushExpirationSeconds, 10),
			"content-type":    "application/json",
		},
		Body: `{"aps":{"content-changed":true}}`,
	}
}

// What a response means for the installation.
const (
	delivered            = "delivered"
	unregistered         = "unregistered"
	badDeviceToken       = "bad-device-token"
	expiredProviderToken = "expired-provider-token"
	misconfigured        = "misconfigured"
	later                = "later"
	failed               = "failed"
)

var misconfiguredReasons = map[int][]string{
	400: {"BadTopic", "DeviceTokenNotForTopic", "InvalidPushType", "MissingTopic", "TopicDisallowed"},
	403: {"BadCertificate", "BadCertificateEnvironment", "Forbidden", "InvalidProviderToken", "MissingProviderToken",
		"UnrelatedKeyIdInToken"},
}

// classify follows Apple's error table.
func classify(r Response) string {
	switch {
	case r.Status == 200:
		return delivered
	case r.Status == 410:
		return unregistered
	case r.Status == 400 && r.Reason == "BadDeviceToken":
		return badDeviceToken
	case r.Status == 403 && r.Reason == "ExpiredProviderToken":
		return expiredProviderToken
	case r.Reason != "" && slices.Contains(misconfiguredReasons[r.Status], r.Reason):
		return misconfigured
	case r.Status == 429 || r.Status >= 500:
		return later
	}
	return failed
}

const (
	requestTimeout = 10 * time.Second
	idleClose      = 5 * time.Minute
)

var apns = &outbound.HTTP2{Timeout: requestTimeout, Idle: idleClose}

func send(r Request) (Response, error) {
	status, body, err := apns.Post(r.Origin, r.Path, r.Headers, r.Body)
	if err != nil {
		return Response{}, err
	}
	reason, err := parseReason(body)
	if err != nil {
		return Response{}, err
	}
	return Response{Status: status, Reason: reason}, nil
}

func parseReason(body []byte) (string, error) {
	if len(body) == 0 {
		return "", nil
	}
	// Unlike a fetch response, the stream keeps a byte order mark, which is no JSON.
	if strings.HasPrefix(string(body), "\ufeff") {
		return "", js.ErrJSON
	}
	parsed, err := js.Parse(body)
	if err != nil {
		return "", err
	}
	if o, ok := parsed.(*js.Object); ok {
		if reason, ok := o.Lookup("reason"); ok {
			return toString(reason), nil
		}
	}
	return "", nil
}

// toString is String(value) of a parsed JSON value.
func toString(v any) string {
	switch x := v.(type) {
	case nil:
		return "null"
	case string:
		return x
	case float64:
		return js.NumberString(x)
	case bool:
		return strconv.FormatBool(x)
	case []any:
		parts := make([]string, len(x))
		for i, item := range x {
			if item != nil {
				parts[i] = toString(item)
			}
		}
		return strings.Join(parts, ",")
	}
	return "[object Object]"
}

// errorCode is the code, or else the name, of the error the original would have.
func errorCode(err error) string {
	var key *keyError
	var dns *net.DNSError
	var errno syscall.Errno
	var database *pgconn.PgError
	switch {
	case errors.As(err, &key):
		return key.name
	case errors.Is(err, js.ErrJSON):
		return "SyntaxError"
	case errors.As(err, &dns):
		return "ENOTFOUND"
	case errors.As(err, &errno):
		if code, ok := errnoCodes[errno]; ok {
			return code
		}
	case errors.As(err, &database):
		return database.Code
	}
	return "Error"
}

var errnoCodes = map[syscall.Errno]string{
	syscall.ECONNREFUSED: "ECONNREFUSED", syscall.ECONNRESET: "ECONNRESET", syscall.ETIMEDOUT: "ETIMEDOUT",
	syscall.EPIPE: "EPIPE", syscall.EHOSTUNREACH: "EHOSTUNREACH", syscall.ENETUNREACH: "ENETUNREACH",
}
