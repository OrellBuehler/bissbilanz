// Command server is the backend. It answers the API and, with WEB_DIR, serves the
// web app built there. With arguments it is the command line of docs/self-hosting.md
// (`server account create anna`).
package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"net/netip"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal"
	"github.com/OrellBuehler/bissbilanz/backend/internal/aitasks"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/chat"
	"github.com/OrellBuehler/bissbilanz/backend/internal/cli"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/enrichment"
	"github.com/OrellBuehler/bissbilanz/backend/internal/hooks"
	"github.com/OrellBuehler/bissbilanz/backend/internal/images"
	"github.com/OrellBuehler/bissbilanz/backend/internal/jobs"
	mcproutes "github.com/OrellBuehler/bissbilanz/backend/internal/mcp/routes"
	"github.com/OrellBuehler/bissbilanz/backend/internal/outbound"
	"github.com/OrellBuehler/bissbilanz/backend/internal/pages"
	"github.com/OrellBuehler/bissbilanz/backend/internal/push"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/swissfoods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/tasks"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
	"github.com/OrellBuehler/bissbilanz/backend/internal/widgets"
)

func main() {
	if len(os.Args) > 1 {
		os.Exit(cli.Run(context.Background(), os.Args[1:], os.Stdout, os.Stderr))
	}
	if err := run(); err != nil {
		log.Printf("[startup] Failed: %v", err)
		report.Error(context.Background(), err, report.Job("startup"))
		report.Flush(2 * time.Second)
		os.Exit(1)
	}
}

func run() error {
	if problems := config.Validate(nil); len(problems) > 0 {
		return fmt.Errorf("Invalid environment configuration:\n- %s", strings.Join(problems, "\n- "))
	}
	cfg := config.Load(nil)
	if err := report.Start(cfg.Public.SentryDSN, cfg.Public.SentryEnvironment, cfg.App.Version); err != nil {
		// Sentry's SDK only warns about a setting it cannot read.
		log.Printf("Error reports are off: %v", err)
	}
	limitMemory()
	report.Crashes(filepath.Join(os.TempDir(), "bissbilanz-crash"))
	clock.Shift(cfg.TestShift)
	// The adapter refuses these before the original touches the database.
	handler := &web.Server{Router: internal.Routes(), Hook: hooks.Handle, OnError: unexpected}
	if dir := os.Getenv("WEB_DIR"); dir != "" {
		site, err := pages.Open(dir, pages.Options{AppURL: cfg.App.URL, Env: map[string]string{
			"PUBLIC_SENTRY_DSN":             cfg.Public.SentryDSN,
			"PUBLIC_SENTRY_ENVIRONMENT":     cfg.Public.SentryEnvironment,
			"PUBLIC_STRIPE_BUY_BUTTON_ID":   cfg.Public.StripeBuyButtonID,
			"PUBLIC_STRIPE_PUBLISHABLE_KEY": cfg.Public.StripePublishableKey,
		}})
		if err != nil {
			return fmt.Errorf("the web app: %w", err)
		}
		site.Routes(handler.Router)
		handler.Files, handler.Missing = site, site.Missing
	}
	if err := handler.ConfigureFromEnv(os.LookupEnv); err != nil {
		return err
	}
	idle, err := web.IdleTimeout(os.LookupEnv)
	if err != nil {
		return err
	}
	patience, err := web.ShutdownTimeout(os.LookupEnv)
	if err != nil {
		return err
	}
	handler.Idle = idle
	if cfg.TestUpstream != "" {
		if err := outbound.Redirect(cfg.TestUpstream); err != nil {
			return err
		}
	}
	if cfg.TestUpstreamH2 != "" {
		if err := outbound.RedirectHTTP2(cfg.TestUpstreamH2); err != nil {
			return err
		}
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	database, err := db.Open(ctx, cfg.Database)
	if err != nil {
		return err
	}
	defer database.Close()
	app.Start(cfg, database)
	if err := database.Migrate(ctx, ""); err != nil {
		return fmt.Errorf("migration failed: %w", err)
	}
	if err := auth.EnsureMobileClient(ctx); err != nil {
		return err
	}
	jobs.Hourly(ctx, []jobs.Job{
		{Name: "session-cleanup", Run: auth.CleanExpiredSessions},
		{Name: "idempotency-cleanup", Run: hooks.CleanupIdempotencyKeys},
		{Name: "ai-tasks-cleanup", Run: aitasks.Cleanup},
		{Name: "image-cleanup", Run: images.CleanupOrphanedImages},
		{Name: "oauth-cleanup", Run: auth.CleanupExpiredOAuthData},
		{Name: "widget-installations-cleanup", Run: widgets.CleanupStaleInstallations},
		{Name: "swiss-food-searches-cleanup", Run: swissfoods.Cleanup},
	})
	mcproutes.StartSweep(ctx)
	widgets.Start()
	enrichment.StartWorker(ctx)
	push.StartScheduler(ctx)
	tasks.StartWorker(ctx)
	chat.StartWorker(ctx)

	return serve(ctx, stop, handler, patience)
}

func unexpected(e *web.Event, err error) {
	log.Printf("%s %s: %v", e.Method, e.RouteID, err)
	report.Error(e.Ctx(), err)
}

// panics reports what goes wrong after a request got its answer, while the body is sent. net/http
// itself only writes it to the log.
func panics(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if v := recover(); v != nil {
				if v != http.ErrAbortHandler {
					report.Error(r.Context(), report.Panicked(v), report.Fatal)
				}
				panic(v)
			}
		}()
		next.ServeHTTP(w, r)
	})
}

func serve(ctx context.Context, stop func(), handler *web.Server, patience time.Duration) error {
	server := &http.Server{Handler: panics(handler), IdleTimeout: handler.Idle, ReadHeaderTimeout: handler.Idle}

	host := envOr("HOST", "0.0.0.0")
	network, address := networkFor(host), net.JoinHostPort(host, envOr("PORT", "3000"))
	if socket := os.Getenv("SOCKET_PATH"); socket != "" {
		network, address = "unix", socket
		if info, err := os.Stat(socket); err == nil && info.Size() == 0 {
			if err := os.Remove(socket); err != nil {
				return err
			}
		}
	}
	listener, err := net.Listen(network, address)
	if err != nil {
		return err
	}
	log.Printf("Listening on %s", listener.Addr())
	report.Log(ctx, "The server started", nil)

	failed := make(chan error, 1)
	go func() { failed <- server.Serve(listener) }()
	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
	}
	// A second signal ends the process at once.
	stop()
	report.Log(ctx, "The server is stopping", nil)
	deadline, cancel := context.WithTimeout(context.Background(), patience)
	defer cancel()
	if err := server.Shutdown(deadline); err != nil && !errors.Is(err, context.DeadlineExceeded) {
		return err
	}
	report.Flush(2 * time.Second)
	return server.Close()
}

// networkFor keeps an IPv4 address to IPv4, as Bun does: "tcp" would open
// 0.0.0.0 to IPv6 as well.
func networkFor(host string) string {
	if ip, err := netip.ParseAddr(host); err == nil && ip.Is4() {
		return "tcp4"
	}
	return "tcp"
}

func envOr(name, fallback string) string {
	if v, ok := os.LookupEnv(name); ok {
		return v
	}
	return fallback
}
