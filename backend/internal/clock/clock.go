// Package clock is Date.now(): milliseconds, movable by the comparison harness.
package clock

import (
	"time"
)

var offset time.Duration

// Shift makes Now return now plus the given duration. Only for test servers.
func Shift(d time.Duration) { offset = d }

func Now() time.Time { return time.Now().Add(offset).UTC().Truncate(time.Millisecond) }

func Millis() int64 { return Now().UnixMilli() }
