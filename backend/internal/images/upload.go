package images

import (
	"bytes"
	"io"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

const multipartOverheadBytes = 64 * 1024

// ReadCappedForm is readCappedFormData: it reads at most maxBytes of form data,
// plus its framing. tooLarge may be nil.
func ReadCappedForm(e *web.Event, maxBytes int64, tooLarge func() error) (web.Form, error) {
	limit := maxBytes + multipartOverheadBytes
	if tooLarge == nil {
		tooLarge = func() error {
			return api.Fail(400, "File must be "+js.NumberString(js.Round(float64(maxBytes)/1024/1024))+"MB or smaller")
		}
	}
	notForm := api.Fail(400, "Expected a multipart/form-data upload")
	if declared := js.ParseNumber(e.Header("Content-Length")); declared > float64(limit) {
		return nil, tooLarge()
	}
	data, err := io.ReadAll(io.LimitReader(e.Body(), limit+1))
	if int64(len(data)) > limit {
		return nil, tooLarge()
	}
	if err != nil {
		return nil, notForm
	}
	form, err := web.ParseForm(e.Header("Content-Type"), bytes.NewReader(data))
	if err != nil {
		return nil, notForm
	}
	return form, nil
}
