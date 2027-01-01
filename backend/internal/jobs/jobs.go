// Package jobs runs the hourly clean-up.
package jobs

import (
	"context"
	"log"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

type Job struct {
	Name string
	Run  func(ctx context.Context) error
}

// Hourly runs the jobs now and then every hour until ctx ends.
func Hourly(ctx context.Context, jobs []Job) {
	run := func() {
		for _, job := range jobs {
			report.Go(job.Name, func() {
				started := time.Now()
				err := job.Run(ctx)
				report.Ran(ctx, job.Name, time.Since(started), err)
				if err != nil {
					log.Printf("[%s] Error: %v", job.Name, err)
					report.Error(ctx, err, report.Job(job.Name))
				}
			})
		}
	}
	run()
	report.Go("cleanup-timer", func() {
		ticker := time.NewTicker(time.Hour)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				run()
			}
		}
	})
}
