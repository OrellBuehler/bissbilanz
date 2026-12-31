package signin

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"unicode/utf8"

	"golang.org/x/crypto/argon2"
	"golang.org/x/text/unicode/norm"

	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// The most used passwords that pass the length rule, compared without case.
var commonPasswords = []string{
	"0123456789", "0987654321", "1029384756", "1111111111", "1122334455", "1234567890", "12345678910",
	"123456789a", "123456789q", "1234567891", "123qweasdzxc", "1q2w3e4r5t", "1q2w3e4r5t6y", "1qaz2wsx3edc",
	"aa12345678", "abcd123456", "abcdefghij", "administrator", "asdfghjkl1", "basketball", "bissbilanz",
	"changeme123", "football123", "hallo12345", "iloveyou123", "letmein123", "password01", "password11",
	"password12", "password123", "password1234", "passwort123", "passwort1234", "q1w2e3r4t5", "q1w2e3r4t5y6",
	"qwer123456", "qwertyuiop", "qwertzuiop", "qwerty1234", "qwerty12345", "qwerty123456", "qwertz1234",
	"schweiz123", "sommer2026", "winter2026", "superman123", "unbelievable", "welcome123", "willkommen",
	"willkommen1", "zaq12wsxcde3",
}

// normalized: the same password typed on two keyboards can differ in how
// accents are composed.
func normalized(password string) string { return norm.NFKC.String(js.ValidUTF8(password)) }

// PasswordProblem is the code a password is refused with, or "".
func PasswordProblem(password, username string) string {
	value := normalized(password)
	length := utf8.RuneCountInString(value)
	if length < auth.PasswordMinLength {
		return "password_too_short"
	}
	if length > auth.PasswordMaxLength {
		return "password_too_long"
	}
	lower := js.ToLower(value)
	distinct := map[rune]bool{}
	for _, r := range lower {
		distinct[r] = true
	}
	if slices.Contains(commonPasswords, lower) || len(distinct) < 4 {
		return "password_too_common"
	}
	if name, ok := auth.UsernameKey(username); ok && strings.Contains(lower, name) && length-utf8.RuneCountInString(name) < 4 {
		return "password_too_common"
	}
	return ""
}

// What Bun.password.hash(_, 'argon2id') uses.
const (
	argonMemory  = 65536
	argonTime    = 2
	argonThreads = 1
	argonLength  = 32
)

var errHash = errors.New("signin: unreadable password hash")

// Every hash takes 64 MB. Bun works on one per core and lets the others wait.
var argonSlots = make(chan struct{}, runtime.GOMAXPROCS(0))

// HashPassword writes an Argon2id hash as Bun.password does.
func HashPassword(password string) string {
	salt := make([]byte, 32)
	_, _ = rand.Read(salt)
	argonSlots <- struct{}{}
	defer func() { <-argonSlots }()
	hash := argon2.IDKey([]byte(normalized(password)), salt, argonTime, argonMemory, argonThreads, argonLength)
	return fmt.Sprintf("$argon2id$v=19$m=%d,t=%d,p=%d$%s$%s", argonMemory, argonTime, argonThreads,
		base64.RawStdEncoding.EncodeToString(salt), base64.RawStdEncoding.EncodeToString(hash))
}

// VerifyPassword compares a password with a stored hash in constant time.
func VerifyPassword(password, encoded string) (bool, error) {
	parts := strings.Split(encoded, "$")
	if len(parts) != 6 || parts[0] != "" || parts[2] != "v=19" {
		return false, errHash
	}
	var memory, time, threads uint64
	for i, setting := range strings.Split(parts[3], ",") {
		name, value, _ := strings.Cut(setting, "=")
		n, err := strconv.ParseUint(value, 10, 32)
		if err != nil || i > 2 || name != []string{"m", "t", "p"}[i] {
			return false, errHash
		}
		*[]*uint64{&memory, &time, &threads}[i] = n
	}
	salt, saltErr := base64.RawStdEncoding.DecodeString(parts[4])
	want, wantErr := base64.RawStdEncoding.DecodeString(parts[5])
	if saltErr != nil || wantErr != nil || time < 1 || threads < 1 || threads > 255 || memory > 1<<21 || len(want) < 4 {
		return false, errHash
	}
	plain := []byte(normalized(password))
	argonSlots <- struct{}{}
	defer func() { <-argonSlots }()
	var got []byte
	switch parts[1] {
	case "argon2id":
		got = argon2.IDKey(plain, salt, uint32(time), uint32(memory), uint8(threads), uint32(len(want)))
	case "argon2i":
		got = argon2.Key(plain, salt, uint32(time), uint32(memory), uint8(threads), uint32(len(want)))
	default:
		return false, errHash
	}
	return subtle.ConstantTimeCompare(got, want) == 1, nil
}

var decoy = sync.OnceValue(func() string { return HashPassword(auth.NewUUID()) })

// verifyAgainstNothing spends the time of a real check, so that an unknown
// username does not answer faster.
func verifyAgainstNothing(password string) error {
	_, err := VerifyPassword(password, decoy())
	return err
}
