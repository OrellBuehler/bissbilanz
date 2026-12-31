package mcp

import "context"

const gapWindowDays = 30

// resolveWindow is the analysis window of the nutrient tools: the days given,
// else the span that ends today.
func resolveWindow(ctx context.Context, userID string, start, end any, span int) (startDate, endDate string, err error) {
	endDate, given := end.(string)
	if !given {
		if endDate, err = todayForUser(ctx, userID); err != nil {
			return "", "", err
		}
	}
	startDate, given = start.(string)
	if !given {
		if startDate, err = shiftDate(endDate, -(span - 1)); err != nil {
			return "", "", err
		}
	}
	return startDate, endDate, nil
}
