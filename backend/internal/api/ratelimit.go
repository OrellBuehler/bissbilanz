package api

import (
	"strings"
	"sync"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

type bucket struct {
	count   int
	resetAt int64
}

var limits = struct {
	sync.Mutex
	buckets map[string]*bucket
	calls   int
}{buckets: map[string]*bucket{}}

const Minute = 60_000

// RateLimit is rateLimit(key, max, windowMs): an error once the window is full.
func RateLimit(key string, limit int, windowMs int64) error {
	limits.Lock()
	defer limits.Unlock()
	now := clock.Millis()
	if limits.calls++; limits.calls >= 100 {
		limits.calls = 0
		for k, b := range limits.buckets {
			if b.resetAt < now {
				delete(limits.buckets, k)
			}
		}
	}
	b := limits.buckets[key]
	if b == nil || b.resetAt < now {
		limits.buckets[key] = &bucket{1, now + windowMs}
		return nil
	}
	if b.count >= limit {
		return RateLimited(int(max(1, (b.resetAt-now+999)/1000)), "")
	}
	b.count++
	return nil
}

// RateLimitWrite picks the bucket an authenticated API write counts against.
func RateLimitWrite(userID, path string) error {
	switch {
	case path == "/api/foods/bulk" || path == "/api/foods/bulk/":
		return RateLimit("bulk:"+userID, 30, Minute)
	case strings.HasPrefix(path, "/api/images/upload") || strings.HasPrefix(path, "/api/ai-tasks/photo"):
		return RateLimit("upload:"+userID, 30, Minute)
	}
	return RateLimit("api:"+userID, 120, Minute)
}

// RequestIP is getRequestIp(event): the client as the trusted proxies saw it.
func RequestIP(e *web.Event) (string, error) {
	var addresses []string
	for address := range strings.SplitSeq(e.Header("X-Forwarded-For"), ",") {
		if address = js.Trim(address); address != "" {
			addresses = append(addresses, address)
		}
	}
	if len(addresses) == 0 {
		return e.ClientAddress()
	}
	return addresses[max(0, len(addresses)-app.Config().TrustedProxyCount)], nil
}
