// Package pages serves the built web app: the files of build/client, the public
// pages as finished HTML, and one empty page for everything the browser renders.
package pages

import (
	"bytes"
	"cmp"
	"compress/gzip"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io/fs"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

// Options are what the pages depend on besides the build.
type Options struct {
	// AppURL is where the server is reached. Only the public site counts visits.
	AppURL string
	// Env are the PUBLIC_ variables of src/env.ts.
	Env map[string]string
}

// Site is a build, read once.
type Site struct {
	files map[string]file
	// pages are the public ones by their path, the German ones below /de.
	pages map[string]page
	// app and embed are the empty one, by language.
	app, embed map[string]page
	// documents are the finished answers of the other endpoints, such as the sitemap.
	documents map[string]string
	routes    []string
	env       string
}

type file struct {
	path, contentType, etag string
	changed                 time.Time
	immutable               bool
	// encodings are the compressed copies beside it, the best one first.
	encodings []string
}

// Open reads the build in dir, which holds client and pages.
func Open(dir string, options Options) (*Site, error) {
	s := &Site{files: map[string]file{}, pages: map[string]page{}, app: map[string]page{}, embed: map[string]page{}, documents: map[string]string{}}
	if err := s.readFiles(filepath.Join(dir, "client")); err != nil {
		return nil, err
	}
	if err := s.readPages(filepath.Join(dir, "pages"), countsVisits(options.AppURL)); err != nil {
		return nil, err
	}
	env, err := json.Marshal(options.Env)
	if err != nil {
		return nil, err
	}
	s.env = "export const env=" + string(env)
	return s, nil
}

const immutable = "/_app/immutable/"

func (s *Site) readFiles(root string) error {
	return walk(root, func(name string, info fs.FileInfo) error {
		if ext := path.Ext(name); ext == ".br" || ext == ".gz" {
			return nil
		}
		full := filepath.Join(root, filepath.FromSlash(name))
		f := file{path: full, contentType: web.ContentType(name), changed: info.ModTime(), immutable: strings.HasPrefix(name, immutable)}
		if f.immutable {
			// Its name has the hash of its content.
			f.etag = `"` + path.Base(name) + `"`
		} else {
			content, err := os.ReadFile(full)
			if err != nil {
				return err
			}
			f.etag = etag(content)
		}
		for _, ext := range []string{"br", "gz"} {
			if _, err := os.Stat(full + "." + ext); err == nil {
				f.encodings = append(f.encodings, ext)
			}
		}
		s.files[name] = f
		return nil
	})
}

func walk(root string, visit func(name string, info fs.FileInfo) error) error {
	return filepath.WalkDir(root, func(full string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return err
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		return visit("/"+filepath.ToSlash(strings.TrimPrefix(full, root+string(filepath.Separator))), info)
	})
}

func etag(content []byte) string {
	sum := sha256.Sum256(content)
	return `"` + base64.RawURLEncoding.EncodeToString(sum[:15]) + `"`
}

// Serve answers a request for a file of the build. It reports whether there is one.
func (s *Site) Serve(w http.ResponseWriter, r *http.Request, name string) bool {
	f, ok := s.files[name]
	if !ok || (r.Method != http.MethodGet && r.Method != http.MethodHead) {
		return false
	}
	h := w.Header()
	h.Set("Content-Type", f.contentType)
	if f.immutable {
		h.Set("Cache-Control", "public,max-age=31536000,immutable")
	}
	full, tag := f.path, f.etag
	if len(f.encodings) > 0 {
		h.Set("Vary", "Accept-Encoding")
		// A range is one of the file itself.
		if encoding := negotiate(r.Header.Get("Accept-Encoding"), f.encodings); encoding != "" && r.Header.Get("Range") == "" {
			full, tag = full+"."+encoding, strings.TrimSuffix(tag, `"`)+"-"+encoding+`"`
			h.Set("Content-Encoding", encodingNames[encoding])
		}
	}
	content, err := os.Open(full)
	if err != nil {
		http.Error(w, "Internal Error", http.StatusInternalServerError)
		return true
	}
	defer func() { _ = content.Close() }()
	if info, err := content.Stat(); err == nil && h.Get("Content-Encoding") != "" {
		// ServeContent leaves the length of an encoded body to its caller.
		h.Set("Content-Length", fmt.Sprint(info.Size()))
	}
	h.Set("Etag", tag)
	http.ServeContent(w, r, "", f.changed, content)
	return true
}

var (
	encodingNames = map[string]string{"br": "br", "gz": "gzip"}
	refusedCoding = regexp.MustCompile(`;\s*q=0(?:\.0*)?$`)
)

// negotiate picks the first of the encodings the header accepts.
func negotiate(header string, encodings []string) string {
	accepted := map[string]bool{}
	for part := range strings.SplitSeq(strings.ToLower(header), ",") {
		part = strings.TrimSpace(part)
		name, _, _ := strings.Cut(part, ";")
		accepted[strings.TrimSpace(name)] = !refusedCoding.MatchString(part)
	}
	for _, encoding := range encodings {
		name := encodingNames[encoding]
		if on, named := accepted[name]; on || (!named && accepted["*"]) {
			return encoding
		}
	}
	return ""
}

// page is a finished HTML file.
type page struct {
	html, compressed []byte
	etag, policy     string
	noindex          bool
}

var (
	policyTag = regexp.MustCompile(`\s*<meta http-equiv="content-security-policy" content="([^"]*)">`)
	analytics = regexp.MustCompile(`(?s)<!-- analytics -->.*?<!-- /analytics -->`)
)

const publicSite = "https://bissbilanz.orellbuehler.ch"

// countsVisits: self-hosted and local servers report nothing.
func countsVisits(appURL string) bool { return strings.TrimRight(appURL, "/") == publicSite }

// newPage takes the policy out of the page, since a <meta> cannot say who may frame it.
func newPage(content []byte, counted bool) (page, error) {
	found := policyTag.FindSubmatch(content)
	if found == nil {
		return page{}, errors.New("no content security policy")
	}
	content = policyTag.ReplaceAllLiteral(content, nil)
	if !counted {
		content = analytics.ReplaceAllLiteral(content, nil)
	}
	var compressed bytes.Buffer
	z, err := gzip.NewWriterLevel(&compressed, gzip.BestCompression)
	if err != nil {
		return page{}, err
	}
	if _, err := z.Write(content); err != nil {
		return page{}, err
	}
	if err := z.Close(); err != nil {
		return page{}, err
	}
	return page{
		html: content, compressed: compressed.Bytes(), etag: etag(content),
		policy: html.UnescapeString(string(found[1])) + "; frame-ancestors 'none'",
	}, nil
}

func (s *Site) readPages(root string, counted bool) error {
	list, err := os.ReadFile(filepath.Join(root, "routes.json"))
	if err != nil {
		return err
	}
	if err := json.Unmarshal(list, &s.routes); err != nil {
		return fmt.Errorf("routes.json: %w", err)
	}
	empty, err := os.ReadFile(filepath.Join(root, "app.html"))
	if err != nil {
		return err
	}
	for _, language := range []string{"en", "de"} {
		content := bytes.Replace(empty, []byte(`<html lang="en"`), []byte(`<html lang="`+language+`"`), 1)
		app, err := newPage(content, counted)
		if err != nil {
			return fmt.Errorf("app.html: %w", err)
		}
		embed, err := newPage(content, false)
		if err != nil {
			return fmt.Errorf("app.html: %w", err)
		}
		app.noindex, embed.noindex = true, true
		embed.policy = embedPolicy(embed.policy)
		s.app[language], s.embed[language] = app, embed
	}
	return walk(root, func(name string, _ fs.FileInfo) error {
		full := filepath.Join(root, filepath.FromSlash(name))
		name, isPage := strings.CutSuffix(name, ".html")
		if name == "/app" || name == "/routes.json" {
			return nil
		}
		content, err := os.ReadFile(full)
		if err != nil {
			return err
		}
		if !isPage {
			s.documents[name] = string(content)
			return nil
		}
		if name == "/index" {
			name = "/"
		}
		if s.pages[name], err = newPage(content, counted); err != nil {
			return fmt.Errorf("%s: %w", full, err)
		}
		return nil
	})
}

// embedPolicy is what the pages shown inside the apps may do: nothing outside this server.
func embedPolicy(policy string) string {
	var out []string
	for directive := range strings.SplitSeq(policy, ";") {
		words := strings.Fields(directive)
		if len(words) == 0 {
			continue
		}
		switch words[0] {
		case "connect-src":
			words = []string{"connect-src", "'self'"}
		case "img-src":
			words = []string{"img-src", "'self'", "data:"}
		case "script-src", "frame-src":
			own := words[:1]
			for _, source := range words[1:] {
				if !strings.HasPrefix(source, "https:") {
					own = append(own, source)
				}
			}
			if words = own; len(own) == 1 {
				words = append(own, "'none'")
			}
		}
		out = append(out, strings.Join(words, " "))
	}
	return strings.Join(out, "; ")
}

// Routes registers the pages.
func (s *Site) Routes(r *web.Router) {
	r.Handle("/_app/env.js", web.Methods{GET: func(*web.Event) (*web.Response, error) {
		return web.Bytes(http.StatusOK, "application/javascript; charset=utf-8", []byte(s.env)).
			Set("Etag", etag([]byte(s.env))), nil
	}})
	for name, content := range s.documents {
		r.Handle(name, web.Methods{GET: func(*web.Event) (*web.Response, error) {
			return web.Bytes(http.StatusOK, "application/xml; charset=utf-8", []byte(content)).
				Set("Cache-Control", "public, max-age=3600"), nil
		}})
	}
	for _, id := range s.routes {
		r.Handle(id, web.Methods{GET: s.show, OPTIONS: func(*web.Event) (*web.Response, error) {
			return web.Empty(http.StatusNoContent).Set("Allow", "GET, HEAD, OPTIONS"), nil
		}})
	}
}

func (s *Site) show(e *web.Event) (*web.Response, error) {
	name := e.URL.Pathname
	// The English pages are also found below /en.
	if rest, ok := strings.CutPrefix(name, "/en"); ok && (rest == "" || rest[0] == '/') {
		name = cmp.Or(rest, "/")
	}
	if p, ok := s.pages[name]; ok {
		return p.response(e, http.StatusOK), nil
	}
	if strings.HasPrefix(e.RouteID, "/embed/") {
		return s.embed[e.Locale].response(e, http.StatusOK), nil
	}
	return s.app[e.Locale].response(e, http.StatusOK), nil
}

// Missing answers a request nothing else does.
func (s *Site) Missing(e *web.Event) (*web.Response, error) {
	switch name := e.URL.Pathname; {
	case strings.HasPrefix(name, "/_app/"):
		// A cache must not keep the absence of a file a newer build may have.
		return web.Text(http.StatusNotFound, "Not found").Set("Cache-Control", "public, max-age=0, must-revalidate"), nil
	case strings.HasPrefix(name, "/api/"), strings.HasSuffix(name, "/__data.json"):
		return web.JSONStatus(http.StatusNotFound, js.NewObject("error", "Not found")), nil
	case e.Method != http.MethodGet && e.Method != http.MethodHead:
		return web.Text(http.StatusNotFound, "Not found"), nil
	}
	return s.app[e.Locale].response(e, http.StatusNotFound), nil
}

func (p page) response(e *web.Event, status int) *web.Response {
	body, tag := p.html, p.etag
	zipped := negotiate(e.Header("Accept-Encoding"), []string{"gz"}) != ""
	if zipped {
		body, tag = p.compressed, strings.TrimSuffix(tag, `"`)+`-gz"`
	}
	response := web.Bytes(status, "text/html; charset=utf-8", body).
		Set("Cache-Control", "no-cache").
		Set("Content-Security-Policy", p.policy).
		Set("Etag", tag).
		Set("Vary", "Accept-Encoding")
	if zipped {
		response.Set("Content-Encoding", "gzip")
	}
	if p.noindex {
		response.Set("X-Robots-Tag", "noindex")
	}
	return response
}
