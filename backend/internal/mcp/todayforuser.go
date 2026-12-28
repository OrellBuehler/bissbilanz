package mcp

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/dates"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
)

// todayForUser is the current day in the user's time zone.
func todayForUser(ctx context.Context, userID string) (string, error) {
	zone, err := preferences.UserTimeZone(ctx, userID)
	if err != nil {
		return "", err
	}
	return dates.Today(zone)
}
