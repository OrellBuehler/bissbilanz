package images

import (
	"context"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
)

// scratch starts the package on an empty database with the tables that
// unlinking reads, and returns the upload directory.
func scratch(t *testing.T) string {
	t.Helper()
	address := os.Getenv("PARITY_DATABASE_URL")
	if address == "" {
		address = "postgres://parity:parity@localhost:55432/parity"
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	open := func(u string) *db.DB {
		c := db.ConfigFromEnv(func(string) (string, bool) { return "", false })
		c.URL = u
		d, err := db.Open(context.Background(), c)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(d.Close)
		return d
	}
	admin := open(address)
	if err := admin.Ping(ctx); err != nil {
		t.Skipf("no PostgreSQL: %v", err)
	}
	name := fmt.Sprintf("godb_%d_%d", os.Getpid(), time.Now().UnixNano())
	if _, err := db.Exec(ctx, admin, db.Raw("create database "+name)); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := db.Exec(context.Background(), admin, db.Raw("drop database "+name+" with (force)")); err != nil {
			t.Error(err)
		}
	})
	u, err := url.Parse(address)
	if err != nil {
		t.Fatal(err)
	}
	u.Path = "/" + name
	database := open(u.String())
	for _, statement := range []string{
		"create table uploads (filename text primary key, user_id text)",
		"create table chat_messages (id text, user_id text, image_urls text[])",
		"create table chat_queued_messages (id text, user_id text, image_urls text[])",
		"insert into uploads values ('a1.webp','me'), ('a2.webp','me'), ('b1.webp','other'), ('c1.webp','me'), ('d1.webp','me'), ('e1.webp','me')",
		"insert into chat_messages values ('m','me',array['/uploads/c1.webp'])",
		"insert into chat_queued_messages values ('q','me',array['/uploads/d1.webp'])",
	} {
		if _, err := db.Exec(ctx, database, db.Raw(statement)); err != nil {
			t.Fatal(err)
		}
	}
	dir := t.TempDir()
	app.Start(&config.Config{UploadDir: dir}, database)
	t.Cleanup(func() { app.Start(nil, nil) })
	// e1 has a row and no file.
	for _, file := range []string{"a1.webp", "a2.webp", "b1.webp", "c1.webp", "d1.webp", "f1.webp"} {
		if err := os.WriteFile(filepath.Join(dir, file), nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func left(t *testing.T, dir string) (files, rows []string) {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		files = append(files, e.Name())
	}
	found, err := db.All[struct {
		Filename string `db:"filename"`
	}](context.Background(), app.DB(), db.Raw("select filename from uploads order by filename"))
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range found {
		rows = append(rows, r.Filename)
	}
	return files, rows
}

func TestUnlinkUploads(t *testing.T) {
	dir := scratch(t)
	ctx := context.Background()
	UnlinkUploads(ctx, []string{
		"/uploads/a1.webp", "/uploads/a1.webp", "/uploads/a2.webp",
		"/uploads/b1.webp", "/uploads/c1.webp", "/uploads/d1.webp", "/uploads/e1.webp", "/uploads/f1.webp",
		"", "a1.webp", "https://example.com/uploads/b1.webp", "/uploads/../b1.webp",
	}, "me")
	// Someone else's, attached in the chat and unowned files stay; a row
	// without a file goes.
	files, rows := left(t, dir)
	if want := []string{"b1.webp", "c1.webp", "d1.webp", "f1.webp"}; !slices.Equal(files, want) {
		t.Errorf("files %v, want %v", files, want)
	}
	if want := []string{"b1.webp", "c1.webp", "d1.webp"}; !slices.Equal(rows, want) {
		t.Errorf("rows %v, want %v", rows, want)
	}

	UnlinkUpload(ctx, "/uploads/b1.webp", "other")
	if err := ForgetUploads(ctx, nil); err != nil {
		t.Fatal(err)
	}
	if err := ForgetUploads(ctx, []string{"c1.webp", "d1.webp", "gone.webp"}); err != nil {
		t.Fatal(err)
	}
	files, rows = left(t, dir)
	if want := []string{"c1.webp", "d1.webp", "f1.webp"}; !slices.Equal(files, want) || len(rows) != 0 {
		t.Errorf("files %v, rows %v", files, rows)
	}
}

func TestCleanupFailsClosed(t *testing.T) {
	dir := scratch(t)
	// foods is missing, so reading the references fails.
	old := time.Now().Add(-48 * time.Hour)
	if err := os.Chtimes(filepath.Join(dir, "f1.webp"), old, old); err != nil {
		t.Fatal(err)
	}
	removed, err := cleanup(context.Background(), time.Now())
	files, rows := left(t, dir)
	if err == nil || removed != 0 || len(files) != 6 || len(rows) != 6 {
		t.Errorf("removed %d (%v), files %v, rows %v", removed, err, files, rows)
	}
}
