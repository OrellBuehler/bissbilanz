package pageserver

import (
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

const script = `
process.on('SIGTERM', () => setTimeout(() => process.exit(0), Number(process.env.SLOW ?? 0)));
Bun.serve({
	unix: process.env.SOCKET_PATH,
	fetch: (r) => new Response([process.pid, process.env.PAGES_ONLY, new URL(r.url).host, r.headers.get('x-forwarded-for')].join(' '))
});`

func start(t *testing.T) *Server {
	t.Helper()
	bun, err := exec.LookPath("bun")
	if err != nil {
		t.Skip("needs bun")
	}
	file := filepath.Join(t.TempDir(), "pages.js")
	if err := os.WriteFile(file, []byte(script), 0o600); err != nil {
		t.Fatal(err)
	}
	s, err := Start(bun + " " + file)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(s.Stop)
	return s
}

func ask(t *testing.T, s *Server) (int, []string) {
	t.Helper()
	pages, err := web.NewPages(s.URL())
	if err != nil {
		t.Fatal(err)
	}
	w := httptest.NewRecorder()
	pages.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "http://app.test/today", nil))
	return w.Code, strings.Fields(w.Body.String())
}

func alive(pid int) bool { return syscall.Kill(pid, 0) == nil }

func TestPassesOnAndRestarts(t *testing.T) {
	s := start(t)
	_, words := ask(t, s)
	if len(words) != 4 || words[1] != "true" || words[2] != "app.test" || words[3] != "192.0.2.1" {
		t.Fatalf("got %q", words)
	}
	first, _ := strconv.Atoi(words[0])
	if err := syscall.Kill(first, syscall.SIGKILL); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(10 * time.Second)
	for {
		if code, words := ask(t, s); code == http.StatusOK && words[0] != strconv.Itoa(first) {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("not started again")
		}
		time.Sleep(50 * time.Millisecond)
	}
	s.Stop()
	if _, err := os.Stat(s.dir); !os.IsNotExist(err) {
		t.Errorf("the socket's folder is left: %v", err)
	}
}

func TestStopDoesNotWaitForever(t *testing.T) {
	t.Setenv("SLOW", "60000")
	s := start(t)
	_, words := ask(t, s)
	pid, _ := strconv.Atoi(words[0])
	started := time.Now()
	if s.Stop(); time.Since(started) > stopPatience+5*time.Second || alive(pid) {
		t.Errorf("stopped after %v, alive: %v", time.Since(started), alive(pid))
	}
}

func TestSaysWhyItDidNotStart(t *testing.T) {
	if _, err := Start("false"); err == nil || !strings.Contains(err.Error(), "exit status 1") {
		t.Errorf("got %v", err)
	}
}
