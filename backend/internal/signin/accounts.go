package signin

import (
	"context"
	"errors"
	"slices"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// LocalProvider is the identities.provider of a username and password.
const LocalProvider = "local"

var (
	ErrIdentityConflict = errors.New("This account is already connected to another user")
	ErrSignupClosed     = errors.New("This server does not accept new accounts for this email")
	ErrLastIdentity     = errors.New("Cannot disconnect the last sign-in method")
)

// IsSignupAllowed is the SIGNUP_ALLOWED_EMAILS gate: with a list, the provider
// must vouch for an address that is listed itself or by its @domain.
func IsSignupAllowed(email *string, confirmed *bool, allowlist []string) bool {
	if allowlist == nil {
		return true
	}
	if email == nil || confirmed == nil || !*confirmed {
		return false
	}
	address := js.ToLower(js.Trim(*email))
	at := strings.LastIndexByte(address, '@')
	if at <= 0 {
		return false
	}
	return slices.Contains(allowlist, address) || slices.Contains(allowlist, address[at:])
}

func userByIdentity(ctx context.Context, q db.Q, provider, subject string) (*db.UsersRow, error) {
	return db.One[db.UsersRow](ctx, q, db.F(
		"select ? from identities i inner join users u on u.id = i.user_id where i.provider = ? and i.subject = ?",
		db.Users.Columns("u"), provider, subject))
}

// Only claims the provider returned are written back, so that one provider does
// not wipe what another supplied.
func updateProfile(ctx context.Context, q db.Q, userID string, p Profile) (*db.UsersRow, error) {
	values := js.NewObject()
	for _, field := range []struct {
		key   string
		value *string
	}{{"email", p.Email}, {"name", p.Name}, {"avatarUrl", p.AvatarURL}} {
		if field.value != nil {
			values.Set(field.key, *field.value)
		}
	}
	values.Set("updatedAt", clock.Now())
	return db.One[db.UsersRow](ctx, q, db.F("update users set ? where id = ? ?", db.UpdateSet(db.Users, values), userID, db.Users.Returning()))
}

// FindOrCreateUser is findOrCreateUserByIdentity.
func FindOrCreateUser(ctx context.Context, provider string, p Profile, locale string) (*db.UsersRow, error) {
	existing, err := userByIdentity(ctx, app.DB(), provider, p.Sub)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		updated, err := updateProfile(ctx, app.DB(), existing.ID, p)
		if err != nil || p.Email == nil {
			return updated, err
		}
		_, err = db.Exec(ctx, app.DB(), db.F("update identities set email = ? where provider = ? and subject = ?",
			*p.Email, provider, p.Sub))
		return updated, err
	}

	var user *db.UsersRow
	err = app.DB().Tx(ctx, func(tx *db.Tx) error {
		user = nil
		// Accounts from before identities whose backfill did not reach them.
		if provider == "infomaniak" {
			found, err := db.One[db.UsersRow](ctx, tx, db.F("select ? from users where infomaniak_sub = ?",
				db.Users.Columns(""), p.Sub))
			if err != nil {
				return err
			}
			user = found
		}
		var err error
		if user != nil {
			if user, err = updateProfile(ctx, tx, user.ID, p); err != nil {
				return err
			}
		} else {
			if !IsSignupAllowed(p.Email, p.EmailVerified, app.Config().SignupAllowedEmails) {
				return ErrSignupClosed
			}
			var infomaniak any
			if provider == "infomaniak" {
				infomaniak = p.Sub
			}
			user, err = db.One[db.UsersRow](ctx, tx, db.InsertInto(db.Users, js.NewObject(
				"infomaniakSub", infomaniak, "email", p.Email, "name", p.Name, "avatarUrl", p.AvatarURL,
				"locale", locale)).Append(db.Users.Returning()))
			if err != nil {
				return err
			}
		}
		_, err = db.Exec(ctx, tx, db.InsertInto(db.Identities, js.NewObject(
			"userId", user.ID, "provider", provider, "subject", p.Sub, "email", p.Email)))
		return err
	})
	if err != nil {
		return nil, err
	}
	return user, nil
}

// ListIdentities is every way the account signs in with a name.
func ListIdentities(ctx context.Context, userID string) ([]db.IdentitiesRow, error) {
	return db.All[db.IdentitiesRow](ctx, app.DB(), db.F("select ? from identities where user_id = ?",
		db.Identities.Columns(""), userID))
}

// LinkIdentity connects a provider's account to a signed-in user.
func LinkIdentity(ctx context.Context, userID, provider string, p Profile) error {
	owner, err := userByIdentity(ctx, app.DB(), provider, p.Sub)
	if err != nil {
		return err
	}
	if owner != nil {
		if owner.ID == userID {
			return nil
		}
		return ErrIdentityConflict
	}
	_, err = db.Exec(ctx, app.DB(), db.InsertInto(db.Identities, js.NewObject(
		"userId", userID, "provider", provider, "subject", p.Sub, "email", p.Email)))
	return err
}

// UnlinkIdentity ignores an id that is not the user's.
func UnlinkIdentity(ctx context.Context, userID, identityID string) error {
	return app.DB().Tx(ctx, func(tx *db.Tx) error {
		owned, err := db.All[db.IdentitiesRow](ctx, tx, db.F("select ? from identities where user_id = ?",
			db.Identities.Columns(""), userID))
		if err != nil {
			return err
		}
		at := slices.IndexFunc(owned, func(i db.IdentitiesRow) bool { return i.ID == identityID })
		if at < 0 {
			return nil
		}
		target := owned[at]
		remaining := 0
		for i, identity := range owned {
			// A username is no way in while local accounts are off.
			if i != at && (identity.Provider != LocalProvider || app.Config().LocalAccounts.Enabled) {
				remaining++
			}
		}
		if remaining == 0 {
			return ErrLastIdentity
		}
		if _, err := db.Exec(ctx, tx, db.F("delete from identities where id = ?", identityID)); err != nil {
			return err
		}
		if target.Provider == LocalProvider {
			if _, err := db.Exec(ctx, tx, db.F("delete from local_credentials where user_id = ?", userID)); err != nil {
				return err
			}
		}
		// The legacy column must not bring a removed link back.
		if target.Provider == "infomaniak" {
			_, err = db.Exec(ctx, tx, db.F("update users set infomaniak_sub = ? where id = ?", nil, userID))
		}
		return err
	})
}

func requireUsername(username string) (string, error) {
	key, ok := auth.UsernameKey(username)
	if !ok {
		return "", refuse("username_invalid")
	}
	return key, nil
}

func requirePassword(password, username string) error {
	if problem := PasswordProblem(password, username); problem != "" {
		return refuse(problem)
	}
	return nil
}

func insertCredentials(ctx context.Context, q db.Q, userID, subject, hash string) error {
	if _, err := db.Exec(ctx, q, db.InsertInto(db.Identities, js.NewObject(
		"userId", userID, "provider", LocalProvider, "subject", subject))); err != nil {
		return err
	}
	_, err := db.Exec(ctx, q, db.InsertInto(db.LocalCredentials, js.NewObject("userId", userID, "passwordHash", hash)))
	return err
}

func uniqueUsername(err error) error {
	if db.ConstraintName(err) == "uq_identities_provider_subject" {
		return refuse("username_taken")
	}
	return err
}

func RegisterLocalAccount(ctx context.Context, username, password, locale string) (*db.UsersRow, error) {
	if !app.Config().LocalAccounts.Signup {
		return nil, refuse("signup_closed")
	}
	return CreateLocalAccount(ctx, username, password, locale)
}

// CreateLocalAccount makes an account whatever the sign-up switch says.
func CreateLocalAccount(ctx context.Context, username, password, locale string) (*db.UsersRow, error) {
	subject, err := requireUsername(username)
	if err != nil {
		return nil, err
	}
	if err := requirePassword(password, subject); err != nil {
		return nil, err
	}
	hash := HashPassword(password)
	var user *db.UsersRow
	err = app.DB().Tx(ctx, func(tx *db.Tx) error {
		var err error
		user, err = db.One[db.UsersRow](ctx, tx, db.InsertInto(db.Users, js.NewObject(
			"name", js.Trim(username), "locale", locale)).Append(db.Users.Returning()))
		if err != nil {
			return err
		}
		return insertCredentials(ctx, tx, user.ID, subject, hash)
	})
	if err != nil {
		return nil, uniqueUsername(err)
	}
	return user, nil
}

func VerifyLocalSignIn(ctx context.Context, username, password string) (*db.UsersRow, error) {
	type account struct {
		User db.UsersRow `db:"user."`
		Hash string      `db:"password_hash"`
	}
	var row *account
	if subject, ok := auth.UsernameKey(username); ok {
		var err error
		row, err = db.One[account](ctx, app.DB(), db.F(
			"select ?, c.password_hash from identities i inner join users u on u.id = i.user_id inner join local_credentials c on c.user_id = u.id where i.provider = ? and i.subject = ?",
			db.Users.ColumnsAs("u", "user."), LocalProvider, subject))
		if err != nil {
			return nil, err
		}
	}
	if row == nil {
		if err := verifyAgainstNothing(password); err != nil {
			return nil, err
		}
		return nil, refuse("invalid_credentials")
	}
	valid, err := VerifyPassword(password, row.Hash)
	if err != nil {
		return nil, err
	}
	if !valid {
		return nil, refuse("invalid_credentials")
	}
	return &row.User, nil
}

// LocalUsername is nil for an account without one.
func LocalUsername(ctx context.Context, userID string) (*string, error) {
	return db.One[string](ctx, app.DB(), db.F("select subject from identities where user_id = ? and provider = ?",
		userID, LocalProvider))
}

func isUsersPassword(ctx context.Context, userID, password string) (bool, error) {
	hash, err := db.One[string](ctx, app.DB(), db.F("select password_hash from local_credentials where user_id = ?", userID))
	if err != nil || hash == nil {
		return false, err
	}
	return VerifyPassword(password, *hash)
}

// AddPassword gives an account that signs in with a provider a username and password too.
func AddPassword(ctx context.Context, userID, username, password string) error {
	if !app.Config().LocalAccounts.Enabled {
		return refuse("not_available")
	}
	subject, err := requireUsername(username)
	if err != nil {
		return err
	}
	if err := requirePassword(password, subject); err != nil {
		return err
	}
	hash := HashPassword(password)
	return uniqueUsername(app.DB().Tx(ctx, func(tx *db.Tx) error {
		return insertCredentials(ctx, tx, userID, subject, hash)
	}))
}

// ChangePassword also ends every other way in that the old password may have
// opened: web sessions but the one given, if any, and the apps' tokens.
func ChangePassword(ctx context.Context, userID, username, password, keepSessionID string) error {
	if err := requirePassword(password, username); err != nil {
		return err
	}
	hash := HashPassword(password)
	sessions := db.F("delete from sessions where user_id = ?", userID)
	if keepSessionID != "" {
		sessions = db.F("delete from sessions where user_id = ? and id <> ?", userID, keepSessionID)
	}
	return app.DB().Tx(ctx, func(tx *db.Tx) error {
		for _, stmt := range []db.Frag{
			db.F("update local_credentials set password_hash = ?, password_changed_at = ? where user_id = ?", hash, clock.Now(), userID),
			sessions,
			db.F("delete from oauth_tokens where user_id = ? and client_id = ?", userID, auth.MobileClientID),
		} {
			if _, err := db.Exec(ctx, tx, stmt); err != nil {
				return err
			}
		}
		return nil
	})
}
