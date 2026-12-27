package foods

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/images"
)

// CategoryLabels is labelsFromCategoriesTags of openfoodfacts-labels.ts, which
// the router wires.
var CategoryLabels = func(tags []string) []string { return nil }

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
