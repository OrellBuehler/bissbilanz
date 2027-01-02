package cli

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"math/big"

	"github.com/OrellBuehler/bissbilanz/backend/internal/signin"
)

var refusals = map[string]string{
	"username_taken":   "That username is taken",
	"username_invalid": "A username has 3 to 64 letters, digits or . _ - + @ and starts with a letter or digit",
}

func refusal(err error) error {
	if text := refusals[err.Error()]; text != "" {
		return errors.New(text)
	}
	return err
}

const changeIt = "Change it after signing in, under Settings › Security."

// The letters of the recovery codes: none that is easy to misread.
const alphabet = "abcdefghjkmnpqrstvwxyz23456789"

func temporaryPassword() string {
	password := make([]byte, 20)
	for i := range password {
		n, err := rand.Int(rand.Reader, big.NewInt(int64(len(alphabet))))
		if err != nil {
			panic(err)
		}
		password[i] = alphabet[n.Int64()]
	}
	return string(password)
}

func createAccount(ctx context.Context, username string) (string, error) {
	password := temporaryPassword()
	created, err := signin.CreateLocalAccount(ctx, username, password, "en")
	if err != nil {
		return "", refusal(err)
	}
	return fmt.Sprintf("Created %s. Password: %s\n%s", *created.Name, password, changeIt), nil
}

// resetPassword replaces a forgotten password and ends every session of the account.
func resetPassword(ctx context.Context, name string) (string, error) {
	u, err := resolve(ctx, name)
	if err != nil {
		return "", err
	}
	username, err := signin.LocalUsername(ctx, u.ID)
	if err != nil {
		return "", err
	}
	if username == nil {
		return "", fmt.Errorf(`"%s" signs in with a provider and has no password`, name)
	}
	password := temporaryPassword()
	if err := signin.ChangePassword(ctx, u.ID, *username, password, ""); err != nil {
		return "", err
	}
	return fmt.Sprintf("New password for %s: %s\nEvery browser and app of this account is signed out. %s", *username, password, changeIt), nil
}

// removeSecondFactor is for someone who lost both the authenticator app and the recovery codes.
func removeSecondFactor(ctx context.Context, name string) (string, error) {
	u, err := resolve(ctx, name)
	if err != nil {
		return "", err
	}
	removed, err := signin.DisableSecondFactor(ctx, u.ID)
	if err != nil {
		return "", err
	}
	label := u.ID
	if u.Email != nil {
		label = *u.Email
	} else if u.Name != nil {
		label = *u.Name
	}
	if !removed {
		return label + " has no two-factor sign-in", nil
	}
	return "Two-factor sign-in is off for " + label, nil
}
