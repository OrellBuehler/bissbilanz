package actions

import (
	"context"
	"slices"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// Approval is a ChatApprovalKind: a kind of calls that wait for a confirmation
// card until the user lets them run without one. A call can need several.
type Approval string

const (
	DiaryDeletes   Approval = "diaryDeletes"
	LibraryDeletes Approval = "libraryDeletes"
	LibraryChanges Approval = "libraryChanges"
	BulkChanges    Approval = "bulkChanges"
	Preferences    Approval = "preferences"
)

// approvalTexts are CHAT_APPROVAL_KINDS with KIND_TEXT.
var approvalTexts = []struct {
	kind Approval
	text string
}{
	{DiaryDeletes, "deleting diary records"},
	{LibraryDeletes, "deleting or merging foods, recipes, supplements, reminders and meal types"},
	{LibraryChanges, "changing foods, recipes and supplements"},
	{BulkChanges, "copying a day and more than 10 changes per answer"},
	{Preferences, "replacing preferences"},
}

// Approvals is ChatApprovals: what runs without a card; All also covers kinds
// added later.
type Approvals struct {
	All            bool `db:"chat_auto_approve_all"`
	DiaryDeletes   bool `db:"chat_auto_approve_diary_deletes"`
	LibraryDeletes bool `db:"chat_auto_approve_library_deletes"`
	LibraryChanges bool `db:"chat_auto_approve_library_changes"`
	BulkChanges    bool `db:"chat_auto_approve_bulk_changes"`
	Preferences    bool `db:"chat_auto_approve_preferences"`
}

// LoadApprovals is loadChatApprovals: read for every call that would ask, so a
// changed setting counts at once, also in a running answer.
func LoadApprovals(ctx context.Context, userID string) (Approvals, error) {
	row, err := db.One[Approvals](ctx, app.DB(), db.F(`select chat_auto_approve_all, chat_auto_approve_diary_deletes,
		chat_auto_approve_library_deletes, chat_auto_approve_library_changes, chat_auto_approve_bulk_changes,
		chat_auto_approve_preferences from user_preferences where user_id = ?`, userID))
	if err != nil || row == nil {
		return Approvals{}, err
	}
	return *row, nil
}

func (a Approvals) has(kind Approval) bool {
	switch kind {
	case DiaryDeletes:
		return a.DiaryDeletes
	case LibraryDeletes:
		return a.LibraryDeletes
	case LibraryChanges:
		return a.LibraryChanges
	case BulkChanges:
		return a.BulkChanges
	case Preferences:
		return a.Preferences
	}
	return false
}

// PreApproved is isPreApproved.
func (a Approvals) PreApproved(needed []Approval) bool {
	return a.All || !slices.ContainsFunc(needed, func(kind Approval) bool { return !a.has(kind) })
}

// Context is approvalsContext: the line of the turn's context that says which
// calls run without a card, "" when all ask.
func (a Approvals) Context() string {
	what := "every tool"
	if !a.All {
		texts := []string{}
		for _, item := range approvalTexts {
			if a.has(item.kind) {
				texts = append(texts, item.text)
			}
		}
		what = strings.Join(texts, "; ")
	}
	if what == "" {
		return ""
	}
	return "No confirmation card: the user turned it off for " + what + ". They run at once, whatever the tools say, so call them only for what the user clearly asked for."
}

// ApprovalsFor is approvalsFor: what the user has to have approved for good for a
// call that needs a confirmation to run without one. A forced delete takes the
// diary entries of the food or recipe with it.
func ApprovalsFor(policy *Policy, input *js.Object) []Approval {
	if policy.Kind != Write && policy.Kind != Confirm {
		return []Approval{}
	}
	needed := []Approval{LibraryDeletes}
	if policy.Approval != "" {
		needed[0] = policy.Approval
	}
	if input.Get("force") == true && needed[0] != DiaryDeletes {
		needed = append(needed, DiaryDeletes)
	}
	return needed
}
