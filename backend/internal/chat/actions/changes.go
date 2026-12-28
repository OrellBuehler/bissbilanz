// Package actions is what the assistant chat may change and how it asks first:
// the policy of every MCP tool, the changes a call reports, the confirmation
// cards and the texts they are made of.
package actions

import "github.com/OrellBuehler/bissbilanz/backend/internal/js"

// Change is a ChatChange: {domain, dates?, ids?}. It stays an object because a
// stored one is answered with the keys in the order jsonb gives them.
type Change = *js.Object

// Domains is chatChangeDomainValues.
var Domains = []string{
	"entries", "foods", "recipes", "goals", "weight", "sleep", "supplements", "dayProperties",
	"labels", "preferences", "fasting", "reminders", "mealTypes", "mealPlan", "shopping",
}

// MergeChanges is mergeChanges.
func MergeChanges(changes []Change) []Change {
	panic("not ported")
}

// ChangedDomains is changedDomains.
func ChangedDomains(changes []Change) []string {
	panic("not ported")
}

// ParseChanges is parseChanges of a jsonb value as package db reads it.
func ParseChanges(value any) []Change {
	panic("not ported")
}
