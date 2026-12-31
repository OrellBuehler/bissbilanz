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
	data, err := readBody(io.LimitReader(e.Body(), limit+1), js.ParseNumber(e.Header("Content-Length")))
	if int64(len(data)) > limit {
		return nil, tooLarge()
	}
	if err != nil {
		return nil, notForm
	}
	form, err := web.ParseForm(e.Header("Content-Type"), data)
	if err != nil {
		return nil, notForm
	}
	return form, nil
}

// readBody is io.ReadAll for a body that says how long it is: a buffer that
// grows step by step takes more than twice the memory. A declared length is only
// believed once the first megabyte has come.
func readBody(r io.Reader, declared float64) ([]byte, error) {
	const first = 1 << 20
	var b bytes.Buffer
	if _, err := b.ReadFrom(io.LimitReader(r, first)); err != nil {
		return nil, err
	}
	if rest := declared - first; b.Len() == first && rest > 0 {
		b.Grow(int(rest) + bytes.MinRead)
	}
	_, err := b.ReadFrom(r)
	return b.Bytes(), err
}
