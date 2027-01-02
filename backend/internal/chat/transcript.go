package chat

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"slices"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/claude"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/tasks"
)

// field is block.key of a value that may be no object.
func field(block any, key string) any {
	if o := object(block); o != nil {
		return o.Get(key)
	}
	return js.Undef
}

// rawMessage is a RawMessage, a turn of the transcript as the API takes it,
// except that a photo is stored as a reference to its upload.
type rawMessage struct {
	role       string
	content    []any
	imageBytes int
}

func loadRaw(ctx context.Context, q db.Q, conversationID string) ([]rawMessage, error) {
	rows, err := db.All[struct {
		Role    string `db:"role"`
		Content string `db:"content"`
	}](ctx, q, db.F("select role, content from chat_raw_messages where conversation_id = ? order by position asc", conversationID))
	if err != nil {
		return nil, err
	}
	out := make([]rawMessage, len(rows))
	for i, row := range rows {
		content, err := js.Parse([]byte(row.Content))
		if err != nil {
			return nil, err
		}
		out[i] = rawMessage{role: row.Role, content: list(content)}
	}
	return out, nil
}

func appendRaw(ctx context.Context, q db.Q, conversationID string, runID *string, messages []rawMessage) error {
	for _, m := range messages {
		content := string(js.Stringify(m.content))
		if _, err := db.Exec(ctx, q, db.F(`
			INSERT INTO "chat_raw_messages" (conversation_id, position, role, content, run_id, bytes, image_bytes)
			SELECT ?, coalesce(max(position), -1) + 1, ?, ?, ?, ?, ?
			FROM "chat_raw_messages" WHERE conversation_id = ?
		`, conversationID, m.role, content, runID, len(content), m.imageBytes, conversationID)); err != nil {
			return err
		}
	}
	return nil
}

type transcriptBytes struct {
	Bytes      float64 `db:"bytes"`
	ImageBytes float64 `db:"image_bytes"`
}

func transcriptSize(ctx context.Context, q db.Q, conversationID string) (transcriptBytes, error) {
	row, err := db.One[transcriptBytes](ctx, q, db.F(
		"select coalesce(sum(bytes), 0) as bytes, coalesce(sum(image_bytes), 0) as image_bytes from chat_raw_messages where conversation_id = ?",
		conversationID))
	if err != nil || row == nil {
		return transcriptBytes{}, err
	}
	return *row, nil
}

func blockType(block any) string { return str(field(block, "type")) }

func toolUsesOf(content []any) []*js.Object {
	var out []*js.Object
	for _, block := range content {
		if o := object(block); o != nil && o.Get("type") == "tool_use" {
			out = append(out, o)
		}
	}
	return out
}

// danglingToolUses are the tool calls of the last assistant turn that no
// tool_result answers yet.
func danglingToolUses(raw []rawMessage) []*js.Object {
	if len(raw) == 0 || raw[len(raw)-1].role != "assistant" {
		return nil
	}
	return toolUsesOf(raw[len(raw)-1].content)
}

// currentTurnStart is where the turn being answered starts: right after the
// last user message that is more than tool results.
func currentTurnStart(raw []rawMessage) int {
	for position := len(raw) - 1; position >= 0; position-- {
		m := raw[position]
		if m.role == "user" && slices.ContainsFunc(m.content, func(b any) bool { return blockType(b) != "tool_result" }) {
			return position + 1
		}
	}
	return 0
}

func isThinking(block any) bool {
	kind := blockType(block)
	return kind == "thinking" || kind == "redacted_thinking"
}

func isStoredImage(block any) bool {
	o := object(block)
	if o == nil || o.Get("type") != "image" {
		return false
	}
	_, ok := o.Get("upload").(string)
	return ok
}

// hasReplayableContent says whether a turn says anything the API can replay: an
// assistant turn of only thinking does not.
func hasReplayableContent(m rawMessage) bool {
	return slices.ContainsFunc(m.content, func(b any) bool { return m.role != "assistant" || !isThinking(b) })
}

// holdsThinking says whether a turn from from up to (not including) to holds
// thinking.
func holdsThinking(raw []rawMessage, from, to int) bool {
	from, to = sliceBounds(len(raw), from, to)
	return slices.ContainsFunc(raw[from:to], func(m rawMessage) bool { return slices.ContainsFunc(m.content, isThinking) })
}

// sliceBounds are those of array.slice(from, to) with from and to not below 0.
func sliceBounds(n, from, to int) (int, int) {
	from, to = min(from, n), min(to, n)
	return from, max(from, to)
}

// hydrate is the transcript as the API takes it: stored image references become
// base64 images, and thinking blocks of turns before stripBefore (bound to an
// earlier prompt of the conversation) are left out. A turn left empty is
// skipped; the API joins the user turns around it. images caches the photos of
// one run.
func hydrate(ctx context.Context, userID string, raw []rawMessage, images map[string]*string, stripBefore int) ([]*js.Object, int, error) {
	var missing []string
	for _, m := range raw {
		for _, block := range m.content {
			if !isStoredImage(block) {
				continue
			}
			upload := str(object(block).Get("upload"))
			if _, ok := images[upload]; !ok && !slices.Contains(missing, upload) {
				missing = append(missing, upload)
			}
		}
	}
	if len(missing) > 0 {
		urls := make([]string, len(missing))
		for i, upload := range missing {
			urls[i] = "/uploads/" + upload
		}
		loaded, err := tasks.LoadPhotos(ctx, userID, urls)
		if err != nil {
			return nil, 0, err
		}
		for i, upload := range missing {
			images[upload] = loaded[i]
		}
	}
	imageCount := 0
	messages := []*js.Object{}
	for position, m := range raw {
		photo := 0
		kept := m.content
		if position < stripBefore {
			kept = slices.DeleteFunc(slices.Clone(m.content), isThinking)
		}
		if len(kept) == 0 {
			continue
		}
		content := make([]any, len(kept))
		for i, block := range kept {
			if !isStoredImage(block) {
				content[i] = block
				continue
			}
			photo++
			data := images[str(object(block).Get("upload"))]
			if data == nil || *data == "" {
				content[i] = js.NewObject("type", "text", "text", "Photo "+js.NumberString(float64(photo))+" is unavailable.")
				continue
			}
			imageCount++
			content[i] = js.NewObject("type", "image", "source",
				js.NewObject("type", "base64", "media_type", "image/webp", "data", *data))
		}
		messages = append(messages, js.NewObject("role", m.role, "content", content))
	}
	return messages, imageCount, nil
}

const missingToolResult = "Outcome unknown: no result was recorded for this call. Check the data before retrying."

// historyRepairs counts what repairMessages changed.
type historyRepairs struct{ counts *js.Object }

func (r historyRepairs) count(kind string, times int) {
	if times > 0 {
		had, _ := r.counts.Get(kind).(float64)
		r.counts.Set(kind, had+float64(times))
	}
}

// isUnexpectedRepair is whether a repair says that something went wrong. A
// server tool call is left waiting whenever a run is stopped, fails or is
// overtaken by a new message beside it, and the stored history keeps it, so
// every later run drops it again.
func isUnexpectedRepair(repairs *js.Object) bool {
	return slices.ContainsFunc(repairs.Keys(), func(kind string) bool { return kind != "waiting_server_tool" })
}

// historyTurn is a turn under repair; content is a list of blocks or a string.
type historyTurn struct {
	message *js.Object
	content any
}

func (t *historyTurn) role() string { return str(t.message.Get("role")) }

func (t *historyTurn) blocks() []any {
	if text, ok := t.content.(string); ok {
		if text == "" {
			return []any{}
		}
		return []any{js.NewObject("type", "text", "text", text)}
	}
	return list(t.content)
}

func answeredID(block any) (string, bool) {
	id, ok := field(block, "tool_use_id").(string)
	return id, ok
}

func sameText(v any) bool {
	text, ok := v.(string)
	return !ok || wellFormedText(text) == text
}

// wellFormedResult returns block itself when it has no lone surrogate.
func wellFormedResult(block *js.Object) *js.Object {
	switch content := block.Get("content").(type) {
	case string:
		if !sameText(content) {
			return block.Clone().Set("content", wellFormedText(content))
		}
	case []any:
		changed := false
		parts := make([]any, len(content))
		for i, raw := range content {
			parts[i] = raw
			part := object(raw)
			if part == nil || part.Get("type") != "text" || sameText(part.Get("text")) {
				continue
			}
			changed = true
			parts[i] = part.Clone().Set("text", wellFormedText(str(part.Get("text"))))
		}
		if changed {
			return block.Clone().Set("content", parts)
		}
	}
	return block
}

func cleanBlocks(blocks []any, repairs historyRepairs) []any {
	out := []any{}
	for _, raw := range blocks {
		block := object(raw)
		switch field(raw, "type") {
		case "text":
			if block.Get("text") == "" {
				repairs.count("empty_text", 1)
				continue
			}
			if sameText(block.Get("text")) {
				out = append(out, raw)
				continue
			}
			repairs.count("lone_surrogate", 1)
			out = append(out, block.Clone().Set("text", wellFormedText(str(block.Get("text")))))
		case "tool_result":
			fixed := wellFormedResult(block)
			if fixed != block {
				repairs.count("lone_surrogate", 1)
			}
			out = append(out, fixed)
		default:
			out = append(out, raw)
		}
	}
	return out
}

func groupsOf(turns []*historyTurn) [][]*historyTurn {
	var groups [][]*historyTurn
	for _, t := range turns {
		if n := len(groups); n > 0 && groups[n-1][0].role() == t.role() {
			groups[n-1] = append(groups[n-1], t)
		} else {
			groups = append(groups, []*historyTurn{t})
		}
	}
	return groups
}

func blocksOfGroup(group []*historyTurn) []any {
	var out []any
	for _, t := range group {
		out = append(out, t.blocks()...)
	}
	return out
}

// answerCalls makes a user group answer exactly the client tool calls of the
// assistant group before it: one tool_result each, ahead of any other content.
// A call nothing answered gets an error result; a result for no call is
// dropped.
func answerCalls(group []*historyTurn, calls []string, repairs historyRepairs) bool {
	seen := map[string]bool{}
	var results []any
	dropped, ordered, other := 0, true, false
	for _, block := range blocksOfGroup(group) {
		if blockType(block) != "tool_result" {
			other = true
			continue
		}
		id, ok := answeredID(block)
		if !ok || !slices.Contains(calls, id) || seen[id] {
			dropped++
			continue
		}
		if other {
			ordered = false
		}
		seen[id] = true
		results = append(results, block)
	}
	var missing []string
	for _, id := range calls {
		if !seen[id] {
			missing = append(missing, id)
		}
	}
	if dropped == 0 && ordered && len(missing) == 0 {
		return false
	}
	repairs.count("orphan_tool_result", dropped)
	if !ordered {
		repairs.count("tool_result_order", 1)
	}
	repairs.count("missing_tool_result", len(missing))
	answers := append([]any{}, results...)
	for _, id := range missing {
		answers = append(answers, js.NewObject("type", "tool_result", "tool_use_id", id, "content", missingToolResult, "is_error", true))
	}
	for i, t := range group {
		rest := []any{}
		for _, block := range t.blocks() {
			if blockType(block) != "tool_result" {
				rest = append(rest, block)
			}
		}
		if i == 0 {
			t.content = append(slices.Clone(answers), rest...)
		} else {
			t.content = rest
		}
	}
	return true
}

// dropStuckServerCalls drops a server tool call still waiting for the API to
// run it that can no longer be resumed: by a last user turn of only tool results
// and with its tool still in the request. The result of a resumed call opens the
// next assistant turn, so a call is answered by a result anywhere in the
// history.
func dropStuckServerCalls(group []*historyTurn, later [][]*historyTurn, answered, tools map[string]bool, repairs historyRepairs) bool {
	blocks := blocksOfGroup(group)
	followed := len(later) > 1 ||
		slices.ContainsFunc(blocksOfGroup(later[0]), func(b any) bool { return blockType(b) != "tool_result" })
	stuck := js.NewObject()
	for _, raw := range blocks {
		block := object(raw)
		if blockType(raw) != "server_tool_use" || answered[str(block.Get("id"))] {
			continue
		}
		if followed {
			stuck.Set(str(block.Get("id")), "waiting_server_tool")
		} else if tools != nil && !tools[str(block.Get("name"))] {
			stuck.Set(str(block.Get("id")), "undefined_server_tool")
		}
	}
	if stuck.Len() == 0 {
		return false
	}
	for _, t := range group {
		kept := []any{}
		for _, block := range t.blocks() {
			if blockType(block) != "server_tool_use" || !stuck.Has(str(object(block).Get("id"))) {
				kept = append(kept, block)
			}
		}
		t.content = kept
	}
	stuck.Each(func(_ string, kind any) { repairs.count(str(kind), 1) })
	return true
}

func pairTurns(turns []*historyTurn, tools map[string]bool, repairs historyRepairs) bool {
	groups := groupsOf(turns)
	answered := map[string]bool{}
	for _, block := range blocksOfGroup(turns) {
		if id, ok := answeredID(block); ok {
			answered[id] = true
		}
	}
	changed := false
	for i, group := range groups {
		if group[0].role() == "user" {
			if i == 0 {
				changed = answerCalls(group, nil, repairs) || changed
			}
			continue
		}
		if i+1 >= len(groups) {
			continue
		}
		next := groups[i+1]
		changed = dropStuckServerCalls(group, groups[i+1:], answered, tools, repairs) || changed
		var calls []string
		for _, block := range blocksOfGroup(group) {
			if blockType(block) == "tool_use" {
				calls = append(calls, str(object(block).Get("id")))
			}
		}
		changed = answerCalls(next, calls, repairs) || changed
	}
	return changed
}

func sameContent(content, original any) bool {
	if text, ok := content.(string); ok {
		was, isText := original.(string)
		return isText && was == text
	}
	a, ok := content.([]any)
	b, was := original.([]any)
	if !ok || !was || len(a) != len(b) {
		return false
	}
	for i := range a {
		if object(a[i]) != object(b[i]) {
			return false
		}
	}
	return true
}

// repairMessages is the rebuilt history as the Messages API accepts it. Each
// fix touches only what the API rejects, so a valid history passes unchanged
// (its thinking blocks keep the prefix they were made with), and the same
// history is always repaired the same way. tools are the names the request can
// run (claude.CallableToolNames).
func repairMessages(messages []*js.Object, tools map[string]bool) ([]*js.Object, *js.Object) {
	repairs := historyRepairs{js.NewObject()}
	turns := make([]*historyTurn, len(messages))
	for i, m := range messages {
		content := m.Get("content")
		if _, ok := content.(string); !ok {
			content = cleanBlocks(list(content), repairs)
		}
		turns[i] = &historyTurn{m, content}
	}
	empty := func(t *historyTurn) bool { return len(t.blocks()) == 0 }
	for range 4 {
		turns = slices.DeleteFunc(turns, empty)
		if !pairTurns(turns, tools, repairs) {
			break
		}
	}
	turns = slices.DeleteFunc(turns, empty)
	out := []*js.Object{}
	for _, t := range turns {
		if sameContent(t.content, t.message.Get("content")) {
			out = append(out, t.message)
		} else {
			out = append(out, t.message.Clone().Set("content", t.content))
		}
	}
	return out, repairs.counts
}

// promptSnapshot is the system prompt and tools a conversation replays, with
// the position of the transcript from which its thinking belongs to them.
type promptSnapshot struct {
	id           string
	system       []any
	tools        []any
	fromPosition int
}

func promptID(model string, system, tools []any) string {
	sum := sha256.Sum256(js.Stringify(js.NewObject("model", model, "system", system, "tools", tools)))
	return hex.EncodeToString(sum[:])
}

func buildPromptSnapshot(model string, options claude.AssistantOptions) *promptSnapshot {
	tools := append(slices.Clone(claude.TaskServerTools(model, options.WebResearch)), toolDefinitions()...)
	system := chatSystem(options, tools)
	return &promptSnapshot{id: promptID(model, system, tools), system: system, tools: tools}
}

// withoutWebFetch is the same prompt without web fetch, from fromPosition on
// (not stored yet).
func withoutWebFetch(model string, s *promptSnapshot, fromPosition int) *promptSnapshot {
	tools := slices.DeleteFunc(slices.Clone(s.tools), claude.IsWebFetchTool)
	return &promptSnapshot{id: promptID(model, s.system, tools), system: s.system, tools: tools, fromPosition: fromPosition}
}

// storePromptSnapshot makes s the prompt the conversation replays from its
// fromPosition on.
func storePromptSnapshot(ctx context.Context, q db.Q, conversationID, model string, s *promptSnapshot) error {
	if _, err := db.Exec(ctx, q, db.InsertInto(db.ChatPrompts, js.NewObject("id", s.id, "model", model,
		"system", string(js.Stringify(s.system)), "tools", string(js.Stringify(s.tools)))).
		Append(db.Raw(`on conflict ("id") do nothing`))); err != nil {
		return err
	}
	_, err := db.Exec(ctx, q, db.F("update chat_conversations set prompt_id = ?, prompt_from_position = ? where id = ?",
		s.id, s.fromPosition, conversationID))
	return err
}

// ensurePromptSnapshot is the prompt a conversation replays. It is frozen per
// conversation and model: thinking blocks are bound to the system prompt and
// tools they were produced with. A new model starts a new prompt at the current
// transcript length.
func ensurePromptSnapshot(ctx context.Context, conversation *db.ChatConversationsRow, model string, transcriptLength int) (*promptSnapshot, error) {
	promptID := ""
	if conversation.PromptID != nil {
		promptID = *conversation.PromptID
	}
	if promptID != "" {
		stored, err := db.One[db.ChatPromptsRow](ctx, app.DB(), db.F("select ? from chat_prompts where id = ?",
			columns(db.ChatPrompts), promptID))
		if err != nil {
			return nil, err
		}
		if stored != nil && stored.Model == model {
			system, err := js.Parse([]byte(stored.System))
			if err != nil {
				return nil, err
			}
			tools, err := js.Parse([]byte(stored.Tools))
			if err != nil {
				return nil, err
			}
			return &promptSnapshot{id: stored.ID, system: list(system), tools: list(tools), fromPosition: conversation.PromptFromPosition}, nil
		}
	}
	options, err := claude.LoadAssistantOptions(ctx, conversation.UserID)
	if err != nil {
		return nil, err
	}
	s := buildPromptSnapshot(model, options)
	if promptID != "" {
		s.fromPosition = transcriptLength
	}
	return s, storePromptSnapshot(ctx, app.DB(), conversation.ID, model, s)
}

// withCacheBreakpoints sets breakpoints on the last tool, the system prompt and
// the newest user turn (3 of 4).
func withCacheBreakpoints(s *promptSnapshot, messages []*js.Object) claude.CallParams {
	cached := func(v any) any {
		return object(v).Clone().Set("cache_control", js.NewObject("type", "ephemeral"))
	}
	lastCached := func(blocks []any) []any {
		out := slices.Clone(blocks)
		if len(out) > 0 {
			out[len(out)-1] = cached(out[len(out)-1])
		}
		return out
	}
	lastUser := -1
	for i, m := range messages {
		if m.Get("role") == "user" {
			lastUser = i
		}
	}
	out := make([]any, len(messages))
	for i, m := range messages {
		out[i] = m
		if content, ok := m.Get("content").([]any); ok && i == lastUser && len(content) > 0 {
			out[i] = m.Clone().Set("content", lastCached(content))
		}
	}
	return claude.CallParams{System: lastCached(s.system), Tools: lastCached(s.tools), Messages: out}
}
