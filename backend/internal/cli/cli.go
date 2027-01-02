// Package cli is the command line of docs/self-hosting.md: accounts and admins.
// The originals are scripts/account.ts and scripts/admin.ts.
package cli

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
)

type command struct {
	usage string
	run   func(ctx context.Context, argument string) (string, error)
}

var groups = map[string][]command{
	"account": {
		{"create <username>", createAccount},
		{"reset-password <username|email|id>", resetPassword},
		{"disable-2fa <username|email|id>", removeSecondFactor},
	},
	"admin": {
		{"grant <username|email|id>", grantAdmin},
		{"revoke <username|email|id>", revokeAdmin},
		{"list", listAdmins},
	},
}

func usage(group string) error {
	names := []string{group}
	if groups[group] == nil {
		names = []string{"account", "admin"}
	}
	var lines strings.Builder
	for _, name := range names {
		for _, c := range groups[name] {
			fmt.Fprintf(&lines, "\n  server %s %s", name, c.usage)
		}
	}
	return errors.New("Usage:" + lines.String())
}

func find(args []string) (command, string, error) {
	args = append(args, "", "", "")
	for _, c := range groups[args[0]] {
		name, parameter, _ := strings.Cut(c.usage, " ")
		if name == args[1] && (parameter == "" || args[2] != "") {
			return c, args[2], nil
		}
	}
	return command{}, "", usage(args[0])
}

func answer(ctx context.Context, args []string) (string, error) {
	c, argument, err := find(args)
	if err != nil {
		return "", err
	}
	if os.Getenv("DATABASE_URL") == "" {
		return "", errors.New("DATABASE_URL environment variable is required")
	}
	cfg := config.Load(nil)
	database, err := db.Open(ctx, cfg.Database)
	if err != nil {
		return "", err
	}
	defer database.Close()
	app.Start(cfg, database)
	return c.run(ctx, argument)
}

// Run is the process with arguments; it returns the exit code.
func Run(ctx context.Context, args []string, out, errs io.Writer) int {
	text, err := answer(ctx, args)
	if err != nil {
		fmt.Fprintln(errs, err)
		return 1
	}
	fmt.Fprintln(out, text)
	return 0
}
