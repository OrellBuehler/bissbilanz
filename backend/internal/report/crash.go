package report

import (
	"log"
	"os"
	"regexp"
	"runtime/debug"
	"slices"
	"strconv"
	"strings"

	"github.com/getsentry/sentry-go"
)

// Crashes reports the crash the server left in the file the last time, and has the runtime leave
// the next one there: a fatal error, or a panic nobody caught, ends the server before anything can
// be sent.
func Crashes(path string) {
	if sentry.CurrentHub().Client() == nil {
		return
	}
	if text, err := os.ReadFile(path); err == nil && len(text) > 0 {
		sentry.CurrentHub().CaptureEvent(crash(string(text)))
	}
	file, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err == nil {
		err = debug.SetCrashOutput(file, debug.CrashOptions{})
		_ = file.Close()
	}
	if err != nil {
		log.Printf("Crashes are not reported: %v", err)
	}
}

// place is the second line of a frame in a traceback: the file, the line and addresses.
var place = regexp.MustCompile(`^\t(.+):(\d+)(?: \+0x[0-9a-f]+)?(?: fp=\S+ sp=\S+ pc=\S+)?$`)

// cause is the line that says why.
var cause = regexp.MustCompile(`(?m)^(?:panic: |fatal error: |SIG[A-Z]+: ).*$`)

// fatal tells why from the stacks: the runtime writes the text of a fatal error to the log only.
var fatal = []struct{ sign, text string }{
	{"\ninternal/runtime/maps.fatal(", "fatal error: a map used by several goroutines at once"},
	{"\ninternal/sync.fatal(", "fatal error: a lock used wrongly"},
	{"\nruntime.newstack(", "fatal error: stack overflow"},
}

func reason(text string) string {
	if line := cause.FindString(text); line != "" {
		return line
	}
	for _, f := range fatal {
		if strings.Contains(text, f.sign) {
			return f.text
		}
	}
	return "fatal error, its text is in the log of the server"
}

// crash reads what the runtime wrote: the reason, then the goroutines, the one that failed first.
func crash(text string) *sentry.Event {
	blocks := strings.Split(text, "\n\n")
	var frames []sentry.Frame
	for _, block := range blocks {
		if frames = goroutine(block); len(frames) > 0 {
			break
		}
	}
	event := sentry.NewEvent()
	event.Level = sentry.LevelFatal
	event.Tags["job"] = "crash"
	event.Exception = []sentry.Exception{{
		Type: "The server crashed", Value: reason(text), Stacktrace: &sentry.Stacktrace{Frames: frames},
	}}
	event.Contexts["traceback"] = sentry.Context{"text": text[:min(len(text), 8000)]}
	return event
}

// goroutine reads the frames of a block of the traceback, those of the runtime left out.
func goroutine(block string) []sentry.Frame {
	lines := strings.Split(strings.TrimPrefix(block, "\n"), "\n")
	if !strings.HasPrefix(lines[0], "goroutine ") {
		return nil
	}
	var frames []sentry.Frame
	for i := 1; i+1 < len(lines); i++ {
		at := place.FindStringSubmatch(lines[i+1])
		if at == nil {
			continue
		}
		function := strings.TrimPrefix(lines[i], "created by ")
		function, _, _ = strings.Cut(function, " in goroutine ")
		if open := strings.LastIndexByte(function, '('); open > 0 && strings.HasSuffix(function, ")") {
			function = function[:open]
		}
		f := sentry.Frame{Function: function}
		if dot := strings.IndexByte(function[strings.LastIndexByte(function, '/')+1:], '.'); dot >= 0 {
			dot += strings.LastIndexByte(function, '/') + 1
			f.Module, f.Function = function[:dot], function[dot+1:]
		}
		f.Lineno, _ = strconv.Atoi(at[2])
		if strings.HasPrefix(at[1], "/") {
			f.AbsPath = at[1]
		} else {
			f.Filename = at[1]
		}
		if f.Module != "runtime" {
			frames = append(frames, f)
		}
		i++
	}
	slices.Reverse(frames)
	return frames
}
