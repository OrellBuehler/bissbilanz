package web

import (
	"errors"
	"path"
	"strings"
	"unsafe"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

var ErrForm = errors.New("the body is not form data")

// ParseForm reads form data as Bun's request.formData() does, which is not how
// RFC 7578 reads: a part's Content-Type counts only when it stands before the
// Content-Disposition, so a file is normally typed by the extension of its name,
// and by its first bytes where the name says nothing. The files are parts of
// data, not copies: an upload can take most of the memory there is.
func ParseForm(contentType string, data []byte) (Form, error) {
	lower := asciiLower(contentType)
	urlencoded := strings.Contains(lower, "application/x-www-form-urlencoded")
	var boundary string
	if !urlencoded {
		var ok bool
		if boundary, ok = formBoundary(contentType, lower); !ok {
			return nil, ErrForm
		}
	}
	if urlencoded {
		var form Form
		// Unlike URLSearchParams, a leading question mark is part of the first name.
		for _, p := range weburl.ParseParams("?" + js.DecodeText(data)) {
			form = append(form, Field{Name: p.Key, Text: p.Value})
		}
		return form, nil
	}
	return parseMultipart(unsafe.String(unsafe.SliceData(data), len(data)), boundary)
}

func asciiLower(s string) string {
	b := []byte(s)
	for i, c := range b {
		if 'A' <= c && c <= 'Z' {
			b[i] = c + 'a' - 'A'
		}
	}
	return string(b)
}

func formBoundary(contentType, lower string) (string, bool) {
	if !strings.Contains(lower, "multipart/form-data") {
		return "", false
	}
	_, after, found := strings.Cut(lower, "boundary=")
	if !found {
		return "", false
	}
	value := contentType[len(contentType)-len(after):]
	if quoted, ok := strings.CutPrefix(value, `"`); ok {
		boundary, _, closed := strings.Cut(quoted, `"`)
		return boundary, closed && boundary != ""
	}
	boundary, _, _ := strings.Cut(value, ";")
	return boundary, boundary != ""
}

func parseMultipart(input, boundary string) (Form, error) {
	if len(boundary) > 72 {
		return nil, ErrForm
	}
	end := strings.LastIndex(input, "--"+boundary+"--")
	if end < 0 {
		return nil, ErrForm
	}
	var form Form
	for i, part := range strings.Split(input[:end], "--"+boundary+"\r\n") {
		if i == 0 {
			continue
		}
		at := strings.Index(part, "\r\n\r\n")
		if at < 0 {
			return nil, ErrForm
		}
		header, body := part[:at+2], strings.TrimSuffix(part[at+4:], "\r\n")
		var name, filename, kind string
		isFile := false
		for header != "" && !(name != "" && isFile) {
			var line string
			line, header, _ = strings.Cut(header, "\r\n")
			key, value, colon := strings.Cut(line, ":")
			if !colon {
				return nil, ErrForm
			}
			switch {
			case strings.EqualFold(key, "content-disposition"):
				value = strings.Trim(value, " \t")
				if len(value) < 10 || !strings.EqualFold(value[:10], "form-data;") {
					continue
				}
				value = strings.Trim(value[10:], " \t")
				for {
					k, rest, found := strings.Cut(value, "=")
					if !found {
						break
					}
					k = strings.Trim(k, " ;\t")
					var field string
					field, value = dispositionValue(strings.TrimPrefix(rest, `"`))
					field = inlined(field)
					switch {
					case strings.EqualFold(k, "name"):
						name = field
					case strings.EqualFold(k, "filename"):
						filename, isFile = field, true
					}
					if name != "" && isFile {
						break
					}
					_, after, more := strings.Cut(value, ";")
					if !more {
						break
					}
					value = after
				}
			case kind == "" && strings.EqualFold(key, "content-type"):
				kind = strings.Trim(value, "; \t")
			}
		}
		if name == "" {
			continue
		}
		field := Field{Name: strings.Clone(js.ValidUTF8(name))}
		if isFile {
			if kind == "" || !isASCII(kind) {
				if kind = typeByExtension(filename); kind == "" {
					kind = typeByContent(body)
				}
			}
			field.File = &File{
				Name: strings.Clone(js.ValidUTF8(filename)), Type: strings.Clone(kind),
				Bytes: unsafe.Slice(unsafe.StringData(body), len(body)),
			}
		} else {
			field.Text = js.DecodeText([]byte(body))
		}
		form = append(form, field)
	}
	return form, nil
}

// inlined is what survives of a name in Bun: up to eight bytes are stored in the
// string value itself, which ends at a NUL, unless the eighth has the high bit.
func inlined(s string) string {
	if len(s) > 8 || len(s) == 8 && s[7] >= 0x80 {
		return s
	}
	s, _, _ = strings.Cut(s, "\x00")
	return s
}

// dispositionValue cuts a value at the first quote that no backslash escapes.
func dispositionValue(s string) (value, rest string) {
	for i := 0; i < len(s); i++ {
		switch s[i] {
		case '"':
			return s[:i], s[i+1:]
		case '\\':
			if i+1 < len(s) && s[i+1] == '"' {
				i++
			}
		}
	}
	return s, ""
}

func isASCII(s string) bool {
	for i := 0; i < len(s); i++ {
		if s[i] >= 0x80 {
			return false
		}
	}
	return true
}

// ContentType is Bun's type of a file by its name.
func ContentType(filename string) string {
	if kind := typeByExtension(filename); kind != "" {
		return kind
	}
	return bytesType
}

func typeByExtension(filename string) string {
	base := path.Base(filename)
	dot := strings.LastIndexByte(base, '.')
	if dot <= 0 {
		return ""
	}
	return mimeTypes[asciiLower(base[dot+1:])]
}

// Bun's MimeType.sniff.
var signatures = []struct{ prefix, kind string }{
	{"\x89PNG\r\n\x1a\n", "image/png"},
	{"\xff\xd8\xff", "image/jpeg"},
	{"GIF89a", "image/gif"},
	{"BM", "image/bmp"},
	{"II*\x00", "image/tiff"},
	{"MM\x00*", "image/tiff"},
}

func typeByContent(data string) string {
	for _, s := range signatures {
		if strings.HasPrefix(data, s.prefix) {
			return s.kind
		}
	}
	return ""
}
