// Package web answers HTTP requests as SvelteKit on Bun does.
package web

import (
	"bytes"
	"context"
	"errors"
	"io"
	"mime"
	"mime/multipart"
	"net"
	"net/http"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

// Locals is App.Locals.
type Locals struct {
	User    *db.UsersRow
	Session *db.SessionsRow
	// TokenScopes is nil without a bearer token.
	TokenScopes   []string
	TokenFamilyID string
}

// Event is a request on its way through the hooks to its handler.
type Event struct {
	Request *http.Request
	Method  string
	// URL is what the client asked for on the public origin; a /de prefix stays.
	URL     *weburl.URL
	Params  map[string]string
	RouteID string
	Locale  string
	Cookies *Cookies
	Locals  Locals

	server  *Server
	route   *route
	limit   *limitedBody
	headers http.Header
	body    []byte
	bodyErr error
	read    bool
}

// Ctx outlives the client's connection, because the original finishes its work
// when a client hangs up. Client is the one that ends with it.
func (e *Event) Ctx() context.Context { return context.WithoutCancel(e.Request.Context()) }

func (e *Event) Client() context.Context { return e.Request.Context() }

// Header is request.headers.get(name), or "" without it.
func (e *Event) Header(name string) string {
	v, _ := e.LookupHeader(name)
	return v
}

func (e *Event) LookupHeader(name string) (string, bool) {
	name = http.CanonicalHeaderKey(name)
	if name == "Host" {
		return e.Request.Host, true
	}
	values, ok := e.Request.Header[name]
	if !ok {
		return "", false
	}
	sep := ", "
	if name == "Cookie" {
		sep = "; "
	}
	return latin1(strings.Join(values, sep)), true
}

// SetHeader is setHeaders.
func (e *Event) SetHeader(name, value string) { e.headers.Set(name, value) }

// Query is url.searchParams.
func (e *Event) Query() weburl.Params { return e.URL.Params() }

// Bytes is the request body; it can be read any number of times.
func (e *Event) Bytes() ([]byte, error) {
	if !e.read {
		e.read = true
		e.body, e.bodyErr = io.ReadAll(e.Request.Body)
	}
	return e.body, e.bodyErr
}

// Text is request.text().
func (e *Event) Text() (string, error) {
	b, err := e.Bytes()
	if err != nil {
		return "", err
	}
	return js.DecodeText(b), nil
}

// TooLarge reports whether the body turned out to be longer than the server
// takes. The client gets a bare 413 then, whatever the handler answers.
func (e *Event) TooLarge() bool { return e.limit != nil && e.limit.over }

// JSON is request.json().
func (e *Event) JSON() (any, error) {
	b, err := e.Bytes()
	if err != nil {
		return nil, err
	}
	return js.Parse(b)
}

// Body streams the request body, for handlers that must not hold it in memory.
func (e *Event) Body() io.Reader {
	if e.read {
		return bytes.NewReader(e.body)
	}
	e.read, e.bodyErr = true, errors.New("the body is already being read")
	return e.Request.Body
}

// File is an uploaded file. Type is what the part said, or application/octet-stream.
type File struct {
	Name, Type string
	Bytes      []byte
}

// Field is a form field: a text, or a file.
type Field struct {
	Name string
	Text string
	File *File
}

// Form is FormData.
type Form []Field

func (f Form) Get(name string) *Field {
	for i := range f {
		if f[i].Name == name {
			return &f[i]
		}
	}
	return nil
}

// Text is the first value of the field when it is a text.
func (f Form) Text(name string) (string, bool) {
	if v := f.Get(name); v != nil && v.File == nil {
		return v.Text, true
	}
	return "", false
}

func (f Form) All(name string) []Field {
	var out []Field
	for _, v := range f {
		if v.Name == name {
			out = append(out, v)
		}
	}
	return out
}

var ErrForm = errors.New("the body is not form data")

// Form is request.formData().
func (e *Event) Form() (Form, error) {
	b, err := e.Bytes()
	if err != nil {
		return nil, err
	}
	return ParseForm(e.Header("Content-Type"), bytes.NewReader(b))
}

// ParseForm reads form data of the given content type.
func ParseForm(contentType string, r io.Reader) (Form, error) {
	kind, params, err := mime.ParseMediaType(contentType)
	if err != nil {
		return nil, ErrForm
	}
	switch kind {
	case "application/x-www-form-urlencoded":
		b, err := io.ReadAll(r)
		if err != nil {
			return nil, err
		}
		var form Form
		for _, p := range weburl.ParseParams(js.DecodeText(b)) {
			form = append(form, Field{Name: p.Key, Text: p.Value})
		}
		return form, nil
	case "multipart/form-data":
		if params["boundary"] == "" {
			return nil, ErrForm
		}
		reader := multipart.NewReader(r, params["boundary"])
		var form Form
		for {
			part, err := reader.NextRawPart()
			if err == io.EOF {
				return form, nil
			}
			if err != nil {
				return nil, errors.Join(ErrForm, err)
			}
			data, err := io.ReadAll(part)
			if err != nil {
				return nil, errors.Join(ErrForm, err)
			}
			_, disposition, err := mime.ParseMediaType(part.Header.Get("Content-Disposition"))
			if err != nil {
				return nil, errors.Join(ErrForm, err)
			}
			field := Field{Name: disposition["name"]}
			if name, isFile := disposition["filename"]; isFile {
				kind := part.Header.Get("Content-Type")
				if kind == "" {
					kind = "application/octet-stream"
				}
				field.File = &File{Name: name, Type: kind, Bytes: data}
			} else {
				field.Text = js.DecodeText(data)
			}
			form = append(form, field)
		}
	}
	return nil, ErrForm
}

// ClientAddress is getClientAddress().
func (e *Event) ClientAddress() (string, error) { return e.server.clientAddress(e) }

func (e *Event) socketAddress() string {
	host, _, err := net.SplitHostPort(e.Request.RemoteAddr)
	if err != nil {
		return e.Request.RemoteAddr
	}
	return host
}
