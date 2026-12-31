package tasks

import (
	"context"
	"errors"
	"slices"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/claude"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

const maxToolCallsPerResponse = 20

type toolResult struct {
	content       string
	isError, done bool
}

type toolUse struct {
	id, name string
	input    any
}

// toolLoop is one conversation with the model until a terminal tool succeeds.
type toolLoop struct {
	userID, taskID, feature string
	route                   *claude.ModelRoute
	// The prompt and tools of a model: only a Claude model has web tools.
	prepare    func(model string) (system, tools []any)
	content    []any
	imageCount int
	// Done when the run is to stop; the database work goes on under ctx.
	signal                 context.Context
	nudge, nudgeNoTerminal string
	isTerminal             func(name string) bool
	// False ends the loop quietly: the caller already recorded why.
	regate func() (bool, error)
	// A reason to refuse this call without running it, or "".
	reject       func(block toolUse) string
	runTool      func(block toolUse) (toolResult, error)
	onRefusal    func() error
	onIncomplete func() error
}

func blockType(block any) string {
	if o := object(block); o != nil {
		return str(o.Get("type"))
	}
	return ""
}

func hasUnansweredServerTool(content []any) bool {
	answered := map[string]bool{}
	for _, block := range content {
		if o := object(block); o != nil && o.Has("tool_use_id") {
			answered[str(o.Get("tool_use_id"))] = true
		}
	}
	return slices.ContainsFunc(content, func(block any) bool {
		return blockType(block) == "server_tool_use" && !answered[str(object(block).Get("id"))]
	})
}

func apiError(err error) *claude.APIError {
	var api *claude.APIError
	if errors.As(err, &api) {
		return api
	}
	return nil
}

func isInvalidRequest(err *claude.APIError) bool {
	return err != nil && err.Kind == claude.KindInvalidRequest && err.Status == 400
}

// A provider that declines as an error rather than with a refusal stop reason.
func isRefusal(err error) bool {
	api := apiError(err)
	return api != nil && api.Topic == claude.TopicRefusal
}

func message(role string, content any) *js.Object {
	return js.NewObject("role", role, "content", content)
}

func withCacheBreakpoint(messages []any) []any {
	if len(messages) == 0 {
		return messages
	}
	last := object(messages[len(messages)-1])
	if str(last.Get("role")) != "user" {
		return messages
	}
	var blocks []any
	if text, ok := last.Get("content").(string); ok {
		blocks = []any{js.NewObject("type", "text", "text", text)}
	} else {
		list, _ := last.Get("content").([]any)
		blocks = slices.Clone(list)
	}
	if len(blocks) == 0 {
		return messages
	}
	blocks[len(blocks)-1] = object(blocks[len(blocks)-1]).Clone().Set("cache_control", js.NewObject("type", "ephemeral"))
	return append(slices.Clone(messages[:len(messages)-1]), message("user", blocks))
}

// historyForSwitch is the conversation so far for another model: the calls and
// their results, without what only the model that wrote it can read back (its
// thinking, its web tools). A paused turn starts again.
func historyForSwitch(messages []any) []any {
	end := len(messages)
	for end > 0 && str(object(messages[end-1]).Get("role")) == "assistant" {
		end--
	}
	out := []any{}
	for _, raw := range messages[:end] {
		m := object(raw)
		list, isList := m.Get("content").([]any)
		if str(m.Get("role")) != "assistant" || !isList {
			out = append(out, m)
			continue
		}
		content := []any{}
		for _, raw := range list {
			block := object(raw)
			switch blockType(raw) {
			case "text":
				content = append(content, js.NewObject("type", "text", "text", block.Get("text")))
			case "tool_use":
				content = append(content, js.NewObject("type", "tool_use", "id", block.Get("id"),
					"name", block.Get("name"), "input", block.Get("input")))
			}
		}
		if len(content) > 0 {
			out = append(out, message("assistant", content))
		}
	}
	return out
}

func toolTypes(tools []any) string {
	var names []string
	for _, raw := range tools {
		tool := object(raw)
		if tool.Has("type") {
			names = append(names, str(tool.Get("type")))
		} else {
			names = append(names, str(tool.Get("name")))
		}
	}
	return strings.Join(names, ", ")
}

func errorResult(text string) string { return string(js.Stringify(js.NewObject("error", text))) }

func (loop *toolLoop) run(ctx context.Context) error {
	messages := []any{message("user", loop.content)}
	nudged := false
	route := loop.route

	system, tools := loop.prepare(route.Model())
	container := ""
	continuation, resent := false, false
	call := func(requestTools []any, expected func(*claude.APIError) bool) (*claude.Response, error) {
		return claude.Call(ctx, claude.CallOptions{
			UserID:   loop.userID,
			Feature:  loop.feature,
			Model:    route.Model(),
			AITaskID: loop.taskID,
			Params: claude.CallParams{System: system, Tools: requestTools, Messages: withCacheBreakpoint(messages),
				Container: container},
			ImageCount:        loop.imageCount,
			Signal:            loop.signal,
			ExpectedRejection: expected,
		})
	}

	callDroppingFetch := func() (*claude.Response, error) {
		declaresFetch := slices.ContainsFunc(tools, claude.IsWebFetchTool)
		mayDropFetch := declaresFetch && !continuation && !claude.IsWebFetchAccepted()
		var expected func(*claude.APIError) bool
		if mayDropFetch {
			expected = isInvalidRequest
		}
		response, err := call(tools, expected)
		if err == nil {
			if declaresFetch {
				claude.AcceptWebFetch()
			}
			return response, nil
		}
		if !mayDropFetch || !isInvalidRequest(apiError(err)) || isRefusal(err) {
			return nil, err
		}
		var dropped, withoutFetch []any
		for _, tool := range tools {
			if claude.IsWebFetchTool(tool) {
				dropped = append(dropped, tool)
			} else {
				withoutFetch = append(withoutFetch, tool)
			}
		}
		if response, err = call(withoutFetch, nil); err != nil {
			return nil, err
		}
		tools = withoutFetch
		if claude.RejectWebFetch() {
			report.Message(ctx, "The API rejected a request with "+toolTypes(dropped)+"; web fetch is off until the next restart",
				report.Warning, report.Job("claude-task"), report.Extra("model", route.Model()))
		}
		return response, nil
	}

	for iteration := 0; iteration < app.Config().Claude.MaxIterations; iteration++ {
		if proceed, err := loop.regate(); err != nil || !proceed {
			return err
		}

		response, err := callDroppingFetch()
		if err != nil {
			if isRefusal(err) {
				return loop.onRefusal()
			}
			model, err := route.Next(err)
			if err != nil {
				return err
			}
			system, tools = loop.prepare(model)
			messages = historyForSwitch(messages)
			container, continuation = "", false
			continue
		}
		route.Succeeded()
		if id := response.ContainerID(); id != "" {
			container = id
		}

		stopReason, content := response.StopReason(), response.Content()
		if stopReason == "refusal" {
			return loop.onRefusal()
		}

		// A strict tool call that broke its schema: the reply is discarded.
		if stopReason == "schema_enforcement_failed" || (stopReason == "max_tokens" && hasUnansweredServerTool(content)) {
			if resent {
				break
			}
			resent = true
			continue
		}
		continuation = stopReason == "pause_turn" || hasUnansweredServerTool(content)

		if len(content) > 0 {
			messages = append(messages, message("assistant", content))
		}
		var toolUses []toolUse
		for _, raw := range content {
			if blockType(raw) == "tool_use" {
				block := object(raw)
				toolUses = append(toolUses, toolUse{str(block.Get("id")), str(block.Get("name")), block.Get("input")})
			}
		}

		if stopReason == "tool_use" && len(toolUses) > 0 {
			if proceed, err := loop.regate(); err != nil || !proceed {
				return err
			}
			results := []any{}
			failed := false
			for index, block := range toolUses {
				if loop.signal.Err() != nil {
					return claude.ErrAborted
				}
				rejection := "Too many tool calls in one response. Make fewer calls per turn."
				if index < maxToolCallsPerResponse {
					rejection = loop.reject(block)
					if rejection == "" && loop.isTerminal(block.name) && failed {
						rejection = "Fix the failed call first, then finish."
					}
				}
				if rejection != "" {
					failed = true
					results = append(results, js.NewObject("type", "tool_result", "tool_use_id", block.id,
						"content", errorResult(rejection), "is_error", true))
					continue
				}
				result, err := loop.runTool(block)
				if err != nil {
					return err
				}
				if result.done {
					return nil
				}
				entry := js.NewObject("type", "tool_result", "tool_use_id", block.id, "content", result.content)
				if result.isError {
					failed = true
					entry.Set("is_error", true)
				}
				results = append(results, entry)
			}
			messages = append(messages, message("user", results))
			continue
		}

		if stopReason == "pause_turn" {
			continue
		}

		if stopReason == "max_tokens" || stopReason == "end_turn" {
			if nudged {
				break
			}
			nudged = true
			if stopReason == "max_tokens" && len(toolUses) > 0 {
				results := []any{}
				for _, block := range toolUses {
					results = append(results, js.NewObject("type", "tool_result", "tool_use_id", block.id,
						"content", loop.nudge, "is_error", true))
				}
				messages = append(messages, message("user", results))
			} else {
				text := loop.nudgeNoTerminal
				if stopReason == "max_tokens" {
					text = loop.nudge
				}
				messages = append(messages, message("user", []any{js.NewObject("type", "text", "text", text)}))
			}
			continue
		}

		break
	}

	return loop.onIncomplete()
}
