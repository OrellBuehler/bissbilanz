package routes

import (
	"slices"
	"sync"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
)

const (
	sessionTTL         = time.Hour
	maxSessions        = 1000
	maxSessionsPerUser = 5
)

// store is sessionTransports, a Map: it keeps the order sessions were opened in.
type store struct {
	sync.Mutex
	byID  map[string]*session
	order []*session
}

var sessions = &store{byID: map[string]*session{}}

func (st *store) add(s *session) {
	st.Lock()
	defer st.Unlock()
	s.lastActivity = clock.Millis()
	st.byID[s.id] = s
	st.order = append(st.order, s)
}

func (st *store) remove(id string) {
	st.Lock()
	defer st.Unlock()
	if s := st.byID[id]; s != nil {
		delete(st.byID, id)
		st.order = slices.DeleteFunc(st.order, func(x *session) bool { return x == s })
	}
}

func (st *store) size() int {
	st.Lock()
	defer st.Unlock()
	return len(st.order)
}

// use is getSessionTransport: the user's own session, which it marks as used.
func (st *store) use(id, userID string) *session {
	st.Lock()
	defer st.Unlock()
	s := st.byID[id]
	if s == nil || s.userID != userID {
		return nil
	}
	s.lastActivity = clock.Millis()
	return s
}

// sweep is sweepExpiredSessions.
func (st *store) sweep(ttl time.Duration) {
	st.Lock()
	now := clock.Millis()
	var expired []*session
	for _, s := range st.order {
		if now-s.lastActivity > ttl.Milliseconds() {
			expired = append(expired, s)
		}
	}
	st.Unlock()
	for _, s := range expired {
		s.close()
	}
}

// enforceUserCap is enforceUserSessionCap: it closes the user's longest unused
// sessions to make room for one more.
func (st *store) enforceUserCap(userID string) {
	st.Lock()
	var own []*session
	for _, s := range st.order {
		if s.userID == userID {
			own = append(own, s)
		}
	}
	slices.SortStableFunc(own, func(a, b *session) int { return int(a.lastActivity - b.lastActivity) })
	st.Unlock()
	if len(own) < maxSessionsPerUser {
		return
	}
	for _, s := range own[:len(own)-maxSessionsPerUser+1] {
		s.close()
	}
}
