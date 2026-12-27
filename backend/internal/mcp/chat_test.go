package mcp

import (
	"context"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// The expected texts are those of parseToolInput and of the SDK's client.
func TestChat(t *testing.T) {
	parsed := func(name, args string) string {
		raw, err := js.Parse([]byte(args))
		if err != nil {
			t.Fatal(err)
		}
		value, message := ParseInput(name, raw)
		if message != "" {
			return message
		}
		return string(js.Stringify(value))
	}
	for _, c := range [][3]string{
		{"nope", `{}`, "Unknown tool nope."},
		{"log_weight", `{}`, "Invalid arguments for log_weight: weightKg: Invalid input: expected number, received NaN"},
		{"log_weight", `{"weightKg":"80","date":"2026-01-01","x":1}`, `{"weightKg":80,"date":"2026-01-01"}`},
		{"get_weight", `{}`, `{}`},
		{"log_food", `{"mealType":"lunch","servings":-1}`, "Invalid arguments for log_food: servings: Too small: expected number to be >0"},
	} {
		if got := parsed(c[0], c[1]); got != c[2] {
			t.Errorf("%s %s: %s", c[0], c[1], got)
		}
	}

	for name, want := range map[string]string{
		"nope":       `{"content":[{"type":"text","text":"MCP error -32602: Tool nope not found"}],"isError":true}`,
		"log_weight": `{"content":[{"type":"text","text":"MCP error -32602: Input validation error: Invalid arguments for tool log_weight: Invalid input: expected number, received NaN at weightKg"}],"isError":true}`,
	} {
		result, err := CallTool(context.Background(), "u", name, js.NewObject())
		if err != nil || string(js.Stringify(result)) != want {
			t.Errorf("%s: %s %v", name, js.Stringify(result), err)
		}
	}

	tools := ListTools()
	if len(tools) != len(Names()) || tools[0].Description == "" || tools[0].InputSchema == nil {
		t.Errorf("%d tools listed", len(tools))
	}
}
