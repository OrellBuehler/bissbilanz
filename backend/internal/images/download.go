package images

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"syscall"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/outbound"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weburl"
)

const (
	downloadTimeout      = 15 * time.Second
	downloadMaxRedirects = 3
)

// DownloadError is ImageDownloadError; its message is meant for the caller.
type DownloadError struct{ Message string }

func (e *DownloadError) Error() string { return e.Message }

func downloadFailed(parts ...string) error { return &DownloadError{strings.Join(parts, "")} }

var allowedTypes = map[string]bool{"image/jpeg": true, "image/jpg": true, "image/png": true, "image/webp": true, "image/gif": true}

// SniffImageType is the type the leading bytes name, or "".
func SniffImageType(data []byte) string {
	startsWith := func(signature string) bool { return bytes.HasPrefix(data, []byte(signature)) }
	switch {
	case startsWith("\xff\xd8\xff"):
		return "jpeg"
	case startsWith("\x89PNG\r\n\x1a\n"):
		return "png"
	case startsWith("GIF8") && len(data) > 4 && (data[4] == 0x37 || data[4] == 0x39):
		return "gif"
	case startsWith("RIFF") && len(data) >= 12 && string(data[8:12]) == "WEBP":
		return "webp"
	}
	return ""
}

// parseTarget accepts https on the default port and a real host name.
func parseTarget(raw string) (*weburl.URL, error) {
	u, ok := weburl.Parse(raw)
	if !ok {
		return nil, downloadFailed(`"`, raw, `" is not a valid URL`)
	}
	if u.Scheme != "https" {
		return nil, downloadFailed("Only https image links are supported (got ", u.Protocol(), "//)")
	}
	if u.Username != "" || u.Password != "" {
		return nil, downloadFailed("Image links must not contain credentials")
	}
	if u.Port != "" && u.Port != "443" {
		return nil, downloadFailed("Image links must use the default https port")
	}
	host := js.ToLower(u.Hostname)
	_, err := netip.ParseAddr(strings.TrimSuffix(strings.TrimPrefix(host, "["), "]"))
	if err == nil || host == "localhost" || strings.HasSuffix(host, ".localhost") {
		return nil, downloadFailed("Image links must use a public host name")
	}
	return u, nil
}

// CheckImageURL refuses a link that is not downloaded at all, without asking
// anyone. The original does so before its first await, so of several such links
// the first one in order is the one that failed first.
func CheckImageURL(raw string) error {
	_, err := parseTarget(raw)
	return err
}

// resolvePublic resolves the host once and refuses it unless every address is
// public. The download then dials these addresses, so the name is not resolved
// again.
func resolvePublic(ctx context.Context, host string) ([]netip.Addr, error) {
	addrs, err := outbound.LookupPublic(ctx, host)
	if err != nil {
		return nil, downloadFailed("Could not resolve ", host)
	}
	if len(addrs) == 0 {
		return nil, downloadFailed(host, " does not resolve to a public address")
	}
	return addrs, nil
}

func readCapped(response *http.Response, limit int64) ([]byte, error) {
	tooLarge := func() error {
		return downloadFailed("Image is larger than ", js.NumberString(float64(limit)/1024/1024), "MB")
	}
	if response.ContentLength > limit {
		return nil, tooLarge()
	}
	switch response.StatusCode {
	case http.StatusNoContent, http.StatusResetContent:
		return nil, downloadFailed("The image response had no body")
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	if int64(len(data)) > limit {
		return nil, tooLarge()
	}
	return data, err
}

// fetchMessage is the message of the error Bun's fetch would have thrown.
func fetchMessage(err error) string {
	var op *net.OpError
	switch {
	case errors.Is(err, io.EOF), errors.Is(err, io.ErrUnexpectedEOF), errors.Is(err, syscall.ECONNRESET):
		return "The socket connection was closed unexpectedly. For more information, pass `verbose: true` in the second argument to fetch()"
	case errors.As(err, &op) && op.Op == "dial":
		return "Unable to connect. Is the computer able to access the url?"
	}
	return err.Error()
}

// DownloadImage downloads an image from a public https URL: every redirect is
// checked again, one deadline covers the whole download, and the bytes must be a
// JPEG, PNG, WebP or GIF by header and by content. maxBytes 0 is the upload limit.
func DownloadImage(ctx context.Context, rawURL string, maxBytes int64) ([]byte, error) {
	if maxBytes == 0 {
		maxBytes = MaxUploadBytes
	}
	ctx, cancel := context.WithTimeout(ctx, downloadTimeout)
	defer cancel()
	target, err := parseTarget(rawURL)
	if err != nil {
		return nil, err
	}
	data, err := follow(ctx, target, maxBytes)
	if err == nil {
		return data, nil
	}
	var refused *DownloadError
	switch {
	case errors.As(err, &refused):
		return nil, err
	case ctx.Err() != nil:
		return nil, downloadFailed("Downloading the image timed out after ", js.NumberString(downloadTimeout.Seconds()), "s")
	}
	return nil, downloadFailed("Could not download the image: ", fetchMessage(err))
}

func follow(ctx context.Context, target *weburl.URL, maxBytes int64) ([]byte, error) {
	for hop := 0; ; hop++ {
		addrs, err := resolvePublic(ctx, target.Hostname)
		if err != nil {
			return nil, err
		}
		var response *http.Response
		for _, addr := range addrs {
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
			pinned := *target
			pinned.Hash = ""
			if response, err = outbound.GetPinned(ctx, pinned.Href(), addr, "image/jpeg,image/png,image/webp,image/gif"); err == nil {
				break
			}
		}
		if response == nil {
			return nil, err
		}
		next, data, err := answer(response, target, hop, maxBytes)
		response.Body.Close()
		if err != nil || next == nil {
			return data, err
		}
		target = next
	}
}

// answer reads one hop: the image, or where the redirect leads.
func answer(response *http.Response, target *weburl.URL, hop int, maxBytes int64) (*weburl.URL, []byte, error) {
	if response.StatusCode >= 300 && response.StatusCode < 400 {
		location := strings.Join(response.Header.Values("Location"), ", ")
		if location == "" {
			return nil, nil, downloadFailed(target.Host(), " sent a redirect without a target")
		}
		if hop >= downloadMaxRedirects {
			return nil, nil, downloadFailed("Too many redirects (more than ", js.NumberString(downloadMaxRedirects), ")")
		}
		resolved, ok := target.Resolve(location)
		if !ok {
			return nil, nil, errors.New("Invalid URL")
		}
		next, err := parseTarget(resolved.Href())
		return next, nil, err
	}
	if response.StatusCode < 200 || response.StatusCode > 299 {
		return nil, nil, downloadFailed(target.Host(), " answered with HTTP ", js.NumberString(float64(response.StatusCode)))
	}
	contentType, _, _ := strings.Cut(strings.Join(response.Header.Values("Content-Type"), ", "), ";")
	contentType = js.ToLower(js.Trim(contentType))
	if !allowedTypes[contentType] {
		if contentType == "" {
			contentType = "missing"
		}
		return nil, nil, downloadFailed("Not a supported image (Content-Type ", contentType, "; use JPEG, PNG, WebP or GIF)")
	}
	data, err := readCapped(response, maxBytes)
	if err != nil {
		return nil, nil, err
	}
	if SniffImageType(data) == "" {
		return nil, nil, downloadFailed("The download is not a JPEG, PNG, WebP or GIF image")
	}
	return nil, data, nil
}

// ImportImageFromURL downloads and stores an image like an upload.
func ImportImageFromURL(ctx context.Context, rawURL, userID string, o Options) (string, error) {
	data, err := DownloadImage(ctx, rawURL, 0)
	if err != nil {
		return "", err
	}
	return ProcessImageBytes(ctx, data, userID, o)
}

// DiscardImportedImages removes images stored by ImportImageFromURL when the
// call that wanted them fails.
func DiscardImportedImages(ctx context.Context, urls []string, userID string) {
	for _, url := range urls {
		UnlinkUpload(ctx, url, userID)
	}
}
