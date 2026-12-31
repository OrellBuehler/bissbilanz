package web

import (
	"slices"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

type Handler func(e *Event) (*Response, error)

// Methods are the handlers a +server.ts exports.
type Methods struct{ GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD Handler }

func (m *Methods) get(method string) Handler {
	switch method {
	case "GET":
		return m.GET
	case "POST":
		return m.POST
	case "PUT":
		return m.PUT
	case "PATCH":
		return m.PATCH
	case "DELETE":
		return m.DELETE
	case "OPTIONS":
		return m.OPTIONS
	case "HEAD":
		if m.HEAD == nil {
			return m.GET
		}
		return m.HEAD
	}
	return nil
}

var methodOrder = []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"}

func (m *Methods) allowed() string {
	var names []string
	for _, name := range methodOrder {
		if m.get(name) != nil {
			names = append(names, name)
		}
	}
	return strings.Join(names, ", ")
}

type route struct {
	id       string
	segments []string
	methods  *Methods
}

// Router finds the route of a path by SvelteKit's rules.
type Router struct{ routes []route }

func isParam(segment string) bool { return strings.HasPrefix(segment, "[") }

// Handle registers a route by its SvelteKit id, such as /api/foods/[id].
func (r *Router) Handle(id string, m Methods) {
	at, found := slices.BinarySearchFunc(r.routes, id, func(a route, id string) int { return compareRoutes(a.id, id) })
	if found {
		panic("web: route registered twice: " + id)
	}
	r.routes = slices.Insert(r.routes, at, route{id: id, segments: strings.Split(id, "/")[1:], methods: &m})
}

// compareRoutes puts a static segment before a parameter.
func compareRoutes(a, b string) int {
	as, bs := strings.Split(a, "/"), strings.Split(b, "/")
	for i := range min(len(as), len(bs)) {
		if pa, pb := isParam(as[i]), isParam(bs[i]); pa != pb {
			if pa {
				return 1
			}
			return -1
		}
		if c := strings.Compare(as[i], bs[i]); c != 0 {
			return c
		}
	}
	return len(as) - len(bs)
}

// Routes lists the registered ids with their methods.
func (r *Router) Routes() map[string]string {
	out := map[string]string{}
	for _, route := range r.routes {
		out[route.id] = route.methods.allowed()
	}
	return out
}

// decodePathname is decode_pathname: %25 stays, so parameters decode only once.
func decodePathname(path string) (string, bool) {
	pieces := strings.Split(path, "%25")
	for i, piece := range pieces {
		decoded, ok := weburl.DecodeURI(piece)
		if !ok {
			return "", false
		}
		pieces[i] = decoded
	}
	return strings.Join(pieces, "%25"), true
}

func (r *Router) find(path string) (*route, map[string]string) {
	decoded, ok := decodePathname(path)
	if !ok || !strings.HasPrefix(decoded, "/") {
		return nil, nil
	}
	parts := strings.Split(strings.TrimSuffix(decoded[1:], "/"), "/")
search:
	for i := range r.routes {
		candidate := &r.routes[i]
		if len(candidate.segments) != len(parts) {
			continue
		}
		params := map[string]string{}
		for k, segment := range candidate.segments {
			if !isParam(segment) {
				if segment != parts[k] {
					continue search
				}
				continue
			}
			if parts[k] == "" {
				continue search
			}
			value, ok := weburl.DecodeURIComponent(parts[k])
			if !ok {
				return nil, nil
			}
			params[segment[1:len(segment)-1]] = value
		}
		return candidate, params
	}
	return nil, nil
}
