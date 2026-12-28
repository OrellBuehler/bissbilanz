package mcp

import (
	"context"
	"errors"
	"regexp"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

// resource reads by calling the handler of a tool.
type resource struct {
	// uri is the address, or the template of addresses.
	uri, tool string
	pattern   *regexp.Regexp
	variables []string
}

var variable = regexp.MustCompile(`\\\{(\w+)\\\}`)

func at(uri, tool string) resource {
	r := resource{uri: uri, tool: tool}
	if !strings.Contains(uri, "{") {
		return r
	}
	quoted := regexp.QuoteMeta(uri)
	for _, m := range variable.FindAllStringSubmatch(quoted, -1) {
		r.variables = append(r.variables, m[1])
	}
	r.pattern = regexp.MustCompile("^" + variable.ReplaceAllString(quoted, "([^/,]+)") + "$")
	return r
}

// resources are the fixed addresses, then the templates, in the order the
// server registers them.
var resources = []resource{
	at("diary://today", "list_entries"),
	at("status://today", "get_daily_status"),
	at("goals://current", "get_goals"),
	at("favorites://list", "list_favorites"),
	at("recipes://list", "list_recipes"),
	at("supplements://list", "list_supplements"),
	at("supplements://status", "get_supplement_status"),
	at("weight://latest", "get_weight"),
	at("stats://weekly", "get_weekly_stats"),
	at("stats://monthly", "get_monthly_stats"),
	at("streaks://current", "get_streaks"),
	at("diary://{date}", "list_entries"),
	at("status://{date}", "get_daily_status"),
	at("food://{foodId}", "get_food"),
	at("recipe://{recipeId}", "get_recipe"),
	at("weight://{from}/{to}", "get_weight"),
}

func (r resource) match(uri string) (*js.Object, bool) {
	if r.pattern == nil {
		return js.NewObject(), r.uri == uri
	}
	m := r.pattern.FindStringSubmatch(uri)
	if m == nil {
		return nil, false
	}
	args := js.NewObject()
	for i, name := range r.variables {
		args.Set(name, m[i+1])
	}
	return args, true
}

func prepareRead(ctx context.Context, userID string, id any, requested string) Answer {
	u, ok := weburl.Parse(requested)
	if !ok {
		return Answer{Response: rpcError(id, internalCode, "Invalid URL"), Order: 2}
	}
	uri := u.Href()
	for _, r := range resources {
		args, ok := r.match(uri)
		if !ok {
			continue
		}
		return Answer{Run: func() *js.Object {
			payload, err := run(ctx, userID, r.tool, args)
			if err != nil {
				message := db.ClientText(err)
				var user *UserError
				if errors.Is(err, errNotPorted) {
					report.Error(ctx, err, report.Tag("source", "mcp"))
					message = internalError
				} else if errors.As(err, &user) {
					message = user.Message
				}
				return rpcError(id, internalCode, message)
			}
			content := js.NewObject("uri", uri, "mimeType", "application/json", "text", string(js.Stringify(payload)))
			return result(id, js.NewObject("contents", []any{content}))
		}}
	}
	return Answer{Response: rpcError(id, invalidParams, mcpError(invalidParams, "Resource "+uri+" not found")), Order: 2}
}
