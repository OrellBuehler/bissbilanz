package db

import (
	"slices"
	"strings"
)

// Kind is the Drizzle column type, which decides how a value is written.
type Kind int

const (
	KindUUID Kind = iota
	KindText
	KindEnum
	KindReal
	KindInteger
	KindBigint
	KindNumeric
	KindNumericString
	KindBoolean
	KindTimestamptz
	KindDate
	KindJsonb
	KindTextArray
	KindIntArray
)

type Column struct {
	// Key is the Drizzle property name, Name the column in the database.
	Key, Name  string
	Kind       Kind
	NotNull    bool
	HasDefault bool
}

type Table struct {
	Name string
	Cols []Column
}

func newTable(name string, columns ...Column) *Table {
	return &Table{Name: name, Cols: columns}
}

func quote(name string) string { return `"` + strings.ReplaceAll(name, `"`, `""`) + `"` }

func (t *Table) Column(key string) (Column, bool) {
	for _, c := range t.Cols {
		if c.Key == key {
			return c, true
		}
	}
	return Column{}, false
}

func (t *Table) list(alias, prefix string, except []string) Frag {
	var parts []string
	skip := make(map[string]bool, len(except))
	for _, e := range except {
		skip[e] = true
	}
	for _, c := range t.Cols {
		if skip[c.Key] || skip[c.Name] {
			continue
		}
		col := quote(c.Name)
		if alias != "" {
			col = quote(alias) + "." + col
		}
		parts = append(parts, col+" AS "+quote(prefix+c.Name))
	}
	return Raw(strings.Join(parts, ", "))
}

// Columns is the select list `"alias"."name" AS "name", ...` without the
// columns named in except (by key or column name).
func (t *Table) Columns(alias string, except ...string) Frag { return t.list(alias, "", except) }

// ColumnsAs is the select list for a nested struct tagged `db:"prefix."`.
func (t *Table) ColumnsAs(alias, prefix string, except ...string) Frag {
	return t.list(alias, strings.TrimSuffix(prefix, ".")+".", except)
}

// Returning is `returning` with every column.
func (t *Table) Returning() Frag {
	names := make([]string, len(t.Cols))
	for i, c := range t.Cols {
		names[i] = quote(c.Name)
	}
	return Raw("returning " + strings.Join(names, ", "))
}

// ByKey is select() of a table for a dynamic row: the columns in schema order under
// their keys, without those named in except.
func (t *Table) ByKey(except ...string) Frag {
	var parts []string
	for _, c := range t.Cols {
		if !slices.Contains(except, c.Key) {
			parts = append(parts, quote(t.Name)+"."+quote(c.Name)+" as "+quote(c.Key))
		}
	}
	return Raw(strings.Join(parts, ", "))
}
