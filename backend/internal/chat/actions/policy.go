package actions

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// The kinds of a ChatToolPolicy.
const (
	Excluded = "excluded"
	Read     = "read"
	Write    = "write"
	Confirm  = "confirm"
)

// Policy is a ChatToolPolicy.
type Policy struct {
	Kind string
	// Reason says why an excluded tool is never offered.
	Reason string
	// ReadsEntryBefore asks for the date of input.entryId before the call runs.
	ReadsEntryBefore bool

	changes     func(context.Context, ChangeContext) ([]Change, error)
	confirmWhen func(context.Context, *js.Object, ConfirmLookup) (bool, error)
}

// ChangeLookup is ChangeLookup. The id is a value of the input or of the result,
// possibly js.Undef.
type ChangeLookup struct {
	Today     func(ctx context.Context) (string, error)
	EntryDate func(ctx context.Context, id any) (*string, error)
}

// ChangeContext is ChangeContext.
type ChangeContext struct {
	Input *js.Object
	// Result is the structured result of the tool, nil without one.
	Result          *js.Object
	EntryDateBefore *string
	Lookup          ChangeLookup
}

// PreferenceLists are the lists an update_preferences call replaces, as they are
// now; the last one holds the keys of the custom reference values.
type PreferenceLists struct {
	VisibleNutrients         []string
	PinnedInsights           []string
	CustomNutrientReferences []string
}

// ConfirmLookup is ConfirmLookup. Ids and dates are values of the input, possibly
// js.Undef; table is "foods" or "recipes". LoadDayDetails, LoadAssistantLabels
// and LoadPreferenceLists serve the last three.
type ConfirmLookup struct {
	// FoodInUse says whether diary entries count the food: logged directly, as a
	// supplement log, or as an ingredient of a logged recipe.
	FoodInUse        func(ctx context.Context, id any) (bool, error)
	RecipeHasEntries func(ctx context.Context, id any) (bool, error)
	PhotoOf          func(ctx context.Context, table string, id any) (*string, error)
	// DayProperties is nil without stored details.
	DayProperties   func(ctx context.Context, date any) (*js.Object, error)
	AssistantLabels func(ctx context.Context, table string, id any) ([]string, error)
	PreferenceLists func(ctx context.Context) (PreferenceLists, error)
}

// Changes is policy.changes of a write or confirm policy.
func (p *Policy) Changes(ctx context.Context, c ChangeContext) ([]Change, error) {
	panic("not ported")
}

// ToolPolicy is chatToolPolicy, nil for a tool without one.
func ToolPolicy(name string) *Policy {
	panic("not ported")
}

// NeedsConfirmation is needsConfirmation.
func NeedsConfirmation(ctx context.Context, policy *Policy, input *js.Object, lookup ConfirmLookup) (bool, error) {
	panic("not ported")
}

// PossibleChanges is possibleChanges.
func PossibleChanges(ctx context.Context, name string, input *js.Object) ([]Change, error) {
	panic("not ported")
}
