package hooks

import (
	"context"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

const (
	claimStale           = time.Minute
	idempotencyRetention = 7 * 24 * time.Hour
	methodNotAllowed     = 405
)

func dropNotReplayable(r *web.Response) *web.Response {
	r.Header.Del(web.NotReplayable)
	return r
}

// idempotent answers a replayed offline write with what it got the first time.
func idempotent(e *web.Event, resolve web.Resolve) *web.Response {
	user, path := e.Locals.User, e.URL.Pathname
	key := js.Trim(e.Header("Idempotency-Key"))
	if !isWrite(e.Method) || user == nil || !strings.HasPrefix(path, "/api/") || isMCPRoute(path) || key == "" || js.Len(key) > 200 {
		return dropNotReplayable(resolve(e))
	}
	response, err := claimed(e, resolve, user.ID, key)
	if err != nil {
		panic(err)
	}
	return response
}

func ownKey(userID, key string) db.Frag { return db.F("user_id = ? and key = ?", userID, key) }

// claimed runs the request once per key. A failure of the bookkeeping while the
// key is claimed does not take the write down; later ones do, as in the original.
func claimed(e *web.Event, resolve web.Resolve, userID, key string) (*web.Response, error) {
	ctx, path := e.Ctx(), e.URL.Pathname
	won, err := db.All[string](ctx, app.DB(), db.InsertInto(db.IdempotencyKeys, js.NewObject(
		"userId", userID, "key", key, "method", e.Method, "path", path)).
		Append(db.Raw("on conflict (user_id, key) do nothing returning user_id")))
	if err != nil {
		report.Error(ctx, err)
		return dropNotReplayable(resolve(e)), nil
	}
	if len(won) == 0 {
		type record struct {
			StatusCode   *int    `db:"status_code"`
			ResponseBody *string `db:"response_body"`
			Method       string  `db:"method"`
			Path         string  `db:"path"`
		}
		existing, err := db.One[record](ctx, app.DB(), db.F(
			"select status_code, response_body, method, path from idempotency_keys where ? limit 1", ownKey(userID, key)))
		if err != nil {
			return nil, err
		}
		if existing != nil && existing.StatusCode != nil && *existing.StatusCode == methodNotAllowed {
			if _, err := db.Exec(ctx, app.DB(), db.F("delete from idempotency_keys where ? and status_code = ?", ownKey(userID, key), methodNotAllowed)); err != nil {
				return nil, err
			}
			return claimed(e, resolve, userID, key)
		}
		if existing != nil && (existing.Method != e.Method || existing.Path != path) {
			return web.JSONStatus(422, api.ErrorBody("idempotency_key_reused")), nil
		}
		if existing != nil && existing.StatusCode != nil {
			r := web.Empty(*existing.StatusCode)
			if existing.ResponseBody != nil && *existing.ResponseBody != "" {
				r = web.RawJSON(*existing.StatusCode, []byte(*existing.ResponseBody))
			}
			return r.Set("X-Idempotent-Replay", "true"), nil
		}
		now := clock.Now()
		reclaimed, err := db.Exec(ctx, app.DB(), db.F(
			"update idempotency_keys set created_at = ? where ? and status_code is null and created_at < ?",
			now, ownKey(userID, key), now.Add(-claimStale)))
		if err != nil {
			return nil, err
		}
		if reclaimed == 0 {
			return web.JSONStatus(503, api.ErrorBody("request_in_progress")).Set("Retry-After", "2"), nil
		}
	}

	response := resolve(e)
	if e.TooLarge() || response.Header.Get(web.NotReplayable) != "" || response.Status >= 500 || response.Status == methodNotAllowed ||
		response.Header.Get("X-Sync-Conflict") != "" {
		if _, err := db.Exec(ctx, app.DB(), db.F("delete from idempotency_keys where ?", ownKey(userID, key))); err != nil {
			report.Error(ctx, err)
		}
		return dropNotReplayable(response), nil
	}
	if _, err := db.Exec(ctx, app.DB(), db.F("update idempotency_keys set status_code = ?, response_body = ? where ?",
		response.Status, js.DecodeText(response.Body), ownKey(userID, key))); err != nil {
		report.Error(ctx, err)
	}
	return response, nil
}

// CleanupIdempotencyKeys drops the records no client will replay any more.
func CleanupIdempotencyKeys(ctx context.Context) error {
	_, err := db.Exec(ctx, app.DB(), db.F("delete from idempotency_keys where created_at < ?", clock.Now().Add(-idempotencyRetention)))
	return err
}
