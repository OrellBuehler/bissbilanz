package signin

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/base64"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/outbound"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func unpacked(t *testing.T, packed string) string {
	t.Helper()
	r, err := gzip.NewReader(base64.NewDecoder(base64.StdEncoding, strings.NewReader(packed)))
	if err != nil {
		t.Fatal(err)
	}
	text, err := io.ReadAll(r)
	if err != nil {
		t.Fatal(err)
	}
	return string(text)
}

func TestPasswordVectors(t *testing.T) {
	vectors.Replay(t, "problem", func(args vectors.Args) (any, error) {
		var password, username string
		args.Into(&password, &username)
		values := args.Values()
		password = values[0].(string)
		if problem := PasswordProblem(password, username); problem != "" {
			return problem, nil
		}
		return nil, nil
	})
	vectors.Replay(t, "hashes", func(args vectors.Args) (any, error) {
		var password, hash string
		args.Into(&password, &hash)
		ok, err := VerifyPassword(password, unpacked(t, hash))
		if wrong, _ := VerifyPassword(password+"x", unpacked(t, hash)); wrong {
			t.Error("another password verified")
		}
		return ok, err
	})
}

func TestTotpVectors(t *testing.T) {
	vectors.Replay(t, "base32", func(args vectors.Args) (any, error) {
		decoded, err := Base32Decode(args.Values()[0].(string))
		if err != nil {
			return nil, err
		}
		return Base32Encode(decoded), nil
	})
	vectors.Replay(t, "code", func(args vectors.Args) (any, error) {
		var secret string
		var step int64
		args.Into(&secret, &step)
		key, err := Base32Decode(secret)
		if err != nil {
			return nil, err
		}
		return TotpCode(key, step), nil
	})
	vectors.Replay(t, "match", func(args vectors.Args) (any, error) {
		var secret, code string
		var now int64
		var last *int64
		args.Into(&secret, &code, &now, &last)
		step, ok, err := MatchTotp(secret, code, now, last)
		return vectors.OrNull(float64(step), ok), err
	})
	vectors.Replay(t, "uri", func(args vectors.Args) (any, error) {
		var secret, issuer, account string
		args.Into(&secret, &issuer, &account)
		return TotpURI(secret, issuer, account), nil
	})
}

func TestLocaleVectors(t *testing.T) {
	vectors.Replay(t, "locale", func(args vectors.Args) (any, error) {
		return HeaderLocale(args.Values()[0].(string)), nil
	})
}

type issuerAnswers struct {
	discovery, keys string
	status          int
}

func (a issuerAnswers) RoundTrip(r *http.Request) (*http.Response, error) {
	status, body := a.status, a.keys
	if strings.HasSuffix(r.URL.Path, "openid-configuration") {
		status, body = http.StatusOK, a.discovery
	}
	return &http.Response{StatusCode: status, Header: http.Header{}, Body: io.NopCloser(bytes.NewBufferString(body)), Request: r}, nil
}

func TestIDTokenVectors(t *testing.T) {
	following, stopping := outbound.Client.Transport, outbound.NoRedirect.Transport
	t.Cleanup(func() { outbound.Client.Transport, outbound.NoRedirect.Transport = following, stopping })
	vectors.Replay(t, "token", func(args vectors.Args) (any, error) {
		var token, issuer string
		var answers issuerAnswers
		args.Into(&token, &issuer, &answers.discovery, &answers.keys, &answers.status)
		outbound.Client.Transport, outbound.NoRedirect.Transport = answers, answers
		_, err := verifyIDToken(context.Background(), unpacked(t, token), expectedClaims{issuer: issuer, audience: "app", nonce: "n"})
		var refusal *joseError
		switch {
		case errors.As(err, &refusal):
			return "jose", nil
		case err != nil:
			return "error", nil
		}
		return "ok", nil
	})
}
