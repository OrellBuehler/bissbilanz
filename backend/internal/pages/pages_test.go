package pages

import (
	"bytes"
	"compress/gzip"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

const policyOfBuild = "default-src 'self'; connect-src 'self' https://api.example; img-src 'self' data: https://img.example; " +
	"script-src 'self' https://js.example 'sha256-x='; frame-src https://js.example"

func build(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	html := func(body string) string {
		return `<!doctype html><html lang="en"><head>` + "\n\t" + `<meta http-equiv="content-security-policy" content="` +
			strings.ReplaceAll(policyOfBuild, "'", "&#39;") + `">` +
			`<!-- analytics --><script src="https://js.example/a.js"></script><!-- /analytics --></head>` + body
	}
	for name, content := range map[string]string{
		"client/robots.txt":                    "User-agent: *",
		"client/foods/rice.png":                "a picture",
		"client/_app/version.json":             `{"version":"1"}`,
		"client/_app/version.json.gz":          "gzipped",
		"client/_app/version.json.br":          "brotli",
		"client/_app/immutable/start.Abc12.js": "start()",
		"pages/routes.json":                    `["/","/privacy","/weight","/foods/[id]","/embed/recap"]`,
		"pages/app.html":                       html("the app"),
		"pages/index.html":                     html("welcome"),
		"pages/privacy.html":                   html("privacy"),
		"pages/de/privacy.html":                html("Datenschutz"),
		"pages/sitemap.xml":                    "<urlset/>",
	} {
		full := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func serve(t *testing.T, appURL string) func(method, path string, headers ...string) *http.Response {
	t.Helper()
	site, err := Open(build(t), Options{AppURL: appURL, Env: map[string]string{"PUBLIC_A": "a</script>"}})
	if err != nil {
		t.Fatal(err)
	}
	server := &web.Server{Router: &web.Router{}, Files: site, Missing: site.Missing}
	site.Routes(server.Router)
	return func(method, path string, headers ...string) *http.Response {
		t.Helper()
		r := httptest.NewRequest(method, "http://example.test"+path, nil)
		for i := 0; i < len(headers); i += 2 {
			r.Header.Set(headers[i], headers[i+1])
		}
		w := httptest.NewRecorder()
		server.ServeHTTP(w, r)
		return w.Result()
	}
}

func body(t *testing.T, r *http.Response) string {
	t.Helper()
	content, err := io.ReadAll(r.Body)
	if err != nil {
		t.Fatal(err)
	}
	if r.Header.Get("Content-Encoding") == "gzip" && bytes.HasPrefix(content, []byte{0x1f, 0x8b}) {
		z, err := gzip.NewReader(bytes.NewReader(content))
		if err != nil {
			t.Fatal(err)
		}
		if content, err = io.ReadAll(z); err != nil {
			t.Fatal(err)
		}
	}
	return string(content)
}

func TestPages(t *testing.T) {
	get := serve(t, "https://self-hosted.example")
	for path, want := range map[string]struct {
		status      int
		says, lang  string
		onlyBrowser bool
	}{
		"/":               {200, "welcome", "en", false},
		"/privacy":        {200, "privacy", "en", false},
		"/de/privacy":     {200, "Datenschutz", "en", false},
		"/en":             {200, "welcome", "en", false},
		"/en/privacy":     {200, "privacy", "en", false},
		"/weight":         {200, "the app", "en", true},
		"/de/foods/1?x=1": {200, "the app", "de", true},
		"/nowhere":        {404, "the app", "en", true},
		"/de/nowhere":     {404, "the app", "de", true},
	} {
		r := get("GET", path)
		text := body(t, r)
		if r.StatusCode != want.status || !strings.HasSuffix(text, want.says) || !strings.Contains(text, `lang="`+want.lang+`"`) {
			t.Errorf("%s: %d %q", path, r.StatusCode, text)
		}
		if strings.Contains(text, "http-equiv") || strings.Contains(text, "js.example") {
			t.Errorf("%s: the policy or the analytics are still in the page: %s", path, text)
		}
		if got := r.Header.Get("Content-Security-Policy"); got != policyOfBuild+"; frame-ancestors 'none'" {
			t.Errorf("%s: policy %q", path, got)
		}
		if got := r.Header.Get("X-Robots-Tag") == "noindex"; got != want.onlyBrowser {
			t.Errorf("%s: noindex is %v", path, got)
		}
		tag := r.Header.Get("Etag")
		if r.Header.Get("Cache-Control") != "no-cache" || tag == "" {
			t.Errorf("%s: %v", path, r.Header)
		}
		zipped := get("GET", path, "Accept-Encoding", "br, gzip")
		if zipped.Header.Get("Content-Encoding") != "gzip" || zipped.Header.Get("Etag") == tag || body(t, zipped) != text {
			t.Errorf("%s: compressed: %v", path, zipped.Header)
		}
		if want.status == 200 {
			if again := get("GET", path, "If-None-Match", tag); again.StatusCode != http.StatusNotModified {
				t.Errorf("%s: %d for a page the browser has", path, again.StatusCode)
			}
		}
	}
}

func TestOnlyThePublicSiteCountsVisits(t *testing.T) {
	get := serve(t, "https://bissbilanz.orellbuehler.ch/")
	if !strings.Contains(body(t, get("GET", "/privacy")), "js.example") {
		t.Error("the analytics are missing")
	}
	embed := get("GET", "/embed/recap")
	if strings.Contains(body(t, embed), "js.example") {
		t.Error("a page shown inside the apps counts visits")
	}
	want := "default-src 'self'; connect-src 'self'; img-src 'self' data:; script-src 'self' 'sha256-x='; frame-src 'none'; frame-ancestors 'none'"
	if got := embed.Header.Get("Content-Security-Policy"); got != want {
		t.Errorf("policy\n got  %s\n want %s", got, want)
	}
}

func TestMissing(t *testing.T) {
	get := serve(t, "")
	for _, c := range []struct{ method, path, contentType, says string }{
		{"GET", "/api/nowhere", "application/json", `{"error":"Not found"}`},
		{"POST", "/api/nowhere", "application/json", `{"error":"Not found"}`},
		{"GET", "/weight/__data.json", "application/json", `{"error":"Not found"}`},
		{"GET", "/_app/immutable/old.Zzz99.js", "text/plain;charset=utf-8", "Not found"},
		{"POST", "/nowhere", "text/plain;charset=utf-8", "Not found"},
	} {
		r := get(c.method, c.path)
		if text := body(t, r); r.StatusCode != 404 || r.Header.Get("Content-Type") != c.contentType || text != c.says {
			t.Errorf("%s %s: %d %s %q", c.method, c.path, r.StatusCode, r.Header.Get("Content-Type"), text)
		}
	}
}

func TestFiles(t *testing.T) {
	get := serve(t, "")
	robots := get("GET", "/robots.txt")
	if robots.StatusCode != 200 || body(t, robots) != "User-agent: *" || robots.Header.Get("Cache-Control") != "" {
		t.Errorf("robots.txt: %d %v", robots.StatusCode, robots.Header)
	}
	if r := get("GET", "/robots.txt", "If-None-Match", robots.Header.Get("Etag")); r.StatusCode != http.StatusNotModified {
		t.Errorf("robots.txt again: %d", r.StatusCode)
	}
	if r := get("GET", "/robots.txt", "Range", "bytes=0-3"); r.StatusCode != http.StatusPartialContent || body(t, r) != "User" {
		t.Errorf("a part of robots.txt: %d", r.StatusCode)
	}
	if r := get("GET", "/foods/rice.png"); r.Header.Get("Content-Type") != "image/png" || body(t, r) != "a picture" {
		t.Errorf("a file below a route with a parameter: %v", r.Header)
	}
	if r := get("GET", "/sitemap.xml"); r.StatusCode != 200 || body(t, r) != "<urlset/>" {
		t.Errorf("sitemap.xml: %d", r.StatusCode)
	}
	if r := get("GET", "/_app/immutable/start.Abc12.js"); r.Header.Get("Cache-Control") != "public,max-age=31536000,immutable" ||
		r.Header.Get("Etag") != `"start.Abc12.js"` {
		t.Errorf("an immutable file: %v", r.Header)
	}
	for accept, want := range map[string][2]string{
		"gzip, br":          {"br", "brotli"},
		"gzip;q=1, br;q=0":  {"gzip", "gzipped"},
		"*":                 {"br", "brotli"},
		"*, br;q=0.0":       {"gzip", "gzipped"},
		"identity, deflate": {"", `{"version":"1"}`},
		"":                  {"", `{"version":"1"}`},
	} {
		r := get("GET", "/_app/version.json", "Accept-Encoding", accept)
		if text := body(t, r); r.Header.Get("Content-Encoding") != want[0] || text != want[1] || r.Header.Get("Vary") != "Accept-Encoding" {
			t.Errorf("Accept-Encoding %q: %q %q", accept, r.Header.Get("Content-Encoding"), text)
		}
	}
	if r := get("GET", "/_app/env.js"); body(t, r) != `export const env={"PUBLIC_A":"a\u003c/script\u003e"}` ||
		r.Header.Get("Content-Type") != "application/javascript; charset=utf-8" {
		t.Errorf("env.js: %v", r.Header)
	}
	if r := get("HEAD", "/robots.txt"); r.StatusCode != 200 || body(t, r) != "" {
		t.Errorf("HEAD: %d", r.StatusCode)
	}
}

func TestBrokenBuild(t *testing.T) {
	for _, name := range []string{"client", "pages/routes.json", "pages/app.html", "pages/privacy.html"} {
		dir := build(t)
		target := filepath.Join(dir, name)
		if err := os.RemoveAll(target); err != nil {
			t.Fatal(err)
		}
		if name == "pages/privacy.html" {
			if err := os.WriteFile(target, []byte("no policy"), 0o600); err != nil {
				t.Fatal(err)
			}
		}
		if _, err := Open(dir, Options{}); err == nil {
			t.Errorf("a build without %s is accepted", name)
		}
	}
}

// The files a build really makes, where there is one (`bun run build`).
func TestRealBuild(t *testing.T) {
	site, err := Open("../../../build", Options{})
	if os.IsNotExist(err) {
		t.Skip("nothing is built")
	}
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"/", "/de", "/privacy", "/de/help"} {
		if _, ok := site.pages[name]; !ok {
			t.Errorf("no %s among %v", name, slices.Sorted(maps.Keys(site.pages)))
		}
	}
	if !slices.Contains(site.routes, "/weight") {
		t.Errorf("no /weight among %v", site.routes)
	}
}
