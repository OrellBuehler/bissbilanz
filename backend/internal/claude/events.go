package claude

import (
	"context"
	"fmt"
	"sync"

	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

// AccessChange is ClaudeAccessChange; UserID is "" when every user is affected.
type AccessChange struct{ UserID string }

var listeners struct {
	sync.Mutex
	next  int
	items []listener
}

type listener struct {
	id int
	fn func(AccessChange)
}

// OnAccessChanged is onClaudeAccessChanged; it returns how to stop listening.
// fn runs in the caller's goroutine: start your own for work that waits.
func OnAccessChanged(fn func(AccessChange)) (stop func()) {
	listeners.Lock()
	defer listeners.Unlock()
	listeners.next++
	id := listeners.next
	listeners.items = append(listeners.items, listener{id, fn})
	return func() {
		listeners.Lock()
		defer listeners.Unlock()
		for i, l := range listeners.items {
			if l.id == id {
				listeners.items = append(listeners.items[:i:i], listeners.items[i+1:]...)
				return
			}
		}
	}
}

// EmitAccessChanged is emitClaudeAccessChanged.
func EmitAccessChanged(change AccessChange) {
	listeners.Lock()
	current := listeners.items
	listeners.Unlock()
	for _, l := range current {
		func() {
			defer func() {
				if r := recover(); r != nil {
					report.Error(context.Background(), fmt.Errorf("%v", r), report.Job("claude-access-event"))
				}
			}()
			l.fn(change)
		}()
	}
}
