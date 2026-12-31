package tasks

import (
	"context"
	"encoding/base64"
	"os"
	"path/filepath"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/images"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

const maxSentPhotoBytes = 4 * 1024 * 1024

func loadPhoto(ctx context.Context, userID, photoURL string) (*string, error) {
	filename := strings.TrimPrefix(photoURL, "/uploads/")
	if !images.FilenamePattern.MatchString(filename) {
		return nil, nil
	}
	owns, err := images.OwnsUpload(ctx, userID, filename)
	if err != nil || !owns {
		return nil, err
	}
	path := filepath.Join(images.UploadDir(), filename)
	info, err := os.Stat(path)
	var data []byte
	if err == nil {
		if info.Size() > maxSentPhotoBytes {
			return nil, nil
		}
		data, err = os.ReadFile(path)
	}
	if err != nil {
		report.Error(ctx, err, report.Warning, report.Tag("source", "claude-photos"))
		return nil, nil
	}
	encoded := base64.StdEncoding.EncodeToString(data)
	return &encoded, nil
}

// LoadPhotos is loadTaskPhotos: the base64 of each photo of the user's, nil for
// one that cannot be sent.
func LoadPhotos(ctx context.Context, userID string, photoURLs []string) ([]*string, error) {
	photos := make([]*string, len(photoURLs))
	for i, url := range photoURLs {
		photo, err := loadPhoto(ctx, userID, url)
		if err != nil {
			return nil, err
		}
		photos[i] = photo
	}
	return photos, nil
}
