package outbound

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
)

// What Bun 1.4.2 does against the same server.
func TestRedirects(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if n, _ := strconv.Atoi(r.URL.Query().Get("n")); n > 0 {
			http.Redirect(w, r, "/?n="+strconv.Itoa(n-1), http.StatusFound)
			return
		}
		io.WriteString(w, r.Header.Get("Referer")+"|"+r.Header.Get("User-Agent"))
	}))
	defer server.Close()
	get := func(n int) (string, error) {
		response, err := Client.Get(server.URL + "/?n=" + strconv.Itoa(n))
		if err != nil {
			return "", err
		}
		defer response.Body.Close()
		body, err := io.ReadAll(response.Body)
		return string(body), err
	}
	if body, err := get(126); err != nil || body != "|Bun/1.4.2" {
		t.Errorf("126 redirects: %q, %v", body, err)
	}
	if _, err := get(127); err == nil {
		t.Error("127 redirects were followed")
	}
}
