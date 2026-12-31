package db

import (
	"context"
	"errors"
	"net"
	"strings"

	"github.com/jackc/pgx/v5/pgconn"

	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

// Error is a failed statement. Its text can hold values, so it must never reach
// an API or MCP caller. Code is empty unless the server reported the error.
type Error struct {
	Code       string
	Constraint string
	Detail     string
	Message    string
	err        error
	stack      report.Stack
	statement  string
}

func (e *Error) Error() string { return "db: " + e.Message }

func (e *Error) Unwrap() error { return e.err }

// StackTrace is where the statement ran, for an error report.
func (e *Error) StackTrace() report.Stack { return e.stack }

// ReportContext is what an error report says besides the text: never a value.
func (e *Error) ReportContext() (string, map[string]any) {
	return "database", map[string]any{"code": e.Code, "constraint": e.Constraint, "statement": e.statement}
}

func wrap(err error) error {
	if err == nil {
		return nil
	}
	var done *Error
	if errors.As(err, &done) {
		return err
	}
	var pg *pgconn.PgError
	if errors.As(err, &pg) {
		return &Error{Code: pg.Code, Constraint: pg.ConstraintName, Detail: pg.Detail, Message: pg.Message, err: err, stack: report.Callers()}
	}
	return &Error{Message: err.Error(), err: err, stack: report.Callers()}
}

// ClientText is the text of an error for a caller. A failed statement says only that: a lost
// connection's own text names the database's host and user.
func ClientText(err error) string {
	var e *Error
	if errors.As(err, &e) && strings.Contains(err.Error(), e.Error()) {
		return "Failed query"
	}
	return err.Error()
}

// PgError returns the error the server reported, or nil.
func PgError(err error) *Error {
	var e *Error
	if errors.As(err, &e) && e.Code != "" {
		return e
	}
	return nil
}

// IsDatabaseError reports whether err came from running a statement.
func IsDatabaseError(err error) bool {
	var e *Error
	return errors.As(err, &e)
}

// ConstraintName is the violated constraint, or "".
func ConstraintName(err error) string {
	if e := PgError(err); e != nil {
		return e.Constraint
	}
	return ""
}

// IsUnique reports a unique violation of a constraint whose name contains the
// argument.
func IsUnique(err error, constraint string) bool {
	e := PgError(err)
	return e != nil && e.Code == "23505" && strings.Contains(e.Constraint, constraint)
}

var transientPatterns = []string{
	"idle timeout",
	"connection closed",
	"connection terminated",
	"connection refused",
	"connection reset",
	"broken pipe",
	"unexpected eof",
	"getaddrinfo",
	"conn closed",
}

// IsTransient reports errors caused by stale, dropped or unopened connections.
func IsTransient(err error) bool {
	if err == nil || errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
		return false
	}
	var dns *net.DNSError
	if errors.As(err, &dns) {
		return true
	}
	msg := strings.ToLower(err.Error())
	for _, p := range transientPatterns {
		if strings.Contains(msg, p) {
			return true
		}
	}
	return false
}

// Retry runs fn a second time after a transient connection error.
func Retry(ctx context.Context, fn func() error) error {
	err := fn()
	if IsTransient(err) && ctx.Err() == nil {
		return fn()
	}
	return err
}
