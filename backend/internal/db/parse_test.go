package db

import (
	"errors"
	"fmt"
	"os/exec"
	"strings"
	"testing"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

func TestParseTimestampMatchesBun(t *testing.T) {
	if _, err := exec.LookPath("bun"); err != nil {
		t.Skip("bun is not installed")
	}
	var inputs []any
	for _, year := range []string{"0000", "0001", "0004", "0012", "0013", "0031", "0032", "0049", "0050", "0099", "0100",
		"0999", "1000", "1800", "1900", "1970", "2024", "9999", "10000", "275760"} {
		for _, rest := range []string{"-01-01 00:00:00+00", "-03-01 10:11:12.5+02", "-11-25 23:59:59.999999-03:30",
			"-12-31 23:59:59.1234+00", "-06-15 12:00:00+00 BC", "-06-15 12:00:00+00:53:28"} {
			inputs = append(inputs, year+rest)
		}
	}
	script := `process.stdout.write(JSON.stringify(JSON.parse(process.argv[1]).map((s) => { const d = new Date(s); return isNaN(d.getTime()) ? null : d.toISOString() })))`
	out, err := exec.Command("bun", "-e", script, string(js.Stringify(inputs))).Output()
	if err != nil {
		t.Fatal(err)
	}
	want, err := js.Parse(out)
	if err != nil {
		t.Fatal(err)
	}
	var diff []string
	for i, w := range want.([]any) {
		var got any
		if v, ok := parseTimestamp(inputs[i].(string)); ok {
			got = js.ISOString(v)
		}
		if got != w {
			diff = append(diff, strings.Join([]string{inputs[i].(string), toString(got), toString(w)}, " | "))
		}
	}
	if len(diff) > 0 {
		t.Errorf("input | go | bun\n%s", strings.Join(diff, "\n"))
	}
}

func toString(v any) string { return string(js.Stringify(v)) }

func TestClientText(t *testing.T) {
	lost := wrap(errors.New("failed to connect to `user=app database=diary`: 10.0.0.5:5432: connection refused"))
	for _, c := range []struct {
		err  error
		want string
	}{
		{errors.New("Food not found"), "Food not found"},
		{lost, "Failed query"},
		{fmt.Errorf("labels: %w", lost), "Failed query"},
	} {
		if got := ClientText(c.err); got != c.want {
			t.Errorf("ClientText(%v) = %q, want %q", c.err, got, c.want)
		}
	}
}
