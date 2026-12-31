package widgets

import (
	"context"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

type pushTarget struct {
	ID             string     `db:"id"`
	PushToken      string     `db:"push_token"`
	Environment    *string    `db:"environment"`
	OriginFamilyID *string    `db:"origin_family_id"`
	LastPushedAt   *time.Time `db:"last_pushed_at"`
	environment    string
}

// An installation the app has not refreshed for this long is gone (deleted app,
// lost phone).
const installationRetention = 60 * 24 * time.Hour

// Installations one account keeps; registering another drops the one the app
// refreshed longest ago. Every write burst costs one APNs request per
// installation, so an account cannot register them without bound.
const maxInstallations = 10

type removed struct {
	AccessFamilyID *string `db:"access_family_id"`
}

func revoke(ctx context.Context, tx *db.Tx, rows []removed) error {
	for _, row := range rows {
		if row.AccessFamilyID != nil {
			if err := auth.RevokeTokenFamilyByID(ctx, tx, *row.AccessFamilyID); err != nil {
				return err
			}
		}
	}
	return nil
}

func remove(ctx context.Context, tx *db.Tx, where db.Frag) (int, error) {
	rows, err := db.All[removed](ctx, tx, db.F("delete from widget_installations where ? returning access_family_id", where))
	if err != nil {
		return 0, err
	}
	return len(rows), revoke(ctx, tx, rows)
}

func keepNewest(ctx context.Context, tx *db.Tx, userID string) error {
	extra, err := db.All[string](ctx, tx, db.F(
		"select id from widget_installations where user_id = ? order by updated_at desc, id desc offset ?",
		userID, maxInstallations))
	if err != nil || len(extra) == 0 {
		return err
	}
	_, err = remove(ctx, tx, db.In(db.Raw("id"), extra))
	return err
}

func byInstallation(userID, installationID string) db.Frag {
	return db.F("(user_id = ? and installation_id = ?)", userID, installationID)
}

// Save registers or refreshes an installation. A device token names one app on
// one device, so any other row holding it (an earlier sign-in, a reinstall) is
// removed together with the widget access it was given.
func Save(ctx context.Context, userID, installationID string, input *js.Object, originFamilyID string) (*db.WidgetInstallationsRow, error) {
	var pushToken any
	token, ok := input.Get("pushToken").(string)
	if ok {
		token = js.ToLower(token)
		pushToken = token
	}
	bundleID := input.Get("bundleId")
	if js.IsUndefined(bundleID) {
		bundleID = nil
	}
	values := js.NewObject("pushToken", pushToken, "environment", input.Get("environment"), "bundleId", bundleID,
		"originFamilyId", nullable(originFamilyID), "updatedAt", now())
	insert := js.NewObject("userId", userID, "installationId", installationID).Assign(values)
	var row *db.WidgetInstallationsRow
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		if token != "" {
			if _, err := remove(ctx, tx, db.F("(push_token = ? and (user_id <> ? or installation_id <> ?))",
				token, userID, installationID)); err != nil {
				return err
			}
		}
		var err error
		row, err = db.One[db.WidgetInstallationsRow](ctx, tx, db.InsertInto(db.WidgetInstallations, insert).Append(
			db.F("on conflict (user_id, installation_id) do update set ?", db.UpdateSet(db.WidgetInstallations, values)),
			db.WidgetInstallations.Returning()))
		if err != nil {
			return err
		}
		return keepNewest(ctx, tx, userID)
	})
	return row, err
}

func nullable(s string) any {
	if s == "" {
		return nil
	}
	return s
}

// Delete removes an installation and revokes the widget extension's
// tokens. With accessFamilyID (a widget token deleting its own installation)
// only the installation minted that family matches.
func Delete(ctx context.Context, userID, installationID, accessFamilyID string) error {
	var family db.Frag
	if accessFamilyID != "" {
		family = db.F("access_family_id = ?", accessFamilyID)
	}
	return app.DB().Tx(ctx, func(tx *db.Tx) error {
		_, err := remove(ctx, tx, db.And(byInstallation(userID, installationID), family))
		return err
	})
}

// MintAccess issues the widget extension's own token pair: scope widgets:read
// only, in a family of its own so its refreshes never touch the app's tokens.
// The installation's previous widget family is revoked.
func MintAccess(ctx context.Context, userID, installationID, originFamilyID string) (auth.Tokens, error) {
	var tokens auth.Tokens
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		if _, err := db.Exec(ctx, tx, db.InsertInto(db.WidgetInstallations, js.NewObject(
			"userId", userID, "installationId", installationID, "originFamilyId", nullable(originFamilyID),
		)).Append(db.Raw("on conflict do nothing"))); err != nil {
			return err
		}
		row, err := db.One[struct {
			ID string `db:"id"`
			removed
		}](ctx, tx, db.F("select id, access_family_id from widget_installations where ? for update",
			byInstallation(userID, installationID)))
		if err != nil {
			return err
		}
		if err := revoke(ctx, tx, []removed{row.removed}); err != nil {
			return err
		}
		familyID := auth.NewUUID()
		tokens, err = auth.CreateAccessToken(ctx, tx, userID, auth.MobileClientID, []string{auth.ScopeWidgets},
			&auth.TokenFamily{ID: familyID, ExpiresAt: now().Add(auth.RefreshFamilyLifetime)})
		if err != nil {
			return err
		}
		if _, err := db.Exec(ctx, tx, db.F("update widget_installations set ? where id = ?", db.UpdateSet(db.WidgetInstallations,
			js.NewObject("accessFamilyId", familyID, "updatedAt", now())), row.ID)); err != nil {
			return err
		}
		return keepNewest(ctx, tx, userID)
	})
	return tokens, err
}

type database struct{}

func (database) targets(ctx context.Context, userID, bundleID string) ([]pushTarget, error) {
	rows, err := db.All[pushTarget](ctx, app.DB(), db.F(`
		select id, push_token, environment, origin_family_id, last_pushed_at from widget_installations
		where (user_id = ? and push_token is not null and (bundle_id is null or bundle_id = ?))`, userID, bundleID))
	if err != nil {
		return nil, err
	}
	out := rows[:0]
	for _, row := range rows {
		if row.Environment != nil {
			row.environment = *row.Environment
		}
		if row.PushToken != "" && origins[row.environment] != "" {
			out = append(out, row)
		}
	}
	return out, nil
}

func (database) markPushed(ctx context.Context, id string, at time.Time) error {
	_, err := db.Exec(ctx, app.DB(), db.F("update widget_installations set ? where id = ?",
		db.UpdateSet(db.WidgetInstallations, js.NewObject("lastPushedAt", at)), id))
	return err
}

// dropToken forgets a device token APNs no longer accepts; the app registers a
// new one.
func (database) dropToken(ctx context.Context, id, pushToken string) error {
	_, err := db.Exec(ctx, app.DB(), db.F("update widget_installations set push_token = ? where (id = ? and push_token = ?)",
		nil, id, pushToken))
	return err
}

// CleanupStaleInstallations is cleanupStaleWidgetInstallations.
func CleanupStaleInstallations(ctx context.Context) error {
	return app.DB().Tx(ctx, func(tx *db.Tx) error {
		_, err := remove(ctx, tx, db.F("updated_at < ?", now().Add(-installationRetention)))
		return err
	})
}
