// Package weburl is the URL and URLSearchParams of the web platform.
package weburl

import (
	"net/netip"
	"strconv"
	"strings"
	"unicode/utf8"

	"golang.org/x/net/idna"
)

// URL is a parsed absolute URL. Its parts are in serialised form.
type URL struct {
	Scheme             string
	Username, Password string
	HasHost            bool
	Hostname           string
	Port               string
	// Pathname is the serialised path, whether hierarchical or opaque.
	Pathname string
	// Search and Hash carry their ? and #, or are empty.
	Search, Hash string

	opaque              bool
	hasQuery, hasHash   bool
	segments            []string
	authorityOmittedDot bool
}

var defaultPorts = map[string]string{"http": "80", "https": "443", "ws": "80", "wss": "443", "ftp": "21", "file": ""}

func special(scheme string) bool { _, ok := defaultPorts[scheme]; return ok }

func isAlpha(c byte) bool { return c|0x20 >= 'a' && c|0x20 <= 'z' }

func isDigit(c byte) bool { return c >= '0' && c <= '9' }

func unhex(c byte) int {
	switch {
	case isDigit(c):
		return int(c - '0')
	case c|0x20 >= 'a' && c|0x20 <= 'f':
		return int(c|0x20-'a') + 10
	}
	return -1
}

const (
	querySet        = " \"#<>"
	specialQuerySet = querySet + "'"
	fragmentSet     = " \"<>`"
	pathSet         = querySet + "?^`{}"
	userinfoSet     = pathSet + "/:;=@[\\]|"
)

const upperHex = "0123456789ABCDEF"

func escape(s, set string) string {
	clean := true
	for i := 0; i < len(s); i++ {
		if c := s[i]; c < 0x20 || c > 0x7e || strings.IndexByte(set, c) >= 0 {
			clean = false
			break
		}
	}
	if clean {
		return s
	}
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		if c := s[i]; c < 0x20 || c > 0x7e || strings.IndexByte(set, c) >= 0 {
			b.WriteByte('%')
			b.WriteByte(upperHex[c>>4])
			b.WriteByte(upperHex[c&15])
		} else {
			b.WriteByte(c)
		}
	}
	return b.String()
}

// Parse is new URL(input); ok is false where it throws.
func Parse(input string) (*URL, bool) { return parse(input, nil) }

// CanParse is URL.canParse(input).
func CanParse(input string) bool {
	_, ok := Parse(input)
	return ok
}

// Resolve is new URL(ref, u).
func (u *URL) Resolve(ref string) (*URL, bool) { return parse(ref, u) }

func parse(input string, base *URL) (*URL, bool) {
	s := strings.TrimFunc(input, func(r rune) bool { return r <= ' ' })
	s = strings.NewReplacer("\t", "", "\n", "", "\r", "").Replace(s)
	s = strings.ToValidUTF8(s, "\uFFFD")

	scheme, rest := splitScheme(s)
	if scheme == "" && base == nil {
		return nil, false
	}
	u := &URL{Scheme: scheme}

	body, hash, hasHash := strings.Cut(rest, "#")
	defer func() {
		if hasHash {
			u.hasHash = true
			if hash != "" {
				u.Hash = "#" + escape(hash, fragmentSet)
			}
		}
	}()

	if scheme == "" {
		if base.opaque {
			if body != "" || !hasHash {
				return nil, false
			}
			*u = *base
			u.Hash, u.hasHash = "", false
			return u, true
		}
		u.Scheme = base.Scheme
		return u.relative(body, base)
	}
	if special(scheme) && base != nil && base.Scheme == scheme && scheme != "file" && !strings.HasPrefix(body, "/") && !strings.HasPrefix(body, "\\") {
		return u.relative(body, base)
	}
	if scheme == "file" {
		if len(body) >= 2 && isSlash(body[0]) && isSlash(body[1]) {
			return u.authority(body[2:])
		}
		if base != nil && base.Scheme == "file" {
			return u.relative(body, base)
		}
		u.HasHost = true
		u.path(body, nil)
		return u, true
	}
	if special(scheme) {
		return u.authority(strings.TrimLeft(body, "/\\"))
	}
	if strings.HasPrefix(body, "//") {
		return u.authority(body[2:])
	}
	if strings.HasPrefix(body, "/") {
		u.path(body, nil)
		return u, true
	}
	path, query, hasQuery := strings.Cut(body, "?")
	u.opaque = true
	u.setQuery(query, hasQuery)
	for strings.HasSuffix(path, " ") && (hasQuery || hasHash) {
		path = path[:len(path)-1] + "%20"
	}
	u.Pathname = escape(path, "")
	return u, true
}

func isSlash(c byte) bool { return c == '/' || c == '\\' }

func splitScheme(s string) (scheme, rest string) {
	if s == "" || !isAlpha(s[0]) {
		return "", s
	}
	for i := 1; i < len(s); i++ {
		c := s[i]
		if c == ':' {
			return strings.ToLower(s[:i]), s[i+1:]
		}
		if !isAlpha(c) && !isDigit(c) && c != '+' && c != '-' && c != '.' {
			break
		}
	}
	return "", s
}

func (u *URL) setQuery(q string, has bool) {
	if !has {
		return
	}
	u.hasQuery = true
	if q != "" {
		set := querySet
		if special(u.Scheme) {
			set = specialQuerySet
		}
		u.Search = "?" + escape(q, set)
	}
}

func (u *URL) relative(body string, base *URL) (*URL, bool) {
	sp := special(u.Scheme)
	slash := func(c byte) bool { return c == '/' || (sp && c == '\\') }
	if len(body) >= 2 && slash(body[0]) && slash(body[1]) {
		if sp && u.Scheme != "file" {
			return u.authority(strings.TrimLeft(body, "/\\"))
		}
		return u.authority(body[2:])
	}
	u.HasHost, u.Hostname, u.Port, u.Username, u.Password = base.HasHost, base.Hostname, base.Port, base.Username, base.Password
	if body == "" || body[0] == '?' {
		u.segments = append([]string(nil), base.segments...)
		u.Pathname = base.Pathname
		if body == "" {
			u.Search, u.hasQuery = base.Search, base.hasQuery
		} else {
			u.setQuery(body[1:], true)
		}
		return u, true
	}
	if slash(body[0]) {
		u.path(body, nil)
		return u, true
	}
	var dir []string
	if n := len(base.segments); n > 0 {
		dir = append(dir, base.segments[:n-1]...)
	}
	u.path(body, dir)
	return u, true
}

func (u *URL) authority(rest string) (*URL, bool) {
	sp := special(u.Scheme)
	ends := "/?"
	if sp {
		ends = "/\\?"
	}
	auth, tail := rest, ""
	if i := strings.IndexAny(rest, ends); i >= 0 {
		auth, tail = rest[:i], rest[i:]
	}
	u.HasHost = true
	if u.Scheme == "file" {
		if len(auth) == 2 && isAlpha(auth[0]) && (auth[1] == ':' || auth[1] == '|') {
			u.path("/"+rest, nil)
			return u, true
		}
		if auth != "" {
			host, ok := parseHost(auth, true)
			if !ok {
				return nil, false
			}
			if host != "localhost" {
				u.Hostname = host
			}
		}
		u.path(tail, nil)
		return u, true
	}
	if at := strings.LastIndexByte(auth, '@'); at >= 0 {
		user, password, _ := strings.Cut(auth[:at], ":")
		u.Username, u.Password = escape(user, userinfoSet), escape(password, userinfoSet)
		auth = auth[at+1:]
		if auth == "" {
			return nil, false
		}
	}
	host, port, hasPort := auth, "", false
	inside := false
	for i := 0; i < len(auth); i++ {
		switch auth[i] {
		case '[':
			inside = true
		case ']':
			inside = false
		case ':':
			if !inside {
				host, port, hasPort = auth[:i], auth[i+1:], true
				i = len(auth)
			}
		}
	}
	if host == "" && (sp || hasPort) {
		return nil, false
	}
	if port != "" {
		if strings.TrimLeft(port, "0123456789") != "" {
			return nil, false
		}
		n, err := strconv.ParseUint(port, 10, 32)
		if err != nil || n > 65535 {
			return nil, false
		}
		if p := strconv.FormatUint(n, 10); !sp || p != defaultPorts[u.Scheme] {
			u.Port = p
		}
	}
	if host != "" {
		h, ok := parseHost(host, sp)
		if !ok {
			return nil, false
		}
		u.Hostname = h
	}
	u.path(tail, nil)
	return u, true
}

func (u *URL) path(s string, segments []string) {
	sp := special(u.Scheme)
	path, query, hasQuery := strings.Cut(s, "?")
	u.setQuery(query, hasQuery)
	if path == "" && len(segments) == 0 && !sp {
		return
	}
	if sp {
		path = strings.ReplaceAll(path, "\\", "/")
	}
	path = strings.TrimPrefix(path, "/")
	parts := strings.Split(path, "/")
	for i, part := range parts {
		last := i == len(parts)-1
		switch strings.ReplaceAll(strings.ToLower(part), "%2e", ".") {
		case "..":
			if n := len(segments); n > 0 && !(u.Scheme == "file" && n == 1 && isDriveLetter(segments[0])) {
				segments = segments[:n-1]
			}
			if last {
				segments = append(segments, "")
			}
		case ".":
			if last {
				segments = append(segments, "")
			}
		default:
			if u.Scheme == "file" && len(segments) == 0 && len(part) == 2 && isAlpha(part[0]) && part[1] == '|' {
				part = part[:1] + ":"
			}
			segments = append(segments, escape(part, pathSet))
		}
	}
	u.segments = segments
	if len(segments) > 0 {
		u.Pathname = "/" + strings.Join(segments, "/")
	}
	u.authorityOmittedDot = !u.HasHost && len(segments) > 1 && segments[0] == ""
}

func isDriveLetter(s string) bool { return len(s) == 2 && isAlpha(s[0]) && s[1] == ':' }

// Protocol is the scheme with its colon.
func (u *URL) Protocol() string { return u.Scheme + ":" }

// Host is the host name with a port that is not the scheme's own.
func (u *URL) Host() string {
	if u.Port == "" {
		return u.Hostname
	}
	return u.Hostname + ":" + u.Port
}

// Origin is "null" for schemes without one.
func (u *URL) Origin() string {
	switch u.Scheme {
	case "http", "https", "ws", "wss", "ftp":
		return u.Scheme + "://" + u.Host()
	case "blob":
		if inner, ok := Parse(u.Pathname); ok && (inner.Scheme == "http" || inner.Scheme == "https") {
			return inner.Origin()
		}
	}
	return "null"
}

// Href is the serialised URL.
func (u *URL) Href() string {
	var b strings.Builder
	b.WriteString(u.Scheme)
	b.WriteByte(':')
	if u.HasHost {
		b.WriteString("//")
		if u.Username != "" || u.Password != "" {
			b.WriteString(u.Username)
			if u.Password != "" {
				b.WriteByte(':')
				b.WriteString(u.Password)
			}
			b.WriteByte('@')
		}
		b.WriteString(u.Host())
	} else if u.authorityOmittedDot {
		b.WriteString("/.")
	}
	b.WriteString(u.Pathname)
	b.WriteString(u.Search)
	if u.hasQuery && u.Search == "" {
		b.WriteByte('?')
	}
	b.WriteString(u.Hash)
	if u.hasHash && u.Hash == "" {
		b.WriteByte('#')
	}
	return b.String()
}

func (u *URL) String() string { return u.Href() }

// Params is a copy of url.searchParams.
func (u *URL) Params() Params { return ParseParams(u.Search) }

// SetParams writes the query back as changing url.searchParams does.
func (u *URL) SetParams(p Params) {
	u.Search, u.hasQuery = "", false
	if q := p.String(); q != "" {
		u.Search, u.hasQuery = "?"+q, true
	}
}

var domainProfile = idna.New(
	idna.MapForLookup(),
	idna.BidiRule(),
	idna.Transitional(false),
	idna.StrictDomainName(false),
	idna.CheckHyphens(false),
	idna.CheckJoiners(true),
	idna.VerifyDNSLength(false),
)

const forbiddenHost = "\x00\t\n\r #/:<>?@[\\]^|"

func percentDecode(s string) string {
	if strings.IndexByte(s, '%') < 0 {
		return s
	}
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		if s[i] == '%' && i+2 < len(s) && unhex(s[i+1]) >= 0 && unhex(s[i+2]) >= 0 {
			b.WriteByte(byte(unhex(s[i+1])<<4 | unhex(s[i+2])))
			i += 2
			continue
		}
		b.WriteByte(s[i])
	}
	return b.String()
}

func parseHost(host string, special bool) (string, bool) {
	if strings.HasPrefix(host, "[") {
		if !strings.HasSuffix(host, "]") || strings.Contains(host, "%") {
			return "", false
		}
		addr, err := netip.ParseAddr(host[1 : len(host)-1])
		if err != nil || !addr.Is6() {
			return "", false
		}
		return "[" + ipv6String(addr) + "]", true
	}
	if !special {
		return escape(host, ""), !strings.ContainsAny(host, forbiddenHost)
	}
	domain, ok := toASCII(strings.ToValidUTF8(percentDecode(host), "\uFFFD"))
	if !ok || domain == "" {
		return "", false
	}
	for i := 0; i < len(domain); i++ {
		if c := domain[i]; c <= ' ' || c == 0x7f || c == '%' || strings.IndexByte(forbiddenHost, c) >= 0 {
			return "", false
		}
	}
	if endsInNumber(domain) {
		return parseIPv4(domain)
	}
	return domain, true
}

// ipv6String compresses the longest run of zeros and, unlike netip, never
// writes a mapped IPv4 address in dotted form.
func ipv6String(addr netip.Addr) string {
	b := addr.As16()
	var pieces [8]uint16
	for i := range pieces {
		pieces[i] = uint16(b[2*i])<<8 | uint16(b[2*i+1])
	}
	start, length := -1, 1
	for i := 0; i < 8; i++ {
		j := i
		for j < 8 && pieces[j] == 0 {
			j++
		}
		if j-i > length {
			start, length = i, j-i
		}
		if j > i {
			i = j
		}
	}
	var out strings.Builder
	for i := 0; i < 8; i++ {
		if i == start {
			out.WriteString("::")
			i += length - 1
			continue
		}
		if i > 0 && (start < 0 || i != start+length) {
			out.WriteByte(':')
		}
		out.WriteString(strconv.FormatUint(uint64(pieces[i]), 16))
	}
	return out.String()
}

func toASCII(domain string) (string, bool) {
	plain := true
	for i := 0; i < len(domain); i++ {
		if domain[i] >= utf8.RuneSelf {
			plain = false
			break
		}
	}
	lower := strings.ToLower(domain)
	if plain && !strings.HasPrefix(lower, "xn--") && !strings.Contains(lower, ".xn--") {
		return lower, true
	}
	if strings.ContainsRune(domain, utf8.RuneError) {
		return "", false
	}
	out, err := domainProfile.ToASCII(domain)
	return out, err == nil
}

func ipv4Number(s string) (n uint64, overflow, ok bool) {
	if s == "" {
		return 0, false, false
	}
	base := 10
	if len(s) >= 2 && (s[:2] == "0x" || s[:2] == "0X") {
		s, base = s[2:], 16
	} else if len(s) >= 2 && s[0] == '0' {
		s, base = s[1:], 8
	}
	if s == "" {
		return 0, false, true
	}
	n, err := strconv.ParseUint(s, base, 64)
	if err != nil {
		if e, is := err.(*strconv.NumError); is && e.Err == strconv.ErrRange {
			return 0, true, true
		}
		return 0, false, false
	}
	return n, n > 0xffffffff, true
}

func endsInNumber(domain string) bool {
	parts := strings.Split(domain, ".")
	if parts[len(parts)-1] == "" {
		if len(parts) == 1 {
			return false
		}
		parts = parts[:len(parts)-1]
	}
	last := parts[len(parts)-1]
	if last != "" && strings.TrimLeft(last, "0123456789") == "" {
		return true
	}
	_, _, ok := ipv4Number(last)
	return ok
}

func parseIPv4(domain string) (string, bool) {
	parts := strings.Split(domain, ".")
	if parts[len(parts)-1] == "" && len(parts) > 1 {
		parts = parts[:len(parts)-1]
	}
	if len(parts) > 4 {
		return "", false
	}
	var address uint64
	for i, part := range parts {
		n, overflow, ok := ipv4Number(part)
		if !ok || overflow {
			return "", false
		}
		if i == len(parts)-1 {
			if n >= uint64(1)<<(8*(5-len(parts))) {
				return "", false
			}
			address += n
		} else {
			if n > 255 {
				return "", false
			}
			address += n << (8 * (3 - i))
		}
	}
	return netip.AddrFrom4([4]byte{byte(address >> 24), byte(address >> 16), byte(address >> 8), byte(address)}).String(), true
}
