package claude

// The vectors of backend/tools/vectors/claude.ts. Those that need rows run on a
// database of their own beside the one of the comparison runs
// (PARITY_DATABASE_URL), and are skipped when there is none.

import (
	"context"
	"errors"
	"io"
	"math"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/outbound"
)

const u1 = "00000000-0000-4000-8000-000000000001"

func vectorsFile(t *testing.T) *js.Object {
	data, err := os.ReadFile("testdata/vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	v, err := js.Parse(data)
	if err != nil {
		t.Fatal(err)
	}
	return v.(*js.Object)
}

func list(v any) []any  { a, _ := v.([]any); return a }
func only(v any) any    { return list(v)[0] }
func text(v any) string { return string(js.Stringify(v)) }
func stringsOf(v any) []string {
	out := []string{}
	for _, item := range list(v) {
		out = append(out, str(item))
	}
	return out
}

func same(t *testing.T, what string, got, want any) {
	t.Helper()
	g, w := text(got), text(want)
	// What JSON.parse read back has the same text for the same value.
	parsed, err := js.Parse([]byte(g))
	if err != nil || text(parsed) != w {
		t.Errorf("%s\n got %s\nwant %s", what, g, w)
	}
}

func setup(t *testing.T) {
	t.Helper()
	lookup := func(env map[string]string) func(string) (string, bool) {
		return func(name string) (string, bool) { v, ok := env[name]; return v, ok }
	}
	env := map[string]string{
		"ANTHROPIC_CUSTOM_HEADERS": "x-custom: one\nno colon\n x-other :two: three ",
		"ANTHROPIC_API_KEY":        "sk-ant-vectors", "OPENROUTER_API_KEY": "sk-or-vectors",
		"CLAUDE_MODEL": "claude-opus-5-5", "CLAUDE_EFFORT": "medium",
		"CLAUDE_DEFAULT_USER_BUDGET_USD":   "10",
		"CLAUDE_GLOBAL_MONTHLY_BUDGET_USD": "100",
	}
	app.Start(config.Load(lookup(env)), nil)
}

// database creates and migrates a database for this run and starts the app on it.
func database(t *testing.T) *db.DB {
	t.Helper()
	admin := os.Getenv("PARITY_DATABASE_URL")
	if admin == "" {
		admin = "postgres://parity:parity@localhost:55432/parity"
	}
	ctx := context.Background()
	open := func(url string) (*db.DB, error) {
		d, err := db.Open(ctx, config.Load(func(name string) (string, bool) {
			return url, name == "DATABASE_URL"
		}).Database)
		if err == nil {
			err = d.Ping(ctx)
		}
		return d, err
	}
	server, err := open(admin)
	if err != nil {
		t.Skipf("no database: %v", err)
	}
	name := "claude_replay_" + strconv.Itoa(os.Getpid())
	run := func(d *db.DB, sql string) {
		t.Helper()
		if _, err := db.Exec(ctx, d, db.Raw(sql)); err != nil {
			t.Fatalf("%s: %v", sql, err)
		}
	}
	run(server, `CREATE DATABASE "`+name+`"`)
	d, err := open(regexp.MustCompile(`/[^/]*$`).ReplaceAllString(admin, "/"+name))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		d.Close()
		run(server, `DROP DATABASE "`+name+`" WITH (FORCE)`)
		server.Close()
	})
	files, err := filepath.Glob("../../../drizzle/*.sql")
	if err != nil || len(files) == 0 {
		t.Fatal("no migrations", err)
	}
	for _, file := range files {
		sql, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		run(d, string(sql))
	}
	app.Start(app.Config(), d)
	return d
}

func reset(t *testing.T, statements any) {
	t.Helper()
	ctx := context.Background()
	all := append([]string{`TRUNCATE users, claude_usage, claude_access, app_settings, ai_models, user_preferences, ai_tasks CASCADE`},
		stringsOf(statements)...)
	for _, statement := range all {
		if _, err := db.Exec(ctx, app.DB(), db.Raw(statement)); err != nil {
			t.Fatalf("%s: %v", statement, err)
		}
	}
	ReplaceCatalog(nil)
	InvalidateModelCatalog()
	resetPauses()
}

func resetPauses() {
	pauses.Lock()
	defer pauses.Unlock()
	clear(pauses.until)
}

func usageRows(t *testing.T) []any {
	t.Helper()
	rows, err := db.All[string](context.Background(), app.DB(), db.Raw(`
		SELECT json_build_object('user', user_id, 'feature', feature, 'model', model, 'status', status,
			'tokens', json_build_array(input_tokens, output_tokens, cache_read_input_tokens, cache_creation_input_tokens),
			'reserved', reserved_usd::text, 'cost', cost_usd::text, 'error', error_code, 'request', request_id,
			'task', ai_task_id, 'conversation', chat_conversation_id, 'settled', settled_at IS NOT NULL)::text AS row
		FROM claude_usage ORDER BY created_at, id`))
	if err != nil {
		t.Fatal(err)
	}
	out := []any{}
	for _, row := range rows {
		v, err := js.Parse([]byte(row))
		if err != nil {
			t.Fatal(err)
		}
		out = append(out, v)
	}
	return out
}

func orNil[T comparable](v T) any {
	var zero T
	if v == zero {
		return nil
	}
	return v
}

func failureOf(err error) *js.Object {
	var api *APIError
	var gate *GateError
	switch {
	case errors.As(err, &api):
		var detail, after any
		if api.Detail != nil {
			detail = js.NewObject("type", api.Detail.Type, "message", api.Detail.Message)
		}
		if api.RetryAfterMs != nil {
			after = *api.RetryAfterMs
		}
		return js.NewObject("class", "api", "kind", api.Kind, "status", orNil(api.Status), "requestId", orNil(api.RequestID),
			"retryable", api.Retryable, "topic", orNil(api.Topic), "retryAfterMs", after, "detail", detail, "message", api.Error())
	case errors.As(err, &gate):
		var required any
		if gate.RequiredUSD != nil {
			required = *gate.RequiredUSD
		}
		return js.NewObject("class", "gate", "code", gate.Code, "requiredUsd", required)
	case errors.Is(err, ErrAborted):
		return js.NewObject("class", "aborted")
	case errors.Is(err, ErrProcessorChanged):
		return js.NewObject("class", "processor")
	}
	return js.NewObject("class", "other")
}

func outcome(value any, err error) *js.Object {
	if err != nil {
		return js.NewObject("error", failureOf(err))
	}
	return js.NewObject("ok", value)
}

// fake answers each request with the next reply, byte for byte as the recorder did.
type fake struct {
	mu       sync.Mutex
	replies  []any
	requests []any
}

var ignored = regexp.MustCompile(`^(host|connection|content-length|accept-encoding|user-agent|x-stainless-.*|x-parity-host)$`)

func (f *fake) serve(w http.ResponseWriter, r *http.Request) {
	body, _ := io.ReadAll(r.Body)
	names := []string{}
	for name := range r.Header {
		if !ignored.MatchString(strings.ToLower(name)) {
			names = append(names, name)
		}
	}
	slices.SortFunc(names, func(a, b string) int { return strings.Compare(strings.ToLower(a), strings.ToLower(b)) })
	headers := []any{}
	for _, name := range names {
		headers = append(headers, []any{strings.ToLower(name), r.Header.Get(name)})
	}
	f.mu.Lock()
	f.requests = append(f.requests, js.NewObject("method", r.Method, "path", r.URL.RequestURI(), "headers", headers, "body", string(body)))
	reply := js.NewObject("status", 503.0, "body", "no reply left")
	if len(f.replies) > 0 {
		reply, f.replies = f.replies[0].(*js.Object), f.replies[1:]
	}
	f.mu.Unlock()

	conn, buffer, err := w.(http.Hijacker).Hijack()
	if err != nil {
		panic(err)
	}
	defer conn.Close()
	if reply.Get("drop") == true {
		return
	}
	status := 200
	if s, ok := reply.Get("status").(float64); ok {
		status = int(s)
	}
	head := "HTTP/1.1 " + strconv.Itoa(status) + " X\r\n"
	if headers, ok := reply.Get("headers").(*js.Object); ok {
		headers.Each(func(k string, v any) { head += k + ": " + str(v) + "\r\n" })
	}
	head += "connection: close\r\n"
	write := func(s string) {
		buffer.WriteString(s)
		buffer.Flush()
	}
	chunks, chunked := reply.Get("chunks").([]any)
	if !chunked {
		body := str(reply.Get("body"))
		write(head + "content-length: " + strconv.Itoa(len(body)) + "\r\n\r\n" + body)
		return
	}
	write(head + "transfer-encoding: chunked\r\n\r\n")
	for _, chunk := range chunks {
		time.Sleep(2 * time.Millisecond)
		write(strconv.FormatInt(int64(len(str(chunk))), 16) + "\r\n" + str(chunk) + "\r\n")
	}
	if reply.Get("hang") == true {
		// Until the client gives up.
		_ = conn.SetReadDeadline(time.Now().Add(5 * time.Second))
		_, _ = buffer.Read(make([]byte, 1))
		return
	}
	time.Sleep(5 * time.Millisecond)
	if reply.Get("cut") != true {
		write("0\r\n\r\n")
	}
}

func callOptions(o *js.Object) CallOptions {
	params := o.Get("params").(*js.Object)
	maxTokens, _ := o.Get("maxTokens").(float64)
	return CallOptions{
		UserID: str(o.Get("userId")), Feature: str(o.Get("feature")), Model: str(o.Get("model")),
		AITaskID: str(o.Get("aiTaskId")), ImageCount: int(numOrZero(o.Get("imageCount"))), MaxTokens: int(maxTokens),
		Params: CallParams{System: list(params.Get("system")), Tools: list(params.Get("tools")),
			Messages: list(params.Get("messages")), Container: str(params.Get("container"))},
	}
}

func testCalls(t *testing.T, cases []any) {
	upstream := &fake{}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	server := &http.Server{Handler: http.HandlerFunc(upstream.serve)}
	go server.Serve(listener)
	defer server.Close()
	if err := outbound.Redirect("http://" + listener.Addr().String()); err != nil {
		t.Fatal(err)
	}
	for _, item := range cases {
		c := item.(*js.Object)
		t.Run(str(c.Get("name")), func(t *testing.T) {
			reset(t, c.Get("setup"))
			upstream.mu.Lock()
			upstream.replies, upstream.requests = list(c.Get("replies")), []any{}
			upstream.mu.Unlock()
			events := []any{}
			o := callOptions(c.Get("options").(*js.Object))
			if stream, ok := c.Get("stream").(*js.Object); ok {
				o.Stream = &StreamOptions{
					Idle:  time.Duration(numOrZero(stream.Get("idleMs"))) * time.Millisecond,
					Total: time.Duration(numOrZero(stream.Get("totalMs"))) * time.Millisecond,
					Handlers: Handlers{
						OnText: func(delta string) { events = append(events, []any{"text", delta}) },
						OnBlock: func(block any) {
							sent, err := js.Parse(js.Stringify(block))
							if err != nil {
								t.Error(err)
							}
							events = append(events, []any{"block", sent})
						},
					},
				}
			}
			signal, cancel := context.WithCancel(context.Background())
			defer cancel()
			switch abort := c.Get("abort").(type) {
			case string:
				cancel()
				o.Signal = signal
			case float64:
				time.AfterFunc(time.Duration(abort)*time.Millisecond, cancel)
				o.Signal = signal
			}
			response, err := Call(context.Background(), o)
			var value any
			if err == nil {
				message := js.NewObject()
				response.Message.Each(func(k string, v any) {
					if k != "_request_id" {
						message.Set(k, v)
					}
				})
				value = js.NewObject("message", message, "requestId", response.RequestID)
			}
			same(t, "result", outcome(value, err), c.Get("result"))
			upstream.mu.Lock()
			requests := upstream.requests
			upstream.mu.Unlock()
			same(t, "requests", requests, c.Get("requests"))
			same(t, "events", events, c.Get("events"))
			same(t, "rows", usageRows(t), c.Get("rows"))
		})
	}
}

func testGates(t *testing.T, cases []any) {
	ctx := context.Background()
	chat := GateMinimum{Feature: ChatModels, Cost: func(model string) float64 {
		return MaxCallCostUSD(model, 65_000, 8000, ServerToolAllowance{})
	}}
	states := func(all []GateState) []any {
		out := []any{}
		for _, s := range all {
			o := js.NewObject("available", s.Available, "remainingUsd", s.RemainingUSD, "blockedBy", orNil(s.BlockedBy))
			if s.Model != "" {
				o.Set("model", s.Model).Set("providers", s.Providers)
			}
			out = append(out, o)
		}
		return out
	}
	for i, item := range cases {
		c := item.(*js.Object)
		t.Run("gates "+strconv.Itoa(i), func(t *testing.T) {
			reset(t, c.Get("setup"))
			same(t, "allowed", outcome(nil, AssertAllowed(ctx, u1)), c.Get("allowed"))
			same(t, "gates", outcome(nil, AssertGates(ctx, u1)), c.Get("gates"))
			all, err := GateStatesFor(ctx, u1, []GateMinimum{MinTaskCall, chat})
			same(t, "states", outcome(states(all), err), c.Get("states"))
			headroom, err := HeadroomOf(ctx, u1)
			same(t, "headroom", outcome(js.NewObject("available", headroom.Available, "remainingUsd", headroom.RemainingUSD), err), c.Get("headroom"))
			same(t, "capability", CapabilitySafe(ctx, u1), c.Get("capability"))
			options, err := LoadAssistantOptions(ctx, u1)
			if err != nil {
				t.Fatal(err)
			}
			same(t, "options", js.NewObject("researchNutrients", options.ResearchNutrients, "webResearch", options.WebResearch,
				"realServings", options.RealServings, "createFoods", options.CreateFoods), c.Get("options"))
			spend, err := MonthSpendByProvider(ctx, app.DB())
			if err != nil {
				t.Fatal(err)
			}
			same(t, "spend", spend, c.Get("spend"))
		})
	}
}

func pricingObject(p Pricing) *js.Object {
	return js.NewObject("input", p.Input, "output", p.Output, "cacheWrite", p.CacheWrite, "cacheRead", p.CacheRead)
}

func choiceOf(v any) *ModelChoice {
	o, ok := v.(*js.Object)
	if !ok {
		return nil
	}
	pointer := func(v any) *string {
		if s, ok := v.(string); ok {
			return &s
		}
		return nil
	}
	return &ModelChoice{pointer(o.Get("model")), stringsOf(o.Get("fallbackModels")),
		pointer(o.Get("taskModel")), stringsOf(o.Get("taskFallbackModels"))}
}

func testModels(t *testing.T, v *js.Object) {
	ctx := context.Background()
	reset(t, only(v.Get("calls")).(*js.Object).Get("setup"))
	if err := LoadModelCatalog(ctx); err != nil {
		t.Fatal(err)
	}
	for _, item := range list(v.Get("lists")) {
		c := item.(*js.Object)
		choice := choiceOf(c.Get("choice"))
		got := ModelList(choice, str(c.Get("feature")), stringsOf(c.Get("defaults")))
		ids := ListedIDs(choice)
		if ids == nil {
			ids = []string{}
		}
		// The original lists an id it does not have as "", as does the port.
		want := stringsOf(c.Get("ids"))
		if choice != nil && !slices.Equal(ids, want) && !slices.Equal(withoutEmpty(ids), withoutEmpty(want)) {
			t.Errorf("listed ids %v, want %v", ids, want)
		}
		same(t, "list "+text(c), []any{got, UsableModels(got), LeadingModel(got)},
			[]any{c.Get("list"), c.Get("usable"), c.Get("leading")})
	}
	for _, item := range list(v.Get("supports")) {
		c := item.(*js.Object)
		id := str(c.Get("id"))
		support := SupportOf(id)
		var window any
		if support.ContextLength != nil {
			window = *support.ContextLength
		}
		usage := js.NewObject("input_tokens", 150_000.0, "output_tokens", 9_999.0,
			"cache_creation_input_tokens", 70_000.0, "cache_read_input_tokens", 33.0,
			"server_tool_use", js.NewObject("web_search_requests", 2.0, "web_fetch_requests", 1.0))
		var fetch any
		if tool := WebFetchTool(id, 2); tool != nil {
			fetch = tool
		}
		got := js.NewObject("id", id,
			"support", js.NewObject("images", support.Images, "tools", support.Tools, "contextLength", window),
			"usable", IsModelUsable(id, true), "selectable", IsSelectableModel(id), "label", ModelLabel(id),
			"search", WebSearchTool(id, 3), "fetch", fetch, "tools", ServerTools(id, 1, 0),
			"task", TaskServerTools(id, true), "plain", TaskServerTools(id, false),
			"pricing", []any{pricingObject(PricingFor(id, 0)), pricingObject(PricingFor(id, 300_000))},
			"price", PriceUsage(id, usageOf(usage)),
			"max", []any{MaxCallCostUSD(id, 1000, 100, ServerToolAllowance{}),
				MaxCallCostUSD(id, 190_000, 8000, ServerToolAllowance{WebSearches: 5, WebFetches: 3, WebFetchTokens: 30_000})})
		same(t, "support "+id, got, c)
	}
	if !RejectWebFetch() || RejectWebFetch() || !IsWebFetchRejected() {
		t.Error("the first rejection only says so")
	}
	same(t, "after rejection", TaskServerTools("claude-opus-5-5", true), only(v.Get("afterRejection")))
	webFetchRejected.Store(false)
	AcceptWebFetch()
	if !IsWebFetchAccepted() {
		t.Error("not accepted")
	}

	testRoutes(t, list(v.Get("routes")))
}

func withoutEmpty(ids []string) []string {
	return slices.DeleteFunc(slices.Clone(ids), func(id string) bool { return id == "" })
}

func errorOf(f *js.Object) error {
	switch str(f.Get("class")) {
	case "gate":
		return &GateError{Code: str(f.Get("code"))}
	case "api":
		e := &APIError{Kind: str(f.Get("kind")), Status: int(numOrZero(f.Get("status"))),
			Retryable: f.Get("retryable") == true, Topic: str(f.Get("topic"))}
		if ms, ok := f.Get("retryAfterMs").(float64); ok {
			e.RetryAfterMs = &ms
		}
		return e
	}
	return ErrAborted
}

func testRoutes(t *testing.T, cases []any) {
	routeList := []string{"claude-opus-5-5", "openrouter:acme/one", "claude-sonnet-5-5", "openrouter:acme/blind"}
	resetPauses()
	for i, item := range cases {
		c := item.(*js.Object)
		photos := c.Get("photos") == true
		if c.Get("keep") != true {
			resetPauses()
		}
		steps := []any{}
		route, err := NewModelRoute(stringsOf(c.Get("list")), "chat", photos)
		if err == nil {
			steps = append(steps, js.NewObject("model", route.Model()))
			for _, raw := range list(c.Get("steps"))[1:] {
				step := raw.(*js.Object)
				if step.Get("succeeded") == true {
					route.Succeeded()
					steps = append(steps, step)
					continue
				}
				f := step.Get("failure").(*js.Object)
				failed := errorOf(f)
				hasNext := route.HasNext(failed)
				next, err := route.Next(failed)
				if err != nil {
					steps = append(steps, js.NewObject("failure", f, "hasNext", hasNext, "error", failureOf(err), "model", route.Model()))
				} else {
					steps = append(steps, js.NewObject("failure", f, "hasNext", hasNext, "model", next))
				}
			}
		}
		var created any = true
		same(t, "route "+strconv.Itoa(i), []any{outcome(created, err), steps, ModelOrder(routeList, photos)},
			[]any{c.Get("created"), c.Get("steps"), c.Get("order")})
		if t.Failed() {
			return
		}
	}
}

func TestPure(t *testing.T) {
	setup(t)
	v := vectorsFile(t)

	texts := only(v.Get("texts")).(*js.Object)
	same(t, "serving", []any{ServingGuidance(true), ServingGuidance(false)}, texts.Get("serving"))
	same(t, "unknown", UnknownGuidance, texts.Get("unknown"))
	for _, item := range list(texts.Get("research")) {
		c := item.(*js.Object)
		in := c.Get("input").(*js.Object)
		caps := in.Get("capabilities").(*js.Object)
		same(t, "research "+text(in), ResearchGuidance(ResearchInput{
			ResearchNutrients: in.Get("researchNutrients") == true,
			Capabilities: GuidanceCapabilities{
				NutrientDatabase: caps.Get("nutrientDatabase") == true, SwissDatabase: caps.Get("swissDatabase") == true,
				WebSearch: caps.Get("webSearch") == true, WebFetch: caps.Get("webFetch") == true},
			DatabaseStep: "DB step.", SwissStep: "Swiss step.", Subject: "the food", Report: "your reply",
		}), c.Get("text"))
	}

	now := time.Date(2026, 3, 4, 5, 6, 7, 0, time.UTC)
	for _, item := range list(v.Get("retry")) {
		c := item.(*js.Object)
		headers := http.Header{}
		c.Get("headers").(*js.Object).Each(func(k string, value any) { headers.Set(k, strings.TrimSpace(str(value))) })
		var got any
		if ms := RetryAfterMs(headers, now); ms != nil {
			got = *ms
		}
		same(t, "retry "+text(c.Get("headers")), got, c.Get("ms"))
	}
	for _, item := range list(v.Get("scrub")) {
		c := item.(*js.Object)
		same(t, "scrub "+str(c.Get("input")), ScrubAPIErrorMessage(str(c.Get("input"))), c.Get("output"))
	}
	for _, item := range list(v.Get("details")) {
		c := item.(*js.Object)
		var got any
		if d := apiErrorDetail(c.Get("body")); d != nil {
			got = js.NewObject("type", d.Type, "message", d.Message)
		}
		same(t, "detail "+text(c.Get("body")), got, c.Get("detail"))
	}
	wrong := 0
	for _, item := range list(v.Get("partial")) {
		c := item.(*js.Object)
		input := str(c.Get("input"))
		got, err := partialParse(input)
		if failed := c.Get("failed") == true; failed != (err != nil) {
			t.Errorf("partial %q: error %v, want failure %v", input, err, failed)
			wrong++
		} else if want, ok := c.Get("output").(string); err == nil && ok && text(got) != want {
			t.Errorf("partial %q: got %s, want %s", input, text(got), want)
			wrong++
		}
		if wrong > 10 {
			break
		}
	}

	misc := only(v.Get("misc")).(*js.Object)
	for _, item := range list(misc.Get("toolUseIds")) {
		c := item.(*js.Object)
		same(t, "tool use id "+str(c.Get("id")), PortableToolUseID(str(c.Get("id"))), c.Get("portable"))
	}
	for _, item := range list(misc.Get("budgets")) {
		c := item.(*js.Object)
		var value *float64
		if n, ok := c.Get("value").(float64); ok {
			value = &n
		}
		if got := EffectiveUserBudgetUSD(value); math.Abs(got-num(c.Get("effective"))) != 0 {
			t.Errorf("budget %v: %v", text(c.Get("value")), got)
		}
	}
	for _, item := range list(misc.Get("allowance")) {
		c := item.(*js.Object)
		a := ServerToolAllowanceOf(list(c.Get("tools")))
		same(t, "allowance "+text(c.Get("tools")), js.NewObject("webSearches", a.WebSearches, "webFetches", a.WebFetches,
			"webFetchTokens", a.WebFetchTokens), c.Get("allowance"))
	}
	for _, item := range list(misc.Get("estimates")) {
		c := item.(*js.Object)
		p := c.Get("params").(*js.Object)
		got := EstimateInputTokens(CallParams{System: list(p.Get("system")), Tools: list(p.Get("tools")),
			Messages: list(p.Get("messages")), Container: str(p.Get("container"))}, 3)
		same(t, "estimate", got, c.Get("tokens"))
	}
}

func TestOnDatabase(t *testing.T) {
	setup(t)
	database(t)
	v := vectorsFile(t)
	t.Run("calls", func(t *testing.T) { testCalls(t, list(v.Get("calls"))) })
	t.Run("gates", func(t *testing.T) { testGates(t, list(v.Get("gates"))) })
	t.Run("stale", func(t *testing.T) {
		c := only(v.Get("stale")).(*js.Object)
		reset(t, c.Get("setup"))
		count, err := AbandonStaleReservations(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		same(t, "count", count, c.Get("count"))
		same(t, "rows", usageRows(t), c.Get("rows"))
	})
	t.Run("models", func(t *testing.T) { testModels(t, v) })
}

func TestStreamTotal(t *testing.T) {
	for tokens, minutes := range map[float64]float64{16_000: 10, 32_000: 15, 64_000: 30, 128_000: 60} {
		if got := streamTotal(tokens).Minutes(); got != minutes {
			t.Errorf("%v tokens: %v minutes, want %v", tokens, got, minutes)
		}
	}
}
