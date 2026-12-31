package report

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime/debug"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/getsentry/sentry-go"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

type kept struct{ events []*sentry.Event }

func (k *kept) Configure(sentry.ClientOptions)        {}
func (k *kept) SendEvent(e *sentry.Event)             { k.events = append(k.events, e) }
func (k *kept) Flush(time.Duration) bool              { return true }
func (k *kept) FlushWithContext(context.Context) bool { return true }
func (k *kept) Close()                                {}

// sent binds a client with the settings of the server that keeps what it would send.
func sent(t *testing.T) *kept {
	t.Helper()
	k := &kept{}
	o := options("https://key@example.org/1", "test", "v1.2.3")
	o.Transport, o.TracesSampleRate = k, 1
	client, err := sentry.NewClient(o)
	if err != nil {
		t.Fatal(err)
	}
	sentry.CurrentHub().BindClient(client)
	t.Cleanup(func() { sentry.CurrentHub().BindClient(nil) })
	return k
}

type broken struct{ stack Stack }

func (e *broken) Error() string     { return "broken" }
func (e *broken) StackTrace() Stack { return e.stack }

func deep() error { return fail() }

func fail() error { return &broken{Callers()} }

func last(e *sentry.Event) sentry.Exception { return e.Exception[len(e.Exception)-1] }

func innermost(t *testing.T, e *sentry.Event) sentry.Frame {
	t.Helper()
	s := last(e).Stacktrace
	if s == nil || len(s.Frames) == 0 {
		t.Fatalf("no stack: %+v", e.Exception)
	}
	return s.Frames[len(s.Frames)-1]
}

func TestErrorShowsWhereItBegan(t *testing.T) {
	k := sent(t)
	Error(context.Background(), deep())
	Error(context.Background(), fmt.Errorf("while reading: %w", deep()))
	if f := innermost(t, k.events[0]); f.Function != "deep" {
		t.Errorf("innermost frame %q, want deep", f.Function)
	}
	if got := k.events[0].Fingerprint; got != nil {
		t.Errorf("fingerprint %q of an error with a stack", got)
	}
	if x := k.events[1].Exception; len(x) != 2 || x[0].Stacktrace == nil || x[1].Stacktrace != nil {
		t.Errorf("only the wrapped error has a stack worth showing: %+v", x)
	}
	if k.events[0].Release != "bissbilanz-web@1.2.3" || k.events[0].Tags["backend"] != "go" {
		t.Errorf("release %q, tags %v", k.events[0].Release, k.events[0].Tags)
	}
}

func TestPanicShowsTheLineThatFailed(t *testing.T) {
	k := sent(t)
	var list []int
	index := func(i int) int { return list[i] }
	err := Caught(func() error { index(3); return nil })
	Error(context.Background(), err)
	f := innermost(t, k.events[0])
	if !strings.Contains(f.Function, "func1") || f.Lineno == 0 {
		t.Errorf("innermost frame %+v", f)
	}
	var rt interface{ RuntimeError() }
	if !errors.As(err, &rt) || !strings.HasPrefix(err.Error(), "panic: runtime error: index out of range") {
		t.Errorf("%v", err)
	}
	Error(context.Background(), Caught(func() error { panic("text") }))
	if f := innermost(t, k.events[1]); !strings.Contains(f.Function, "func") {
		t.Errorf("innermost frame %+v", f)
	}
}

// Errors without a stack of their own would all be one issue.
func TestErrorsWithoutAStackAreKeptApart(t *testing.T) {
	k := sent(t)
	for _, text := range []string{`item 12 "a" is gone`, `item 7 "b" is gone`, "no answer"} {
		Error(context.Background(), errors.New(text))
	}
	a, b, c := fmt.Sprint(k.events[0].Fingerprint), fmt.Sprint(k.events[1].Fingerprint), fmt.Sprint(k.events[2].Fingerprint)
	if a != b || a == c || k.events[0].Fingerprint[0] != "{{ default }}" {
		t.Errorf("%s\n%s\n%s", a, b, c)
	}
}

func TestExtrasStandSideBySide(t *testing.T) {
	k := sent(t)
	Message(context.Background(), "repaired", Warning, Job("chat-run"),
		Extra("repairs", js.NewObject("waiting_server_tool", 1)), Extra("runId", "a"))
	Error(context.Background(), deep(), Extra("path", "/x"), Extra("issues", []string{"b"}))
	want := []string{`{"repairs":{"waiting_server_tool":1},"runId":"a"}`, `{"issues":["b"],"path":"/x"}`}
	for i, e := range k.events {
		if got, err := json.Marshal(e.Contexts["extra"]); err != nil || string(got) != want[i] {
			t.Errorf("%s, %v; want %s", got, err, want[i])
		}
	}
	if e := k.events[0]; e.Level != sentry.LevelWarning || e.Tags["job"] != "chat-run" {
		t.Errorf("level %s, tags %v", e.Level, e.Tags)
	}
}

func TestRequestOfAnEvent(t *testing.T) {
	k := sent(t)
	headers := func(name string) string {
		return map[string]string{"User-Agent": "App/1", "Authorization": "Bearer secret", "Cookie": "session=secret"}[name]
	}
	for _, address := range []string{
		"https://food.example.org/api/foods?q=a&limit=5",
		"https://food.example.org/api/auth/callback?code=secret&state=secret",
		"https://food.example.org/de/login?app=secret",
	} {
		u, ok := weburl.Parse(address)
		if !ok {
			t.Fatal(address)
		}
		ctx, done := Request(context.Background(), "GET", "/api/x/[id]", u, headers)
		Error(ctx, deep())
		done(500)
	}
	event, transaction := k.events[0], k.events[1]
	if event.Transaction != "GET /api/x/[id]" || transaction.Transaction != event.Transaction {
		t.Errorf("transaction %q and %q", event.Transaction, transaction.Transaction)
	}
	if r := event.Request; r.Method != "GET" || r.URL != "https://food.example.org/api/foods?q=a&limit=5" || r.QueryString != "q=a&limit=5" || r.Headers["User-Agent"] != "App/1" {
		t.Errorf("%+v", r)
	}
	for _, e := range k.events {
		if text := fmt.Sprintf("%+v %+v", e.Request, e.Contexts); strings.Contains(text, "secret") {
			t.Errorf("a secret in %s", text)
		}
	}
}

func TestFrames(t *testing.T) {
	event := &sentry.Event{Exception: []sentry.Exception{{Stacktrace: &sentry.Stacktrace{Frames: []sentry.Frame{
		{Module: "net/http", Filename: "net/http/server.go"},
		{Module: module + "internal/foods", Filename: module + "internal/foods/list.go"},
		{Module: module + "internal/db", Filename: module + "internal/db/db.go"},
		{Module: "main"},
	}}}}}
	markOwnFrames(event, nil)
	for i, want := range []bool{false, true, false, true} {
		if f := event.Exception[0].Stacktrace.Frames[i]; f.InApp != want {
			t.Errorf("%s: %v", f.Module, f.InApp)
		}
	}
}

func TestCodeOfAFrame(t *testing.T) {
	t.Chdir(filepath.Join("..", "..", ".."))
	f := sentry.Frame{Module: module + "internal/report", Filename: module + "internal/report/crash.go", Lineno: 1}
	showCode(&f, map[string][]string{})
	if f.ContextLine != "package report" || len(f.PostContext) != 5 {
		t.Errorf("%+v", f)
	}
	f = sentry.Frame{Filename: module + "internal/nothing.go", Lineno: 3}
	showCode(&f, map[string][]string{})
	if f.ContextLine != "" {
		t.Errorf("%+v", f)
	}
}

// The test starts itself again to crash for real.
func TestCrashIsReportedByTheNextStart(t *testing.T) {
	how := os.Getenv("REPORT_TEST_CRASH")
	k := sent(t)
	if how != "" {
		Crashes(os.Getenv("REPORT_TEST_FILE"))
		done := make(chan bool)
		go func() { defer close(done); crashes[how].by() }()
		<-done
		return
	}
	for how, want := range crashes {
		path := filepath.Join(t.TempDir(), "crash")
		cmd := exec.Command(os.Args[0], "-test.run=^TestCrashIsReportedByTheNextStart$")
		cmd.Env = append(os.Environ(), "REPORT_TEST_CRASH="+how, "REPORT_TEST_FILE="+path)
		if out, err := cmd.CombinedOutput(); err == nil {
			t.Fatalf("%s: it did not crash: %s", how, out)
		}
		k.events = nil
		Crashes(path)
		if len(k.events) != 1 {
			t.Fatalf("%s: %d events", how, len(k.events))
		}
		e := k.events[0]
		if x := last(e); x.Value != want.text || e.Level != sentry.LevelFatal {
			t.Errorf("%s: %s %q", how, e.Level, x.Value)
		}
		f := innermost(t, e)
		if f.Module == "internal/runtime/maps" {
			f = last(e).Stacktrace.Frames[len(last(e).Stacktrace.Frames)-2]
		}
		if want.in != "" && (f.Module != module+"internal/report" || f.Function != want.in || f.ContextLine == "") {
			t.Errorf("%s: %+v", how, f)
		}
		Crashes(path)
		if len(k.events) != 1 {
			t.Errorf("%s: the crash is reported twice", how)
		}
	}
}

func overflow(n int) int { return overflow(n+1) + 1 }

func nilMap() {
	var m map[string]int
	m["a"] = 1
}

func sharedMap() {
	m := map[int]int{}
	for range 8 {
		go func() {
			for i := 0; ; i++ {
				m[i%100] = i
			}
		}()
	}
	select {}
}

var crashes map[string]struct {
	by       func()
	text, in string
}

func init() {
	type crash = struct {
		by       func()
		text, in string
	}
	crashes = map[string]crash{
		"panic":    {nilMap, "panic: assignment to entry in nil map", "nilMap"},
		"overflow": {func() { debug.SetMaxStack(1 << 20); overflow(0) }, "fatal error: stack overflow", "overflow"},
		"map":      {sharedMap, "fatal error: a map used by several goroutines at once", "sharedMap.func1"},
		"signal":   {func() { _ = syscall.Kill(os.Getpid(), syscall.SIGABRT); select {} }, "SIGABRT: abort", ""},
	}
}
