package foods

import (
	"context"
	"regexp"
	"strings"
)

// What other packages provide; the router wires them.
var (
	// UnlinkUpload is unlinkUpload of images.ts.
	UnlinkUpload = func(ctx context.Context, imageURL *string, userID string) {}
	// CategoryLabels is labelsFromCategoriesTags of openfoodfacts-labels.ts.
	CategoryLabels = func(tags []string) []string { return nil }
)

var uploadName = regexp.MustCompile(`^[a-f0-9-]+\.webp$`)

// isUpload reports an image URL uploadFilename names a file for.
func isUpload(imageURL *string) bool {
	if imageURL == nil {
		return false
	}
	name, ok := strings.CutPrefix(*imageURL, "/uploads/")
	return ok && uploadName.MatchString(name)
}
