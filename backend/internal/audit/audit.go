// Package audit writes the log of what admins changed.
package audit

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// Actor is who did something: a user, or a command line tool without one.
type Actor struct {
	UserID *string
	Label  string
}

// CLI is CLI_ACTOR.
var CLI = Actor{Label: "cli"}

type Entry struct {
	Actor        Actor
	Action       string
	TargetUserID *string
	// Before and After are stored as JSON; nil is SQL null.
	Before, After any
}

// Write is writeAudit; give it the transaction of the change.
func Write(ctx context.Context, q db.Q, e Entry) error {
	_, err := db.Exec(ctx, q, db.InsertInto(db.AdminAuditLog, js.NewObject(
		"actorUserId", e.Actor.UserID,
		"actorLabel", e.Actor.Label,
		"action", e.Action,
		"targetUserId", e.TargetUserID,
		"before", e.Before,
		"after", e.After)))
	return err
}
