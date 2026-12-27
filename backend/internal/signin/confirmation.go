package signin

import (
	"context"
	"slices"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

const confirmationLifetime = 15 * time.Minute

// ConfirmationMethods is how this account can prove its owner asks. With two
// factors on, the password alone does not count; an account that only uses a
// provider has nothing to ask for.
func ConfirmationMethods(ctx context.Context, userID string) ([]string, error) {
	username, err := LocalUsername(ctx, userID)
	if err != nil {
		return nil, err
	}
	secondFactor, err := IsSecondFactorEnabled(ctx, userID)
	if err != nil {
		return nil, err
	}
	passkeys, err := ListPasskeys(ctx, userID)
	if err != nil {
		return nil, err
	}
	methods := []string{}
	if secondFactor {
		methods = append(methods, "code")
	} else if username != nil && *username != "" {
		methods = append(methods, "password")
	}
	if len(passkeys) > 0 {
		methods = append(methods, "passkey")
	}
	return methods, nil
}

func IsFresh(session *db.SessionsRow) bool {
	return session.ConfirmedAt != nil && clock.Now().Sub(*session.ConfirmedAt) < confirmationLifetime
}

// RequireConfirmation refuses unless the session proved itself lately, or the
// account has nothing to ask for.
func RequireConfirmation(ctx context.Context, session *db.SessionsRow) error {
	if IsFresh(session) {
		return nil
	}
	methods, err := ConfirmationMethods(ctx, session.UserID)
	if err != nil {
		return err
	}
	if len(methods) > 0 {
		return refuse("confirmation_required")
	}
	return nil
}

// Proof is what confirmationSchema accepts: exactly one of them is set.
type Proof struct {
	Password, Code *string
	Passkey        *js.Object
}

func ConfirmSession(e *web.Event, session *db.SessionsRow, given Proof) error {
	ctx := e.Ctx()
	methods, err := ConfirmationMethods(ctx, session.UserID)
	if err != nil {
		return err
	}
	switch {
	case given.Passkey != nil:
		if err := verifyPasskeyConfirmation(ctx, session.UserID, given.Passkey); err != nil {
			return err
		}
	case given.Code != nil:
		ok := false
		if slices.Contains(methods, "code") {
			if ok, err = verifySecondFactor(ctx, session.UserID, *given.Code); err != nil {
				return err
			}
		}
		if !ok {
			return refuse("invalid_code")
		}
	default:
		ok := false
		if slices.Contains(methods, "password") {
			if ok, err = isUsersPassword(ctx, session.UserID, *given.Password); err != nil {
				return err
			}
		}
		if !ok {
			return refuse("invalid_credentials")
		}
	}
	return auth.MarkSessionConfirmed(ctx, session.ID)
}
