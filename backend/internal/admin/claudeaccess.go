package admin

import (
	"bytes"
	"context"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/audit"
	"github.com/OrellBuehler/bissbilanz/backend/internal/claude"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// AccessPatch is ClaudeAccessPatch; an unset field keeps the stored value.
type AccessPatch struct {
	Enabled            *bool            `json:"enabled"`
	MonthlyBudgetUSD   js.Opt[float64]  `json:"monthlyBudgetUsd"`
	Note               js.Opt[string]   `json:"note"`
	Model              js.Opt[string]   `json:"model"`
	FallbackModels     js.Opt[[]string] `json:"fallbackModels"`
	TaskModel          js.Opt[string]   `json:"taskModel"`
	TaskFallbackModels js.Opt[[]string] `json:"taskFallbackModels"`
}

// Access is ClaudeAccessView.
type Access struct {
	Enabled            bool     `json:"enabled"`
	MonthlyBudgetUSD   *float64 `json:"monthlyBudgetUsd"`
	EffectiveBudgetUSD float64  `json:"effectiveBudgetUsd"`
	Note               *string  `json:"note"`
	Model              *string  `json:"model"`
	FallbackModels     []string `json:"fallbackModels"`
	EffectiveModel     string   `json:"effectiveModel"`
	TaskModel          *string  `json:"taskModel"`
	TaskFallbackModels []string `json:"taskFallbackModels"`
	EffectiveTaskModel string   `json:"effectiveTaskModel"`
	GrantedAt          *string  `json:"grantedAt"`
	UpdatedAt          string   `json:"updatedAt"`
}

func isoOrNil[T any](t *T, format func(T) string) *string {
	if t == nil {
		return nil
	}
	s := format(*t)
	return &s
}

type accessState struct {
	enabled          bool
	monthlyBudgetUSD *float64
	note             *string
	chat, task       modelList
}

type modelList struct {
	first     *string
	fallbacks []string
}

func equal[T comparable](a, b *T) bool {
	return (a == nil && b == nil) || (a != nil && b != nil && *a == *b)
}

func (s accessState) snapshot() *js.Object {
	o := js.NewObject("enabled", s.enabled, "monthlyBudgetUsd", s.monthlyBudgetUSD, "note", s.note, "model", s.chat.first)
	if len(s.chat.fallbacks) > 0 {
		o.Set("fallbackModels", s.chat.fallbacks)
	}
	if s.task.first != nil {
		o.Set("taskModel", s.task.first)
	}
	if len(s.task.fallbacks) > 0 {
		o.Set("taskFallbackModels", s.task.fallbacks)
	}
	return o
}

// patched is the list after a patch: without a first model there are no
// fallbacks, and no model is listed twice.
func patched(current modelList, first js.Opt[string], fallbacks js.Opt[[]string]) (modelList, error) {
	next := current.first
	if first.Set {
		next = first.Ptr()
	}
	if next == nil {
		if len(fallbacks.V) > 0 {
			return modelList{}, api.Fail(400, "Fallback models need a first model")
		}
		return modelList{fallbacks: []string{}}, nil
	}
	list := current.fallbacks
	if fallbacks.Set {
		list = fallbacks.V
	}
	rest := []string{}
	for _, id := range list {
		if id != *next && !slices.Contains(rest, id) {
			rest = append(rest, id)
		}
	}
	return modelList{next, rest}, nil
}

func (l modelList) listed() []string {
	if l.first != nil && *l.first != "" {
		return append([]string{*l.first}, l.fallbacks...)
	}
	return append([]string{}, l.fallbacks...)
}

func sameList(a, b modelList) bool {
	return bytes.Equal(js.Stringify(a.listed()), js.Stringify(b.listed()))
}

// UpdateClaudeAccess is updateClaudeAccess.
func UpdateClaudeAccess(ctx context.Context, actor audit.Actor, userID string, patch AccessPatch) (*Access, error) {
	var (
		row     *db.ClaudeAccessRow
		changed bool
	)
	columns := db.ClaudeAccess.Columns("")
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		target, err := db.One[string](ctx, tx, db.F("select id from users where id = ?", userID))
		if err != nil {
			return err
		}
		if target == nil {
			return api.Fail(404, "Not found")
		}
		// A missing row means access off, so seeding it changes nothing; it only
		// gives FOR UPDATE a row to lock.
		if _, err := db.Exec(ctx, tx, db.InsertInto(db.ClaudeAccess, js.NewObject("userId", userID)).Append(
			db.Raw("on conflict do nothing"))); err != nil {
			return err
		}
		current, err := db.One[db.ClaudeAccessRow](ctx, tx, db.F(
			"select ? from claude_access where user_id = ? for update", columns, userID))
		if err != nil {
			return err
		}

		before := accessState{current.Enabled, current.MonthlyBudgetUSD, current.Note,
			modelList{current.Model, current.FallbackModels}, modelList{current.TaskModel, current.TaskFallbackModels}}
		after := before
		if after.chat, err = patched(before.chat, patch.Model, patch.FallbackModels); err != nil {
			return err
		}
		if after.task, err = patched(before.task, patch.TaskModel, patch.TaskFallbackModels); err != nil {
			return err
		}
		after.enabled = or(patch.Enabled, current.Enabled)
		if patch.MonthlyBudgetUSD.Set {
			after.monthlyBudgetUSD = patch.MonthlyBudgetUSD.Ptr()
		}
		if patch.Note.Set {
			after.note = nil
			if note := js.Trim(patch.Note.V); !patch.Note.Null && note != "" {
				after.note = &note
			}
		}

		if before.enabled == after.enabled && equal(before.monthlyBudgetUSD, after.monthlyBudgetUSD) &&
			equal(before.note, after.note) && sameList(before.chat, after.chat) && sameList(before.task, after.task) {
			row = current
			return nil
		}
		// What the user already has stays valid: a disabled model must not block
		// saving the rest.
		known := append(before.chat.listed(), before.task.listed()...)
		var added []string
		for _, id := range append(after.chat.listed(), after.task.listed()...) {
			if !slices.Contains(known, id) && !slices.Contains(added, id) {
				added = append(added, id)
			}
		}
		if err := claude.AssertAssignable(ctx, tx, added); err != nil {
			return err
		}

		granting := !before.enabled && after.enabled
		set := js.NewObject(
			"enabled", after.enabled,
			"monthlyBudgetUsd", after.monthlyBudgetUSD,
			"note", after.note,
			"model", after.chat.first,
			"fallbackModels", after.chat.fallbacks,
			"taskModel", after.task.first,
			"taskFallbackModels", after.task.fallbacks,
			"updatedAt", clock.Now())
		if granting {
			set.Set("grantedBy", actor.UserID).Set("grantedAt", clock.Now())
		}
		if row, err = db.One[db.ClaudeAccessRow](ctx, tx, db.F("update claude_access set ? where user_id = ? returning ?",
			db.UpdateSet(db.ClaudeAccess, set), userID, columns)); err != nil {
			return err
		}
		changed = true
		action := "claude_access.update"
		switch {
		case granting:
			action = "claude_access.grant"
		case before.enabled && !after.enabled:
			action = "claude_access.revoke"
		}
		return audit.Write(ctx, tx, audit.Entry{
			Actor: actor, Action: action, TargetUserID: &userID,
			Before: before.snapshot(), After: after.snapshot(),
		})
	})
	if err != nil {
		return nil, err
	}
	if changed {
		claude.EmitAccessChanged(claude.AccessChange{UserID: userID})
	}
	return accessView(ctx, row)
}

func accessView(ctx context.Context, row *db.ClaudeAccessRow) (*Access, error) {
	choice := &claude.ModelChoice{Model: row.Model, FallbackModels: row.FallbackModels,
		TaskModel: row.TaskModel, TaskFallbackModels: row.TaskFallbackModels}
	chat, err := claude.LoadModelList(ctx, app.DB(), choice, claude.ChatModels)
	if err != nil {
		return nil, err
	}
	effective := claude.LeadingModel(chat)
	task, err := claude.LoadModelList(ctx, app.DB(), choice, claude.TaskModels)
	if err != nil {
		return nil, err
	}
	return &Access{
		Enabled:            row.Enabled,
		MonthlyBudgetUSD:   row.MonthlyBudgetUSD,
		EffectiveBudgetUSD: claude.EffectiveUserBudgetUSD(row.MonthlyBudgetUSD),
		Note:               row.Note,
		Model:              row.Model,
		FallbackModels:     row.FallbackModels,
		EffectiveModel:     effective,
		TaskModel:          row.TaskModel,
		TaskFallbackModels: row.TaskFallbackModels,
		EffectiveTaskModel: claude.LeadingModel(task),
		GrantedAt:          isoOrNil(row.GrantedAt, js.ISOString),
		UpdatedAt:          js.ISOString(row.UpdatedAt),
	}, nil
}
