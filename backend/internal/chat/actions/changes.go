// Package actions is what the assistant chat may change and how it asks first:
// the policy of every MCP tool, the changes a call reports, the confirmation
// cards and the texts they are made of.
package actions

import (
	"regexp"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// Change is a ChatChange: {domain, dates?, ids?}. It stays an object because a
// stored one is answered with the keys in the order jsonb gives them.
type Change = *js.Object

// Domains is chatChangeDomainValues.
var Domains = []string{
	"entries", "foods", "recipes", "goals", "weight", "sleep", "supplements", "dayProperties",
	"labels", "preferences", "fasting", "reminders", "mealTypes", "mealPlan", "shopping",
}

var dayPattern = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)

func sortedSet(values []any) []any {
	slices.SortFunc(values, func(a, b any) int { return js.Compare(a.(string), b.(string)) })
	return slices.Compact(values)
}

// newChange is change(domain, {dates, ids}): only days and non-empty ids count.
func newChange(domain string, dates, ids []any) Change {
	keptDates := []any{}
	for _, v := range dates {
		if date, ok := v.(string); ok && dayPattern.MatchString(date) {
			keptDates = append(keptDates, date)
		}
	}
	keptIDs := []any{}
	for _, v := range ids {
		if id, ok := v.(string); ok && id != "" {
			keptIDs = append(keptIDs, id)
		}
	}
	return scoped(domain, keptDates, keptIDs)
}

func scoped(domain string, dates, ids []any) Change {
	result := js.NewObject("domain", domain)
	if len(dates) > 0 {
		result.Set("dates", sortedSet(dates))
	}
	if len(ids) > 0 {
		result.Set("ids", sortedSet(ids))
	}
	return result
}

// MergeChanges is mergeChanges: one change per domain in a fixed order; a domain
// any change left unscoped stays unscoped.
func MergeChanges(changes []Change) []Change {
	type scope struct {
		dates, ids []any
		all        bool
	}
	byDomain := map[string]*scope{}
	for _, item := range changes {
		domain, _ := item.Get("domain").(string)
		entry := byDomain[domain]
		if entry == nil {
			entry = &scope{}
			byDomain[domain] = entry
		}
		dates, _ := item.Get("dates").([]any)
		ids, _ := item.Get("ids").([]any)
		if len(dates) == 0 && len(ids) == 0 {
			entry.all = true
		}
		entry.dates = append(entry.dates, dates...)
		entry.ids = append(entry.ids, ids...)
	}
	merged := []Change{}
	for _, domain := range Domains {
		entry := byDomain[domain]
		switch {
		case entry == nil:
		case entry.all:
			merged = append(merged, js.NewObject("domain", domain))
		default:
			merged = append(merged, scoped(domain, entry.dates, entry.ids))
		}
	}
	return merged
}

// ChangedDomains is changedDomains.
func ChangedDomains(changes []Change) []string {
	domains := []string{}
	for _, item := range MergeChanges(changes) {
		domain, _ := item.Get("domain").(string)
		domains = append(domains, domain)
	}
	return domains
}

// ParseChanges is parseChanges of a jsonb value as package db reads it.
func ParseChanges(value any) []Change {
	parsed := []Change{}
	list, _ := value.([]any)
	for _, v := range list {
		item, ok := v.(*js.Object)
		if !ok {
			continue
		}
		if domain, ok := item.Get("domain").(string); ok && slices.Contains(Domains, domain) {
			parsed = append(parsed, item)
		}
	}
	return parsed
}
