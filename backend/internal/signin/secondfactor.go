package signin

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"math/big"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

const (
	recoveryCodeCount  = 10
	recoveryCodeLength = 16
	// No I, L, O, U, 0 or 1: easy to misread on paper.
	recoveryAlphabet = "ABCDEFGHJKMNPQRSTVWXYZ23456789"
)

func plainCode(code string) string {
	return strings.Map(func(r rune) rune {
		if r == '-' || isSpace(r) {
			return -1
		}
		return r
	}, js.ToUpper(code))
}

// The codes are random enough that a plain hash cannot be searched, and unlike
// the authenticator secret they keep working when SESSION_SECRET changes.
func hashRecoveryCode(code string) string {
	sum := sha256.Sum256([]byte(plainCode(code)))
	return hex.EncodeToString(sum[:])
}

func generateRecoveryCode() string {
	var out strings.Builder
	limit := big.NewInt(int64(len(recoveryAlphabet)))
	for i := range recoveryCodeLength {
		if i > 0 && i%4 == 0 {
			out.WriteByte('-')
		}
		n, err := rand.Int(rand.Reader, limit)
		if err != nil {
			panic(err)
		}
		out.WriteByte(recoveryAlphabet[n.Int64()])
	}
	return out.String()
}

func replaceRecoveryCodes(ctx context.Context, q db.Q, userID string) ([]string, error) {
	codes := make([]string, recoveryCodeCount)
	rows := make([]*js.Object, recoveryCodeCount)
	for i := range codes {
		codes[i] = generateRecoveryCode()
		rows[i] = js.NewObject("userId", userID, "codeHash", hashRecoveryCode(codes[i]))
	}
	if _, err := db.Exec(ctx, q, db.F("delete from recovery_codes where user_id = ?", userID)); err != nil {
		return nil, err
	}
	_, err := db.Exec(ctx, q, db.InsertInto(db.RecoveryCodes, rows...))
	return codes, err
}

func totpRow(ctx context.Context, userID string) (*db.TotpCredentialsRow, error) {
	return db.One[db.TotpCredentialsRow](ctx, app.DB(), db.F("select ? from totp_credentials where user_id = ?",
		db.TotpCredentials.Columns(""), userID))
}

func IsSecondFactorEnabled(ctx context.Context, userID string) (bool, error) {
	row, err := totpRow(ctx, userID)
	return row != nil && row.ConfirmedAt != nil, err
}

func RecoveryCodesLeft(ctx context.Context, userID string) (int64, error) {
	n, err := db.One[int64](ctx, app.DB(), db.F(
		"select count(*) from recovery_codes where user_id = ? and used_at is null", userID))
	if err != nil || n == nil {
		return 0, err
	}
	return *n, nil
}

// StartSecondFactor makes a new secret. It asks for nothing at sign-in until
// EnableSecondFactor saw a code.
func StartSecondFactor(ctx context.Context, userID, account string) (*js.Object, error) {
	secret := generateTotpSecret()
	encrypted, err := auth.EncryptToken(secret, app.Config().Session.Secret)
	if err != nil {
		return nil, err
	}
	row, err := db.One[string](ctx, app.DB(), db.InsertInto(db.TotpCredentials, js.NewObject("userId", userID, "secret", encrypted)).
		Append(db.F(" on conflict (user_id) do update set secret = ?, last_used_step = null, created_at = ? where totp_credentials.confirmed_at is null returning user_id",
			encrypted, clock.Now())))
	if err != nil {
		return nil, err
	}
	if row == nil {
		return nil, refuse("already_enabled")
	}
	u, ok := weburl.Parse(app.Config().App.URL)
	if !ok {
		return nil, errInvalidURL
	}
	return js.NewObject("secret", secret, "uri", TotpURI(secret, "Bissbilanz ("+u.Hostname+")", account)), nil
}

// readSecret is "" after SESSION_SECRET changed: only the recovery codes work then.
func readSecret(ctx context.Context, encrypted, userID string) string {
	secret, err := auth.DecryptToken(encrypted, app.Config().Session.Secret)
	if err != nil {
		report.Error(ctx, err, report.Warning, report.Extra("userId", userID))
		return ""
	}
	return secret
}

// spendTotp checks a code from the authenticator app and spends it.
func spendTotp(ctx context.Context, userID, code string, confirmed bool) (bool, error) {
	row, err := totpRow(ctx, userID)
	if err != nil || row == nil || (row.ConfirmedAt != nil) != confirmed {
		return false, err
	}
	secret := readSecret(ctx, row.Secret, userID)
	if secret == "" {
		return false, nil
	}
	step, ok, err := MatchTotp(secret, code, clock.Millis(), row.LastUsedStep)
	if err != nil || !ok {
		return false, err
	}
	n, err := db.Exec(ctx, app.DB(), db.F(
		"update totp_credentials set last_used_step = ? where user_id = ? and secret = ? and (last_used_step is null or last_used_step < ?)",
		step, userID, row.Secret, step))
	return n > 0, err
}

// EnableSecondFactor turns two-factor sign-in on with a first code and returns
// the recovery codes, this once.
func EnableSecondFactor(ctx context.Context, userID, code string) ([]string, error) {
	enabled, err := IsSecondFactorEnabled(ctx, userID)
	if err != nil {
		return nil, err
	}
	if enabled {
		return nil, refuse("already_enabled")
	}
	if ok, err := spendTotp(ctx, userID, plainCode(code), false); err != nil {
		return nil, err
	} else if !ok {
		return nil, refuse("invalid_code")
	}
	var codes []string
	err = app.DB().Tx(ctx, func(tx *db.Tx) error {
		n, err := db.Exec(ctx, tx, db.F(
			"update totp_credentials set confirmed_at = ? where user_id = ? and confirmed_at is null", clock.Now(), userID))
		if err != nil {
			return err
		}
		if n == 0 {
			return refuse("already_enabled")
		}
		codes, err = replaceRecoveryCodes(ctx, tx, userID)
		return err
	})
	return codes, err
}

// DisableSecondFactor says whether there was one.
func DisableSecondFactor(ctx context.Context, userID string) (bool, error) {
	var removed int64
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		var err error
		if removed, err = db.Exec(ctx, tx, db.F("delete from totp_credentials where user_id = ?", userID)); err != nil {
			return err
		}
		_, err = db.Exec(ctx, tx, db.F("delete from recovery_codes where user_id = ?", userID))
		return err
	})
	return removed > 0, err
}

func RenewRecoveryCodes(ctx context.Context, userID string) ([]string, error) {
	enabled, err := IsSecondFactorEnabled(ctx, userID)
	if err != nil {
		return nil, err
	}
	if !enabled {
		return nil, refuse("not_enabled")
	}
	var codes []string
	err = app.DB().Tx(ctx, func(tx *db.Tx) error {
		codes, err = replaceRecoveryCodes(ctx, tx, userID)
		return err
	})
	return codes, err
}

// verifySecondFactor takes a code from the app or an unused recovery code; either works once.
func verifySecondFactor(ctx context.Context, userID, input string) (bool, error) {
	code := plainCode(input)
	if sixDigits.MatchString(code) {
		return spendTotp(ctx, userID, code, true)
	}
	if js.Len(code) != recoveryCodeLength {
		return false, nil
	}
	n, err := db.Exec(ctx, app.DB(), db.F(
		"update recovery_codes set used_at = ? where user_id = ? and code_hash = ? and used_at is null",
		clock.Now(), userID, hashRecoveryCode(code)))
	return n > 0, err
}
