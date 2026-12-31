package chat

// Restarts, leases, sweeps, the worker's limits, the event stream and requests
// at the same moment, on rows as a server leaves them. The database is one of
// its own beside the one of the comparison runs (PARITY_DATABASE_URL); the
// tests are skipped when there is none.

import (
	"context"
	"errors"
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
)

func exec(t *testing.T, sql string, args ...any) {
	t.Helper()
	if _, err := db.Exec(context.Background(), app.DB(), db.F(sql, args...)); err != nil {
		t.Fatalf("%s: %v", sql, err)
	}
}

func column(t *testing.T, sql string, args ...any) []string {
	t.Helper()
	rows, err := db.All[string](context.Background(), app.DB(), db.F(sql, args...))
	if err != nil {
		t.Fatalf("%s: %v", sql, err)
	}
	return rows
}

func one(t *testing.T, sql string, args ...any) string {
	t.Helper()
	return strings.Join(column(t, sql, args...), ",")
}

func database(t *testing.T) {
	t.Helper()
	admin := os.Getenv("PARITY_DATABASE_URL")
	if admin == "" {
		admin = "postgres://parity:parity@localhost:55432/parity"
	}
	env := map[string]string{
		"ANTHROPIC_API_KEY": "sk-ant-test", "CLAUDE_MODEL": "claude-opus-5-5",
		"CLAUDE_DEFAULT_USER_BUDGET_USD": "10", "CLAUDE_GLOBAL_MONTHLY_BUDGET_USD": "100",
	}
	load := func() *config.Config {
		return config.Load(func(key string) (string, bool) { v, ok := env[key]; return v, ok })
	}
	ctx := context.Background()
	open := func(url string) (*db.DB, error) {
		env["DATABASE_URL"] = url
		d, err := db.Open(ctx, load().Database)
		if err == nil {
			err = d.Ping(ctx)
		}
		return d, err
	}
	server, err := open(admin)
	if err != nil {
		t.Skipf("no database: %v", err)
	}
	name := "chat_test_" + strconv.Itoa(os.Getpid())
	app.Start(load(), server)
	exec(t, `DROP DATABASE IF EXISTS "`+name+`" WITH (FORCE)`)
	exec(t, `CREATE DATABASE "`+name+`"`)
	d, err := open(regexp.MustCompile(`/[^/]*$`).ReplaceAllString(admin, "/"+name))
	if err != nil {
		t.Fatal(err)
	}
	app.Start(load(), d)
	t.Cleanup(func() {
		d.Close()
		app.Start(app.Config(), server)
		exec(t, `DROP DATABASE "`+name+`" WITH (FORCE)`)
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
		if _, err := db.Exec(ctx, app.DB(), db.Raw(string(sql))); err != nil {
			t.Fatal(file, err)
		}
	}
	exec(t, `INSERT INTO app_settings (key, value) VALUES ('claude_enabled', 'true')`)
}

var ids int

func id() string {
	ids++
	return "00000000-0000-4000-8000-" + strconv.Itoa(100000000000+ids)
}

func user(t *testing.T) string {
	u := id()
	exec(t, `INSERT INTO users (id, locale) VALUES (?, 'en')`, u)
	exec(t, `INSERT INTO claude_access (user_id, enabled) VALUES (?, true)`, u)
	return u
}

type left struct{ user, conversation, message, answer, run, call string }

// leftRun is a conversation whose run has begun an answer, in the given status.
func leftRun(t *testing.T, status string) left {
	l := left{user: user(t), conversation: id(), message: id(), answer: id(), run: id(), call: id()}
	exec(t, `INSERT INTO chat_conversations (id, user_id, next_seq) VALUES (?, ?, 0)`, l.conversation, l.user)
	exec(t, `INSERT INTO chat_messages (id, conversation_id, user_id, role, status, parts) VALUES (?, ?, ?, 'user', 'completed', '[]')`,
		l.message, l.conversation, l.user)
	exec(t, `INSERT INTO chat_runs (id, conversation_id, user_id, user_message_id, status, lease_owner, heartbeat_at) VALUES (?, ?, ?, ?, ?, 'gone', now())`,
		l.run, l.conversation, l.user, l.message, status)
	exec(t, `INSERT INTO chat_messages (id, conversation_id, user_id, run_id, role, status, parts) VALUES (?, ?, ?, ?, 'assistant', 'in_progress', '[]')`,
		l.answer, l.conversation, l.user, l.run)
	exec(t, `UPDATE chat_runs SET assistant_message_id = ? WHERE id = ?`, l.answer, l.run)
	return l
}

func (l left) card(t *testing.T, expires string) {
	exec(t, `INSERT INTO chat_tool_calls (id, conversation_id, user_id, run_id, message_id, tool_use_id, tool_name, kind, input, action_status, part_index, expires_at)
		VALUES (?, ?, ?, ?, ?, 'toolu_1', 'delete_weight', 'confirm', '{}', 'pending', 0, now() + ?::interval)`,
		l.call, l.conversation, l.user, l.run, l.answer, expires)
}

func (l left) state(t *testing.T) string {
	return one(t, `SELECT status || coalesce('/' || reason, '') FROM chat_runs WHERE id = ?`, l.run)
}

func (l left) events(t *testing.T) string {
	return strings.Join(column(t, `SELECT type FROM chat_events WHERE conversation_id = ? ORDER BY seq`, l.conversation), " ")
}

// holdWorker fills the worker with runs that never end, so that what is woken
// stays in the queue.
func holdWorker(t *testing.T) (queued func() []string) {
	worker.Lock()
	for i := range config.MaxConcurrentChatRuns {
		worker.active["held"+strconv.Itoa(i)] = &activeRunState{userID: "held" + strconv.Itoa(i), cancel: func() {}, done: make(chan struct{})}
	}
	worker.Unlock()
	t.Cleanup(func() {
		worker.Lock()
		defer worker.Unlock()
		worker.queue = nil
		clear(worker.queued)
		clear(worker.active)
	})
	return func() []string {
		worker.Lock()
		defer worker.Unlock()
		out := []string{}
		for _, j := range worker.queue {
			out = append(out, j.runID)
		}
		return out
	}
}

func together(n int, f func(i int)) {
	start := make(chan struct{})
	var wait sync.WaitGroup
	for i := range n {
		wait.Add(1)
		go func() {
			defer wait.Done()
			<-start
			f(i)
		}()
	}
	close(start)
	wait.Wait()
}

func code(err error) string {
	var refused *RequestError
	if errors.As(err, &refused) {
		return refused.Code
	}
	if err != nil {
		return err.Error()
	}
	return "ok"
}

func TestDatabase(t *testing.T) {
	database(t)
	ctx := context.Background()

	t.Run("sweep", func(t *testing.T) {
		queued := holdWorker(t)
		stale, silent, fresh, here := leftRun(t, "running"), leftRun(t, "running"), leftRun(t, "running"), leftRun(t, "running")
		exec(t, `UPDATE chat_runs SET heartbeat_at = now() - interval '61 seconds' WHERE id IN (?, ?)`, stale.run, here.run)
		exec(t, `UPDATE chat_runs SET heartbeat_at = NULL WHERE id = ?`, silent.run)
		exec(t, `UPDATE chat_runs SET heartbeat_at = now() - interval '55 seconds' WHERE id = ?`, fresh.run)
		worker.Lock()
		worker.active[here.run] = &activeRunState{userID: here.user, cancel: func() {}, done: make(chan struct{})}
		worker.Unlock()
		expired, open, waiting := leftRun(t, "awaiting_confirmation"), leftRun(t, "awaiting_confirmation"), leftRun(t, "queued")
		expired.card(t, "-1 minute")
		open.card(t, "1 minute")
		behind := leftRun(t, "completed")
		exec(t, `INSERT INTO chat_queued_messages (id, conversation_id, user_id, text, context) VALUES (?, ?, ?, 'next', '{}')`,
			id(), behind.conversation, behind.user)
		exec(t, `INSERT INTO chat_events (conversation_id, seq, type, payload, created_at) VALUES
			(?, 100, 'text_delta', '{}', now() - interval '25 hours'), (?, 101, 'text_delta', '{}', now() - interval '23 hours'),
			(?, 102, 'error', '{}', now() - interval '25 hours')`, behind.conversation, behind.conversation, behind.conversation)
		exec(t, `INSERT INTO chat_message_log (user_id, created_at) VALUES (?, now() - interval '47 hours'), (?, now() - interval '49 hours')`,
			behind.user, behind.user)

		if err := Sweep(ctx); err != nil {
			t.Fatal(err)
		}
		for name, want := range map[*left]string{
			&stale: "interrupted/server_restart", &silent: "interrupted/server_restart", &fresh: "running", &here: "running",
			&expired: "cancelled/action_expired", &open: "awaiting_confirmation", &waiting: "queued",
		} {
			if got := name.state(t); got != want {
				t.Errorf("run %s is %s, want %s", name.run, got, want)
			}
		}
		if got, want := expired.events(t), "action_resolved message_completed run_finished"; got != want {
			t.Errorf("events of the expired card: %s", got)
		}
		if got := one(t, `SELECT action_status FROM chat_tool_calls WHERE id = ?`, expired.call); got != "expired" {
			t.Errorf("the card is %s", got)
		}
		started := one(t, `SELECT id FROM chat_runs WHERE conversation_id = ? AND status = 'queued'`, behind.conversation)
		if got := queued(); !slices.Contains(got, waiting.run) || started == "" || !slices.Contains(got, started) || len(got) != 2 {
			t.Errorf("woken %v, want %s and %s", got, waiting.run, started)
		}
		if got := one(t, `SELECT seq::text FROM chat_events WHERE conversation_id = ? AND seq >= 100 AND seq < 200 ORDER BY seq`, behind.conversation); got != "101,102" {
			t.Errorf("events kept: %s", got)
		}
		if got := one(t, `SELECT count(*)::text FROM chat_message_log WHERE user_id = ? AND created_at < now() - interval '1 hour'`, behind.user); got != "1" {
			t.Errorf("old log rows kept: %s", got)
		}
	})

	t.Run("reconcile", func(t *testing.T) {
		holdWorker(t)
		fresh, stale, here := leftRun(t, "running"), leftRun(t, "running"), leftRun(t, "running")
		exec(t, `UPDATE chat_runs SET heartbeat_at = now() - interval '61 seconds' WHERE id IN (?, ?)`, stale.run, here.run)
		worker.Lock()
		worker.active[here.run] = &activeRunState{userID: here.user, cancel: func() {}, done: make(chan struct{})}
		worker.Unlock()
		valid, expired := leftRun(t, "awaiting_confirmation"), leftRun(t, "awaiting_confirmation")
		valid.card(t, "1 minute")
		expired.card(t, "-1 second")
		for l, want := range map[*left]string{
			&fresh: "running", &stale: "interrupted/server_restart", &here: "running",
			&valid: "awaiting_confirmation", &expired: "cancelled/action_expired",
		} {
			if err := reconcileConversation(ctx, l.conversation); err != nil {
				t.Fatal(err)
			}
			if got := l.state(t); got != want {
				t.Errorf("run is %s, want %s", got, want)
			}
		}
	})

	t.Run("finalize conditions", func(t *testing.T) {
		holdWorker(t)
		l := leftRun(t, "running")
		cancelled := ending{"cancelled", "user_cancelled"}
		for name, o := range map[string]finalizeOptions{
			"another owner": {ending: cancelled, instanceID: "me"},
			"status":        {ending: cancelled, onlyIf: []string{"awaiting_confirmation"}},
			"fresh":         {ending: cancelled, requireStale: true},
		} {
			if run, err := finalizeRun(ctx, l.run, o); err != nil || run != nil || l.state(t) != "running" {
				t.Errorf("%s: finalized (%v, %v)", name, run, err)
			}
		}
		// A call that had started has an unknown outcome and may have changed anything it could.
		exec(t, `INSERT INTO chat_raw_messages (conversation_id, position, role, content, bytes) VALUES (?, 0, 'assistant', ?, 1)`, l.conversation,
			`[{"type":"tool_use","id":"toolu_a","name":"log_weight","input":{}},{"type":"tool_use","id":"toolu_b","name":"log_weight","input":{}}]`)
		exec(t, `INSERT INTO chat_tool_calls (id, conversation_id, user_id, run_id, message_id, tool_use_id, tool_name, kind, input, execution)
			VALUES (?, ?, ?, ?, ?, 'toolu_a', 'log_weight', 'write', '{"weightKg":70}', 'started')`, l.call, l.conversation, l.user, l.run, l.answer)
		if run, err := finalizeRun(ctx, l.run, finalizeOptions{ending: cancelled}); err != nil || run == nil {
			t.Fatal(run, err)
		}
		got := one(t, `SELECT content FROM chat_raw_messages WHERE conversation_id = ? AND position = 1`, l.conversation)
		for _, want := range []string{unknownOutcome, "Not executed: the user stopped the assistant"} {
			if !strings.Contains(got, want) {
				t.Errorf("the transcript lacks %q: %s", want, got)
			}
		}
		if got := one(t, `SELECT execution || ':' || (changes->0->>'domain') FROM chat_tool_calls WHERE id = ?`, l.call); got != "unknown:weight" {
			t.Errorf("the started call is %s", got)
		}
		if run, err := finalizeRun(ctx, l.run, finalizeOptions{ending: ending{"failed", "api_error"}}); err != nil || run != nil {
			t.Errorf("finalized twice: %v %v", run, err)
		}
		if _, err := finalizeRun(ctx, id(), finalizeOptions{ending: cancelled}); err != nil {
			t.Error(err)
		}
	})

	t.Run("two approvals and an approval against a rejection", func(t *testing.T) {
		queued := holdWorker(t)
		for i := range 20 {
			l := leftRun(t, "awaiting_confirmation")
			l.card(t, "1 hour")
			results := make([]string, 2)
			together(2, func(n int) {
				decision := "approve"
				if n == 1 && i%2 == 1 {
					decision = "reject"
				}
				_, err := DecideAction(ctx, l.user, l.call, decision)
				results[n] = code(err)
			})
			slices.Sort(results)
			if !slices.Equal(results, []string{"action_not_pending", "ok"}) {
				t.Fatalf("answers %v", results)
			}
			if got := l.events(t); got != "action_resolved" || l.state(t) != "queued" {
				t.Fatalf("events %q, run %s", got, l.state(t))
			}
		}
		if len(queued()) != 20 {
			t.Errorf("woken %d times", len(queued()))
		}
	})

	t.Run("a stop, an end, a decision and a new message at once", func(t *testing.T) {
		holdWorker(t)
		for range 20 {
			l := leftRun(t, "awaiting_confirmation")
			l.card(t, "1 hour")
			together(5, func(n int) {
				var err error
				switch n {
				case 0:
					_, err = CancelRun(ctx, l.user, l.run)
				case 1:
					_, err = DecideAction(ctx, l.user, l.call, "approve")
				case 2:
					_, err = PostMessage(ctx, l.user, l.conversation, js.NewObject("id", id5(l, 1), "text", "new"))
				case 3:
					_, err = QueueMessage(ctx, l.user, l.conversation, js.NewObject("id", id5(l, 2), "text", "queued"))
				case 4:
					err = Sweep(ctx)
				}
				if got := code(err); !slices.Contains([]string{"ok", "run_active", "run_not_active", "action_not_pending"}, got) {
					t.Errorf("request %d: %s", n, got)
				}
			})
			if got := one(t, `SELECT count(*)::text FROM chat_events WHERE conversation_id = ? AND type = 'run_finished' AND run_id = ?`, l.conversation, l.run); got > "1" {
				t.Fatalf("the run finished %s times", got)
			}
			if got := one(t, `SELECT count(*)::text FROM chat_runs WHERE conversation_id = ? AND status IN ('queued','running','awaiting_confirmation')`, l.conversation); got > "1" {
				t.Fatalf("%s active runs", got)
			}
			assertSeqs(t, l.conversation)
		}
	})

	t.Run("two servers", func(t *testing.T) {
		holdWorker(t)
		for range 20 {
			l := leftRun(t, "queued")
			claimed := make([]bool, 2)
			together(2, func(n int) {
				run, err := claimRun(ctx, l.run, "server"+strconv.Itoa(n))
				if err != nil {
					t.Error(err)
				}
				claimed[n] = run != nil
			})
			if claimed[0] == claimed[1] {
				t.Fatalf("claimed %v", claimed)
			}
			owner, other := fence{l.conversation, l.run, "server0"}, fence{l.conversation, l.run, "server1"}
			if claimed[1] {
				owner, other = other, owner
			}
			if err := fenced(ctx, other, func(*db.Tx) error { return nil }); !errors.Is(err, errLeaseLost) {
				t.Fatal("the other server writes", err)
			}
			together(2, func(n int) {
				if n == 0 {
					if _, err := CancelRun(ctx, l.user, l.run); code(err) != "ok" {
						t.Error(err)
					}
					return
				}
				for {
					err := fenced(ctx, owner, func(tx *db.Tx) error {
						_, err := appendEvents(ctx, tx, l.conversation, []event{js.NewObject("type", "text_delta", "runId", l.run, "text", "x", "partIndex", float64(0))})
						return err
					})
					if errors.Is(err, errLeaseLost) {
						return
					}
					if err != nil {
						t.Error(err)
						return
					}
				}
			})
			if got := one(t, `SELECT type FROM chat_events WHERE conversation_id = ? ORDER BY seq DESC LIMIT 1`, l.conversation); got != "run_finished" {
				t.Fatalf("written after the end: %s", got)
			}
			if alive, err := heartbeat(ctx, l.run, owner.instanceID); err != nil || alive {
				t.Fatal("the heartbeat still lives", err)
			}
			assertSeqs(t, l.conversation)
		}
	})

	t.Run("a queued message starts once", func(t *testing.T) {
		queued := holdWorker(t)
		for i := range 20 {
			l := leftRun(t, "completed")
			exec(t, `INSERT INTO chat_queued_messages (id, conversation_id, user_id, text, context) VALUES (?, ?, ?, 'next', '{}')`,
				id(), l.conversation, l.user)
			together(4, func(n int) { continueQueue(ctx, l.conversation) })
			if got := one(t, `SELECT count(*)::text FROM chat_runs WHERE conversation_id = ? AND status = 'queued'`, l.conversation); got != "1" || len(queued()) != i+1 {
				t.Fatalf("%s runs, woken %d times", got, len(queued()))
			}
		}
	})

	t.Run("a conversation deleted during a run", func(t *testing.T) {
		holdWorker(t)
		l := leftRun(t, "running")
		together(2, func(n int) {
			if n == 0 {
				if err := DeleteConversation(ctx, l.user, l.conversation); err != nil {
					t.Error(err)
				}
				return
			}
			if _, err := finalizeRun(ctx, l.run, finalizeOptions{ending: ending{"completed", ""}, instanceID: "gone"}); err != nil {
				t.Error(err)
			}
		})
		if err := fenced(ctx, fence{l.conversation, l.run, "gone"}, func(*db.Tx) error { return nil }); !errors.Is(err, errLeaseLost) {
			t.Error("still writable", err)
		}
	})
}

// id5 is a message id of its own per conversation, made without the counter,
// which goroutines would share.
func id5(l left, n int) string { return "5" + strconv.Itoa(n) + l.conversation[2:] }

func assertSeqs(t *testing.T, conversation string) {
	t.Helper()
	got := one(t, `SELECT (c.next_seq - count(e.seq))::text || '/' || (c.next_seq - coalesce(max(e.seq), 0))::text
		FROM chat_conversations c LEFT JOIN chat_events e ON e.conversation_id = c.id WHERE c.id = ? GROUP BY c.id`, conversation)
	if got != "0/0" {
		t.Fatalf("seqs have holes: %s", got)
	}
}

type flushes struct {
	sync.Mutex
	written strings.Builder
	fail    bool
}

func (f *flushes) Write(p []byte) (int, error) {
	f.Lock()
	defer f.Unlock()
	if f.fail {
		return 0, errors.New("gone")
	}
	return f.written.Write(p)
}

func (f *flushes) Flush() error { return nil }

func (f *flushes) text() string {
	f.Lock()
	defer f.Unlock()
	return f.written.String()
}

func eventually(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for end := time.Now().Add(5 * time.Second); !ok(); time.Sleep(5 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("never: " + what)
		}
	}
}

func openStreams(userID string) int {
	streams.Lock()
	defer streams.Unlock()
	return len(streams.open[userID])
}

func listening(conversation string) int {
	listeners.Lock()
	defer listeners.Unlock()
	return len(listeners.by[conversation])
}

func TestStream(t *testing.T) {
	database(t)
	ctx := context.Background()
	l := leftRun(t, "completed")
	add := func(n int) {
		if err := app.DB().Tx(ctx, func(tx *db.Tx) error {
			events := make([]event, n)
			for i := range events {
				events[i] = js.NewObject("type", "error", "runId", l.run)
			}
			_, err := appendEvents(ctx, tx, l.conversation, events)
			return err
		}); err != nil {
			t.Fatal(err)
		}
	}
	add(config.ChatEventsPageLimit + 3)

	type open struct {
		out   *flushes
		leave context.CancelFunc
		done  chan struct{}
	}
	start := func(after float64, timing sseTiming) open {
		client, leave := context.WithCancel(ctx)
		o := open{&flushes{}, leave, make(chan struct{})}
		go func() {
			defer close(o.done)
			if err := eventStream(l.user, l.conversation, after, timing)(client, o.out); err != nil {
				t.Error(err)
			}
		}()
		return o
	}
	ended := func(o open) bool {
		select {
		case <-o.done:
			return true
		default:
			return false
		}
	}
	quiet := sseTiming{time.Hour, time.Hour, time.Hour}

	o := start(1, quiet)
	eventually(t, "the backlog", func() bool { return strings.Count(o.out.text(), "\nevent: error\n") == config.ChatEventsPageLimit+2 })
	if !strings.HasPrefix(o.out.text(), "retry: 3000\n\nid: 2\nevent: error\ndata: {") {
		t.Errorf("starts %q", o.out.text()[:60])
	}
	add(1)
	notifyConversation(l.conversation)
	eventually(t, "the woken event", func() bool {
		return strings.Contains(o.out.text(), "id: "+strconv.Itoa(config.ChatEventsPageLimit+4)+"\n")
	})
	o.leave()
	eventually(t, "the client left", func() bool { return ended(o) })
	if openStreams(l.user) != 0 || listening(l.conversation) != 0 {
		t.Errorf("left behind %d streams, %d listeners", openStreams(l.user), listening(l.conversation))
	}

	last := float64(config.ChatEventsPageLimit + 4)
	o = start(last, sseTiming{10 * time.Millisecond, 20 * time.Millisecond, 500 * time.Millisecond})
	eventually(t, "a ping", func() bool { return strings.Contains(o.out.text(), ": ping\n\n") })
	add(1) // Nobody is notified: the poll finds it.
	eventually(t, "the polled event", func() bool { return strings.Contains(o.out.text(), "event: error") })
	eventually(t, "the end of the stream", func() bool { return ended(o) })
	o.leave()

	var four []open
	for n := range config.MaxChatEventStreamsPerUser + 1 {
		four = append(four, start(last, quiet))
		want := min(n+1, config.MaxChatEventStreamsPerUser)
		eventually(t, "the stream opened", func() bool {
			return openStreams(l.user) == want && strings.HasPrefix(four[n].out.text(), "retry")
		})
	}
	eventually(t, "the oldest closed", func() bool { return ended(four[0]) })
	for i, o := range four[1:] {
		if ended(o) {
			t.Errorf("stream %d closed", i+1)
		}
		o.leave()
		<-o.done
	}

	o = start(0, sseTiming{10 * time.Millisecond, time.Hour, time.Hour})
	eventually(t, "open", func() bool { return o.out.text() != "" })
	o.out.Lock()
	o.out.fail = true
	o.out.Unlock()
	eventually(t, "a failed write ends it", func() bool { return ended(o) })
	o.leave()
}

func TestWorker(t *testing.T) {
	block := func(runID, userID string) *activeRunState {
		entry := &activeRunState{userID: userID, cancel: func() {}, done: make(chan struct{})}
		worker.active[runID] = entry
		return entry
	}
	t.Cleanup(func() {
		worker.Lock()
		defer worker.Unlock()
		worker.queue = nil
		clear(worker.queued)
		clear(worker.active)
	})

	worker.Lock()
	first := block("a1", "a")
	block("a2", "a")
	worker.Unlock()
	// The capped user waits although a slot is free.
	enqueueRun("a3", "a")
	enqueueRun("a3", "a")
	worker.Lock()
	queue := slices.Clone(worker.queue)
	worker.Unlock()
	if len(queue) != 1 || queue[0].runID != "a3" {
		t.Fatalf("queue %v", queue)
	}
	// A wake-up of a running job is kept for when it ends; a queued run that is stopped never starts.
	enqueueRun("a1", "a")
	if !first.again || !isRunningHere("a1") || isRunningHere("a3") {
		t.Error("the running job forgot the wake-up")
	}
	stopRun("a3", "cancel")
	worker.Lock()
	remaining := len(worker.queue) + len(worker.queued)
	worker.Unlock()
	if remaining != 0 {
		t.Error("the stopped run is still queued")
	}
	// The first reason stays, and the caller waits until the job wound down.
	cancelled := make(chan struct{})
	worker.Lock()
	first.cancel = sync.OnceFunc(func() { close(cancelled) })
	first.stop = "gate"
	worker.Unlock()
	returned := make(chan struct{})
	go func() { stopRun("a1", "cancel"); close(returned) }()
	<-cancelled
	select {
	case <-returned:
		t.Error("returned before the job ended")
	case <-time.After(50 * time.Millisecond):
	}
	close(first.done)
	<-returned
	worker.Lock()
	defer worker.Unlock()
	if first.stop != "gate" {
		t.Errorf("reason %s", first.stop)
	}
}
