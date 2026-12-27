package zod

import "github.com/OrellBuehler/bissbilanz/backend/internal/js"

// The closures of the TypeScript schemas, ported by hand. A registration names
// the sha256 of the function's text as schemas.json records it, so that
// TestClosures fails when the TypeScript side changes.

type ported[F any] struct {
	sha string
	fn  F
}

var (
	refines    = map[string]ported[func(any) bool]{}
	supers     = map[string]ported[func(any, func(*js.Object))]{}
	transforms = map[string]ported[func(any) any]{}
)

func refine(sha string, fn func(any) bool, names ...string) bool {
	for _, name := range names {
		refines[name] = ported[func(any) bool]{sha, fn}
	}
	return true
}

func superRefine(sha string, fn func(any, func(*js.Object)), name string) bool {
	supers[name] = ported[func(any, func(*js.Object))]{sha, fn}
	return true
}

func transform(sha string, fn func(any) any, names ...string) bool {
	for _, name := range names {
		transforms[name] = ported[func(any) any]{sha, fn}
	}
	return true
}

// prop is value.key, undefined where there is no object to read.
func prop(v any, key string) any {
	o, _ := v.(*js.Object)
	return o.Get(key)
}

func str(v any) string {
	s, _ := v.(string)
	return s
}

// count is value?.length ?? 0 where it is compared with a number.
func count(v any) float64 {
	raw, ok := lengthOf(v)
	if !ok {
		return 0
	}
	f, _ := toNumber(raw)
	return f
}

// custom and customAt are the two property orders the superRefine calls write.
func custom(message string, path ...any) *js.Object {
	o := js.NewObject("code", "custom", "message", message)
	if len(path) > 0 {
		o.Set("path", path)
	}
	return o
}

func customAt(message string, path ...any) *js.Object {
	return js.NewObject("code", "custom", "path", path, "message", message)
}
