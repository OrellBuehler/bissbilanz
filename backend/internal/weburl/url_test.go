package weburl

import (
	"encoding/json"
	"os"
	"testing"
)

type parts struct{ Href, Origin, Protocol, Username, Password, Host, Hostname, Port, Pathname, Search, Hash string }

func TestVectors(t *testing.T) {
	raw, err := os.ReadFile("testdata/vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	var v struct {
		URLs []struct {
			Input string
			Base  *string
			URL   *parts
		}
		Params []struct {
			Query   string
			Entries [][2]string
			Text    string
		}
		Coding []struct {
			Text                          string
			EncodeURIComponent, EncodeURI string
			DecodeURIComponent, DecodeURI *string
		}
	}
	if err := json.Unmarshal(raw, &v); err != nil {
		t.Fatal(err)
	}
	for _, c := range v.URLs {
		var u *URL
		ok := false
		if c.Base == nil {
			u, ok = Parse(c.Input)
		} else {
			base, baseOK := Parse(*c.Base)
			if !baseOK {
				t.Fatalf("base %q", *c.Base)
			}
			u, ok = base.Resolve(c.Input)
		}
		if !ok || c.URL == nil {
			if ok != (c.URL != nil) {
				t.Errorf("%q: parsed %v, want %+v (%+v)", c.Input, ok, c.URL, u)
			}
			continue
		}
		got := parts{u.Href(), u.Origin(), u.Protocol(), u.Username, u.Password, u.Host(), u.Hostname, u.Port, u.Pathname, u.Search, u.Hash}
		if got != *c.URL {
			t.Errorf("%q:\n got %+v\nwant %+v", c.Input, got, *c.URL)
		}
	}
	for _, c := range v.Params {
		p := ParseParams(c.Query)
		if len(p) != len(c.Entries) {
			t.Errorf("%q: %v, want %v", c.Query, p, c.Entries)
			continue
		}
		for i, e := range p {
			if e.Key != c.Entries[i][0] || e.Value != c.Entries[i][1] {
				t.Errorf("%q: %v, want %v", c.Query, p, c.Entries)
			}
		}
		if p.String() != c.Text {
			t.Errorf("%q: text %q, want %q", c.Query, p.String(), c.Text)
		}
	}
	for _, c := range v.Coding {
		if got := EncodeURIComponent(c.Text); got != c.EncodeURIComponent {
			t.Errorf("encodeURIComponent(%q) = %q, want %q", c.Text, got, c.EncodeURIComponent)
		}
		if got := EncodeURI(c.Text); got != c.EncodeURI {
			t.Errorf("encodeURI(%q) = %q, want %q", c.Text, got, c.EncodeURI)
		}
		check := func(name string, got string, ok bool, want *string) {
			if ok != (want != nil) || (ok && got != *want) {
				t.Errorf("%s(%q) = %q %v, want %v", name, c.Text, got, ok, want)
			}
		}
		got, ok := DecodeURIComponent(c.Text)
		check("decodeURIComponent", got, ok, c.DecodeURIComponent)
		got, ok = DecodeURI(c.Text)
		check("decodeURI", got, ok, c.DecodeURI)
	}
}
