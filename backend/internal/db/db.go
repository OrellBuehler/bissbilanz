// Package db runs SQL against the database the TypeScript server uses, sending
// and reading values as postgres.js and Drizzle do.
package db

import (
	"bytes"
	"context"
	"errors"
	"slices"
	"strconv"
	"sync"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

type DB struct{ pool *pgxpool.Pool }

// Q is what statements run on: a *DB or a *Tx.
type Q interface {
	run(ctx context.Context, sql string, values [][]byte, oids []uint32) (*pgconn.Result, error)
}

// Open prepares the pool; connections are made when first needed.
func Open(ctx context.Context, c Config) (*DB, error) {
	cfg, err := c.pool()
	if err != nil {
		return nil, err
	}
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, wrap(err)
	}
	return &DB{pool: pool}, nil
}

func (d *DB) Close() { d.pool.Close() }

// Ping checks that the database answers.
func (d *DB) Ping(ctx context.Context) error { return wrap(d.pool.Ping(ctx)) }

// collect is ResultReader.Read, which forgets the columns of an empty result.
func collect(rr *pgconn.ResultReader) (*pgconn.Result, error) {
	res := &pgconn.Result{FieldDescriptions: slices.Clone(rr.FieldDescriptions())}
	for rr.NextRow() {
		row := rr.Values()
		for i := range row {
			row[i] = bytes.Clone(row[i])
		}
		res.Rows = append(res.Rows, slices.Clone(row))
	}
	var err error
	res.CommandTag, err = rr.Close()
	return res, err
}

// execute sends a statement without parameters over the simple protocol, as
// postgres.js does, so it may hold several statements.
func execute(ctx context.Context, conn *pgconn.PgConn, sql string, values [][]byte, oids []uint32) (*pgconn.Result, error) {
	if len(values) > 0 {
		res, err := collect(conn.ExecParams(ctx, sql, values, oids, nil, nil))
		if err != nil {
			return nil, wrap(err)
		}
		return res, nil
	}
	results := conn.Exec(ctx, sql)
	last := &pgconn.Result{}
	var failed error
	for results.NextResult() {
		res, err := collect(results.ResultReader())
		if err != nil {
			failed = err
		}
		last = res
	}
	if err := results.Close(); err != nil {
		failed = err
	}
	if failed != nil {
		return nil, wrap(failed)
	}
	return last, nil
}

func (d *DB) run(ctx context.Context, sql string, values [][]byte, oids []uint32) (*pgconn.Result, error) {
	conn, err := d.pool.Acquire(ctx)
	if err != nil {
		return nil, wrap(err)
	}
	defer conn.Release()
	return execute(ctx, conn.Conn().PgConn(), sql, values, oids)
}

type txConn struct {
	mu         sync.Mutex
	conn       *pgconn.PgConn
	savepoints int
}

// Tx is a transaction or a savepoint in one.
type Tx struct {
	c *txConn
	// failed is the first error of a statement in this scope.
	failed error
	done   bool
}

var errTxDone = errors.New("db: transaction has already ended")

func (t *Tx) run(ctx context.Context, sql string, values [][]byte, oids []uint32) (*pgconn.Result, error) {
	t.c.mu.Lock()
	defer t.c.mu.Unlock()
	if t.done {
		return nil, errTxDone
	}
	res, err := execute(ctx, t.c.conn, sql, values, oids)
	if err != nil && t.failed == nil {
		t.failed = err
	}
	return res, err
}

func (t *Tx) control(ctx context.Context, sql string) error {
	t.c.mu.Lock()
	defer t.c.mu.Unlock()
	_, err := execute(ctx, t.c.conn, sql, nil, nil)
	return err
}

// scope runs fn and ends the transaction or savepoint as postgres.js does: a
// statement that failed rolls it back even when fn ignored the error.
func (t *Tx) scope(ctx context.Context, rollback, commit string, fn func(tx *Tx) error) (err error) {
	finished := false
	defer func() {
		if !finished {
			_ = t.control(context.WithoutCancel(ctx), rollback)
		}
		t.done = true
	}()
	err = fn(t)
	switch {
	case err == nil && t.failed == nil:
		if commit != "" {
			err = t.control(ctx, commit)
		}
		finished = true
		return err
	case err == nil:
		return t.failed
	}
	if e := PgError(err); e != nil && e.Code == "25P02" && t.failed != nil {
		return t.failed
	}
	return err
}

// Tx runs fn in a transaction, committed when fn returns nil.
func (d *DB) Tx(ctx context.Context, fn func(tx *Tx) error) error {
	conn, err := d.pool.Acquire(ctx)
	if err != nil {
		return wrap(err)
	}
	// A connection left inside a transaction is closed by the pool.
	defer conn.Release()
	t := &Tx{c: &txConn{conn: conn.Conn().PgConn()}}
	if err := t.control(ctx, "begin "); err != nil {
		return err
	}
	return t.scope(ctx, "rollback", "commit", fn)
}

// Tx runs fn in a savepoint.
func (t *Tx) Tx(ctx context.Context, fn func(tx *Tx) error) error {
	t.c.mu.Lock()
	name := `"s` + strconv.Itoa(t.c.savepoints) + `"`
	t.c.savepoints++
	t.c.mu.Unlock()
	child := &Tx{c: t.c}
	if err := child.control(ctx, "savepoint "+name); err != nil {
		return err
	}
	return child.scope(ctx, "rollback to "+name, "", fn)
}

func query(ctx context.Context, q Q, f Frag) (*pgconn.Result, error) {
	sql, values, oids, err := f.build()
	if err != nil {
		return nil, err
	}
	statement := sql[:min(len(sql), 2000)]
	defer report.Span(ctx, "db.sql.query", statement)()
	res, err := q.run(ctx, sql, values, oids)
	var failed *Error
	if errors.As(err, &failed) && failed.statement == "" {
		failed.statement = statement
	}
	return res, err
}

// All runs the statement and returns its rows, an empty slice without any. T is
// a struct with `db` tags, a scalar or *js.Object.
func All[T any](ctx context.Context, q Q, f Frag) ([]T, error) {
	res, err := query(ctx, q, f)
	if err != nil {
		return nil, err
	}
	return decodeRows[T](res, 0)
}

// One returns the first row, or nil without one.
func One[T any](ctx context.Context, q Q, f Frag) (*T, error) {
	res, err := query(ctx, q, f)
	if err != nil {
		return nil, err
	}
	rows, err := decodeRows[T](res, 1)
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	return &rows[0], nil
}

// Exec runs the statement and returns the number of rows it affected.
func Exec(ctx context.Context, q Q, f Frag) (int64, error) {
	res, err := query(ctx, q, f)
	if err != nil {
		return 0, err
	}
	return res.CommandTag.RowsAffected(), nil
}
