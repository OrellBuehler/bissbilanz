package widgets

import (
	"context"
	"fmt"
	"log"
	"slices"
	"sync"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

const (
	// Writes within this window after the first one go out as one push.
	pushBurst = 15 * time.Second
	// At most one push per installation in this interval. WidgetKit grants a
	// widget 40 to 70 reloads a day and Apple asks providers to throttle; a change
	// inside the interval is still delivered, as one push at its end.
	pushInterval = 15 * time.Minute
	// After a refusal that every push would get (wrong key, team, topic or App
	// ID) nothing is sent for this long; the pushes owed meanwhile go out after it.
	configPause = time.Hour
	// A push APNs asked to retry is owed again after the interval, doubling per
	// attempt up to this; the device gets nothing sooner, however many writes come
	// in between.
	retryMax = 4 * time.Hour
	// Retries of one push before it is given up until the next write.
	maxRetries = 5
)

var background = context.Background()

type store interface {
	targets(ctx context.Context, userID, bundleID string) ([]pushTarget, error)
	markPushed(ctx context.Context, id string, at time.Time) error
	dropToken(ctx context.Context, id, pushToken string) error
}

type tokenSource interface {
	Get() (string, error)
	Invalidate()
}

type userState struct {
	// Token families that made the pending changes; "" for an unknown origin.
	origins []string
	// Installations whose push was held back by the interval.
	owed     map[string]bool
	timer    *pushTimer
	flushing bool
}

type pushTimer struct {
	at   time.Time
	stop func()
}

// What a delivery attempt leaves for the installation.
const (
	done = iota
	retry
	paused
)

type retryState struct {
	attempts  int
	notBefore time.Time
}

type notifier struct {
	config  func() *APNsConfig
	send    func(Request) (Response, error)
	store   store
	tokens  func(APNsConfig) tokenSource
	now     func() time.Time
	after   func(time.Duration, func()) (stop func())
	message func(string)
	capture func(error)

	mu          sync.Mutex
	users       map[string]*userState
	reported    map[string]bool
	retries     map[string]retryState
	pausedUntil time.Time
}

func newNotifier(n *notifier) *notifier {
	n.users, n.reported, n.retries = map[string]*userState{}, map[string]bool{}, map[string]retryState{}
	return n
}

// Notify records that a user's widget data changed. It never fails and never
// waits: the push goes out from a timer, after the request that caused it.
// originFamilyID is the token family of the device that made the change, "" if
// unknown; that device's own widgets are already current and are skipped.
func (n *notifier) Notify(userID, originFamilyID string) {
	if n.config() == nil {
		return
	}
	n.mu.Lock()
	defer n.mu.Unlock()
	state := n.users[userID]
	if state == nil {
		state = &userState{owed: map[string]bool{}}
		n.users[userID] = state
	}
	if !slices.Contains(state.origins, originFamilyID) {
		state.origins = append(state.origins, originFamilyID)
	}
	n.schedule(userID, state, pushBurst)
}

// schedule keeps the earlier of the pending timer and this one. n.mu is held.
func (n *notifier) schedule(userID string, state *userState, delay time.Duration) {
	at := n.now().Add(delay)
	if state.timer != nil && !state.timer.at.After(at) {
		return
	}
	if state.timer != nil {
		state.timer.stop()
	}
	timer := &pushTimer{at: at}
	state.timer = timer
	timer.stop = n.after(delay, func() {
		n.mu.Lock()
		// A timer stopped too late has been replaced.
		current := state.timer == timer
		if current {
			state.timer = nil
		}
		n.mu.Unlock()
		if current {
			n.run(userID, state)
		}
	})
}

func (n *notifier) run(userID string, state *userState) {
	n.mu.Lock()
	if state.flushing {
		n.schedule(userID, state, pushBurst)
		n.mu.Unlock()
		return
	}
	state.flushing = true
	n.mu.Unlock()
	defer func() {
		n.mu.Lock()
		defer n.mu.Unlock()
		state.flushing = false
		if state.timer == nil && len(state.origins) == 0 && len(state.owed) == 0 {
			delete(n.users, userID)
		}
	}()
	if err := n.flush(userID, state); err != nil {
		log.Printf("[widget-push] Flush failed: %v", err)
		n.capture(err)
	}
}

// reportOnce reports one problem per process, keyed by error code or APNs reason
// (a bounded set): a misconfigured key would otherwise raise an event per push.
func (n *notifier) reportOnce(key string, report func()) {
	n.mu.Lock()
	seen := n.reported[key]
	n.reported[key] = true
	n.mu.Unlock()
	if !seen {
		report()
	}
}

func (n *notifier) warnOnce(key, message string) {
	n.reportOnce(key, func() { n.message(message) })
}

// pause stops all sending for a while: the configuration, not the device, is wrong.
func (n *notifier) pause() int {
	n.mu.Lock()
	defer n.mu.Unlock()
	n.pausedUntil = n.now().Add(configPause)
	return paused
}

func breadcrumb(message string, data map[string]any) {
	report.Breadcrumb(background, "widget-push", message, false, data)
}

func (n *notifier) deliver(c APNsConfig, target pushTarget) (int, error) {
	source := n.tokens(c)
	providerToken, err := source.Get()
	if err != nil {
		log.Printf("[widget-push] Signing the provider token failed: %v", err)
		n.reportOnce("sign:"+errorCode(err), func() { n.capture(err) })
		return n.pause(), nil
	}
	at := n.now()
	response, err := n.send(buildPush(c, target.environment, target.PushToken, providerToken, at))
	if err != nil {
		log.Printf("[widget-push] Delivery failed: %v", err)
		n.reportOnce("transport:"+errorCode(err), func() { n.capture(err) })
		return retry, nil
	}
	reason := response.Reason
	details := map[string]any{"status": response.Status, "reason": reason}
	switch classify(response) {
	case delivered:
		return done, n.store.markPushed(background, target.ID, at)
	case unregistered:
		return done, n.store.dropToken(background, target.ID, target.PushToken)
	case badDeviceToken:
		// The token is not one of this environment's: a Release build run from
		// Xcode registers a sandbox token as production. The app registers it again
		// daily.
		n.warnOnce("apns:BadDeviceToken", "APNs refused a widget push token as BadDeviceToken (wrong environment?)")
		return done, n.store.dropToken(background, target.ID, target.PushToken)
	case expiredProviderToken:
		source.Invalidate()
		breadcrumb("APNs called the provider token expired", details)
		return retry, nil
	case misconfigured:
		n.warnOnce(fmt.Sprintf("apns:%d:%s", response.Status, reason), fmt.Sprintf(
			"APNs refuses every widget push: %d %s. Check APNS_KEY_ID, APNS_TEAM_ID, APNS_BUNDLE_ID and Push Notifications on the App IDs.",
			response.Status, reason))
		return n.pause(), nil
	case later:
		breadcrumb("APNs deferred a widget push", details)
		return retry, nil
	}
	n.warnOnce(fmt.Sprintf("apns:%d:%s", response.Status, reason),
		js.Trim(fmt.Sprintf("APNs refused a widget push: %d %s", response.Status, reason)))
	return done, nil
}

// backOff says when the installation may be tried again, false once its retries
// are spent. n.mu is held.
func (n *notifier) backOff(id string) (time.Time, bool) {
	attempts := n.retries[id].attempts + 1
	wait := pushInterval
	for i := 1; i < attempts && wait < retryMax; i++ {
		wait *= 2
	}
	notBefore := n.now().Add(min(wait, retryMax))
	n.retries[id] = retryState{attempts, notBefore}
	if attempts <= maxRetries {
		return notBefore, true
	}
	breadcrumb("Gave up a widget push until the next change", map[string]any{"attempts": attempts})
	return time.Time{}, false
}

func (n *notifier) flush(userID string, state *userState) error {
	n.mu.Lock()
	origins, owed := state.origins, state.owed
	state.origins, state.owed = nil, map[string]bool{}
	n.mu.Unlock()
	config := n.config()
	if config == nil {
		return nil
	}
	n.mu.Lock()
	for id, r := range n.retries {
		if r.notBefore.Add(retryMax).Before(n.now()) {
			delete(n.retries, id)
		}
	}
	n.mu.Unlock()

	targets, err := n.store.targets(background, userID, config.BundleID)
	if err != nil {
		return err
	}
	var nextDue time.Time
	// owe is called with n.mu held.
	owe := func(id string, at time.Time) {
		state.owed[id] = true
		if nextDue.IsZero() || at.Before(nextDue) {
			nextDue = at
		}
	}
	for _, target := range targets {
		wanted := owed[target.ID] || slices.ContainsFunc(origins, func(origin string) bool {
			return origin == "" || target.OriginFamilyID == nil || origin != *target.OriginFamilyID
		})
		if !wanted {
			continue
		}

		n.mu.Lock()
		due := n.pausedUntil
		if target.LastPushedAt != nil {
			due = latest(due, target.LastPushedAt.Add(pushInterval))
		}
		due = latest(due, n.retries[target.ID].notBefore)
		if due.After(n.now()) {
			owe(target.ID, due)
			n.mu.Unlock()
			continue
		}
		n.mu.Unlock()

		delivery, err := n.deliver(*config, target)
		if err != nil {
			// Recording the outcome failed; the push itself was sent or refused.
			log.Printf("[widget-push] Recording a push failed: %v", err)
			n.reportOnce("store:"+errorCode(err), func() { n.capture(err) })
			delivery = done
		}
		n.mu.Lock()
		switch delivery {
		case done:
			delete(n.retries, target.ID)
		case paused:
			owe(target.ID, n.pausedUntil)
		default:
			if at, again := n.backOff(target.ID); again {
				owe(target.ID, at)
			}
		}
		n.mu.Unlock()
	}
	if !nextDue.IsZero() {
		n.mu.Lock()
		defer n.mu.Unlock()
		n.schedule(userID, state, nextDue.Sub(n.now()))
	}
	return nil
}

func latest(a, b time.Time) time.Time {
	if b.After(a) {
		return b
	}
	return a
}

// now is Date.now(), which counts whole milliseconds.
func now() time.Time { return js.Trunc(clock.Now()) }

var pushes = newNotifier(&notifier{
	config: Config,
	send:   send,
	store:  database{},
	tokens: func() func(APNsConfig) tokenSource {
		var mu sync.Mutex
		var key APNsConfig
		var source *providerTokens
		// Apple refuses a provider token refreshed more often than every 20 minutes,
		// so the signer lives as long as the key material does.
		return func(c APNsConfig) tokenSource {
			mu.Lock()
			defer mu.Unlock()
			c.BundleID = ""
			if source == nil || key != c {
				key, source = c, newProviderTokens(c, now)
			}
			return source
		}
	}(),
	now: now,
	after: func(delay time.Duration, f func()) func() {
		timer := time.AfterFunc(delay, func() { report.Go("widget-push", f) })
		return func() { timer.Stop() }
	},
	message: func(message string) {
		report.Message(background, message, report.Warning, report.Job("widget-push"))
	},
	capture: func(err error) {
		report.Error(background, err, report.Warning, report.Job("widget-push"))
	},
})

// Notify is notifyWidgetChange.
func Notify(userID, originFamilyID string) { pushes.Notify(userID, originFamilyID) }
