package internal

import (
	"encoding/json"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

var handler = regexp.MustCompile(`export (?:const|async function|function) (GET|POST|PUT|PATCH|DELETE)\b`)

var parameter = regexp.MustCompile(`\[(\w+)\]`)

// Every handler of the original has to be here: what is missing would go to the page server.
func TestEveryRouteIsPorted(t *testing.T) {
	root := "../../src/routes"
	registered := Routes().Routes()
	err := filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.Name() != "+server.ts" {
			return err
		}
		id := strings.TrimPrefix(filepath.ToSlash(filepath.Dir(path)), root)
		// Of the pages.
		if id == "/sitemap.xml" {
			return nil
		}
		code, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		methods := strings.Split(registered[id], ", ")
		for _, match := range handler.FindAllStringSubmatch(string(code), -1) {
			if !slices.Contains(methods, match[1]) {
				t.Errorf("%s %s is not ported", match[1], id)
			}
		}
		delete(registered, id)
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	// What only this server has is at least documented.
	documented, err := os.ReadFile("../../docs/openapi.json")
	if err != nil {
		t.Fatal(err)
	}
	var spec struct {
		Paths map[string]map[string]any `json:"paths"`
	}
	if err := json.Unmarshal(documented, &spec); err != nil {
		t.Fatal(err)
	}
	for id, list := range registered {
		operations := spec.Paths[parameter.ReplaceAllString(id, "{$1}")]
		for _, method := range strings.Split(list, ", ") {
			if _, ok := operations[strings.ToLower(method)]; !ok && method != "HEAD" {
				t.Errorf("%s %s has no original and is not documented", method, id)
			}
			delete(operations, strings.ToLower(method))
		}
		for method := range operations {
			t.Errorf("%s %s is documented and missing", strings.ToUpper(method), id)
		}
	}
}
