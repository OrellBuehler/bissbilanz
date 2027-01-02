package cli

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/audit"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/signin"
)

var uuid = regexp.MustCompile(`^(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

type user struct {
	ID    string  `db:"id"`
	Email *string `db:"email"`
	Name  *string `db:"name"`
}

func (u user) label() string {
	name := "(no email)"
	if u.Email != nil {
		name = *u.Email
	} else if u.Name != nil {
		name = *u.Name
	}
	return fmt.Sprintf("%s (%s)", name, u.ID)
}

// resolve finds a user by email address, by the username of a local account, or by id.
func resolve(ctx context.Context, name string) (user, error) {
	needle := js.Trim(name)
	if needle == "" {
		return user{}, errors.New("A username, email or id is required")
	}
	condition := db.F(`lower(email) = lower(?) or exists (
		select 1 from identities where user_id = users.id and provider = ? and subject = ?)`,
		needle, signin.LocalProvider, js.ToLower(needle))
	if uuid.MatchString(needle) {
		condition = db.F("id = ?", needle)
	}
	matches, err := db.All[user](ctx, app.DB(), db.F("select id, email, name from users where ? limit 10", condition))
	if err != nil {
		return user{}, err
	}
	switch len(matches) {
	case 0:
		return user{}, fmt.Errorf(`No user matching "%s"`, needle)
	case 1:
		return matches[0], nil
	}
	listing := make([]string, len(matches))
	for i, u := range matches {
		email := "no email"
		if u.Email != nil {
			email = *u.Email
		}
		listing[i] = fmt.Sprintf("%s (%s)", u.ID, email)
	}
	return user{}, fmt.Errorf(`"%s" matches %d users, use the id instead: %s`, needle, len(matches), strings.Join(listing, ", "))
}

func setAdmin(ctx context.Context, name string, isAdmin bool) (user, bool, error) {
	u, err := resolve(ctx, name)
	if err != nil {
		return u, false, err
	}
	changed := false
	err = app.DB().Tx(ctx, func(tx *db.Tx) error {
		current, err := db.One[bool](ctx, tx, db.F("select is_admin from users where id = ? for update", u.ID))
		if err != nil {
			return err
		}
		if current == nil {
			return fmt.Errorf("User %s no longer exists", u.ID)
		}
		if *current == isAdmin {
			return nil
		}
		changed = true
		if _, err := db.Exec(ctx, tx, db.F("update users set is_admin = ?, updated_at = ? where id = ?", isAdmin, clock.Now(), u.ID)); err != nil {
			return err
		}
		action := "admin.revoke"
		if isAdmin {
			action = "admin.grant"
		}
		return audit.Write(ctx, tx, audit.Entry{
			Actor:        audit.CLI,
			Action:       action,
			TargetUserID: &u.ID,
			Before:       js.NewObject("isAdmin", *current),
			After:        js.NewObject("isAdmin", isAdmin),
		})
	})
	return u, changed, err
}

func grantAdmin(ctx context.Context, name string) (string, error) {
	u, changed, err := setAdmin(ctx, name, true)
	if err != nil {
		return "", err
	}
	if !changed {
		return u.label() + " is already an admin", nil
	}
	return "Granted admin to " + u.label(), nil
}

func revokeAdmin(ctx context.Context, name string) (string, error) {
	u, changed, err := setAdmin(ctx, name, false)
	if err != nil {
		return "", err
	}
	if !changed {
		return u.label() + " is not an admin", nil
	}
	return "Revoked admin from " + u.label(), nil
}

func listAdmins(ctx context.Context, _ string) (string, error) {
	admins, err := db.All[user](ctx, app.DB(), db.F("select id, email, name from users where is_admin order by created_at, id"))
	if err != nil || len(admins) == 0 {
		return "(no admins)", err
	}
	labels := make([]string, len(admins))
	for i, u := range admins {
		labels[i] = u.label()
	}
	return strings.Join(labels, "\n"), nil
}
