// Package signin is how a person becomes a session or a pair of tokens: the
// providers, local accounts, passkeys and the second factor.
package signin

import (
	"sync"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
)

type ttlEntry[T any] struct {
	value     T
	expiresAt time.Time
}

// ttlStore is short-lived state of a sign-in, held in memory: a restart ends
// every pending one.
type ttlStore[T any] struct {
	ttl     time.Duration
	mu      sync.Mutex
	entries map[string]ttlEntry[T]
}

func newTTLStore[T any](ttl time.Duration) *ttlStore[T] {
	return &ttlStore[T]{ttl: ttl, entries: map[string]ttlEntry[T]{}}
}

func (s *ttlStore[T]) set(key string, value T) { s.setFor(key, value, s.ttl) }

func (s *ttlStore[T]) setFor(key string, value T, ttl time.Duration) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := clock.Now()
	for k, e := range s.entries {
		if e.expiresAt.Before(now) {
			delete(s.entries, k)
		}
	}
	s.entries[key] = ttlEntry[T]{value, now.Add(ttl)}
}

// peek leaves the entry in place, for flows that allow more than one attempt.
func (s *ttlStore[T]) peek(key string) (T, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.live(s.entries[key], key)
}

func (s *ttlStore[T]) consume(key string) (T, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	value, ok := s.live(s.entries[key], key)
	delete(s.entries, key)
	return value, ok
}

func (s *ttlStore[T]) live(e ttlEntry[T], key string) (T, bool) {
	if _, ok := s.entries[key]; !ok || e.expiresAt.Before(clock.Now()) {
		var none T
		return none, false
	}
	return e.value, true
}

// WebTransaction is what the server remembers of a provider sign-in whose answer
// comes back without our cookies, or links an identity.
type WebTransaction struct {
	Nonce, Provider string
	// Link connects the identity to the signed-in UserID instead of signing in.
	Link   bool
	UserID string
	// ReturnTo is where a sign-in leads other than Today.
	ReturnTo string
}

var webTransactions = newTTLStore[WebTransaction](10 * time.Minute)

func StoreWebTransaction(state string, transaction WebTransaction) {
	webTransactions.set(state, transaction)
}

func ConsumeWebTransaction(state string) (WebTransaction, bool) {
	return webTransactions.consume(state)
}
