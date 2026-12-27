package zod

import (
	"net/netip"
	"strconv"
	"strings"
	"unicode/utf8"

	"golang.org/x/net/idna"
	"golang.org/x/text/unicode/norm"
)

// parsedURL is what the refinements read from new URL(input).
type parsedURL struct {
	protocol, username, password, hostname string
}

var specialSchemes = map[string]bool{"http": true, "https": true, "ws": true, "wss": true, "ftp": true, "file": true}

var domainProfile = idna.New(
	idna.MapForLookup(),
	idna.BidiRule(),
	idna.Transitional(false),
	idna.StrictDomainName(false),
	idna.CheckHyphens(false),
	idna.CheckJoiners(true),
	idna.VerifyDNSLength(false),
)

func stripTabAndNewline(s string) string {
	return strings.NewReplacer("\t", "", "\n", "", "\r", "").Replace(s)
}

func isAlpha(c byte) bool { return c|0x20 >= 'a' && c|0x20 <= 'z' }

func isDigit(c byte) bool { return c >= '0' && c <= '9' }

// parseURL follows the WHATWG URL parser without a base as far as it decides
// whether an input parses and what its scheme, credentials and host are.
func parseURL(input string) (parsedURL, bool) {
	var u parsedURL
	s := stripTabAndNewline(strings.TrimFunc(input, func(r rune) bool { return r <= ' ' }))
	colon := strings.IndexByte(s, ':')
	if colon <= 0 || !isAlpha(s[0]) {
		return u, false
	}
	for i := 1; i < colon; i++ {
		if c := s[i]; !isAlpha(c) && !isDigit(c) && c != '+' && c != '-' && c != '.' {
			return u, false
		}
	}
	scheme, rest := strings.ToLower(s[:colon]), s[colon+1:]
	u.protocol = scheme + ":"
	special := specialSchemes[scheme]
	ends := "/?#"
	if special {
		ends += "\\"
	}
	slash := func(c byte) bool { return c == '/' || (special && c == '\\') }

	switch {
	case scheme == "file":
		if len(rest) < 2 || !slash(rest[0]) || !slash(rest[1]) {
			return u, true
		}
		rest = rest[2:]
		if end := strings.IndexAny(rest, ends); end >= 0 {
			rest = rest[:end]
		}
		if rest == "" || (len(rest) == 2 && isAlpha(rest[0]) && (rest[1] == ':' || rest[1] == '|')) {
			return u, true
		}
		host, ok := parseHost(rest, true)
		if host != "localhost" {
			u.hostname = host
		}
		return u, ok
	case special:
		for rest != "" && slash(rest[0]) {
			rest = rest[1:]
		}
	case strings.HasPrefix(rest, "//"):
		rest = rest[2:]
	default:
		return u, true
	}

	if end := strings.IndexAny(rest, ends); end >= 0 {
		rest = rest[:end]
	}
	at := strings.LastIndexByte(rest, '@')
	if at >= 0 {
		user, password, _ := strings.Cut(rest[:at], ":")
		u.username, u.password = user, password
		rest = rest[at+1:]
		if rest == "" {
			return u, false
		}
	}
	host, port, hasPort := rest, "", false
	inside := false
	for i := 0; i < len(rest); i++ {
		if rest[i] == '[' {
			inside = true
		} else if rest[i] == ']' {
			inside = false
		} else if rest[i] == ':' && !inside {
			host, port, hasPort = rest[:i], rest[i+1:], true
			break
		}
	}
	if host == "" && (special || hasPort) {
		return u, false
	}
	if port != "" {
		if strings.TrimLeft(port, "0123456789") != "" {
			return u, false
		}
		if digits := strings.TrimLeft(port, "0"); len(digits) > 5 || (len(digits) == 5 && digits > "65535") {
			return u, false
		}
	}
	parsed, ok := parseHost(host, special)
	u.hostname = parsed
	return u, ok
}

const forbiddenHost = "\x00\t\n\r #/:<>?@[\\]^|"

func percentDecode(s string) string {
	hex := func(c byte) int {
		switch {
		case isDigit(c):
			return int(c - '0')
		case c|0x20 >= 'a' && c|0x20 <= 'f':
			return int(c|0x20-'a') + 10
		}
		return -1
	}
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		if s[i] == '%' && i+2 < len(s) && hex(s[i+1]) >= 0 && hex(s[i+2]) >= 0 {
			b.WriteByte(byte(hex(s[i+1])<<4 | hex(s[i+2])))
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
		return "[" + addr.String() + "]", true
	}
	if !special {
		return host, !strings.ContainsAny(host, forbiddenHost)
	}
	domain, ok := toASCII(strings.ToValidUTF8(percentDecode(host), string(utf8.RuneError)))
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
	if err != nil {
		return "", false
	}
	// x/net lets through xn-- labels that are not valid punycode.
	mapped, err := idna.Punycode.ToUnicode(out)
	if err != nil {
		return "", false
	}
	for _, label := range strings.Split(mapped, ".") {
		if strings.HasPrefix(label, "xn--") {
			return "", false
		}
	}
	ignored := func(r rune) rune {
		if r == '\u00ad' || r == '\u034f' || r == '\u200b' || r == '\u2060' || r == '\ufeff' || (r >= '\ufe00' && r <= '\ufe0f') {
			return -1
		}
		return r
	}
	compat := strings.ToLower(norm.NFKC.String(strings.Map(ignored, domain)))
	for _, label := range strings.FieldsFunc(compat, func(r rune) bool { return r == '.' || r == '。' }) {
		if strings.HasPrefix(label, "xn--") && strings.IndexFunc(label, func(r rune) bool { return r >= utf8.RuneSelf }) >= 0 {
			return "", false
		}
	}
	return out, true
}

func ipv4Number(s string) (uint64, bool, bool) {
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
	// ParseUint reports a range error before it reaches a later non-digit.
	if strings.TrimLeft(s, "0123456789abcdefABCDEF"[:map[int]int{8: 8, 10: 10, 16: 22}[base]]) != "" {
		return 0, false, false
	}
	n, err := strconv.ParseUint(s, base, 64)
	if err != nil {
		return 0, true, true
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
