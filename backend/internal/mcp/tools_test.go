package mcp

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

func TestSafe(t *testing.T) {
	ctx := context.Background()
	for want, result := range map[string]*Result{
		`"refused"`:        safe(ctx, nil, Fail("refused")),
		`"Food not found"`: safe(ctx, nil, &api.Error{Status: 404, Message: "Food not found"}),
		internalError:      safe(ctx, nil, errors.New("boom")),
		`"mine"`:           safe(ctx, &Result{Content: []Content{Text(`"mine"`)}}, nil),
	} {
		if !strings.Contains(result.Content[0].Text, strings.Trim(want, `"`)) {
			t.Errorf("%s: %s", want, result.Content[0].Text)
		}
	}
	image := (&Result{Content: []Content{{Type: "image", Data: "AA", MimeType: "image/png"}}}).object()
	if got := string(js.Stringify(image)); got != `{"content":[{"type":"image","data":"AA","mimeType":"image/png"}]}` {
		t.Error(got)
	}
}

func TestHandlerPanicAndOutputSchema(t *testing.T) {
	const name = "get_daily_status"
	before := handlers[name]
	defer func() { handlers[name] = before }()
	for want, call := range map[string]Call{
		internalError: func(context.Context, string, any) (any, error) { panic("boom") },
		"Output validation error: Invalid structured content for tool " + name: func(context.Context, string, any) (any, error) {
			return js.NewObject(), nil
		},
		"has an output schema but no structured content": func(context.Context, string, any) (any, error) { return []any{}, nil },
	} {
		handlers[name] = call
		result, err := CallTool(context.Background(), "u", name, js.NewObject())
		if err != nil || !strings.Contains(string(js.Stringify(result)), want) {
			t.Errorf("%s: %s %v", want, js.Stringify(result), err)
		}
	}
}
