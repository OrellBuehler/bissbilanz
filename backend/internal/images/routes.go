package images

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

func Routes(r *web.Router) {
	r.Handle("/api/images/upload", web.Methods{POST: api.Authed(upload)})
	r.Handle("/uploads/[filename]", web.Methods{GET: serve})
}

func upload(e *web.Event, userID string) (*web.Response, error) {
	form, err := ReadCappedForm(e, MaxUploadBytes, nil)
	if err != nil {
		return nil, err
	}
	bad := func(message string) (*web.Response, error) {
		return web.JSONStatus(400, api.ErrorBody(message)), nil
	}
	field := form.Get("image")
	if field == nil || field.File == nil {
		return bad("Missing image file")
	}
	if !strings.HasPrefix(field.File.Type, "image/") {
		return bad("File must be an image")
	}
	if len(field.File.Bytes) > MaxUploadBytes {
		return bad("File must be 10MB or smaller")
	}
	var options Options
	if purpose := form.Get("purpose"); purpose != nil {
		if purpose.File != nil || (purpose.Text != "thumbnail" && purpose.Text != "recipe_step") {
			return bad("Unknown image purpose")
		}
		if purpose.Text == "recipe_step" {
			options = Options{MaxDim: RecipeStepMaxDim, Inside: true}
		}
	}
	imageURL, err := ProcessImageBytes(e.Ctx(), field.File.Bytes, userID, options)
	if err != nil {
		return nil, err
	}
	return web.JSONStatus(201, js.NewObject("imageUrl", imageURL)), nil
}

func serve(e *web.Event) (*web.Response, error) {
	filename := e.Params["filename"]
	if !FilenamePattern.MatchString(filename) {
		return nil, web.Error(400, "Invalid filename")
	}
	if e.Locals.User == nil {
		return nil, web.Error(401, "Authentication required")
	}
	owns, err := OwnsUpload(e.Ctx(), e.Locals.User.ID, filename)
	if err != nil {
		return nil, err
	}
	if !owns {
		return nil, web.Error(403, "Access denied")
	}
	data, err := os.ReadFile(filepath.Join(UploadDir(), filename))
	if err != nil {
		var level []report.Option
		if errors.Is(err, fs.ErrNotExist) {
			level = append(level, report.Warning)
		}
		report.Error(e.Ctx(), err, level...)
		return nil, web.Error(404, "Image not found")
	}
	if e.Method == "HEAD" {
		// Bun announces no length for the bytes it does not send.
		data = nil
	}
	return web.Bytes(200, "image/webp", data).Set("Cache-Control", "private, max-age=31536000, immutable"), nil
}
