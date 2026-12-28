//go:build linux

package vips

import (
	"bytes"
	"image"
	"image/png"
	"testing"
)

func TestWebP(t *testing.T) {
	if err := open(); err != nil {
		t.Skip(err)
	}
	var source bytes.Buffer
	if err := png.Encode(&source, image.NewRGBA(image.Rect(0, 0, 40, 20))); err != nil {
		t.Fatal(err)
	}
	picture := source.Bytes()
	out, err := WebP(picture, 25_000_000, Options{Max: 16, Quality: 80})
	if err != nil || !bytes.HasPrefix(out, []byte("RIFF")) {
		t.Fatalf("%v %q", err, out)
	}
	for _, input := range [][]byte{nil, []byte("not an image"), picture[:20],
		[]byte(`<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>`), []byte("P2\n1 1\n255\n9\n")} {
		if _, err := WebP(input, 25_000_000, Options{Max: 16, Quality: 80}); err == nil {
			t.Errorf("%q was read", input)
		}
	}
	if _, err := WebP(picture, 100, Options{Max: 16, Quality: 80}); err == nil {
		t.Error("the pixel limit was not applied")
	}
}
