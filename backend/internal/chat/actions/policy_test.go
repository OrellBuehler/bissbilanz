package actions

import (
	"slices"
	"strings"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/mcp"
	"github.com/OrellBuehler/bissbilanz/backend/internal/messages"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

func TestPolicyCoversEveryTool(t *testing.T) {
	// One planned meal or list row is as quick to add back as to remove.
	runsAtOnce := []string{"delete_planned_meal", "delete_shopping_item"}
	seen := map[string]bool{}
	for _, tool := range mcp.ListTools() {
		seen[tool.Name] = true
		policy := ToolPolicy(tool.Name)
		if policy == nil {
			t.Errorf("%s has no chat policy", tool.Name)
			continue
		}
		asks := tool.Annotations.Get("destructiveHint") == true && !slices.Contains(runsAtOnce, tool.Name) ||
			strings.HasSuffix(tool.Name, "_batch") || tool.Name == "merge_foods" || tool.Name == "copy_entries"
		if properties, ok := tool.InputSchema.Get("properties").(*js.Object); ok && properties.Has("force") {
			asks = true
		}
		if asks && (policy.Kind == Read || policy.Kind == Write) {
			t.Errorf("%s runs without a confirmation", tool.Name)
		}
		if tool.Annotations.Get("readOnlyHint") == true && policy.Kind != Read && policy.Kind != Excluded {
			t.Errorf("%s only reads but is %s", tool.Name, policy.Kind)
		}
	}
	for name, policy := range policies {
		if !seen[name] {
			t.Errorf("%s is no MCP tool", name)
		}
		if policy.Kind == Excluded {
			continue
		}
		if !messages.Has("chat_tool_" + name) {
			t.Errorf("%s has no label", name)
		}
		if (previewBuilders[name] != nil) != (policy.Kind == Confirm) {
			t.Errorf("%s: strict preview and confirm policy differ", name)
		}
		if policy.confirmWhen != nil && fieldPreviewBuilders[name] == nil {
			t.Errorf("%s can ask but has no card", name)
		}
	}
}

// Every field a confirmable tool takes is shown on its card or rejected.
func TestPreviewSchemasTakeEveryField(t *testing.T) {
	unrecognized := func(name string, input *js.Object) bool {
		_, invalid := zod.Parse("chat:"+name, input)
		return invalid != nil && slices.ContainsFunc(invalid.Issues, func(issue *js.Object) bool {
			return issue.Get("code") == "unrecognized_keys"
		})
	}
	for _, tool := range mcp.ListTools() {
		if previewBuilders[tool.Name] == nil {
			continue
		}
		properties, _ := tool.InputSchema.Get("properties").(*js.Object)
		for _, key := range properties.Keys() {
			if unrecognized(tool.Name, js.NewObject(key, "x")) {
				t.Errorf("%s: the card rejects %s", tool.Name, key)
			}
		}
		if !unrecognized(tool.Name, js.NewObject("unexpectedField", 1.0)) {
			t.Errorf("%s: the card takes unknown fields", tool.Name)
		}
	}
}
