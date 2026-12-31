package db

import (
	"errors"
	"fmt"
	"reflect"
	"strconv"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// Frag is a piece of SQL with its parameters. Parameters are numbered only when
// the statement runs, so fragments compose freely.
type Frag struct {
	parts []part
	err   error
}

type part struct {
	sql   string
	param *param
}

// param is a value in PostgreSQL's text format; a nil text is NULL. An oid of 0
// lets the server infer the type.
type param struct {
	text []byte
	oid  uint32
}

type list struct{ values any }

// List expands to `$1, $2, ...`, one parameter per element of the slice.
func List(slice any) any { return list{slice} }

// Raw is SQL taken as it is.
func Raw(sql string) Frag {
	if sql == "" {
		return Frag{}
	}
	return Frag{parts: []part{{sql: sql}}}
}

// F builds a fragment. Each `?` takes the next argument: a Frag is inlined, a
// List expands, anything else becomes a parameter. `??` is a literal `?`.
func F(sql string, args ...any) Frag {
	var f Frag
	var text strings.Builder
	used := 0
	flush := func() {
		if text.Len() > 0 {
			f.parts = append(f.parts, part{sql: text.String()})
			text.Reset()
		}
	}
	for i := 0; i < len(sql); i++ {
		if sql[i] != '?' {
			text.WriteByte(sql[i])
			continue
		}
		if i+1 < len(sql) && sql[i+1] == '?' {
			text.WriteByte('?')
			i++
			continue
		}
		if used >= len(args) {
			return Frag{err: fmt.Errorf("db: more placeholders than arguments in %q", sql)}
		}
		flush()
		f.add(args[used])
		used++
	}
	flush()
	if used != len(args) && f.err == nil {
		f.err = fmt.Errorf("db: %d arguments for %d placeholders in %q", len(args), used, sql)
	}
	return f
}

func (f *Frag) fail(err error) {
	if f.err == nil {
		f.err = err
	}
}

func (f *Frag) add(arg any) {
	switch a := arg.(type) {
	case Frag:
		f.parts = append(f.parts, a.parts...)
		if a.err != nil {
			f.fail(a.err)
		}
	case list:
		v := reflect.ValueOf(a.values)
		if v.Kind() != reflect.Slice && v.Kind() != reflect.Array {
			f.fail(fmt.Errorf("db: List of %T", a.values))
			return
		}
		for i := range v.Len() {
			if i > 0 {
				f.parts = append(f.parts, part{sql: ", "})
			}
			f.add(v.Index(i).Interface())
		}
	default:
		p, err := encodeArg(arg)
		if err != nil {
			f.fail(err)
			return
		}
		f.parts = append(f.parts, part{param: &p})
	}
}

// Empty reports whether the fragment holds no SQL.
func (f Frag) Empty() bool { return len(f.parts) == 0 && f.err == nil }

// Append adds further fragments, separated by spaces.
func (f Frag) Append(more ...Frag) Frag {
	return Join(" ", append([]Frag{f}, more...)...)
}

// Join concatenates the non-empty fragments.
func Join(sep string, frags ...Frag) Frag {
	var out Frag
	n := 0
	for _, f := range frags {
		if f.err != nil {
			out.fail(f.err)
		}
		if len(f.parts) == 0 {
			continue
		}
		if n > 0 && sep != "" {
			out.parts = append(out.parts, part{sql: sep})
		}
		out.parts = append(out.parts, f.parts...)
		n++
	}
	return out
}

func junction(op string, frags []Frag) Frag {
	var used []Frag
	for _, f := range frags {
		if !f.Empty() {
			used = append(used, f)
		}
	}
	switch len(used) {
	case 0:
		return Frag{}
	case 1:
		return used[0]
	}
	return Join("", Raw("("), Join(op, used...), Raw(")"))
}

// And joins the non-empty conditions, in parentheses when there are several.
func And(frags ...Frag) Frag { return junction(" and ", frags) }

// Or joins the non-empty conditions, in parentheses when there are several.
func Or(frags ...Frag) Frag { return junction(" or ", frags) }

// Where is `where <conditions>`, or nothing when every condition is empty.
func Where(frags ...Frag) Frag {
	cond := And(frags...)
	if cond.Empty() {
		return cond
	}
	return Join(" ", Raw("where"), cond)
}

// In is Drizzle's inArray: `false` for an empty slice.
func In(expr Frag, slice any) Frag {
	if v := reflect.ValueOf(slice); v.Kind() == reflect.Slice && v.Len() == 0 {
		return Raw("false")
	}
	return F("? in (?)", expr, List(slice))
}

// NotIn is Drizzle's notInArray: `true` for an empty slice.
func NotIn(expr Frag, slice any) Frag {
	if v := reflect.ValueOf(slice); v.Kind() == reflect.Slice && v.Len() == 0 {
		return Raw("true")
	}
	return F("? not in (?)", expr, List(slice))
}

// Build numbers the parameters. Texts holds a nil for NULL.
func (f Frag) Build() (sql string, texts []*string, err error) {
	sql, values, _, err := f.build()
	for _, v := range values {
		if v == nil {
			texts = append(texts, nil)
		} else {
			s := string(v)
			texts = append(texts, &s)
		}
	}
	return sql, texts, err
}

const maxParams = 65534

func (f Frag) build() (string, [][]byte, []uint32, error) {
	if f.err != nil {
		return "", nil, nil, f.err
	}
	var b strings.Builder
	var values [][]byte
	var oids []uint32
	for _, p := range f.parts {
		if p.param == nil {
			b.WriteString(p.sql)
			continue
		}
		values = append(values, p.param.text)
		oids = append(oids, p.param.oid)
		b.WriteByte('$')
		b.WriteString(strconv.Itoa(len(values)))
	}
	if len(values) > maxParams {
		return "", nil, nil, errors.New("db: max number of parameters (65534) exceeded")
	}
	return b.String(), values, oids, nil
}

// InsertInto is Drizzle's insert: every column of the table in order, DEFAULT
// for a key that is missing or undefined, unknown keys ignored. Suffixes such as
// `on conflict` and Returning are added with Append.
func InsertInto(t *Table, rows ...*js.Object) Frag {
	if len(rows) == 0 {
		return Frag{err: errors.New("values() must be called with at least one value")}
	}
	var f Frag
	names := make([]string, len(t.Cols))
	for i, c := range t.Cols {
		names[i] = quote(c.Name)
	}
	f.parts = append(f.parts, part{sql: "insert into " + quote(t.Name) + " (" + strings.Join(names, ", ") + ") values "})
	for r, row := range rows {
		open := "("
		if r > 0 {
			open = ", ("
		}
		f.parts = append(f.parts, part{sql: open})
		for i, c := range t.Cols {
			if i > 0 {
				f.parts = append(f.parts, part{sql: ", "})
			}
			if v := row.Get(c.Key); js.IsUndefined(v) {
				f.parts = append(f.parts, part{sql: "default"})
			} else {
				f.addColumn(t, c, v)
			}
		}
		f.parts = append(f.parts, part{sql: ")"})
	}
	return f
}

// UpdateSet is the list after SET for the defined keys of set, in column order.
func UpdateSet(t *Table, set *js.Object) Frag {
	var f Frag
	for _, c := range t.Cols {
		v := set.Get(c.Key)
		if js.IsUndefined(v) {
			continue
		}
		sep := ""
		if len(f.parts) > 0 {
			sep = ", "
		}
		f.parts = append(f.parts, part{sql: sep + quote(c.Name) + " = "})
		f.addColumn(t, c, v)
	}
	if len(f.parts) == 0 {
		f.err = errors.New("No values to set")
	}
	return f
}

func (f *Frag) addColumn(t *Table, c Column, v any) {
	if frag, ok := v.(Frag); ok {
		f.add(frag)
		return
	}
	p, err := encodeColumn(c, v)
	if err != nil {
		f.fail(fmt.Errorf("db: %s.%s: %w", t.Name, c.Key, err))
		return
	}
	f.parts = append(f.parts, part{param: &p})
}
