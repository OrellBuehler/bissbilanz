package chat

import (
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/claude"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

func parsed(t *testing.T, source string) any {
	t.Helper()
	value, err := js.Parse([]byte(source))
	if err != nil {
		t.Fatal(err)
	}
	return value
}

func TestRepairWaitingCode(t *testing.T) {
	const (
		waiting = `{"role":"user","content":[{"type":"text","text":"B12?"}]},
			{"role":"assistant","content":[{"type":"server_tool_use","id":"srv","name":"code_execution","input":{}},{"type":"tool_use","id":"call","name":"x","input":{}}]},
			{"role":"user","content":[{"type":"tool_result","tool_use_id":"call","content":"ok"}]}`
		answered = waiting + `,
			{"role":"assistant","content":[{"type":"code_execution_tool_result","tool_use_id":"srv","content":{}},{"type":"text","text":"Found"}]},
			{"role":"user","content":[{"type":"text","text":"Thanks"}]}`
		wentOn = waiting + `,
			{"role":"assistant","content":[{"type":"text","text":"Logged"}]},
			{"role":"user","content":[{"type":"text","text":"Thanks"}]}`
		filtering = `[{"type":"web_search_20260209","name":"web_search"}]`
		direct    = `[{"type":"web_search_20250305","name":"web_search"}]`
	)
	for name, c := range map[string]struct {
		messages, tools, repairs string
		unexpected               bool
	}{
		"resumed by the request":         {waiting, filtering, `{}`, false},
		"no tool that runs code":         {waiting, direct, `{"undefined_server_tool":1}`, true},
		"answered in the next answer":    {answered, filtering, `{}`, false},
		"answered, its tool gone since":  {answered, direct, `{}`, false},
		"the conversation went on since": {wentOn, filtering, `{"waiting_server_tool":1}`, false},
	} {
		t.Run(name, func(t *testing.T) {
			var messages []*js.Object
			for _, m := range list(parsed(t, "["+c.messages+"]")) {
				messages = append(messages, object(m))
			}
			_, repairs := repairMessages(messages, claude.CallableToolNames(list(parsed(t, c.tools))))
			if got := string(js.Stringify(repairs)); got != c.repairs {
				t.Errorf("repairs %s, want %s", got, c.repairs)
			}
			if got := isUnexpectedRepair(repairs); got != c.unexpected {
				t.Errorf("unexpected %v, want %v", got, c.unexpected)
			}
		})
	}
}
