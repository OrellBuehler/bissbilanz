package push

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// Subscription is a browser's PushSubscription.
type Subscription struct {
	Endpoint string `json:"endpoint"`
	Keys     struct {
		P256dh string `json:"p256dh"`
		Auth   string `json:"auth"`
	} `json:"keys"`
}

// Save upserts by endpoint: the same browser subscribing again, also for another
// account, takes the row over. A nil userAgent is null.
func Save(ctx context.Context, userID string, input Subscription, userAgent *string) error {
	row := js.NewObject("userId", userID, "endpoint", input.Endpoint, "p256dh", input.Keys.P256dh,
		"auth", input.Keys.Auth, "userAgent", userAgent)
	set := row.Clone()
	set.Delete("endpoint")
	set.Set("failureCount", 0.0).Set("lastUsedAt", db.Raw("now()"))
	_, err := db.Exec(ctx, app.DB(), db.InsertInto(db.PushSubscriptions, row).Append(
		db.F("on conflict (endpoint) do update set ?", db.UpdateSet(db.PushSubscriptions, set)),
		db.Raw(`returning "id"`)))
	return err
}

// Delete removes the user's subscription of an endpoint.
func Delete(ctx context.Context, userID, endpoint string) error {
	_, err := db.Exec(ctx, app.DB(), db.F("delete from push_subscriptions where user_id = ? and endpoint = ?", userID, endpoint))
	return err
}

func list(ctx context.Context, userID string) ([]db.PushSubscriptionsRow, error) {
	return db.All[db.PushSubscriptionsRow](ctx, app.DB(), db.F("select ? from push_subscriptions where user_id = ?",
		db.PushSubscriptions.Columns(""), userID))
}
