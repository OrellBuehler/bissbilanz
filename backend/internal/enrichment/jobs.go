package enrichment

import (
	"context"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

const resumeLimit = 50

// now is new Date().
func now() time.Time { return clock.Now() }

var active = []string{"queued", "running"}

func claimable() db.Frag {
	return db.Raw(`(food_enrichment_jobs.state = 'queued' or (food_enrichment_jobs.state = 'running' and (food_enrichment_jobs.lease_expires_at is null or food_enrichment_jobs.lease_expires_at < now())))`)
}

var leaseUntil = db.Raw("now() + interval '3 minutes'")

var sqlNow = db.Raw("now()")

// JobView is a job as the clients see it.
type JobView struct {
	State      string  `json:"state"`
	Total      int     `json:"total"`
	Processed  int     `json:"processed"`
	Updated    int     `json:"updated"`
	NotFound   int     `json:"notFound"`
	Failed     int     `json:"failed"`
	StartedAt  *string `json:"startedAt"`
	FinishedAt *string `json:"finishedAt"`
}

// Status is the answer of /api/foods/enrichment.
type Status struct {
	Counts
	Job *JobView `json:"job"`
}

func iso(t *time.Time) *string {
	if t == nil {
		return nil
	}
	s := js.ISOString(*t)
	return &s
}

func view(job *db.FoodEnrichmentJobsRow) *JobView {
	if job == nil {
		return nil
	}
	return &JobView{job.State, job.Total, job.Processed, job.Updated, job.NotFound, job.Failed,
		iso(job.StartedAt), iso(job.FinishedAt)}
}

func jobColumns() db.Frag { return db.FoodEnrichmentJobs.Columns("food_enrichment_jobs") }

func loadJob(ctx context.Context, userID string) (*db.FoodEnrichmentJobsRow, error) {
	return db.One[db.FoodEnrichmentJobsRow](ctx, app.DB(),
		db.F("select ? from food_enrichment_jobs where food_enrichment_jobs.user_id = ?", jobColumns(), userID))
}

// GetStatus is getEnrichmentStatus.
func GetStatus(ctx context.Context, userID string) (Status, error) {
	counts, err := countCandidates(ctx, userID)
	if err != nil {
		return Status{}, err
	}
	job, err := loadJob(ctx, userID)
	return Status{counts, view(job)}, err
}

// startJob queues a run unless one is on its way; queued says which.
func startJob(ctx context.Context, userID string) (Status, bool, error) {
	counts, err := countCandidates(ctx, userID)
	if err != nil {
		return Status{}, false, err
	}
	fresh := js.NewObject(
		"state", "queued", "total", counts.Candidates, "processed", 0, "updated", 0, "notFound", 0, "failed", 0,
		"cursor", nil, "leaseOwner", nil, "leaseExpiresAt", nil, "startedAt", nil, "finishedAt", nil, "updatedAt", sqlNow,
	)
	row := fresh.Clone().Set("userId", userID)
	started, err := db.One[db.FoodEnrichmentJobsRow](ctx, app.DB(), db.InsertInto(db.FoodEnrichmentJobs, row).Append(
		db.F(`on conflict ("user_id") do update set ? where ? returning ?`,
			db.UpdateSet(db.FoodEnrichmentJobs, fresh),
			db.NotIn(db.Raw("food_enrichment_jobs.state"), active),
			db.FoodEnrichmentJobs.Returning())))
	if err != nil {
		return Status{}, false, err
	}
	job := started
	if job == nil {
		if job, err = loadJob(ctx, userID); err != nil {
			return Status{}, false, err
		}
	}
	return Status{counts, view(job)}, started != nil, nil
}

func updateJob(set *js.Object, where ...db.Frag) db.Frag {
	return db.F("update food_enrichment_jobs set ? where ?", db.UpdateSet(db.FoodEnrichmentJobs, set), db.And(where...))
}

func ofUser(userID string) db.Frag { return db.F("food_enrichment_jobs.user_id = ?", userID) }

func heldBy(userID, instance string) db.Frag {
	return db.F("food_enrichment_jobs.user_id = ? and food_enrichment_jobs.lease_owner = ?", userID, instance)
}

var running = db.Raw("food_enrichment_jobs.state = 'running'")

func cancelJob(ctx context.Context, userID string) (Status, error) {
	_, err := db.Exec(ctx, app.DB(), updateJob(js.NewObject("state", "cancelled", "finishedAt", sqlNow, "updatedAt", sqlNow),
		ofUser(userID), db.In(db.Raw("food_enrichment_jobs.state"), active)))
	if err != nil {
		return Status{}, err
	}
	return GetStatus(ctx, userID)
}

func claimJob(ctx context.Context, userID, instance string) (*db.FoodEnrichmentJobsRow, error) {
	set := js.NewObject("state", "running", "leaseOwner", instance, "leaseExpiresAt", leaseUntil,
		"startedAt", db.Raw("COALESCE(food_enrichment_jobs.started_at, now())"), "updatedAt", sqlNow)
	return db.One[db.FoodEnrichmentJobsRow](ctx, app.DB(),
		updateJob(set, ofUser(userID), claimable()).Append(db.F("returning ?", db.FoodEnrichmentJobs.Returning())))
}

func renewLease(ctx context.Context, userID, instance string) (bool, error) {
	n, err := db.Exec(ctx, app.DB(), updateJob(js.NewObject("leaseExpiresAt", leaseUntil, "updatedAt", sqlNow),
		heldBy(userID, instance), running))
	return n > 0, err
}

// recordProgress counts a food done and gives the job's state, "" when the job
// is no longer this instance's.
func recordProgress(ctx context.Context, userID, instance, foodID, outcome string) (string, error) {
	set := js.NewObject(
		"processed", db.Raw("food_enrichment_jobs.processed + 1"),
		"total", db.Raw("GREATEST(food_enrichment_jobs.total, food_enrichment_jobs.processed + 1)"),
		"cursor", foodID, "leaseExpiresAt", leaseUntil, "updatedAt", sqlNow)
	switch outcome {
	case "updated":
		set.Set("updated", db.Raw("food_enrichment_jobs.updated + 1"))
	case "not_found":
		set.Set("notFound", db.Raw("food_enrichment_jobs.not_found + 1"))
	case "failed":
		set.Set("failed", db.Raw("food_enrichment_jobs.failed + 1"))
	}
	state, err := db.One[string](ctx, app.DB(),
		updateJob(set, heldBy(userID, instance)).Append(db.Raw("returning state")))
	if err != nil || state == nil {
		return "", err
	}
	return *state, nil
}

func finishJob(ctx context.Context, userID, instance, state string) error {
	var total any = db.Raw("food_enrichment_jobs.total")
	if state == "completed" {
		total = db.Raw("food_enrichment_jobs.processed")
	}
	_, err := db.Exec(ctx, app.DB(), updateJob(js.NewObject("state", state, "total", total, "finishedAt", sqlNow,
		"leaseOwner", nil, "leaseExpiresAt", nil, "updatedAt", sqlNow), heldBy(userID, instance), running))
	return err
}

func releaseLease(ctx context.Context, userID, instance string) error {
	_, err := db.Exec(ctx, app.DB(), updateJob(js.NewObject("leaseOwner", nil, "leaseExpiresAt", nil, "updatedAt", sqlNow),
		heldBy(userID, instance)))
	return err
}

func resumableJobs(ctx context.Context) ([]string, error) {
	return db.All[string](ctx, app.DB(), db.F(
		"select user_id from food_enrichment_jobs where ? order by food_enrichment_jobs.updated_at asc limit ?",
		claimable(), resumeLimit))
}
