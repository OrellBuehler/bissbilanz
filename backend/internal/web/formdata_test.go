package web

import (
	"bytes"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/vectors"
)

func TestFormVectors(t *testing.T) {
	vectors.Replay(t, "form", func(args vectors.Args) (any, error) {
		var contentType string
		var body []byte
		args.Into(&contentType, &body)
		form, err := ParseForm(contentType, bytes.NewReader(body))
		if err != nil {
			return nil, err
		}
		out := []any{}
		for _, f := range form {
			if f.File == nil {
				out = append(out, js.NewObject("name", f.Name, "text", f.Text))
				continue
			}
			out = append(out, js.NewObject("name", f.Name, "file", f.File.Name, "type", f.File.Type, "content", js.DecodeText(f.File.Bytes)))
		}
		return out, nil
	})
}
