package widgets

import (
	"cmp"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

var testConfig = APNsConfig{KeyID: "KEY1234567", TeamID: "TEAM123456", BundleID: "com.example.app"}

func TestVectors(t *testing.T) {
	vectors.Replay(t, "classify", func(args vectors.Args) (any, error) {
		var r Response
		args.Into(&r.Status, &r.Reason)
		return classify(r), nil
	})
	vectors.Replay(t, "build", func(args vectors.Args) (any, error) {
		var environment, device, token string
		var millis int64
		args.Into(&environment, &device, &token, &millis)
		r := buildPush(testConfig, environment, device, token, time.UnixMilli(millis))
		headers := js.NewObject()
		for _, name := range []string{"authorization", "apns-push-type", "apns-topic", "apns-priority", "apns-expiration", "content-type"} {
			headers.Set(name, r.Headers[name])
		}
		return js.NewObject("origin", r.Origin, "path", r.Path, "headers", headers, "body", r.Body), nil
	})
	keys := testKeys(t)
	vectors.Replay(t, "notify", func(args vectors.Args) (any, error) {
		var s script
		args.Into(&s)
		return simulate(t, keys[s.Key], s.Ops), nil
	})
}

// testKeys are the keys the recorder's names stand for.
func testKeys(t *testing.T) map[string]string {
	private, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	der, err := x509.MarshalPKCS8PrivateKey(private)
	if err != nil {
		t.Fatal(err)
	}
	text := string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}))
	return map[string]string{
		"good":     strings.ReplaceAll(text, "\n", `\n`),
		"junk":     `-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----`,
		"prefixed": "x" + text,
	}
}

type installation struct {
	ID             string  `json:"id"`
	User           string  `json:"user"`
	PushToken      *string `json:"pushToken"`
	Environment    string  `json:"environment"`
	OriginFamilyID *string `json:"originFamilyId"`
	LastPushedAt   *int64  `json:"lastPushedAt"`
}

type reply struct {
	Status int    `json:"status"`
	Reason string `json:"reason"`
	Error  bool   `json:"error"`
	During []op   `json:"during"`
}

type op struct {
	Notify      []*string     `json:"notify"`
	Advance     *int64        `json:"advance"`
	Reply       *reply        `json:"reply"`
	Install     *installation `json:"install"`
	Remove      string        `json:"remove"`
	FailStore   *int          `json:"failStore"`
	FailTargets *int          `json:"failTargets"`
	Configured  *bool         `json:"configured"`
}

type script struct {
	Key string `json:"key"`
	Ops []op   `json:"ops"`
}

type fakeTimer struct {
	at   int64
	seq  int
	fire func()
}

type world struct {
	start, clock           int64
	sequence               int
	timers                 []*fakeTimer
	installations          []*installation
	replies                []*reply
	failStore, failTargets int
	log                    []any
}

func (w *world) now() time.Time { return time.UnixMilli(w.clock) }

func (w *world) add(entry ...any) { w.log = append(w.log, entry) }

func (w *world) advance(ms int64) {
	until := w.clock + ms
	for {
		slices.SortFunc(w.timers, func(a, b *fakeTimer) int { return cmp.Or(cmp.Compare(a.at, b.at), a.seq-b.seq) })
		if len(w.timers) == 0 || w.timers[0].at > until {
			break
		}
		timer := w.timers[0]
		w.timers = w.timers[1:]
		w.clock = max(w.clock, timer.at)
		timer.fire()
	}
	w.clock = max(w.clock, until)
}

func (w *world) fail() error {
	if w.failStore > 0 {
		w.failStore--
		return errors.New("store")
	}
	return nil
}

func (w *world) targets(_ context.Context, userID, _ string) ([]pushTarget, error) {
	if w.failTargets > 0 {
		w.failTargets--
		return nil, errors.New("targets")
	}
	out := []pushTarget{}
	for _, i := range w.installations {
		if i.User != userID || i.PushToken == nil {
			continue
		}
		target := pushTarget{ID: i.ID, PushToken: *i.PushToken, environment: i.Environment, OriginFamilyID: i.OriginFamilyID}
		if i.LastPushedAt != nil {
			at := time.UnixMilli(w.start + *i.LastPushedAt)
			target.LastPushedAt = &at
		}
		out = append(out, target)
	}
	return out, nil
}

func (w *world) markPushed(_ context.Context, id string, at time.Time) error {
	if err := w.fail(); err != nil {
		return err
	}
	since := at.UnixMilli() - w.start
	w.add("mark", id, since)
	for _, i := range w.installations {
		if i.ID == id {
			i.LastPushedAt = &since
		}
	}
	return nil
}

func (w *world) dropToken(_ context.Context, id, token string) error {
	if err := w.fail(); err != nil {
		return err
	}
	w.add("drop", id, token)
	for _, i := range w.installations {
		if i.ID == id && i.PushToken != nil && *i.PushToken == token {
			i.PushToken = nil
		}
	}
	return nil
}

func simulate(t *testing.T, key string, ops []op) []any {
	w := &world{start: 1_800_000_000_000, clock: 1_800_000_000_000}
	configured := true
	var tokens *providerTokens
	var run func([]op)
	var n *notifier
	n = newNotifier(&notifier{
		config: func() *APNsConfig {
			if !configured {
				return nil
			}
			c := testConfig
			c.PrivateKey = key
			return &c
		},
		now:   w.now,
		store: w,
		tokens: func(c APNsConfig) tokenSource {
			if tokens == nil {
				tokens = newProviderTokens(c, w.now)
			}
			return tokens
		},
		after: func(delay time.Duration, f func()) func() {
			w.sequence++
			timer := &fakeTimer{w.clock + max(delay.Milliseconds(), 0), w.sequence, f}
			w.timers = append(w.timers, timer)
			return func() { w.timers = slices.DeleteFunc(w.timers, func(x *fakeTimer) bool { return x == timer }) }
		},
		send: func(r Request) (Response, error) {
			payload, err := base64.RawURLEncoding.DecodeString(strings.Split(r.Headers["authorization"], ".")[1])
			if err != nil {
				t.Fatal(err)
			}
			var claims struct {
				Iat int64 `json:"iat"`
			}
			if err := json.Unmarshal(payload, &claims); err != nil {
				t.Fatal(err)
			}
			w.add("send", w.clock-w.start, r.Path, r.Headers["apns-expiration"], claims.Iat)
			answer := &reply{Status: 200}
			if len(w.replies) > 0 {
				answer, w.replies = w.replies[0], w.replies[1:]
			}
			run(answer.During)
			if answer.Error {
				return Response{}, errors.New("down")
			}
			return Response{answer.Status, answer.Reason}, nil
		},
		message: func(message string) { w.add("message", message) },
		capture: func(error) { w.add("capture") },
	})
	run = func(list []op) {
		for _, o := range list {
			switch {
			case o.Notify != nil:
				origin := ""
				if o.Notify[1] != nil {
					origin = *o.Notify[1]
				}
				n.Notify(*o.Notify[0], origin)
			case o.Advance != nil:
				w.advance(*o.Advance)
			case o.Reply != nil:
				w.replies = append(w.replies, o.Reply)
			case o.Install != nil:
				copied := *o.Install
				w.installations = append(w.installations, &copied)
			case o.Remove != "":
				w.installations = slices.DeleteFunc(w.installations, func(i *installation) bool { return i.ID == o.Remove })
			case o.FailStore != nil:
				w.failStore = *o.FailStore
			case o.FailTargets != nil:
				w.failTargets = *o.FailTargets
			case o.Configured != nil:
				configured = *o.Configured
			}
		}
	}
	run(ops)
	w.add("pending", len(n.users), len(w.timers))
	return w.log
}

func TestParseReason(t *testing.T) {
	for body, want := range map[string]string{
		"": "", `{"reason":"BadTopic"}`: "BadTopic", `{"reason":null}`: "null", `{"reason":1.50}`: "1.5",
		`{"reason":true}`: "true", `{"reason":["a",null,2]}`: "a,,2", `{"reason":{}}`: "[object Object]",
		`{}`: "", `[1]`: "", `"reason"`: "", `null`: "", `3`: "",
	} {
		if got, err := parseReason([]byte(body)); got != want || err != nil {
			t.Errorf("%s: %q %v, want %q", body, got, err, want)
		}
	}
	for _, body := range []string{"nope", "\ufeff{}", "{"} {
		if _, err := parseReason([]byte(body)); err == nil {
			t.Errorf("%q is no JSON", body)
		}
	}
}

// The names are those of jose's errors for the same keys.
func TestKeys(t *testing.T) {
	wrap := func(key any) string {
		der, err := x509.MarshalPKCS8PrivateKey(key)
		if err != nil {
			t.Fatal(err)
		}
		return string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}))
	}
	p384, err := ecdsa.GenerateKey(elliptic.P384(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	other, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	keys := testKeys(t)
	armoured := func(body string) string { return pemBegin + "\n" + body + "\n" + pemEnd }
	for key, want := range map[string]string{
		keys["good"]: "", keys["junk"]: "DataError", keys["prefixed"]: "TypeError", armoured("!!!!"): "SyntaxError",
		wrap(p384): "DataError", wrap(other): "DataError",
	} {
		_, err := importKey(key)
		got := ""
		if err != nil {
			got = errorCode(err)
		}
		if got != want {
			t.Errorf("%.40q: %q, want %q", key, got, want)
		}
		if CheckKey(APNsConfig{PrivateKey: key}) != (want == "") {
			t.Errorf("CheckKey %.40q", key)
		}
	}
}
