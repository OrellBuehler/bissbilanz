package ownership

import "sync"

var exclusive sync.Mutex

// RunExclusive runs memory-hungry jobs one after the other, whoever asked, so
// that several at once cannot get the process killed.
func RunExclusive[T any](job func() (T, error)) (T, error) {
	exclusive.Lock()
	defer exclusive.Unlock()
	return job()
}
