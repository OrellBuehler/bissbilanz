package account

import (
	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/images"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/preferences"
	"github.com/OrellBuehler/bissbilanz/backend/internal/signin"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

func get(e *web.Event, userID string) (*web.Response, error) {
	user, err := db.One[*js.Object](e.Ctx(), app.DB(), db.F(
		`select email as "email", name as "name", created_at as "createdAt" from users where id = ?`, userID))
	if err != nil {
		return nil, err
	}
	dataRange, err := signin.AccountDataRange(e.Ctx(), userID)
	if err != nil {
		return nil, err
	}
	if user == nil {
		return nil, api.Fail(404, "User not found")
	}
	return web.JSON(js.NewObject("user", *user, "dataRange", dataRange)), nil
}

func remove(e *web.Event, userID string) (*web.Response, error) {
	if err := api.RateLimit("account:delete:"+userID, 3, api.Minute); err != nil {
		return nil, api.RateLimited(api.RetryAfter(err), "Too many requests")
	}
	if err := signin.DeleteAccount(e.Ctx(), userID); err != nil {
		return nil, err
	}
	e.Cookies.Delete("session", web.CookieOptions{Path: "/"})
	return web.NoContent(), nil
}

func export(e *web.Event, userID string) (*web.Response, error) {
	if err := api.RateLimit("account:export:"+userID, 5, 3_600_000); err != nil {
		return nil, err
	}
	archive, err := BuildExport(e.Ctx(), userID)
	if err != nil {
		return nil, err
	}
	date := js.ISOString(clock.Now())[:10]
	response := web.Bytes(200, "application/zip", nil)
	response.Stream = archive.Stream
	return response.
		Set("Content-Disposition", `attachment; filename="bissbilanz-export-`+date+`.zip"`).
		Set("Cache-Control", "no-store"), nil
}

func restore(e *web.Event, userID string) (*web.Response, error) {
	if err := api.RateLimit("account:import:"+userID, 20, 3_600_000); err != nil {
		return nil, err
	}
	if js.ParseNumber(e.Header("Content-Length")) > maxImportBytes+1024 {
		return nil, api.Fail(400, "File must be 20MB or smaller")
	}
	form, err := images.ReadCappedForm(e, maxImportBytes, nil)
	if err != nil {
		return nil, err
	}
	file := form.Get("file")
	if file == nil || file.File == nil {
		return nil, api.Fail(400, "Missing import file")
	}
	mode := "preview"
	if field := form.Get("mode"); field != nil {
		mode = ""
		if field.File == nil {
			mode = field.Text
		}
	}
	if mode != "preview" && mode != "commit" {
		return nil, api.Fail(400, "Invalid import mode")
	}
	format := ""
	if text, ok := form.Text("format"); ok && text != "" {
		switch text {
		case formatArchive, formatWeightCSV, formatSleepCSV:
			format = text
		default:
			return nil, api.Fail(400, "Invalid import format")
		}
	}

	timeZone, err := preferences.UserTimeZone(e.Ctx(), userID)
	if err != nil {
		return nil, err
	}
	parsed, err := parseImportFile(file.File, timeZone, format)
	if err != nil {
		return nil, err
	}
	result, err := runImport(e.Ctx(), userID, parsed, mode)
	if err != nil {
		return nil, err
	}
	return web.JSON(result), nil
}

// Routes registers /api/account.
func Routes(r *web.Router) {
	r.Handle("/api/account", web.Methods{GET: api.Authed(get), DELETE: api.AccountOwner(remove)})
	r.Handle("/api/account/export", web.Methods{GET: api.AccountOwner(export)})
	r.Handle("/api/account/import", web.Methods{POST: api.AccountOwner(restore)})
}
