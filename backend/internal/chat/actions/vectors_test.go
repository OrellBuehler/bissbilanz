package actions

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"os"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func changeList(v any) []Change {
	list, _ := v.([]any)
	out := []Change{}
	for _, item := range list {
		out = append(out, item.(*js.Object))
	}
	return out
}

func TestVectors(t *testing.T) {
	ctx := context.Background()
	replay := func(group string, fn func(a []any) (any, error)) {
		vectors.Replay(t, group, func(args vectors.Args) (any, error) { return fn(args.Values()) })
	}
	num := func(v any) float64 { return v.(float64) }
	object := func(v any) *js.Object { o, _ := v.(*js.Object); return o }

	replay("source", func(a []any) (any, error) {
		source, err := os.ReadFile("../../../../" + text(a[0]))
		if err != nil {
			return nil, err
		}
		sum := sha256.Sum256(source)
		return hex.EncodeToString(sum[:]), nil
	})
	replay("formatNumber", func(a []any) (any, error) {
		return FormatNumber(num(a[0]), text(a[1]), int(num(a[2]))), nil
	})
	replay("formatDate", func(a []any) (any, error) { return FormatDate(text(a[0]), text(a[1])), nil })
	replay("formatDateTime", func(a []any) (any, error) {
		return FormatDateTime(js.FromMillis(num(a[0])), text(a[1]), text(a[2]))
	})
	replay("formatWeekday", func(a []any) (any, error) { return FormatWeekday(int(num(a[0])), text(a[1])), nil })
	replay("toLocale", func(a []any) (any, error) { return ToLocale(text(a[0])), nil })
	replay("toolLabel", func(a []any) (any, error) { return ToolLabel(text(a[0]), text(a[1])), nil })
	replay("kinds", func(a []any) (any, error) {
		p := ToolPolicy(text(a[0]))
		if p == nil {
			return nil, nil
		}
		return js.NewObject("kind", p.Kind, "reason", p.Reason, "before", p.ReadsEntryBefore,
			"approval", string(p.Approval)), nil
	})
	replay("merge", func(a []any) (any, error) {
		list := changeList(a[0])
		return js.NewObject("merged", MergeChanges(list), "domains", ChangedDomains(list)), nil
	})
	replay("parse", func(a []any) (any, error) { return ParseChanges(a[0]), nil })

	calls := []any{}
	lookup := ChangeLookup{
		Today: func(context.Context) (string, error) {
			calls = append(calls, []any{"today"})
			return "2026-12-28", nil
		},
		EntryDate: func(_ context.Context, id any) (*string, error) {
			calls = append(calls, []any{"entryDate", defined(id)})
			if id == "entry-1" || id == "x" {
				day := "2026-12-27"
				return &day, nil
			}
			return nil, nil
		},
	}
	replay("changes", func(a []any) (any, error) {
		calls = []any{}
		var before *string
		if s, ok := a[3].(string); ok {
			before = &s
		}
		list, err := ToolPolicy(text(a[0])).Changes(ctx, ChangeContext{
			Input: object(a[1]), Result: object(a[2]), EntryDateBefore: before, Lookup: lookup,
		})
		return js.NewObject("list", list, "calls", calls), err
	})
	replay("possibleChanges", func(a []any) (any, error) { return PossibleChanges(text(a[0]), object(a[1])), nil })
	replay("needsConfirmation", func(a []any) (any, error) {
		calls = []any{}
		state := object(a[2])
		see := func(call ...any) {
			for i := range call {
				call[i] = defined(call[i])
			}
			calls = append(calls, call)
		}
		asks, err := NeedsConfirmation(ctx, ToolPolicy(text(a[0])), object(a[1]), ConfirmLookup{
			FoodInUse: func(_ context.Context, id any) (bool, error) {
				see("inUse", id)
				return state.Get("inUse") == true, nil
			},
			RecipeHasEntries: func(_ context.Context, id any) (bool, error) {
				see("entries", id)
				return state.Get("entries") == true, nil
			},
			PhotoOf: func(_ context.Context, table string, id any) (*string, error) {
				see("photo", table, id)
				if photo, ok := state.Get("photo").(string); ok {
					return &photo, nil
				}
				return nil, nil
			},
			DayProperties: func(_ context.Context, date any) (*js.Object, error) {
				see("day", date)
				return object(state.Get("day")), nil
			},
			AssistantLabels: func(_ context.Context, table string, id any) ([]string, error) {
				see("labels", table, id)
				out := []string{}
				for _, label := range state.Get("labels").([]any) {
					out = append(out, text(label))
				}
				return out, nil
			},
			PreferenceLists: func(context.Context) (PreferenceLists, error) {
				see("preferences")
				return PreferenceLists{[]string{"sodium", "sugar"}, []string{"tef"}, []string{"iron", "zinc"}}, nil
			},
		})
		return js.NewObject("asks", asks, "calls", calls), err
	})
	switches := func(v any) Approvals {
		on := func(key string) bool { return object(v).Get(key) == true }
		return Approvals{
			All: on("all"), DiaryDeletes: on("diaryDeletes"), LibraryDeletes: on("libraryDeletes"),
			LibraryChanges: on("libraryChanges"), BulkChanges: on("bulkChanges"), Preferences: on("preferences"),
		}
	}
	replay("approvalsFor", func(a []any) (any, error) {
		return ApprovalsFor(ToolPolicy(text(a[0])), object(a[1])), nil
	})
	replay("approvalsContext", func(a []any) (any, error) {
		if line := switches(a[0]).Context(); line != "" {
			return line, nil
		}
		return nil, nil
	})
	replay("preApproved", func(a []any) (any, error) {
		needed := []Approval{}
		for _, kind := range a[1].([]any) {
			needed = append(needed, Approval(text(kind)))
		}
		return switches(a[0]).PreApproved(needed), nil
	})
	replay("describeValue", func(a []any) (any, error) {
		return describeValue(a[0], map[string]string{"id-1": "Apfel", "id-2": ""}, text(a[1])), nil
	})
}

func defined(v any) any {
	if js.IsUndefined(v) {
		return nil
	}
	return v
}
