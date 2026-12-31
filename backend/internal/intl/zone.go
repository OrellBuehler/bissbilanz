// Package intl does what the server needs of JavaScript's Intl: time zones by
// Bun's rules and the order of names.
package intl

import (
	"fmt"
	"regexp"
	"strings"
	"sync"
	"time"
	_ "time/tzdata"
)

var (
	offsetZone = regexp.MustCompile(`^([+-])([01][0-9]|2[0-3])(?::?([0-5][0-9]))?$`)
	byLower    = sync.OnceValue(func() map[string]string {
		out := make(map[string]string, len(zoneNames))
		for _, name := range zoneNames {
			out[lower(name)] = name
		}
		out["us/pacific-new"] = "America/Los_Angeles"
		return out
	})
	loaded sync.Map
)

func lower(name string) string {
	return strings.Map(func(r rune) rune {
		if r >= 'A' && r <= 'Z' {
			return r + 'a' - 'A'
		}
		return r
	}, name)
}

// IsTimeZone reports whether Bun's Intl.DateTimeFormat accepts the zone name.
func IsTimeZone(name string) bool {
	return offsetZone.MatchString(name) || byLower()[lower(name)] != ""
}

// Zone is the zone of a name; an error is Intl's RangeError.
func Zone(name string) (*time.Location, error) {
	if at, ok := loaded.Load(name); ok {
		return at.(*time.Location), nil
	}
	var at *time.Location
	if m := offsetZone.FindStringSubmatch(name); m != nil {
		var hours, minutes int
		if _, err := fmt.Sscanf(m[2]+" "+m[3]+"0", "%d %d", &hours, &minutes); err != nil {
			return nil, err
		}
		seconds := hours*3600 + minutes/10*60
		if m[1] == "-" {
			seconds = -seconds
		}
		at = time.FixedZone(name, seconds)
	} else {
		known := byLower()[lower(name)]
		if known == "" {
			return nil, fmt.Errorf("invalid time zone: %s", name)
		}
		var err error
		if at, err = time.LoadLocation(known); err != nil {
			return nil, err
		}
	}
	loaded.Store(name, at)
	return at, nil
}
