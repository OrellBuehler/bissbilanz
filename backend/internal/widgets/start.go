package widgets

import (
	"log"

	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

// Start says at startup whether pushes are on, and whether the key is usable.
func Start() {
	c := Config()
	if c == nil {
		log.Print("[widget-push] APNS_* not set: widget push updates are off")
		return
	}
	report.Go("widget-push", func() { CheckKey(*c) })
}
