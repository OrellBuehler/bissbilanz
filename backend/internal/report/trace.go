package report

import (
	"context"
	"errors"
	"fmt"
	"os"
	"regexp"
	"runtime"
	"slices"
	"strings"

	"github.com/getsentry/sentry-go"
)

// Stack is where an error began. An error with a method StackTrace that returns one is reported
// with it; any other with the place that reports it, which is the same for all errors of a kind.
type Stack []uintptr

// Callers is the stack of the function that calls the caller.
func Callers() Stack {
	pcs := make([]uintptr, 64)
	return pcs[:runtime.Callers(3, pcs)]
}

type traced interface{ StackTrace() Stack }

// Panic is a panic turned into an error.
type Panic struct {
	value any
	stack Stack
}

// Panicked is the error of what recover() gave. Only a deferred function still sees the stack of
// the panic.
func Panicked(value any) error {
	stack := Callers()
	for i, pc := range stack {
		if name(pc) != "runtime.gopanic" {
			continue
		}
		for i++; i < len(stack) && strings.HasPrefix(name(stack[i]), "runtime."); i++ {
		}
		stack = stack[i:]
		break
	}
	return &Panic{value, stack}
}

func name(pc uintptr) string {
	if f := runtime.FuncForPC(pc - 1); f != nil {
		return f.Name()
	}
	return ""
}

func (p *Panic) Error() string { return fmt.Sprintf("panic: %v", p.value) }

func (p *Panic) Unwrap() error {
	err, _ := p.value.(error)
	return err
}

func (p *Panic) StackTrace() Stack { return p.stack }

// Caught gives a panic of f back as an error, for a goroutine someone waits for.
func Caught(f func() error) (err error) {
	defer func() {
		if v := recover(); v != nil {
			err = Panicked(v)
		}
	}()
	return f()
}

// Guard is Caught that reports the panic, for when the one who waits may be gone or go on without it.
func Guard(ctx context.Context, job string, f func() error) error {
	err := Caught(f)
	if IsPanic(err) {
		Error(ctx, err, Job(job), Fatal)
	}
	return err
}

func IsPanic(err error) bool {
	var p *Panic
	return errors.As(err, &p)
}

// describe adds what an error says about itself, and keeps errors without a stack of their own
// apart: Sentry groups by the stack, and theirs is that of the place that reports them.
func describe(ctx context.Context, s *sentry.Scope, err error) {
	var details interface {
		ReportContext() (name string, values map[string]any)
	}
	if errors.As(err, &details) {
		name, values := details.ReportContext()
		s.SetContext(name, values)
	}
	var began traced
	if err == nil || errors.As(err, &began) {
		return
	}
	where := ""
	if t := sentry.TransactionFromContext(ctx); t != nil {
		where = t.Name
	}
	s.SetFingerprint([]string{"{{ default }}", where, fmt.Sprintf("%T", err), pattern(err.Error())})
}

// changing is what differs between two texts of the same error: ids, numbers, quoted values.
var changing = regexp.MustCompile(`"[^"]*"|'[^']*'|\b[0-9a-fA-F]{8}[0-9a-fA-F-]*\b|\d+`)

func pattern(text string) string {
	text = changing.ReplaceAllString(text, "?")
	if len(text) > 200 {
		text = strings.ToValidUTF8(text[:200], "")
	}
	return text
}

const module = "github.com/OrellBuehler/bissbilanz/backend/"

// plumbing passes errors on; the frame before it is the one to look at.
var plumbing = map[string]bool{module + "internal/db": true, module + "internal/report": true, module + "internal/web": true}

// markOwnFrames says which frames are ours, which the SDK takes for foreign in a binary built with
// -trimpath, and shows the code of each.
func markOwnFrames(event *sentry.Event, hint *sentry.EventHint) *sentry.Event {
	if hint != nil && hint.OriginalException != nil {
		onlyWhereItBegan(event.Exception, hint.OriginalException)
	}
	files := map[string][]string{}
	for _, exception := range event.Exception {
		if exception.Stacktrace == nil {
			continue
		}
		frames := exception.Stacktrace.Frames
		for i := range frames {
			f := &frames[i]
			own := f.Module == "main" || strings.HasPrefix(f.Module, module)
			f.InApp = own && !plumbing[f.Module]
			if own {
				showCode(f, files)
			}
		}
	}
	return event
}

// onlyWhereItBegan drops the stack the SDK gives an error that wraps another: it is that of the
// report, and Sentry would take it for the more important one.
func onlyWhereItBegan(chain []sentry.Exception, err error) {
	if _, own := err.(traced); own || len(chain) == 0 {
		return
	}
	outer := len(chain) - 1
	if slices.ContainsFunc(chain[:outer], func(e sentry.Exception) bool { return e.Stacktrace != nil }) {
		chain[outer].Stacktrace = nil
	}
}

// showCode adds the lines around the frame from the sources beside the server: the image has them
// in backend/ of its working directory, a checkout as well.
func showCode(f *sentry.Frame, files map[string][]string) {
	path := f.AbsPath
	if path == "" {
		path = "backend/" + strings.TrimPrefix(f.Filename, module)
	}
	lines, read := files[path]
	if !read {
		if text, err := os.ReadFile(path); err == nil {
			lines = strings.Split(string(text), "\n")
		}
		files[path] = lines
	}
	at := f.Lineno - 1
	if at < 0 || at >= len(lines) {
		return
	}
	f.PreContext = lines[max(0, at-5):at]
	f.ContextLine = lines[at]
	f.PostContext = lines[at+1 : min(len(lines), at+6)]
}
