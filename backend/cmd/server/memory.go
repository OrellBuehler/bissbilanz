package main

import (
	"log"
	"math"
	"os"
	"runtime/debug"
	"strconv"
	"strings"
)

// limitMemory tells Go how much memory the container has, which it does not look
// up itself: it would let the heap grow to twice what is in use and be killed for
// it. The limit is soft. The page server needs the rest. GOMEMLIMIT sets another.
func limitMemory() {
	if os.Getenv("GOMEMLIMIT") != "" {
		return
	}
	container := containerMemory("/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory/memory.limit_in_bytes")
	if container == 0 {
		return
	}
	limit := container / 10 * 9
	if os.Getenv("PAGES_COMMAND") != "" {
		limit = container / 5 * 2
	}
	debug.SetMemoryLimit(limit)
	log.Printf("Memory: aiming at %d of the container's %d MB", limit>>20, container>>20)
}

// containerMemory reads the limit of the control group, 0 without one.
func containerMemory(files ...string) int64 {
	for _, file := range files {
		raw, err := os.ReadFile(file)
		if err != nil {
			continue
		}
		// Version 2 writes "max" without a limit, version 1 a number near the largest one.
		if n, err := strconv.ParseInt(strings.TrimSpace(string(raw)), 10, 64); err == nil && n > 0 && n < math.MaxInt64/2 {
			return n
		}
	}
	return 0
}
