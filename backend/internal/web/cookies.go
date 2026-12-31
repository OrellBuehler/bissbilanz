package web

import (
	"strconv"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

// CookieOptions are the options of cookies.set that differ from SvelteKit's
// defaults: Path=/, HttpOnly, SameSite=Lax, and Secure except on http://localhost.
type CookieOptions struct {
	Path     string
	MaxAge   *int
	Expires  time.Time
	Secure   *bool
	SameSite string
	// Script leaves HttpOnly out.
	Script bool
}

type setCookie struct {
	name, value string
	o           CookieOptions
}

// Cookies are the request's cookies and the ones to set.
type Cookies struct {
	header string
	parsed map[string]string
	set    []setCookie
	url    *weburl.URL
}

func parseCookies(header string) map[string]string {
	out := map[string]string{}
	if len(header) < 2 {
		return out
	}
	for pair := range strings.SplitSeq(header, ";") {
		key, value, ok := strings.Cut(pair, "=")
		if !ok {
			continue
		}
		key = strings.Trim(key, " \t")
		if _, seen := out[key]; seen {
			continue
		}
		value = strings.Trim(value, " \t")
		if decoded, ok := weburl.DecodeURIComponent(value); ok {
			value = decoded
		}
		out[key] = value
	}
	return out
}

// Get is cookies.get(name); a cookie set to expire is absent.
func (c *Cookies) Get(name string) (string, bool) {
	for i := len(c.set) - 1; i >= 0; i-- {
		if s := c.set[i]; s.name == name && pathMatches(c.url.Pathname, s.o.Path) {
			return s.value, s.o.MaxAge == nil || *s.o.MaxAge != 0
		}
	}
	if c.parsed == nil {
		c.parsed = parseCookies(c.header)
	}
	v, ok := c.parsed[name]
	return v, ok
}

func pathMatches(path, constraint string) bool {
	constraint = strings.TrimSuffix(constraint, "/")
	return path == constraint || strings.HasPrefix(path, constraint+"/")
}

// Set is cookies.set(name, value, options).
func (c *Cookies) Set(name, value string, o CookieOptions) {
	if o.Path == "" {
		o.Path = "/"
	}
	if o.SameSite == "" {
		o.SameSite = "Lax"
	}
	for i, s := range c.set {
		if s.name == name && s.o.Path == o.Path {
			c.set[i] = setCookie{name, value, o}
			return
		}
	}
	c.set = append(c.set, setCookie{name, value, o})
}

// Delete is cookies.delete(name, options).
func (c *Cookies) Delete(name string, o CookieOptions) {
	zero := 0
	o.MaxAge = &zero
	c.Set(name, "", o)
}

func encodeCookie(value string) string {
	for i := 0; i < len(value); i++ {
		if c := value[i]; c <= ' ' || c >= 0x7f || strings.IndexByte("\",;\\%", c) >= 0 {
			return weburl.EncodeURIComponent(value)
		}
	}
	return value
}

func (c *Cookies) lines() []string {
	var out []string
	for _, s := range c.set {
		var b strings.Builder
		b.WriteString(s.name + "=" + encodeCookie(s.value))
		if s.o.MaxAge != nil {
			b.WriteString("; Max-Age=" + strconv.Itoa(*s.o.MaxAge))
		}
		b.WriteString("; Path=" + s.o.Path)
		if !s.o.Expires.IsZero() {
			b.WriteString("; Expires=" + s.o.Expires.UTC().Format("Mon, 02 Jan 2006 15:04:05 GMT"))
		}
		if !s.o.Script {
			b.WriteString("; HttpOnly")
		}
		secure := c.url.Scheme != "http" || c.url.Hostname != "localhost"
		if s.o.Secure != nil {
			secure = *s.o.Secure
		}
		if secure {
			b.WriteString("; Secure")
		}
		b.WriteString("; SameSite=" + s.o.SameSite)
		out = append(out, b.String())
	}
	return out
}
