package foods

import (
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
)

// failedQuery is Drizzle's DrizzleQueryError: its text, the statement and the
// parameters, reaches a client in per-item errors and in the duplicate barcode
// check.
type failedQuery struct {
	stmt db.Frag
	err  error
}

func (e *failedQuery) Error() string {
	sql, params, _ := e.stmt.Build()
	texts := make([]string, len(params))
	for i, p := range params {
		if p != nil {
			texts[i] = *p
		}
	}
	return "Failed query: " + sql + "\nparams: " + strings.Join(texts, ",")
}

func (e *failedQuery) Unwrap() error { return e.err }

func queryFailed(stmt db.Frag, err error) error {
	if !db.IsDatabaseError(err) {
		return err
	}
	return &failedQuery{stmt, err}
}
