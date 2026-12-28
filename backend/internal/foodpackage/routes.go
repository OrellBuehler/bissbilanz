package foodpackage

import (
	"context"

	"github.com/OrellBuehler/bissbilanz/backend/internal/account"
	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/images"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/ownership"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

func foodImport(e *web.Event, userID string) (*web.Response, error) {
	data, err := api.Parse[*js.Object](e, "foodImportSchema")
	if err != nil {
		return nil, err
	}
	items, _ := data.Get("foods").([]any)
	rows := make([]*js.Object, len(items))
	for i, item := range items {
		rows[i], _ = item.(*js.Object)
	}
	outcome, err := foods.ImportFoods(e.Ctx(), userID, rows)
	if err != nil {
		return nil, err
	}
	return web.JSONStatus(201, js.NewObject("foods", outcome.Foods, "created", len(outcome.Foods), "skipped", outcome.Skipped)), nil
}

func selectionOf(e *web.Event) (*selectionRequest, error) {
	body, err := api.Body(e)
	if err != nil {
		return nil, err
	}
	return parseSelection(body)
}

func summaryRoute(e *web.Event, userID string) (*web.Response, error) {
	request, err := selectionOf(e)
	if err != nil {
		return nil, err
	}
	result, err := summarize(e.Ctx(), userID, request)
	if err != nil {
		return nil, err
	}
	return web.JSON(result), nil
}

func exportRoute(e *web.Event, userID string) (*web.Response, error) {
	request, err := selectionOf(e)
	if err != nil {
		return nil, err
	}
	if err := api.RateLimit("foods:package:export:"+userID, 20, 3_600_000); err != nil {
		return nil, err
	}
	built, err := ownership.RunExclusive(func() (*builtPackage, error) { return build(e.Ctx(), userID, request) })
	if err != nil {
		return nil, err
	}
	return web.Bytes(200, "application/zip", built.bytes).
		Set("Content-Disposition", contentDisposition(built.filename, clock.Now())).
		Set("Cache-Control", "no-store"), nil
}

// receive reads the multipart file of a package upload, refusing a body that is
// too large early.
func receive(e *web.Event) ([]byte, web.Form, error) {
	if js.ParseNumber(e.Header("Content-Length")) > maxPackageBytes+64*1024 {
		return nil, nil, tooLarge()
	}
	form, err := images.ReadCappedForm(e, maxPackageBytes, tooLarge)
	if err != nil {
		return nil, nil, err
	}
	file := form.Get("file")
	if file == nil || file.File == nil {
		return nil, nil, api.Fail(400, "Missing package file")
	}
	if len(file.File.Bytes) > maxPackageBytes {
		return nil, nil, tooLarge()
	}
	return file.File.Bytes, form, nil
}

func limitImport(userID string) error {
	return api.RateLimit("foods:package:import:"+userID, 30, 3_600_000)
}

func previewRoute(e *web.Event, userID string) (*web.Response, error) {
	if err := limitImport(userID); err != nil {
		return nil, err
	}
	data, _, err := receive(e)
	if err != nil {
		return nil, err
	}
	result, err := ownership.RunExclusive(func() (*preview, error) {
		pkg, err := readPackage(data)
		if err != nil {
			return nil, err
		}
		return plan(e.Ctx(), userID, pkg)
	})
	if err != nil {
		return nil, err
	}
	response := web.Bytes(200, "application/json", nil)
	response.Stream = func(_ context.Context, w web.Flusher) error {
		return result.write(func(piece []byte) error {
			if _, err := w.Write(piece); err != nil {
				return err
			}
			return w.Flush()
		})
	}
	return response, nil
}

func importRoute(e *web.Event, userID string) (*web.Response, error) {
	if err := limitImport(userID); err != nil {
		return nil, err
	}
	data, form, err := receive(e)
	if err != nil {
		return nil, err
	}
	pkg, err := readPackage(data)
	if err != nil {
		return nil, err
	}
	text := ""
	if field := form.Get("resolutions"); field != nil {
		text = field.Text
		if field.File != nil {
			text = js.DecodeText(field.File.Bytes)
		}
	}
	if text == "" {
		return nil, api.Fail(400, "Missing resolutions")
	}
	body, err := account.ParseJSON(text)
	if err != nil {
		return nil, api.Fail(400, "resolutions must be JSON")
	}
	parsed, invalid := zod.ParseInto[*js.Object]("foodPackageResolutionsSchema", body)
	if invalid != nil {
		return nil, invalid
	}
	chosen := &resolutions{}
	if err := zod.Decode(parsed, chosen); err != nil {
		return nil, err
	}
	result, err := commit(e.Ctx(), userID, pkg, chosen)
	if err != nil {
		return nil, err
	}
	return web.JSONStatus(201, result), nil
}

// Routes registers /api/foods/import and /api/foods/package.
func Routes(r *web.Router) {
	r.Handle("/api/foods/import", web.Methods{POST: api.Authed(foodImport)})
	r.Handle("/api/foods/package/summary", web.Methods{POST: api.Authed(summaryRoute)})
	r.Handle("/api/foods/package/export", web.Methods{POST: api.Authed(exportRoute)})
	r.Handle("/api/foods/package/preview", web.Methods{POST: api.Authed(previewRoute)})
	r.Handle("/api/foods/package/import", web.Methods{POST: api.Authed(importRoute)})
}
