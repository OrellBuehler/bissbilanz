package signin

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"crypto/subtle"
	"encoding/binary"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"unicode"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

// RFC 6238 with the values every authenticator app assumes.
const (
	totpDigits = 6
	totpPeriod = 30
	// totpWindow accepts the neighbouring steps, for a clock that is a little off.
	totpWindow = 1

	base32Alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
)

var (
	sixDigits = regexp.MustCompile(`^\d{6}$`)
	errBase32 = errors.New("Not base32")
)

func Base32Encode(b []byte) string {
	bits, value := 0, 0
	var out strings.Builder
	for _, c := range b {
		value = value<<8 | int(c)
		for bits += 8; bits >= 5; bits -= 5 {
			out.WriteByte(base32Alphabet[value>>(bits-5)&31])
		}
		value &= 1<<bits - 1
	}
	if bits > 0 {
		out.WriteByte(base32Alphabet[value<<(5-bits)&31])
	}
	return out.String()
}

func isSpace(r rune) bool { return r == '\uFEFF' || (unicode.IsSpace(r) && r != '\u0085') }

func Base32Decode(text string) ([]byte, error) {
	out := []byte{}
	bits, value := 0, 0
	for _, r := range strings.ToUpper(text) {
		if r == '=' || isSpace(r) {
			continue
		}
		index := strings.IndexRune(base32Alphabet, r)
		if index < 0 {
			return nil, errBase32
		}
		value = value<<5 | index
		if bits += 5; bits >= 8 {
			out = append(out, byte(value>>(bits-8)))
			bits -= 8
		}
		value &= 1<<bits - 1
	}
	return out, nil
}

func generateTotpSecret() string {
	b := make([]byte, 20)
	_, _ = rand.Read(b)
	return Base32Encode(b)
}

func totpStep(nowMs int64) int64 { return nowMs / 1000 / totpPeriod }

func TotpCode(key []byte, step int64) string {
	var counter [8]byte
	binary.BigEndian.PutUint64(counter[:], uint64(step))
	mac := hmac.New(sha1.New, key)
	mac.Write(counter[:])
	sum := mac.Sum(nil)
	offset := sum[len(sum)-1] & 15
	return fmt.Sprintf("%0*d", totpDigits, (binary.BigEndian.Uint32(sum[offset:])&0x7fffffff)%1_000_000)
}

// MatchTotp is the time step code belongs to; a step up to lastUsedStep is spent.
func MatchTotp(secret, code string, nowMs int64, lastUsedStep *int64) (int64, bool, error) {
	if !sixDigits.MatchString(code) {
		return 0, false, nil
	}
	key, err := Base32Decode(secret)
	if err != nil {
		return 0, false, err
	}
	current := totpStep(nowMs)
	var match int64
	found := false
	for step := current - totpWindow; step <= current+totpWindow; step++ {
		same := subtle.ConstantTimeCompare([]byte(TotpCode(key, step)), []byte(code)) == 1
		if same && (lastUsedStep == nil || step > *lastUsedStep) && !found {
			match, found = step, true
		}
	}
	return match, found, nil
}

// TotpURI is what the QR code says (Key URI format).
func TotpURI(secret, issuer, account string) string {
	params := weburl.Params{}
	params.Set("secret", secret)
	params.Set("algorithm", "SHA1")
	params.Set("digits", strconv.Itoa(totpDigits))
	params.Set("period", strconv.Itoa(totpPeriod))
	label := weburl.EncodeURIComponent(js.ValidUTF8(issuer)) + ":" + weburl.EncodeURIComponent(js.ValidUTF8(account))
	return "otpauth://totp/" + label + "?" + params.String() + "&issuer=" + weburl.EncodeURIComponent(js.ValidUTF8(issuer))
}
