package actions

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// MaxPreviewDetails is MAX_PREVIEW_DETAILS.
const MaxPreviewDetails = 200

// Preview is a ChatActionPreview.
type Preview struct {
	Summary string   `json:"summary"`
	Details []string `json:"details"`
}

// PreviewContext is PreviewContext.
type PreviewContext struct {
	UserID string
	Locale string
	Today  func(ctx context.Context) (string, error)
}

// PreviewResult is either Error, which goes back to the model without asking the
// user, or Preview with the input that runs once the user approves.
type PreviewResult struct {
	Error   string
	Preview *Preview
	Input   *js.Object
}

// BuildActionPreview is buildActionPreview.
func BuildActionPreview(ctx context.Context, name string, input *js.Object, c PreviewContext) (PreviewResult, error) {
	panic("not ported")
}

// LoadDayDetails is loadDayDetails: the stored details of a date, or nil.
func LoadDayDetails(ctx context.Context, userID string, date any) (*js.Object, error) {
	panic("not ported")
}

// LoadAssistantLabels is loadAssistantLabels: the labels a set_*_labels call replaces.
func LoadAssistantLabels(ctx context.Context, userID, table string, id any) ([]string, error) {
	panic("not ported")
}

// LoadPreferenceLists is loadPreferenceLists.
func LoadPreferenceLists(ctx context.Context, userID string) (PreferenceLists, error) {
	panic("not ported")
}
