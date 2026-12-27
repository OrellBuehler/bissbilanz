// Package lww decides between an offline edit and a newer one on the server:
// the last edit wins, by the time it was made.
package lww

import (
	"context"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

// Clamp keeps a device whose clock runs ahead from winning every conflict.
func Clamp(editedAt *time.Time) *time.Time {
	if editedAt == nil {
		return nil
	}
	if now := clock.Now(); editedAt.After(now) {
		return &now
	}
	return editedAt
}

// Stamp is the time to store with the edit: the client's, or now without one.
func Stamp(editedAt *time.Time) time.Time {
	if at := Clamp(editedAt); at != nil {
		return *at
	}
	return clock.Now()
}

// Guard is the condition an update needs; it is empty without an edit time, so
// writes of older clients stay unconditional.
func Guard(updatedAt string, editedAt *time.Time) db.Frag {
	if at := Clamp(editedAt); at != nil {
		return db.F("? <= ?", db.Raw(updatedAt), *at)
	}
	return db.Frag{}
}

// Conflict tells the client that its edit lost.
func Conflict() *web.Response {
	return web.JSONStatus(409, api.ErrorBody("conflict_server_newer")).Set("X-Sync-Conflict", "server-newer")
}

// Respond answers a guarded update: the row under its key, a conflict when no
// row matched an edit with a time, or a 404 naming the resource.
func Respond[T any](key string, updated *T, editedAt *time.Time, resource string) *web.Response {
	switch {
	case updated != nil:
		return web.JSON(js.NewObject(key, updated))
	case editedAt != nil:
		return Conflict()
	}
	return api.NotFound(resource)
}

// IsStaleDelete reports a delete older than the stored row. A row that is gone
// is not a conflict.
func IsStaleDelete(ctx context.Context, table *db.Table, id, userID string, editedAt *time.Time) (bool, error) {
	at := Clamp(editedAt)
	if at == nil {
		return false, nil
	}
	stored, err := db.One[*time.Time](ctx, app.DB(), db.F(
		"select updated_at from ? where id = ? and user_id = ? limit 1", db.Raw(table.Name), id, userID))
	if err != nil || stored == nil || *stored == nil {
		return false, err
	}
	return (*stored).After(*at), nil
}
