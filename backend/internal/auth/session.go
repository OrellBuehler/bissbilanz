// Package auth is who a request comes from: sessions, bearer tokens and the
// OAuth server that issues them.
package auth

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"slices"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const sessionDuration = 7 * 24 * time.Hour

// UserByID is getUserById, nil without such a user.
func UserByID(ctx context.Context, id string) (*db.UsersRow, error) {
	return db.One[db.UsersRow](ctx, app.DB(), db.F("select ? from users where id = ?", db.Users.Columns(""), id))
}

func randomToken(size int) string {
	b := make([]byte, size)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

func sha256Hex(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

// NewUUID is crypto.randomUUID().
func NewUUID() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	b[6], b[8] = b[6]&0x0f|0x40, b[8]&0x3f|0x80
	h := hex.EncodeToString(b[:])
	return h[:8] + "-" + h[8:12] + "-" + h[12:16] + "-" + h[16:20] + "-" + h[20:]
}

// AscendingUUIDs is ascendingIds: ids for rows written at once. These share
// their time, so a list goes by the id.
func AscendingUUIDs(count int) []string {
	ids := make([]string, count)
	for i := range ids {
		ids[i] = NewUUID()
	}
	slices.Sort(ids)
	return ids
}

// CreateSession returns the row and the cookie value, which is never stored.
func CreateSession(ctx context.Context, q db.Q, userID, refreshToken string) (*db.SessionsRow, string, error) {
	now := clock.Now()
	var encrypted any
	if refreshToken != "" {
		sealed, err := EncryptToken(refreshToken, app.Config().Session.Secret)
		if err != nil {
			return nil, "", err
		}
		encrypted = sealed
	}
	token := randomToken(32)
	row, err := db.One[db.SessionsRow](ctx, q, db.InsertInto(db.Sessions, js.NewObject(
		"userId", userID, "refreshToken", encrypted, "tokenHash", sha256Hex(token),
		"confirmedAt", now, "expiresAt", now.Add(sessionDuration))).Append(db.Sessions.Returning()))
	return row, token, err
}

type sessionUser struct {
	Session db.SessionsRow `db:"session."`
	User    db.UsersRow    `db:"user."`
}

func sessionByHash(ctx context.Context, hash string) (*sessionUser, error) {
	return db.One[sessionUser](ctx, app.DB(), db.F(
		"select ?, ? from sessions s inner join users u on s.user_id = u.id where s.token_hash = ?",
		db.Sessions.ColumnsAs("s", "session."), db.Users.ColumnsAs("u", "user."), hash))
}

// findSession looks a cookie up by its hash. Sessions from before hashing have
// the cookie value as their id; such a row moves to a new id and a hash.
func findSession(ctx context.Context, token string) (*sessionUser, error) {
	hash := sha256Hex(token)
	found, err := sessionByHash(ctx, hash)
	if err != nil || found != nil || !api.IsUUID(token) {
		return found, err
	}
	upgraded, err := db.One[db.SessionsRow](ctx, app.DB(), db.F(
		"update sessions set id = ?, token_hash = ? where id = ? and token_hash is null ?",
		NewUUID(), hash, token, db.Sessions.Returning()))
	if err != nil {
		return nil, err
	}
	if upgraded == nil {
		return sessionByHash(ctx, hash)
	}
	user, err := UserByID(ctx, upgraded.UserID)
	if err != nil || user == nil {
		return nil, err
	}
	return &sessionUser{*upgraded, *user}, nil
}

// SessionWithUser is getSessionWithUser: nil when unknown or expired.
func SessionWithUser(ctx context.Context, token string) (*db.SessionsRow, *db.UsersRow, error) {
	row, err := findSession(ctx, token)
	if err != nil || row == nil || row.Session.ExpiresAt.Before(clock.Now()) {
		return nil, nil, err
	}
	return &row.Session, &row.User, nil
}

func DeleteSession(ctx context.Context, token string) error {
	cond := db.F("token_hash = ?", sha256Hex(token))
	if api.IsUUID(token) {
		cond = db.Or(cond, db.F("(id = ? and token_hash is null)", token))
	}
	_, err := db.Exec(ctx, app.DB(), db.F("delete from sessions where ?", cond))
	return err
}

func DeleteUserSessions(ctx context.Context, userID string) error {
	_, err := db.Exec(ctx, app.DB(), db.F("delete from sessions where user_id = ?", userID))
	return err
}

func MarkSessionConfirmed(ctx context.Context, sessionID string) error {
	_, err := db.Exec(ctx, app.DB(), db.F("update sessions set confirmed_at = ? where id = ?", clock.Now(), sessionID))
	return err
}

func CleanExpiredSessions(ctx context.Context) error {
	_, err := db.Exec(ctx, app.DB(), db.F("delete from sessions where expires_at < ?", clock.Now()))
	return err
}

func sealer(secret string) (cipher.AEAD, error) {
	key := sha256.Sum256([]byte(secret))
	block, err := aes.NewCipher(key[:])
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

// EncryptToken is AES-256-GCM under the hashed secret: nonce, text and tag in base64url.
func EncryptToken(token, secret string) (string, error) {
	gcm, err := sealer(secret)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(gcm.Seal(nonce, nonce, []byte(token), nil)), nil
}

func DecryptToken(encrypted, secret string) (string, error) {
	gcm, err := sealer(secret)
	if err != nil {
		return "", err
	}
	b, err := base64.RawURLEncoding.DecodeString(encrypted)
	if err != nil {
		return "", err
	}
	if len(b) < gcm.NonceSize() {
		return "", errShortToken
	}
	text, err := gcm.Open(nil, b[:gcm.NonceSize()], b[gcm.NonceSize():], nil)
	if err != nil {
		return "", err
	}
	return js.DecodeText(text), nil
}
