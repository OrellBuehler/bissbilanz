package db

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

type migration struct {
	statements []string
	when       float64
	hash       string
}

func readMigrations(dir string) ([]migration, error) {
	data, err := os.ReadFile(filepath.Join(dir, "meta", "_journal.json"))
	if err != nil {
		return nil, fmt.Errorf("db: can't find meta/_journal.json file: %w", err)
	}
	var journal struct {
		Entries []struct {
			Tag  string  `json:"tag"`
			When float64 `json:"when"`
		} `json:"entries"`
	}
	if err := json.Unmarshal(data, &journal); err != nil {
		return nil, fmt.Errorf("db: meta/_journal.json: %w", err)
	}
	out := make([]migration, 0, len(journal.Entries))
	for _, e := range journal.Entries {
		file, err := os.ReadFile(filepath.Join(dir, e.Tag+".sql"))
		if err != nil {
			return nil, fmt.Errorf("db: no file %s.sql found in %s folder: %w", e.Tag, dir, err)
		}
		sum := sha256.Sum256(file)
		out = append(out, migration{
			statements: strings.Split(string(file), "--> statement-breakpoint"),
			when:       e.When,
			hash:       hex.EncodeToString(sum[:]),
		})
	}
	return out, nil
}

// Migrate applies the migrations of dir ("drizzle" when empty) exactly as
// Drizzle's migrator does, so either server can continue where the other left.
func (d *DB) Migrate(ctx context.Context, dir string) error {
	if dir == "" {
		dir = "drizzle"
	}
	migrations, err := readMigrations(dir)
	if err != nil {
		return err
	}
	for _, sql := range []string{
		`CREATE SCHEMA IF NOT EXISTS "drizzle"`,
		`CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
				id SERIAL PRIMARY KEY,
				hash text NOT NULL,
				created_at bigint
			)`,
	} {
		if _, err := Exec(ctx, d, Raw(sql)); err != nil {
			return err
		}
	}
	last, err := One[*string](ctx, d, Raw(`select created_at from "drizzle"."__drizzle_migrations" order by created_at desc limit 1`))
	if err != nil {
		return err
	}
	return d.Tx(ctx, func(tx *Tx) error {
		for _, m := range migrations {
			if last != nil {
				// Number(null) is 0.
				applied := 0.0
				if *last != nil {
					applied = js.ParseNumber(**last)
				}
				if !(applied < m.when) {
					continue
				}
			}
			for _, statement := range m.statements {
				if _, err := Exec(ctx, tx, Raw(statement)); err != nil {
					return err
				}
			}
			_, err := Exec(ctx, tx, F(`insert into "drizzle"."__drizzle_migrations" ("hash", "created_at") values(?, ?)`,
				m.hash, strconv.FormatFloat(m.when, 'f', -1, 64)))
			if err != nil {
				return err
			}
		}
		return nil
	})
}
