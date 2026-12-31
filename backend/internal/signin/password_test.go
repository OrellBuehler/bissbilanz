package signin

import (
	"testing"
	"time"
)

func TestHashingWaitsForASlot(t *testing.T) {
	hash := HashPassword("correct horse battery")
	for range cap(argonSlots) {
		argonSlots <- struct{}{}
	}
	done := make(chan bool, 1)
	go func() {
		ok, _ := VerifyPassword("correct horse battery", hash)
		done <- ok
	}()
	select {
	case <-done:
		t.Error("a hash ran although every slot was taken")
	case <-time.After(500 * time.Millisecond):
	}
	for range cap(argonSlots) {
		<-argonSlots
	}
	if !<-done {
		t.Error("the password did not verify")
	}
}
