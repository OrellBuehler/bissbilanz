// Package outbound sends the server's own requests. Under the comparison
// harness all of them go to its fake upstream.
package outbound

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"time"
)

var upstream *url.URL

// Redirect sends every later request to the harness's fake upstream.
func Redirect(target string) error {
	u, err := url.Parse(target)
	if err == nil {
		upstream = u
	}
	return err
}

type transport struct{ next http.RoundTripper }

// What Bun's fetch sends where a request says nothing else.
var fetchHeaders = map[string]string{"User-Agent": "Bun/1.4.2", "Accept": "*/*"}

func (t transport) RoundTrip(r *http.Request) (*http.Response, error) {
	host := r.Host
	if host == "" {
		host = r.URL.Host
	}
	r = r.Clone(r.Context())
	for name, value := range fetchHeaders {
		if _, set := r.Header[name]; !set {
			r.Header.Set(name, value)
		}
	}
	if upstream == nil {
		return t.next.RoundTrip(r)
	}
	r.Header.Set("X-Parity-Host", host)
	r.URL.Scheme, r.URL.Host, r.Host = upstream.Scheme, upstream.Host, ""
	return t.next.RoundTrip(r)
}

func client(redirects bool) *http.Client {
	base := http.DefaultTransport.(*http.Transport).Clone()
	base.IdleConnTimeout = 90 * time.Second
	c := &http.Client{Transport: transport{base}}
	c.CheckRedirect = follow
	if !redirects {
		c.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	}
	return c
}

// How many redirects Bun's fetch follows.
const maxRedirects = 126

// follow is what Bun's fetch does at a redirect: far more of them than net/http
// allows, and no Referer.
func follow(r *http.Request, via []*http.Request) error {
	if len(via) > maxRedirects {
		return errors.New("The response redirected too many times")
	}
	r.Header.Del("Referer")
	return nil
}

var (
	// Client follows redirects, as fetch does by default.
	Client = client(true)
	// NoRedirect is fetch with redirect: 'manual'.
	NoRedirect = client(false)
)

// Wrap makes a transport follow the harness, for clients with their own dialer.
func Wrap(next http.RoundTripper) http.RoundTripper { return transport{next} }

// Lookup resolves a host name to all its addresses.
func Lookup(ctx context.Context, host string) ([]netip.Addr, error) {
	if upstream != nil {
		switch {
		case strings.HasPrefix(host, "private."):
			return []netip.Addr{netip.MustParseAddr("10.0.0.7")}, nil
		case strings.HasPrefix(host, "nxdomain."):
			return nil, errors.New("getaddrinfo ENOTFOUND " + host)
		}
		return []netip.Addr{netip.MustParseAddr("93.184.216.34")}, nil
	}
	return net.DefaultResolver.LookupNetIP(ctx, "ip", host)
}
