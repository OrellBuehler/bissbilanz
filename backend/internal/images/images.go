// Package images stores uploaded and downloaded pictures as WebP, serves them
// and sweeps the ones nothing refers to.
package images

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vips"
)

const (
	// ThumbnailMaxDim is the size of food and recipe thumbnails.
	ThumbnailMaxDim = 512
	// AIPhotoMaxDim keeps a nutrition label on an AI meal photo readable.
	AIPhotoMaxDim = 1024
	// RecipeStepMaxDim is for recipe step photos, which are never cropped.
	RecipeStepMaxDim = 1280
	// MaxUploadBytes is the largest image accepted from an upload or a download.
	MaxUploadBytes = 10 * 1024 * 1024

	maxInputPixels = 25_000_000
)

// UploadDir is UPLOAD_DIR.
func UploadDir() string { return app.Config().UploadDir }

// Options of renderThumbnail; the zero value is its defaults.
type Options struct {
	MaxDim int
	// Inside is fit 'inside'; otherwise 'cover'.
	Inside  bool
	Quality int
}

// RenderThumbnail resizes and re-encodes an image as WebP. Every byte stored
// under the upload directory goes through here.
func RenderThumbnail(ctx context.Context, data []byte, o Options) ([]byte, error) {
	if o.MaxDim == 0 {
		o.MaxDim = ThumbnailMaxDim
	}
	if o.Quality == 0 {
		o.Quality = 80
	}
	// Several run at once, in goroutines a panic would end the server from.
	var out []byte
	err := report.Guard(ctx, "image", func() (err error) {
		out, err = vips.WebP(data, maxInputPixels, vips.Options{Max: o.MaxDim, Inside: o.Inside, Quality: o.Quality})
		return err
	})
	if errors.Is(err, vips.ErrUnavailable) || report.IsPanic(err) {
		return nil, err
	}
	if err != nil {
		report.Error(ctx, err, report.Warning)
		return nil, api.Fail(400, "Invalid or corrupted image file")
	}
	return out, nil
}

// WriteUploadFile writes rendered bytes under a fresh name. The caller records
// the uploads row.
func WriteUploadFile(data []byte) (string, error) {
	filename := auth.NewUUID() + ".webp"
	if err := os.MkdirAll(UploadDir(), 0o777); err != nil {
		return "", err
	}
	if err := os.WriteFile(filepath.Join(UploadDir(), filename), data, 0o666); err != nil {
		return "", err
	}
	return filename, nil
}

// remove is unlink(), which unlike os.Remove leaves directories alone.
func remove(filename string) error {
	path := filepath.Join(UploadDir(), filename)
	if err := syscall.Unlink(path); err != nil {
		return &fs.PathError{Op: "unlink", Path: path, Err: err}
	}
	return nil
}

func removeLogged(ctx context.Context, filename string) {
	if err := remove(filename); err != nil && !errors.Is(err, fs.ErrNotExist) {
		report.Error(ctx, err, report.Warning)
	}
}

// DropUploadFiles removes files written ahead of a transaction that then failed.
func DropUploadFiles(ctx context.Context, filenames []string) {
	for _, filename := range filenames {
		removeLogged(ctx, filename)
	}
}

// ProcessImageBytes renders, stores and records an image and returns its URL.
// It is processImage and processImageBytes.
func ProcessImageBytes(ctx context.Context, data []byte, userID string, o Options) (string, error) {
	processed, err := RenderThumbnail(ctx, data, o)
	if err != nil {
		return "", err
	}
	filename, err := WriteUploadFile(processed)
	if err == nil {
		_, err = db.Exec(ctx, app.DB(), db.InsertInto(db.Uploads,
			js.NewObject("filename", filename, "userId", userID, "sizeBytes", len(processed))))
		if err != nil {
			if unlinkErr := remove(filename); unlinkErr != nil {
				report.Error(ctx, unlinkErr, report.Warning)
			}
		}
	}
	if err != nil {
		report.Error(ctx, err)
		return "", api.Fail(500, "Failed to save image")
	}
	return "/uploads/" + filename, nil
}

// FilenamePattern is UPLOAD_FILENAME_PATTERN: the only names that are served or
// ever removed.
var FilenamePattern = regexp.MustCompile(`^[a-f0-9-]+\.webp$`)

// UploadFilename is the file an imageUrl refers to, if it is one of our uploads.
func UploadFilename(imageURL string) (string, bool) {
	filename, ok := strings.CutPrefix(imageURL, "/uploads/")
	if !ok || !FilenamePattern.MatchString(filename) {
		return "", false
	}
	return filename, true
}

func OwnsUpload(ctx context.Context, userID, filename string) (bool, error) {
	row, err := db.One[struct {
		Filename string `db:"filename"`
	}](ctx, app.DB(), db.F("select filename from uploads where filename = ? and user_id = ? limit ?", filename, userID, 1))
	return row != nil, err
}

// attachedInChat tells whether a chat transcript owns the photo, whose removal
// is then left to the orphan sweep.
func attachedInChat(ctx context.Context, userID, imageURL string) (bool, error) {
	// The queue first: a queued message can become a chat message between the two reads.
	for _, table := range []string{"chat_queued_messages", "chat_messages"} {
		row, err := db.One[struct {
			ID string `db:"id"`
		}](ctx, app.DB(), db.F("select id from "+table+" where user_id = ? and ? = ANY(image_urls) limit ?", userID, imageURL, 1))
		if err != nil || row != nil {
			return row != nil, err
		}
	}
	return false, nil
}

// UnlinkUpload removes the file an imageUrl points at, if the user owns it.
// Anything else is ignored.
func UnlinkUpload(ctx context.Context, imageURL, userID string) {
	filename, ok := UploadFilename(imageURL)
	if !ok {
		return
	}
	err := func() error {
		owns, err := OwnsUpload(ctx, userID, filename)
		if err != nil || !owns {
			return err
		}
		attached, err := attachedInChat(ctx, userID, "/uploads/"+filename)
		if err != nil || attached {
			return err
		}
		removeLogged(ctx, filename)
		return ForgetUploads(ctx, []string{filename})
	}()
	if err != nil {
		report.Error(ctx, err, report.Warning)
	}
}

// ForgetUploads drops the ownership rows of files that no longer exist.
func ForgetUploads(ctx context.Context, filenames []string) error {
	if len(filenames) == 0 {
		return nil
	}
	_, err := db.Exec(ctx, app.DB(), db.F("delete from uploads where ?", db.In(db.Raw("filename"), filenames)))
	return err
}

// UnlinkUploads unlinks several uploads once each.
func UnlinkUploads(ctx context.Context, urls []string, userID string) {
	seen := map[string]bool{}
	for _, url := range urls {
		if filename, ok := UploadFilename(url); ok && !seen[filename] {
			seen[filename] = true
			UnlinkUpload(ctx, "/uploads/"+filename, userID)
		}
	}
}
