package push

import (
	"encoding/base64"
	"net/url"
	"strings"
	"testing"
)

func TestValidate(t *testing.T) {
	key := func(n int) string { return base64.RawURLEncoding.EncodeToString(make([]byte, n)) }
	good := Vapid{PublicKey: key(65), PrivateKey: key(32), Subject: "mailto:a@b.test"}
	if err := good.validate(); err != nil {
		t.Fatal(err)
	}
	for want, change := range map[string]func(*Vapid){
		"not a valid URL":                func(v *Vapid) { v.Subject = "https://" },
		"not an https: or mailto:":       func(v *Vapid) { v.Subject = "http://a.test" },
		"public key must be a URL safe":  func(v *Vapid) { v.PublicKey += "=" },
		"public key should be 65 bytes":  func(v *Vapid) { v.PublicKey = key(64) },
		"private key must be a URL safe": func(v *Vapid) { v.PrivateKey += "+" },
		"private key should be 32 bytes": func(v *Vapid) { v.PrivateKey = key(31) },
	} {
		v := good
		change(&v)
		if err := v.validate(); err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("%s: %v", want, err)
		}
	}
	if _, err := signingKey(key(32)); err == nil {
		t.Error("a zero scalar signs")
	}
}

func TestSetPath(t *testing.T) {
	for path, want := range map[string]string{
		"/a|b":      "/a|b",
		"//a/b%2F":  "//a/b%2F",
		"//a|b":     "//host//a|b",
		"//a/100%x": "//host//a/100%x",
	} {
		u := &url.URL{Scheme: "https", Host: "host"}
		setPath(u, path)
		if got := u.RequestURI(); got != want && got != "https:"+want {
			t.Errorf("%s: %s", path, got)
		}
	}
}
