package outbound

import (
	"context"
	"crypto/tls"
	"net"
	"net/http"
	"net/netip"
	"strings"
)

var reserved = prefixes("0.0.0.0/8", "10.0.0.0/8", "127.0.0.0/8", "100.64.0.0/10", "169.254.0.0/16", "172.16.0.0/12",
	"192.168.0.0/16", "192.0.0.0/24", "198.18.0.0/15", "224.0.0.0/3",
	"::/127", "::ffff:0:0:0/96", "64:ff9b::/32", "fc00::/7", "fe80::/9")

func prefixes(texts ...string) []netip.Prefix {
	list := make([]netip.Prefix, len(texts))
	for i, text := range texts {
		list[i] = netip.MustParsePrefix(text)
	}
	return list
}

// IsPublic is isPublicIp: true only for addresses of the open internet.
func IsPublic(addr netip.Addr) bool {
	addr = addr.Unmap().WithZone("")
	for _, prefix := range reserved {
		if prefix.Contains(addr) {
			return false
		}
	}
	return addr.IsValid()
}

// LookupPublic resolves a host, to nothing unless all its addresses are public.
func LookupPublic(ctx context.Context, host string) ([]netip.Addr, error) {
	addrs, err := Lookup(ctx, host)
	if err != nil {
		return nil, err
	}
	for _, addr := range addrs {
		if !IsPublic(addr) {
			return nil, nil
		}
	}
	return addrs, nil
}

// GetPinned is fetchPinned: one GET sent to exactly this address, without proxy
// or redirects, so that the name cannot resolve to something else meanwhile.
func GetPinned(ctx context.Context, target string, addr netip.Addr, accept string) (*http.Response, error) {
	r, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, err
	}
	r.Header.Set("Accept", accept)
	dial := func(ctx context.Context, network, address string) (net.Conn, error) {
		_, port, err := net.SplitHostPort(address)
		if err != nil {
			return nil, err
		}
		return (&net.Dialer{}).DialContext(ctx, network, net.JoinHostPort(addr.String(), port))
	}
	if upstream != nil {
		dial = nil
	}
	return transport{&http.Transport{
		DialContext:       dial,
		TLSClientConfig:   &tls.Config{ServerName: strings.Trim(r.URL.Hostname(), "[]"), MinVersion: tls.VersionTLS12},
		DisableKeepAlives: true,
	}}.RoundTrip(r)
}
