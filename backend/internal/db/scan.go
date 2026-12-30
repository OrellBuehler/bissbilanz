package db

import (
	"fmt"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/jackc/pgx/v5/pgconn"
)

var (
	timeType   = reflect.TypeFor[time.Time]()
	objectType = reflect.TypeFor[*js.Object]()
)

type structField struct {
	name  string
	index []int
	// group is the innermost nested struct reached through a pointer, or -1.
	group    int
	optional bool
}

type group struct {
	index  []int
	parent int
}

type structPlan struct {
	fields []structField
	byName map[string]int
	groups []group
}

var plans sync.Map

func planFor(t reflect.Type) (*structPlan, error) {
	if p, ok := plans.Load(t); ok {
		return p.(*structPlan), nil
	}
	p := &structPlan{byName: map[string]int{}}
	if err := p.walk(t, "", nil, -1); err != nil {
		return nil, err
	}
	plans.Store(t, p)
	return p, nil
}

func (p *structPlan) walk(t reflect.Type, prefix string, index []int, in int) error {
	for i := range t.NumField() {
		f := t.Field(i)
		tag, tagged := f.Tag.Lookup("db")
		if tag == "-" || (!f.IsExported() && !f.Anonymous) {
			continue
		}
		path := append(slices.Clone(index), i)
		inner, pointer := f.Type, false
		if inner.Kind() == reflect.Pointer {
			inner, pointer = inner.Elem(), true
		}
		nested := inner.Kind() == reflect.Struct && inner != timeType &&
			((f.Anonymous && !tagged) || strings.HasSuffix(tag, "."))
		if nested {
			g := in
			if pointer {
				if !f.IsExported() {
					return fmt.Errorf("db: %s: unexported embedded pointer", t)
				}
				p.groups = append(p.groups, group{index: path, parent: in})
				g = len(p.groups) - 1
			}
			if err := p.walk(inner, prefix+tag, path, g); err != nil {
				return err
			}
			continue
		}
		if !tagged || !f.IsExported() {
			continue
		}
		name := prefix + tag
		if _, ok := p.byName[name]; ok {
			return fmt.Errorf("db: %s: two fields for column %q", t, name)
		}
		p.byName[name] = len(p.fields)
		p.fields = append(p.fields, structField{name: name, index: path, group: in, optional: f.Type.Kind() == reflect.Pointer})
	}
	return nil
}

// decoder is the sink that makes a T of each row.
type decoder[T any] struct {
	// limit is how many rows to keep, 0 for all.
	limit int
	// each gets the rows instead of out.
	each   func(row *T)
	begun  bool
	fds    []pgconn.FieldDescription
	decode func(dst reflect.Value, row [][]byte) error
	out    []T
	err    error
}

func (d *decoder[T]) begin(fds []pgconn.FieldDescription) {
	d.begun, d.out = true, []T{}
	// The connection uses the slice again for the next result.
	d.fds = slices.Clone(fds)
	d.decode, d.err = decoderFor(reflect.TypeFor[T](), d.fds)
}

func (d *decoder[T]) row(values [][]byte) {
	if d.err != nil || (d.limit > 0 && len(d.out) == d.limit) {
		return
	}
	if d.each != nil {
		v := new(T)
		if d.err = d.decode(reflect.ValueOf(v).Elem(), values); d.err == nil {
			d.each(v)
		}
		return
	}
	var v T
	d.out = append(d.out, v)
	d.err = d.decode(reflect.ValueOf(&d.out[len(d.out)-1]).Elem(), values)
}

func (d *decoder[T]) result() ([]T, error) {
	if !d.begun {
		d.begin(nil)
	}
	if d.err != nil {
		return nil, d.err
	}
	return d.out, nil
}

// decoderFor prepares the decoding of rows with these columns into t.
func decoderFor(t reflect.Type, fds []pgconn.FieldDescription) (func(dst reflect.Value, row [][]byte) error, error) {
	switch {
	case t == objectType:
		return func(dst reflect.Value, row [][]byte) error {
			o := js.NewObjectSize(len(fds))
			for i, fd := range fds {
				v, err := dynamic(row[i], fd)
				if err != nil {
					return fmt.Errorf("db: column %q: %w", fd.Name, err)
				}
				o.Set(fd.Name, v)
			}
			dst.Set(reflect.ValueOf(o))
			return nil
		}, nil

	case t.Kind() == reflect.Struct && t != timeType:
		plan, err := planFor(t)
		if err != nil {
			return nil, err
		}
		targets := make([]int, len(fds))
		seen := make([]bool, len(plan.fields))
		for i, fd := range fds {
			at, ok := plan.byName[fd.Name]
			if !ok {
				return nil, fmt.Errorf("db: %s has no field for column %q", t, fd.Name)
			}
			if seen[at] {
				return nil, fmt.Errorf("db: column %q is selected twice", fd.Name)
			}
			seen[at], targets[i] = true, at
		}
		present := make([]bool, len(plan.groups))
		used := make([]bool, len(plan.groups))
		for i := range fds {
			for g := plan.fields[targets[i]].group; g >= 0; g = plan.groups[g].parent {
				used[g] = true
			}
		}
		for i, f := range plan.fields {
			if !seen[i] && !f.optional && (f.group < 0 || used[f.group]) {
				return nil, fmt.Errorf("db: %s: no column %q in the result", t, f.name)
			}
		}
		return func(dst reflect.Value, row [][]byte) error {
			clear(present)
			for i := range fds {
				if row[i] == nil {
					continue
				}
				for g := plan.fields[targets[i]].group; g >= 0; g = plan.groups[g].parent {
					present[g] = true
				}
			}
		columns:
			for i, fd := range fds {
				f := plan.fields[targets[i]]
				for g := f.group; g >= 0; g = plan.groups[g].parent {
					if !present[g] {
						continue columns
					}
				}
				if err := assign(fieldByPath(dst, f.index), row[i], fd); err != nil {
					return fmt.Errorf("db: column %q: %w", fd.Name, err)
				}
			}
			return nil
		}, nil
	}

	if len(fds) != 1 {
		return nil, fmt.Errorf("db: %s needs one column, the result has %d", t, len(fds))
	}
	return func(dst reflect.Value, row [][]byte) error {
		if err := assign(dst, row[0], fds[0]); err != nil {
			return fmt.Errorf("db: column %q: %w", fds[0].Name, err)
		}
		return nil
	}, nil
}

// fieldByPath is FieldByIndex that allocates the nil pointers on the way.
func fieldByPath(v reflect.Value, index []int) reflect.Value {
	for i, x := range index {
		if i > 0 && v.Kind() == reflect.Pointer {
			if v.IsNil() {
				v.Set(reflect.New(v.Type().Elem()))
			}
			v = v.Elem()
		}
		v = v.Field(x)
	}
	return v
}

func assign(dst reflect.Value, raw []byte, fd pgconn.FieldDescription) error {
	t := dst.Type()
	if t.Kind() == reflect.Interface {
		v, err := dynamic(raw, fd)
		if err != nil || v == nil {
			return err
		}
		dst.Set(reflect.ValueOf(v))
		return nil
	}
	if t == objectType {
		if raw == nil {
			return nil
		}
		v, err := dynamic(raw, fd)
		if err != nil {
			return err
		}
		o, ok := v.(*js.Object)
		if !ok && v != nil {
			return fmt.Errorf("%T is not an object", v)
		}
		if o != nil {
			dst.Set(reflect.ValueOf(o))
		}
		return nil
	}
	if t.Kind() == reflect.Pointer {
		if raw == nil {
			return nil
		}
		if t.Elem() == timeType {
			if _, ok := parseTimestamp(string(raw)); !ok {
				return nil
			}
		}
		v := reflect.New(t.Elem())
		if err := assign(v.Elem(), raw, fd); err != nil {
			return err
		}
		dst.Set(v)
		return nil
	}
	if raw == nil {
		if t.Kind() == reflect.Slice {
			return nil
		}
		return fmt.Errorf("NULL into %s", t)
	}
	s := string(raw)
	if t == timeType {
		v, ok := parseTimestamp(s)
		if !ok {
			return errInvalidDate
		}
		dst.Set(reflect.ValueOf(v))
		return nil
	}
	switch t.Kind() {
	case reflect.String:
		dst.SetString(s)
	case reflect.Bool:
		if fd.DataTypeOID != oidBool {
			return fmt.Errorf("type %d into bool", fd.DataTypeOID)
		}
		dst.SetBool(s == "t")
	case reflect.Int, reflect.Int16, reflect.Int32, reflect.Int64:
		v, err := strconv.ParseInt(s, 10, t.Bits())
		if err != nil {
			return err
		}
		dst.SetInt(v)
	case reflect.Float64:
		v, err := strconv.ParseFloat(s, 64)
		if err != nil {
			return err
		}
		dst.SetFloat(v)
	case reflect.Slice:
		items := parseArray(s, func(item string) any { return item })
		out := reflect.MakeSlice(t, len(items), len(items))
		for i, item := range items {
			str, ok := item.(string)
			if !ok {
				return fmt.Errorf("nested array into %s", t)
			}
			if err := assign(out.Index(i), []byte(str), pgconn.FieldDescription{DataTypeOID: elementOIDs[fd.DataTypeOID]}); err != nil {
				return err
			}
		}
		dst.Set(out)
	default:
		return fmt.Errorf("unsupported destination %s", t)
	}
	return nil
}
