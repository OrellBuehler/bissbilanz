package foods

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/images"
)

func unlinkUpload(ctx context.Context, imageURL *string, userID string) {
	if imageURL != nil {
		images.UnlinkUpload(ctx, *imageURL, userID)
	}
}

// isUpload reports an image URL that names one of our files.
func isUpload(imageURL *string) bool {
	if imageURL == nil {
		return false
	}
	_, ok := images.UploadFilename(*imageURL)
	return ok
}
