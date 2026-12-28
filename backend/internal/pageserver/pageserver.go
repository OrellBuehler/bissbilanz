// Package pageserver runs the SvelteKit server that renders the pages, as a
// child of the backend and on a socket only the backend knows.
package pageserver

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
)

const (
	startPatience = 60 * time.Second
	firstPause    = time.Second
	longestPause  = 30 * time.Second
	// After running this long the server was fine: the pauses start anew.
	steady = time.Minute
	// The server is stopped when no request is left. Its database connections
	// would keep it alive.
	stopPatience = time.Second
	// One that gives no answer this many times in a row hangs and is replaced.
	missedAnswers = 3
)

// questions is how often the page server is asked whether it still answers.
type questions struct{ every, patience time.Duration }

type Server struct {
	command []string
	asked   questions
	dir     string
	stop    context.CancelFunc
	stopped chan struct{}
	ended   chan error
}

// Start runs command and returns when the server takes connections. One that
// ends later is started again.
func Start(command string) (*Server, error) {
	return launch(command, questions{every: 30 * time.Second, patience: 10 * time.Second})
}

func launch(command string, asked questions) (*Server, error) {
	words := strings.Fields(command)
	if len(words) == 0 {
		return nil, errors.New("empty command for the page server")
	}
	dir, err := os.MkdirTemp("", "pages-")
	if err != nil {
		return nil, err
	}
	ctx, stop := context.WithCancel(context.Background())
	s := &Server{
		command: words, asked: asked, dir: dir, stop: stop,
		stopped: make(chan struct{}), ended: make(chan error, 1),
	}
	go s.supervise(ctx)
	if err := s.ready(); err != nil {
		s.Stop()
		return nil, err
	}
	return s, nil
}

// URL is the address web.NewPages takes.
func (s *Server) URL() string { return "unix://" + s.socket() }

func (s *Server) socket() string { return filepath.Join(s.dir, "pages.sock") }

func (s *Server) Stop() {
	s.stop()
	<-s.stopped
	_ = os.RemoveAll(s.dir)
}

func (s *Server) ready() error {
	deadline := time.Now().Add(startPatience)
	for time.Now().Before(deadline) {
		if conn, err := net.Dial("unix", s.socket()); err == nil {
			return conn.Close()
		}
		select {
		case err := <-s.ended:
			return fmt.Errorf("the page server ended while starting: %w", err)
		case <-time.After(20 * time.Millisecond):
		}
	}
	return errors.New("the page server does not answer")
}

func (s *Server) supervise(ctx context.Context) {
	defer close(s.stopped)
	// Pdeathsig ends the child with the thread that started it.
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for pause := firstPause; ; pause = min(2*pause, longestPause) {
		started := time.Now()
		err := s.run(ctx)
		if ctx.Err() != nil {
			return
		}
		if err == nil {
			err = errors.New("exit status 0")
		}
		log.Printf("page server ended: %v", err)
		report.Error(ctx, fmt.Errorf("page server ended: %w", err), report.Job("page-server"))
		select {
		case s.ended <- err:
		default:
		}
		if time.Since(started) > steady {
			pause = firstPause
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(pause):
		}
	}
}

func (s *Server) run(ctx context.Context) error {
	// A killed server leaves its socket behind.
	_ = os.Remove(s.socket())
	cmd := exec.CommandContext(ctx, s.command[0], s.command[1:]...)
	cmd.Env = append(os.Environ(),
		"PAGES_ONLY=true",
		"SOCKET_PATH="+s.socket(),
		// The backend decides when a connection has been idle for too long.
		"CONNECTION_IDLE_TIMEOUT=255",
		"SHUTDOWN_TIMEOUT=1",
	)
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	cmd.Cancel = func() error { return cmd.Process.Signal(syscall.SIGTERM) }
	cmd.WaitDelay = stopPatience
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true, Pdeathsig: syscall.SIGKILL}
	if err := cmd.Start(); err != nil {
		return err
	}
	watching, stop := context.WithCancel(ctx)
	defer stop()
	hangs := make(chan struct{})
	go s.watch(watching, func() {
		close(hangs)
		_ = cmd.Process.Kill()
	})
	err := cmd.Wait()
	select {
	case <-hangs:
		return fmt.Errorf("no answer %d times in a row: %w", missedAnswers, err)
	default:
		return err
	}
}

// watch asks for a file, which needs neither the database nor a page.
func (s *Server) watch(ctx context.Context, hangs func()) {
	client := &http.Client{Timeout: s.asked.patience, Transport: &http.Transport{
		DisableKeepAlives: true,
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			return new(net.Dialer).DialContext(ctx, "unix", s.socket())
		},
	}}
	began, answered := time.Now(), false
	for missed := 0; missed < missedAnswers; {
		select {
		case <-ctx.Done():
			return
		case <-time.After(s.asked.every):
		}
		response, err := client.Get("http://pages/_app/version.json")
		if err != nil {
			// Until its first answer it may still be starting.
			if answered || time.Since(began) > startPatience {
				missed++
			}
			continue
		}
		_ = response.Body.Close()
		answered, missed = true, 0
	}
	if ctx.Err() == nil {
		hangs()
	}
}
