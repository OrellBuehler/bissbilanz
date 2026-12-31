package mcp

import (
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// hasFields reports a patch that changes something.
func hasFields(patch *js.Object) bool {
	return slices.ContainsFunc(patch.Keys(), func(key string) bool { return !js.IsUndefined(patch.Get(key)) })
}

func nothingToChange() *js.Object {
	return js.NewObject("error", "Nothing to change: pass at least one field to update")
}

// idAndPatch is `const { [key]: id, ...patch } = args`.
func idAndPatch(args any, key string) (string, *js.Object) {
	patch := args.(*js.Object).Clone()
	id, _ := patch.Get(key).(string)
	patch.Delete(key)
	return id, patch
}
