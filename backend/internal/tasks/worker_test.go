package tasks

// Restarts, leases and sweeps, on rows as a stopped server leaves them. The
// database is one of its own beside the one of the comparison runs
// (PARITY_DATABASE_URL); the tests are skipped when there is none.

import (
	"context"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"sync"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
)

func exec(t *testing.T, sql string) {
	t.Helper()
	if _, err := db.Exec(context.Background(), app.DB(), db.Raw(sql)); err != nil {
		t.Fatalf("%s: %v", sql, err)
	}
}

// reply is the message a correction answers.
func reply(t *testing.T, taskID, userID string) string {
	t.Helper()
	return column(t, `INSERT INTO claude_task_messages (task_id, user_id, role, text) VALUES ('`+taskID+`', '`+
		userID+`', 'user', 'r') RETURNING id`)[0]
}

func column(t *testing.T, sql string) []string {
	t.Helper()
	rows, err := db.All[string](context.Background(), app.DB(), db.Raw(sql))
	if err != nil {
		t.Fatalf("%s: %v", sql, err)
	}
	return rows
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
	ctx := context.Background()
	open := func(url string) (*db.DB, error) {
		env["DATABASE_URL"] = url
		d, err := db.Open(ctx, config.Load(func(name string) (string, bool) { v, ok := env[name]; return v, ok }).Database)
		if err == nil {
			err = d.Ping(ctx)
		}
		return d, err
	}
	server, err := open(admin)
	if err != nil {
		t.Skipf("no database: %v", err)
	}
	name := "tasks_test_" + strconv.Itoa(os.Getpid())
	app.Start(config.Load(func(key string) (string, bool) { v, ok := env[key]; return v, ok }), server)
	exec(t, `DROP DATABASE IF EXISTS "`+name+`" WITH (FORCE)`)
	exec(t, `CREATE DATABASE "`+name+`"`)
	d, err := open(regexp.MustCompile(`/[^/]*$`).ReplaceAllString(admin, "/"+name))
	if err != nil {
		t.Fatal(err)
	}
	app.Start(app.Config(), d)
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
		exec(t, string(sql))
	}
	exec(t, `INSERT INTO app_settings (key, value) VALUES ('claude_enabled', 'true')`)
}

func id(n int) string { return "00000000-0000-4000-8000-" + strconv.Itoa(100000000000+n) }

const allowed, denied, deviceUser = 1, 2, 3

func seedUsers(t *testing.T) {
	for n, processor := range map[int]string{allowed: "claude", denied: "claude", deviceUser: "device"} {
		exec(t, `INSERT INTO users (id, locale) VALUES ('`+id(n)+`', 'de')`)
		exec(t, `INSERT INTO user_preferences (user_id, ai_task_processor) VALUES ('`+id(n)+`', '`+processor+`')`)
	}
	exec(t, `INSERT INTO claude_access (user_id, enabled) VALUES ('`+id(allowed)+`', true), ('`+id(deviceUser)+`', true)`)
}

func task(t *testing.T, n, user int, status, age, run string) {
	exec(t, `INSERT INTO ai_tasks (id, user_id, description, date, status, created_at) VALUES ('`+id(n)+`', '`+
		id(user)+`', 'x', '2026-03-10', '`+status+`', now() - interval '`+age+`')`)
	if run != "" {
		exec(t, `INSERT INTO claude_task_runs (task_id, user_id, state, failures, lease_owner, lease_expires_at,
			next_attempt_at, failure_code, failure_detail) SELECT '`+id(n)+`', '`+id(user)+`', `+run)
	}
}

// holdUsers keeps the worker from starting what is queued, so that the queue
// can be read.
func holdUsers(t *testing.T) func() []string {
	worker.Lock()
	for n := range 4 {
		worker.activeUsers[id(n)] = true
	}
	worker.Unlock()
	t.Cleanup(func() {
		worker.Lock()
		defer worker.Unlock()
		worker.queue = nil
		clear(worker.queued)
		clear(worker.activeUsers)
	})
	return func() []string {
		worker.Lock()
		defer worker.Unlock()
		keys := []string{}
		for _, j := range worker.queue {
			keys = append(keys, j.key())
		}
		slices.Sort(keys)
		return keys
	}
}

func TestSweep(t *testing.T) {
	database(t)
	seedUsers(t)
	const (
		due   = `'retry_wait', 1, NULL, NULL, now() - interval '1 second', NULL, NULL`
		later = `'retry_wait', 1, NULL, NULL, now() + interval '1 hour', NULL, NULL`
		dead  = `'running', 0, 'gone', now() - interval '1 second', NULL, NULL, NULL`
		alive = `'running', 0, 'other', now() + interval '1 minute', NULL, NULL, NULL`
	)
	plain := func(state string) string { return `'` + state + `', 0, NULL, NULL, NULL, NULL, NULL` }
	blocked := func(need string) string {
		return `'blocked', 0, NULL, NULL, NULL, 'user_budget_exhausted', '` + need + `'`
	}
	task(t, 10, allowed, "pending", "1 day", "")
	task(t, 11, allowed, "pending", "8 days", "")
	task(t, 12, allowed, "pending", "30 days", plain("queued"))
	task(t, 13, allowed, "pending", "1 day", due)
	task(t, 14, allowed, "pending", "1 day", later)
	task(t, 15, allowed, "pending", "1 day", dead)
	task(t, 16, allowed, "pending", "1 day", alive)
	task(t, 17, allowed, "pending", "1 day", blocked("0.5"))
	task(t, 18, allowed, "pending", "1 day", blocked("1000"))
	task(t, 19, allowed, "pending", "1 day", plain("superseded"))
	task(t, 20, allowed, "pending", "8 days", plain("superseded"))
	task(t, 21, allowed, "pending", "1 day", plain("proposed"))
	task(t, 22, allowed, "dismissed", "1 day", plain("queued"))
	task(t, 23, denied, "pending", "1 day", plain("queued"))
	task(t, 24, deviceUser, "pending", "1 day", plain("queued"))
	for n, run := range map[int]string{
		30: `'queued', 0, NULL, NULL, NULL`, 31: `'retry_wait', 1, NULL, NULL, now() - interval '1 second'`,
		32: `'retry_wait', 1, NULL, NULL, now() + interval '1 hour'`, 33: `'running', 0, 'gone', now() - interval '1 second', NULL`,
		34: `'running', 0, 'other', now() + interval '1 minute', NULL`, 35: `'failed', 0, NULL, NULL, NULL`,
	} {
		task(t, n, denied, "completed", "30 days", "")
		exec(t, `INSERT INTO claude_task_corrections (message_id, task_id, user_id, state, failures, lease_owner, lease_expires_at, next_attempt_at)
			SELECT '`+reply(t, id(n), id(denied))+`', '`+id(n)+`', '`+id(denied)+`', `+run)
	}
	exec(t, `INSERT INTO claude_usage (user_id, feature, model, status, reserved_usd, created_at) VALUES
		('`+id(allowed)+`', 'ai_task', 'old', 'reserved', 0.25, now() - interval '11 minutes'),
		('`+id(allowed)+`', 'ai_task', 'new', 'reserved', 0.25, now() - interval '8 minutes')`)

	queued := holdUsers(t)
	if err := Sweep(context.Background()); err != nil {
		t.Fatal(err)
	}
	want := []string{}
	for _, n := range []int{30, 31, 33} {
		want = append(want, "correction:"+id(n))
	}
	for _, n := range []int{10, 12, 13, 15, 17, 19} {
		want = append(want, "run:"+id(n))
	}
	if got := queued(); !slices.Equal(got, want) {
		t.Errorf("queued\n got %v\nwant %v", got, want)
	}
	if got := column(t, `SELECT state FROM claude_task_runs WHERE task_id = '`+id(10)+`'`); !slices.Equal(got, []string{"queued"}) {
		t.Errorf("a task without a run got %v", got)
	}
	got := column(t, `SELECT concat_ws(' ', model, status, cost_usd) FROM claude_usage ORDER BY model`)
	if !slices.Equal(got, []string{"new reserved 0.000000", "old abandoned 0.250000"}) {
		t.Errorf("reservations %v", got)
	}
}

func TestLeases(t *testing.T) {
	database(t)
	seedUsers(t)
	ctx := context.Background()
	task(t, 40, allowed, "pending", "1 day", `'queued', 0, NULL, NULL, NULL, NULL, NULL`)

	claimed := make([]*run, 8)
	var all sync.WaitGroup
	for i := range claimed {
		all.Add(1)
		go func() {
			defer all.Done()
			r, err := claimRun(ctx, id(40), "server"+strconv.Itoa(i))
			if err != nil {
				t.Error(err)
			}
			claimed[i] = r
		}()
	}
	all.Wait()
	winners := slices.DeleteFunc(claimed, func(r *run) bool { return r == nil })
	if len(winners) != 1 {
		t.Fatalf("%d servers claimed the run", len(winners))
	}
	first := Fence{TaskID: id(40), Instance: *winners[0].LeaseOwner, Attempt: 1}
	if alive, err := heartbeat(ctx, first); err != nil || !alive {
		t.Fatal("the lease is not held", err)
	}

	exec(t, `UPDATE claude_task_runs SET lease_expires_at = now() - interval '1 second'`)
	second, err := claimRun(ctx, id(40), "restarted")
	if err != nil || second == nil || second.Attempt != 2 || second.Failures != 1 {
		t.Fatalf("an expired lease: %+v %v", second, err)
	}
	if alive, err := heartbeat(ctx, first); err != nil || alive {
		t.Error("a taken over lease still answers", err)
	}
	if err := withFence(ctx, first, func(*db.Tx) error { t.Error("wrote without the lease"); return nil }); err == nil {
		t.Error("no error for a lost lease")
	}
}

func TestCorrectionsWithoutProcessor(t *testing.T) {
	database(t)
	seedUsers(t)
	for n, state := range map[int]string{50: "queued", 51: "running", 52: "retry_wait", 53: "succeeded"} {
		task(t, n, allowed, "completed", "1 day", "")
		exec(t, `INSERT INTO claude_task_corrections (message_id, task_id, user_id, state, lease_owner) VALUES
			('`+reply(t, id(n), id(allowed))+`', '`+id(n)+`', '`+id(allowed)+`', '`+state+`', 'gone')`)
	}
	if err := failCorrectionsWithoutProcessor(context.Background()); err != nil {
		t.Fatal(err)
	}
	got := column(t, `SELECT concat_ws(' ', state, failure_code, lease_owner) FROM claude_task_corrections ORDER BY task_id`)
	want := []string{"failed not_configured", "failed not_configured", "failed not_configured", "succeeded gone"}
	if !slices.Equal(got, want) {
		t.Errorf("corrections %v", got)
	}
	texts := column(t, `SELECT DISTINCT concat_ws('|', count(*) OVER (), outcome, text) FROM claude_task_messages WHERE role = 'assistant'`)
	if !slices.Equal(texts, []string{"3|failed|" + correctionFailureText("not_configured", new("de"))}) {
		t.Errorf("messages %v", texts)
	}
}
