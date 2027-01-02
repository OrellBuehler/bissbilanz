package hooks

import "testing"

func TestPublicPaths(t *testing.T) {
	for path, want := range map[string]bool{
		"/": true, "/de": true, "/de/": true, "/login": true, "/de/login/verify": true, "/help/foods": true,
		"/embed/recap": true, "/app-shell": true, "/de/app-shell": true, "/_app/env.js": true, "/oauth/consent": true,
		"/home": false, "/de/weight": false, "/demo": false, "/embedded": false, "/en/login": false,
	} {
		if got := isPublic(withoutLanguage(path)); got != want {
			t.Errorf("%s: public is %v", path, got)
		}
	}
}
