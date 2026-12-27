package push

import (
	"context"
	"errors"
	"log"
	"sync"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

// MaxFailures is how often delivery may fail in a row before a subscription is
// dropped.
const MaxFailures = 5

// Vapid is the server's key pair and the address that stands for its operator.
type Vapid struct{ PublicKey, PrivateKey, Subject string }

// Config is getVapidConfig, false while Web Push is not configured.
func Config() (Vapid, bool) {
	push := app.Config().Push
	v := Vapid{push.PublicKey, push.PrivateKey, push.Subject}
	return v, v.PublicKey != "" && v.PrivateKey != "" && v.Subject != ""
}

func drop(ctx context.Context, id string) error {
	_, err := db.Exec(ctx, app.DB(), db.F("delete from push_subscriptions where id = ?", id))
	return err
}

func recordFailure(ctx context.Context, id string) error {
	failures, err := db.One[int](ctx, app.DB(), db.F(
		"update push_subscriptions set failure_count = push_subscriptions.failure_count + 1 where id = ? returning failure_count", id))
	if err == nil && failures != nil && *failures >= MaxFailures {
		return drop(ctx, id)
	}
	return err
}

// deliver is what happens to one subscription; counted reports that the push
// service took the message.
func deliver(ctx context.Context, vapid Vapid, sub db.PushSubscriptionsRow, body []byte) (counted bool, err error) {
	err = send(ctx, vapid, sub.Endpoint, sub.P256Dh, sub.Auth, body)
	if err == nil {
		counted = true
		_, err = db.Exec(ctx, app.DB(), db.F("update push_subscriptions set ? where id = ?",
			db.UpdateSet(db.PushSubscriptions, js.NewObject("lastUsedAt", clock.Now(), "failureCount", 0.0)), sub.ID))
		if err == nil {
			return counted, nil
		}
	}
	var refused *deliveryError
	if errors.As(err, &refused) && (refused.status == 404 || refused.status == 410) {
		return counted, drop(ctx, sub.ID)
	}
	log.Printf("[push] Delivery failed: %v", err)
	report.Error(ctx, err, report.Warning, report.Job("push-delivery"))
	if recordErr := recordFailure(ctx, sub.ID); recordErr != nil {
		log.Printf("[push] Failed to record failure: %v", recordErr)
		report.Error(ctx, recordErr, report.Job("push-delivery"))
	}
	return counted, nil
}

// sendToSubscriptions sends one payload to every subscription and returns how
// many took it.
func sendToSubscriptions(ctx context.Context, subscriptions []db.PushSubscriptionsRow, payload *js.Object) (int, error) {
	if len(subscriptions) == 0 {
		return 0, nil
	}
	vapid, ok := Config()
	if !ok {
		return 0, nil
	}
	if err := vapid.validate(); err != nil {
		return 0, err
	}
	body := js.Stringify(payload)
	var (
		wait      sync.WaitGroup
		mu        sync.Mutex
		delivered int
		failed    error
	)
	for _, sub := range subscriptions {
		wait.Add(1)
		report.Go("push-delivery", func() {
			defer wait.Done()
			counted, err := deliver(ctx, vapid, sub, body)
			mu.Lock()
			defer mu.Unlock()
			if counted {
				delivered++
			}
			if failed == nil {
				failed = err
			}
		})
	}
	wait.Wait()
	return delivered, failed
}
