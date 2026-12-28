package tasks

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/enrichment"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

type createdFood struct {
	id      string
	barcode *string
}

// addOpenFoodFactsDetail adds what Open Food Facts knows beyond the label to
// barcode foods the processor just created. Best effort: the food is already
// saved and logged, so a lookup that fails is reported and the task carries on.
func addOpenFoodFactsDetail(ctx context.Context, userID string, created []createdFood) {
	for _, food := range created {
		if food.barcode == nil || js.Trim(*food.barcode) == "" {
			continue
		}
		result, err := enrichment.EnrichFood(ctx, userID, food.id, *food.barcode)
		if err != nil {
			report.Error(ctx, err, report.Job("claude-off-detail"), report.Extra("foodId", food.id))
			continue
		}
		if result.Status == "unavailable" || result.Status == "invalid" {
			report.Breadcrumb(ctx, "claude-task", "Open Food Facts detail skipped", true,
				map[string]any{"status": result.Status, "foodId": food.id})
		}
	}
}
