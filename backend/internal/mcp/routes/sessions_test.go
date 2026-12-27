package routes

import (
	"testing"
	"time"
)

func open(userID string, idle time.Duration) *session {
	s := newSession(userID)
	sessions.add(s)
	s.lastActivity -= idle.Milliseconds()
	return s
}

func TestSweep(t *testing.T) {
	old, young := open("a", 2*time.Hour), open("a", time.Minute)
	stream := newStream()
	old.standalone = stream
	sessions.sweep(sessionTTL)
	if sessions.use(old.id, "a") != nil || sessions.use(young.id, "a") != young {
		t.Fatal("expected only the idle session to be gone")
	}
	if _, closed := stream.take(); !closed || !old.isClosed() {
		t.Fatal("the idle session was not closed")
	}
	young.close()
}

func TestUserCap(t *testing.T) {
	var own []*session
	for i := range maxSessionsPerUser {
		own = append(own, open("b", time.Duration(i)*time.Minute))
	}
	other := open("c", time.Hour)
	sessions.enforceUserCap("b")
	if !own[maxSessionsPerUser-1].isClosed() || own[0].isClosed() || other.isClosed() {
		t.Fatal("expected only the longest unused session of the user to be closed")
	}
	if sessions.size() != maxSessionsPerUser {
		t.Fatalf("%d sessions", sessions.size())
	}
}
