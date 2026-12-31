package js

import (
	"strings"
	"testing"
)

func TestReserve(t *testing.T) {
	long, short := make([]any, 20000), make([]any, 20000)
	for i := range long {
		long[i], short[i] = strings.Repeat("x", 100), "x"
	}
	if b := Stringify(long); len(b) != 1+20000*103 || cap(b) > len(b)*5/4 {
		t.Errorf("%d bytes in a buffer of %d", len(b), cap(b))
	}
	// The first items say nothing about the others.
	short[3] = strings.Repeat("x", 1<<20)
	if b := Stringify(short); cap(b) > 20*len(b) {
		t.Errorf("%d bytes in a buffer of %d", len(b), cap(b))
	}
	if b := Stringify(long[:31]); len(b) != 1+31*103 {
		t.Errorf("%d bytes", len(b))
	}
}
