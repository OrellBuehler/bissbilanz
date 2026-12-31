package signin

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

func TestKeySetIsFetchedOnceForEveryoneWaiting(t *testing.T) {
	var requests atomic.Int32
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		requests.Add(1)
		<-release
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer server.Close()
	header := js.NewObject()
	header.Set("kid", "a")
	set := &jwksSet{}
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			if _, err := set.find(context.Background(), server.URL, header, "RS256"); err == nil {
				t.Error("a key was found in a set that never arrived")
			}
		})
	}
	time.Sleep(300 * time.Millisecond)
	close(release)
	wg.Wait()
	if n := requests.Load(); n != 1 {
		t.Errorf("%d requests, want 1", n)
	}
}

func TestKnownKeyDoesNotWaitForAFetch(t *testing.T) {
	release := make(chan struct{})
	asked := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		close(asked)
		<-release
		_, _ = w.Write([]byte(`{"keys":[]}`))
	}))
	defer server.Close()
	known, unknown, key := js.NewObject(), js.NewObject(), js.NewObject()
	known.Set("kid", "a")
	unknown.Set("kid", "b")
	key.Set("kid", "a")
	key.Set("kty", "RSA")
	set := &jwksSet{keys: []*js.Object{key}, at: clock.Now().Add(-time.Minute)}
	done := make(chan struct{})
	go func() {
		defer close(done)
		_, _ = set.find(context.Background(), server.URL, unknown, "RS256")
	}()
	<-asked
	found := make(chan error, 1)
	go func() {
		_, err := set.find(context.Background(), server.URL, known, "RS256")
		found <- err
	}()
	select {
	case err := <-found:
		if err != nil {
			t.Error(err)
		}
	case <-time.After(2 * time.Second):
		t.Error("the known key waited for the fetch")
	}
	close(release)
	<-done
}
