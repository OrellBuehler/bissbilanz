// Package js reproduces the JavaScript semantics the TypeScript backend relied
// on: JSON text, number formatting, string lengths, dates, sorting and coercion.
// Everything that reaches a client or the database goes through it, so that the
// Go server answers byte for byte what the TypeScript server answered.
package js

import (
	"math"
	"sort"
	"strconv"
)

// Undefined is JavaScript's undefined, which JSON leaves out of objects and
// writes as null in arrays.
type Undefined struct{}

var Undef = Undefined{}

func IsUndefined(v any) bool {
	_, ok := v.(Undefined)
	return ok
}

// IsNullish reports v == null.
func IsNullish(v any) bool {
	return v == nil || IsUndefined(v)
}

// Object is a JavaScript object: keys that are array indexes come first in
// ascending order, all others in insertion order.
//
// The dynamic value model is nil (null), Undef, bool, float64, string, []any,
// *Object and time.Time (Date).
type Object struct {
	keys    []string
	vals    map[string]any
	indexed int
}

func NewObject(pairs ...any) *Object {
	o := &Object{vals: make(map[string]any, len(pairs)/2)}
	for i := 0; i+1 < len(pairs); i += 2 {
		o.Set(pairs[i].(string), pairs[i+1])
	}
	return o
}

// NewObjectSize is an empty object with room for n keys.
func NewObjectSize(n int) *Object {
	return &Object{keys: make([]string, 0, n), vals: make(map[string]any, n)}
}

func isArrayIndex(key string) bool {
	if key == "" || len(key) > 10 || (len(key) > 1 && key[0] == '0') {
		return false
	}
	for i := 0; i < len(key); i++ {
		if key[i] < '0' || key[i] > '9' {
			return false
		}
	}
	n, err := strconv.ParseUint(key, 10, 64)
	return err == nil && n < math.MaxUint32
}

func (o *Object) Len() int { return len(o.keys) }

func (o *Object) Has(key string) bool {
	if o == nil {
		return false
	}
	_, ok := o.vals[key]
	return ok
}

// Get returns Undef for a missing key.
func (o *Object) Get(key string) any {
	if o == nil {
		return Undef
	}
	if v, ok := o.vals[key]; ok {
		return v
	}
	return Undef
}

func (o *Object) Lookup(key string) (any, bool) {
	if o == nil {
		return nil, false
	}
	v, ok := o.vals[key]
	return v, ok
}

func (o *Object) Set(key string, value any) *Object {
	if _, ok := o.vals[key]; ok {
		o.vals[key] = value
		return o
	}
	o.vals[key] = value
	if !isArrayIndex(key) {
		o.keys = append(o.keys, key)
		return o
	}
	n, _ := strconv.ParseUint(key, 10, 64)
	at := sort.Search(o.indexed, func(i int) bool {
		m, _ := strconv.ParseUint(o.keys[i], 10, 64)
		return m > n
	})
	o.keys = append(o.keys, "")
	copy(o.keys[at+1:], o.keys[at:])
	o.keys[at] = key
	o.indexed++
	return o
}

func (o *Object) Delete(key string) {
	if _, ok := o.vals[key]; !ok {
		return
	}
	delete(o.vals, key)
	for i, k := range o.keys {
		if k == key {
			o.keys = append(o.keys[:i], o.keys[i+1:]...)
			if i < o.indexed {
				o.indexed--
			}
			return
		}
	}
}

// Keys returns the keys in enumeration order. The slice must not be changed.
func (o *Object) Keys() []string {
	if o == nil {
		return nil
	}
	return o.keys
}

func (o *Object) Each(fn func(key string, value any)) {
	if o == nil {
		return
	}
	for _, k := range o.keys {
		fn(k, o.vals[k])
	}
}

// Assign copies every key of the sources, like object spread.
func (o *Object) Assign(sources ...*Object) *Object {
	for _, s := range sources {
		s.Each(func(k string, v any) { o.Set(k, v) })
	}
	return o
}

func (o *Object) Clone() *Object { return NewObject().Assign(o) }

// Opt is a struct field that can be absent, null or set.
type Opt[T any] struct {
	Set  bool
	Null bool
	V    T
}

func Some[T any](v T) Opt[T] { return Opt[T]{Set: true, V: v} }
func Null[T any]() Opt[T]    { return Opt[T]{Set: true, Null: true} }

// Ptr returns nil when the field is absent or null.
func (o Opt[T]) Ptr() *T {
	if !o.Set || o.Null {
		return nil
	}
	v := o.V
	return &v
}

// OptPtr is the field holding *p, or null for a nil pointer.
func OptPtr[T any](p *T) Opt[T] {
	if p == nil {
		return Null[T]()
	}
	return Some(*p)
}

func (o Opt[T]) optState() (set, null bool, value any) { return o.Set, o.Null, o.V }

type optional interface {
	optState() (set, null bool, value any)
}
