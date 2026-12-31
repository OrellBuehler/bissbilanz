// Package mcp is the Model Context Protocol server of the diary: its tools,
// prompts and resources, and the answer to every request. Package routes puts
// it on HTTP.
package mcp

import (
	_ "embed"
	"slices"
	"sync"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// definitions.json is what the TypeScript server lists, recorded by
// backend/tools/export-mcp.ts.
//
//go:embed definitions.json
var definitionsJSON []byte

var definitions = sync.OnceValue(func() *js.Object {
	v, err := js.Parse(definitionsJSON)
	if err != nil {
		panic(err)
	}
	return v.(*js.Object)
})

func definition(key string) *js.Object { return definitions().Get(key).(*js.Object) }

// listed are the entries of one of the lists, by their name.
func listed(list, name string) *js.Object {
	for _, item := range definition(list).Get(list).([]any) {
		if o := item.(*js.Object); o.Get("name") == name {
			return o
		}
	}
	return nil
}

// Names are the tools in the order the server registers them.
func Names() []string {
	var names []string
	for _, item := range definition("tools").Get("tools").([]any) {
		names = append(names, item.(*js.Object).Get("name").(string))
	}
	return names
}

// inherited are the names every JavaScript object has: the SDK looks tools and
// prompts up in plain objects, so it takes these for disabled ones.
var inherited = []string{
	"__defineGetter__", "__defineSetter__", "__lookupGetter__", "__lookupSetter__", "__proto__",
	"constructor", "hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable", "toLocaleString",
	"toString", "valueOf",
}

func isInherited(name string) bool { return slices.Contains(inherited, name) }
