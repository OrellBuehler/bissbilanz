package push

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/outbound"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

// This is what the web-push library does: RFC 8291 encryption in the aes128gcm
// content coding and a VAPID token (RFC 8292).

const (
	ttlSeconds     = 3600
	recordSize     = 4096
	tokenLifetime  = 12 * 60 * 60
	gcmSendAddress = "https://android.googleapis.com/gcm/send"
)

var urlSafe = regexp.MustCompile(`^[A-Za-z0-9\-_]+$`)

// decodeKey is Buffer.from(text, 'base64url'), which takes both alphabets, skips
// what belongs to neither and ends at a "=".
func decodeKey(text string) []byte {
	var b strings.Builder
	for _, unit := range js.Units(text) {
		// Only the low byte of a character counts.
		c := byte(unit)
		if c == '=' {
			break
		}
		switch {
		case c == '+':
			c = '-'
		case c == '/':
			c = '_'
		}
		if c == '-' || c == '_' || c >= '0' && c <= '9' || c >= 'A' && c <= 'Z' || c >= 'a' && c <= 'z' {
			b.WriteByte(c)
		}
	}
	chars := b.String()
	if len(chars)%4 == 1 {
		chars = chars[:len(chars)-1]
	}
	out, _ := base64.RawURLEncoding.DecodeString(chars)
	return out
}

func encode(data []byte) string { return base64.RawURLEncoding.EncodeToString(data) }

func derive(secret, salt []byte, info string, length int) ([]byte, error) {
	return hkdf.Key(sha256.New, secret, salt, info, length)
}

// seal encrypts a payload for a subscription.
func seal(p256dh, auth string, payload []byte) ([]byte, error) {
	receiver := decodeKey(p256dh)
	if len(receiver) != 65 {
		return nil, errors.New("The subscription p256dh value should be 65 bytes long.")
	}
	authSecret := decodeKey(auth)
	if len(authSecret) < 16 {
		return nil, errors.New("The subscription auth key should be at least 16 bytes long")
	}
	public, err := ecdh.P256().NewPublicKey(receiver)
	if err != nil {
		return nil, err
	}
	private, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	shared, err := private.ECDH(public)
	if err != nil {
		return nil, err
	}
	sender := private.PublicKey().Bytes()
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return nil, err
	}
	secret, err := derive(shared, authSecret, "WebPush: info\x00"+string(receiver)+string(sender), 32)
	if err != nil {
		return nil, err
	}
	key, err := derive(secret, salt, "Content-Encoding: aes128gcm\x00", 16)
	if err != nil {
		return nil, err
	}
	nonce, err := derive(secret, salt, "Content-Encoding: nonce\x00", 12)
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}

	out := append([]byte{}, salt...)
	out = binary.BigEndian.AppendUint32(out, recordSize)
	out = append(out, byte(len(sender)))
	out = append(out, sender...)
	const room = recordSize - 16 - 1
	for counter, start := uint64(0), 0; ; counter, start = counter+1, start+room {
		last := start+room >= len(payload)
		record := append([]byte{}, payload[start:min(start+room, len(payload))]...)
		if last {
			record = append(record, 2)
		} else {
			record = append(record, 1)
		}
		n := append([]byte{}, nonce...)
		var count [8]byte
		binary.BigEndian.PutUint64(count[:], counter)
		for i := range 6 {
			n[6+i] ^= count[2+i]
		}
		out = gcm.Seal(out, n, record, nil)
		if last {
			return out, nil
		}
	}
}

// signingKey is the private key of the VAPID pair.
func signingKey(private string) (*ecdsa.PrivateKey, error) {
	return ecdsa.ParseRawPrivateKey(elliptic.P256(), decodeKey(private))
}

// token is the signed JWT that names the server to a push service.
func token(audience, subject, private string) (string, error) {
	key, err := signingKey(private)
	if err != nil {
		return "", err
	}
	header := js.NewObject("typ", "JWT", "alg", "ES256")
	claims := js.NewObject("aud", audience, "exp", float64(clock.Millis()/1000+tokenLifetime), "sub", subject)
	input := encode(js.Stringify(header)) + "." + encode(js.Stringify(claims))
	digest := sha256.Sum256([]byte(input))
	r, s, err := ecdsa.Sign(rand.Reader, key, digest[:])
	if err != nil {
		return "", err
	}
	signature := make([]byte, 64)
	r.FillBytes(signature[:32])
	s.FillBytes(signature[32:])
	return input + "." + encode(signature), nil
}

// validate is what setVapidDetails refuses.
func (v Vapid) validate() error {
	subject, ok := weburl.Parse(v.Subject)
	switch {
	case !ok:
		return errors.New("Vapid subject is not a valid URL. " + v.Subject)
	case subject.Scheme != "https" && subject.Scheme != "mailto":
		return errors.New("Vapid subject is not an https: or mailto: URL. " + v.Subject)
	case !urlSafe.MatchString(v.PublicKey):
		return errors.New(`Vapid public key must be a URL safe Base 64 (without "=")`)
	case len(decodeKey(v.PublicKey)) != 65:
		return errors.New("Vapid public key should be 65 bytes long when decoded.")
	case !urlSafe.MatchString(v.PrivateKey):
		return errors.New(`Vapid private key must be a URL safe Base 64 (without "=")`)
	case len(decodeKey(v.PrivateKey)) != 32:
		return errors.New("Vapid private key should be 32 bytes long when decoded.")
	}
	return nil
}

// client is https.request: HTTP/1.1, no redirects and no headers of its own.
var client = func() *http.Client {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.DisableCompression = true
	transport.ForceAttemptHTTP2 = false
	transport.TLSNextProto = map[string]func(string, *tls.Conn) http.RoundTripper{}
	return &http.Client{
		Transport: outbound.Wrap(transport),
		// A push service that never answers must not stop the reminders for good.
		Timeout:       5 * time.Minute,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
}()

// deliveryError is WebPushError: the push service answered with no success.
type deliveryError struct{ status int }

func (e *deliveryError) Error() string {
	return "Received unexpected response code " + strconv.Itoa(e.status)
}

// setPath puts a path on the wire as the URL parser wrote it, which Opaque does.
// Behind "//" Opaque reads as a host instead, so RawPath carries such a path,
// and the absolute form where net/http would escape it anew.
func setPath(u *url.URL, path string) {
	u.Path, u.Opaque = "", path
	if !strings.HasPrefix(path, "//") {
		return
	}
	if plain, err := url.PathUnescape(path); err == nil {
		u.Path, u.RawPath, u.Opaque = plain, path, ""
		if u.EscapedPath() == path {
			return
		}
	}
	u.Path, u.RawPath, u.Opaque = "", "", "//"+u.Host+path
}

// send is sendNotification.
func send(ctx context.Context, vapid Vapid, endpoint, p256dh, auth string, payload []byte) error {
	body, err := seal(p256dh, auth, payload)
	if err != nil {
		return err
	}
	target, ok := weburl.Parse(endpoint)
	if !ok {
		return errors.New("Invalid URL")
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://push.invalid/", bytes.NewReader(body))
	if err != nil {
		return err
	}
	request.URL.Host, request.Host = target.Host(), target.Host()
	request.URL.RawQuery = strings.TrimPrefix(target.Search, "?")
	setPath(request.URL, target.Pathname)
	header := request.Header
	// Set and empty, so that neither Go nor the transport adds its own.
	header["User-Agent"], header["Accept"] = nil, nil
	header.Set("TTL", strconv.Itoa(ttlSeconds))
	header.Set("Content-Type", "application/octet-stream")
	header.Set("Content-Encoding", "aes128gcm")
	// VAPID is no authorization for the old Google Cloud Messaging.
	if !strings.HasPrefix(endpoint, gcmSendAddress) {
		jwt, err := token(target.Protocol()+"//"+target.Host(), vapid.Subject, vapid.PrivateKey)
		if err != nil {
			return err
		}
		header.Set("Authorization", "vapid t="+jwt+", k="+vapid.PublicKey)
	}
	header.Set("Urgency", "normal")
	response, err := client.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if _, err := io.Copy(io.Discard, response.Body); err != nil {
		return err
	}
	if response.StatusCode < 200 || response.StatusCode > 299 {
		return &deliveryError{response.StatusCode}
	}
	return nil
}
