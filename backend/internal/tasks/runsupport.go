package tasks

import (
	"context"
	"strconv"
	"sync/atomic"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

const heartbeatInterval = time.Minute

func loadLocale(ctx context.Context, userID string) (*string, error) {
	locale, err := db.One[*string](ctx, app.DB(), db.F("select locale from users where id = ?", userID))
	if err != nil || locale == nil {
		return nil, err
	}
	return *locale, nil
}

// startHeartbeat renews the fence's lease and cancels the run once it is lost.
func startHeartbeat(ctx context.Context, fence Fence, cancel context.CancelFunc) (stop func(), lost func() bool) {
	var gone atomic.Bool
	done := make(chan struct{})
	ticker := time.NewTicker(heartbeatInterval)
	report.Go("claude-heartbeat", func() {
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				alive, err := heartbeat(ctx, fence)
				if err != nil {
					report.Error(ctx, err, report.Job("claude-heartbeat"))
				} else if !alive {
					gone.Store(true)
					cancel()
				}
			}
		}
	})
	return func() { ticker.Stop(); close(done) }, gone.Load
}

func failureDetail(err error) string {
	api := apiError(err)
	if api == nil {
		return "unexpected"
	}
	if api.Status == 0 {
		return api.Kind
	}
	return api.Kind + " " + strconv.Itoa(api.Status)
}
