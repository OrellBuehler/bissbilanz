package images

import (
	"context"
	"errors"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

// orphanGrace is how long an unreferenced upload is kept: an upload's URL is
// attached to a food or meal only once the user has filled in its form.
const orphanGrace = 24 * time.Hour

const pageSize = 5000

type referenceRow struct {
	ID   string   `db:"id"`
	URLs []string `db:"urls"`
}

// references are the columns that name uploads. The queue comes before the
// messages: a queued message can become a chat message between the two reads.
var references = []struct{ table, column, urls string }{
	{"chat_queued_messages", "image_urls", "image_urls"},
	{"foods", "image_url", "array[image_url]"},
	{"recipes", "image_url", "array[image_url]"},
	{"recipe_steps", "image_url", "array[image_url]"},
	{"ai_tasks", "photo_urls", "photo_urls"},
	{"chat_messages", "image_urls", "image_urls"},
}

// CleanupOrphanedImages is the hourly job cleanupOrphanedImages.
func CleanupOrphanedImages(ctx context.Context) error {
	_, err := cleanup(ctx, clock.Now())
	return err
}

// cleanup deletes upload files that no row refers to and that are older than the
// grace period. It can destroy user data if it misfires, so it fails closed.
func cleanup(ctx context.Context, now time.Time) (int, error) {
	job := report.Job("image-cleanup")
	entries, err := os.ReadDir(UploadDir())
	if err != nil {
		if !errors.Is(err, fs.ErrNotExist) {
			log.Printf("[image-cleanup] Could not read UPLOAD_DIR %v", err)
			report.Error(ctx, err, job)
		}
		return 0, nil
	}
	var candidates []string
	for _, entry := range entries {
		if FilenamePattern.MatchString(entry.Name()) {
			candidates = append(candidates, entry.Name())
		}
	}
	if len(candidates) == 0 {
		return 0, nil
	}

	onDisk := map[string]bool{}
	for _, name := range candidates {
		onDisk[name] = true
	}
	referenced := map[string]bool{}
	anyReferenced := false
	for _, source := range references {
		after := db.Frag{}
		for {
			rows, err := db.All[referenceRow](ctx, app.DB(), db.F(
				"select id, "+source.urls+" as urls from "+source.table+" ? order by id asc limit ?",
				db.Where(db.Raw(source.column+" is not null"), after), pageSize))
			if err != nil {
				return 0, err
			}
			for _, row := range rows {
				for _, url := range row.URLs {
					if name, ok := UploadFilename(url); ok {
						anyReferenced = true
						if onDisk[name] {
							referenced[name] = true
						}
					}
				}
			}
			if len(rows) < pageSize {
				break
			}
			after = db.F("id > ?", rows[len(rows)-1].ID)
		}
	}
	// Upload files with nothing referring to any is the shape of a wrong
	// UPLOAD_DIR or an empty mount, not of a database without images.
	if !anyReferenced {
		log.Printf("[image-cleanup] Aborting: %d upload file(s) but no referenced images", len(candidates))
		report.Message(ctx, "image-cleanup aborted: upload files but no referenced images", report.Warning, job)
		return 0, nil
	}

	cutoff := float64(now.Add(-orphanGrace).UnixMilli())
	var removed []string
	for _, filename := range candidates {
		if referenced[filename] {
			continue
		}
		info, err := os.Stat(filepath.Join(UploadDir(), filename))
		if err == nil {
			if float64(info.ModTime().UnixNano())/1e6 > cutoff {
				continue
			}
			err = remove(filename)
		}
		if err != nil {
			log.Printf("[image-cleanup] Could not remove %s %v", filename, err)
			if !errors.Is(err, fs.ErrNotExist) {
				report.Error(ctx, err, report.Warning, job)
			}
			continue
		}
		removed = append(removed, filename)
	}

	// The rows authorize /uploads/<file>, so they go with the bytes.
	if err := ForgetUploads(ctx, removed); err != nil {
		return 0, err
	}
	if len(removed) > 0 {
		log.Printf("[image-cleanup] Removed %d orphaned image file(s)", len(removed))
	}
	return len(removed), nil
}
