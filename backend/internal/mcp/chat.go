package mcp

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/mcp/protocol"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

// What the assistant chat (src/lib/server/claude/chat/tools.ts) uses of the
// server, which it runs in memory.

// callTimeout is MCP_TOOL_TIMEOUT_MS.
const callTimeout = 120 * time.Second

// ToolInfo is McpToolInfo. The objects are shared: they must not be changed.
type ToolInfo struct {
	Name, Description        string
	InputSchema, Annotations *js.Object
}

// ListTools is listMcpTools: the tools as the SDK's client reads them.
func ListTools() []ToolInfo {
	list := definitions().Get("clientTools").([]any)
	out := make([]ToolInfo, len(list))
	for i, item := range list {
		o := item.(*js.Object)
		description, _ := o.Get("description").(string)
		annotations, _ := o.Get("annotations").(*js.Object)
		out[i] = ToolInfo{
			Name: o.Get("name").(string), Description: description,
			InputSchema: o.Get("inputSchema").(*js.Object), Annotations: annotations,
		}
	}
	return out
}

// CallTool is the callTool of a connectMcp connection: the result of the tool,
// or the error the client throws. args is a JSON value, an object for every
// call that can succeed.
func CallTool(ctx context.Context, userID, name string, args any) (*js.Object, error) {
	message := protocol.Message{
		ID: float64(1), Method: "tools/call",
		Params: js.NewObject("name", name, "arguments", args),
	}
	answer := Prepare(context.WithoutCancel(ctx), userID, message)
	response := answer.Response
	if answer.Run != nil {
		done, fault := make(chan *js.Object, 1), make(chan error, 1)
		go func() {
			if err := report.Guard(ctx, "mcp-tool", func() error { done <- answer.Run(); return nil }); err != nil {
				fault <- err
			}
		}()
		select {
		case response = <-done:
		case err := <-fault:
			return nil, err
		case <-time.After(callTimeout):
			return nil, errors.New("MCP error -32001: Request timed out")
		}
	}
	if failed, ok := response.Get("error").(*js.Object); ok {
		return nil, errors.New(mcpError(int(failed.Get("code").(float64)), failed.Get("message").(string)))
	}
	return response.Get("result").(*js.Object), nil
}

// HasToolSchema is hasToolSchema.
func HasToolSchema(name string) bool { return listed("tools", name) != nil }

// ParseInput is parseToolInput: the arguments exactly as the tool receives
// them, or what is wrong with them.
func ParseInput(name string, args any) (any, string) {
	if !HasToolSchema(name) {
		return nil, "Unknown tool " + name + "."
	}
	parsed, invalid := zod.Parse("mcp:"+name, args)
	if invalid != nil {
		issues := make([]string, len(invalid.Issues))
		for i, issue := range invalid.Issues {
			path := joinPath(issue)
			if path == "" {
				path = "input"
			}
			message, _ := issue.Get("message").(string)
			issues[i] = path + ": " + message
		}
		return nil, "Invalid arguments for " + name + ": " + strings.Join(issues, "; ")
	}
	if js.IsNullish(parsed) {
		return js.NewObject(), ""
	}
	return plain(parsed), ""
}
