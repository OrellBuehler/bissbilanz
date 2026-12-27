package ownership

import (
	"sync"
	"testing"
	"time"
)

func TestRunExclusiveRunsOneAtATime(t *testing.T) {
	var running, most int
	var seen sync.Mutex
	var wg sync.WaitGroup
	for range 5 {
		wg.Go(func() {
			_, _ = RunExclusive(func() (int, error) {
				seen.Lock()
				running++
				most = max(most, running)
				seen.Unlock()
				time.Sleep(time.Millisecond)
				seen.Lock()
				running--
				seen.Unlock()
				return 0, nil
			})
		})
	}
	wg.Wait()
	if most != 1 {
		t.Errorf("%d jobs ran at once", most)
	}
	func() {
		defer func() { _ = recover() }()
		_, _ = RunExclusive(func() (int, error) { panic("job") })
	}()
	if v, err := RunExclusive(func() (int, error) { return 1, nil }); v != 1 || err != nil {
		t.Errorf("after a panic: %d, %v", v, err)
	}
}
