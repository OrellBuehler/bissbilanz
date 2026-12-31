package foodpackage

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"regexp"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/account"
	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zipfile"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

type packageFood struct {
	// obj is the parsed food, for the nutrients and the other optional columns.
	obj         *js.Object
	Ref         string   `json:"ref"`
	Role        string   `json:"role"`
	Name        string   `json:"name"`
	Brand       *string  `json:"brand"`
	ServingSize float64  `json:"servingSize"`
	ServingUnit string   `json:"servingUnit"`
	Calories    float64  `json:"calories"`
	Protein     float64  `json:"protein"`
	Carbs       float64  `json:"carbs"`
	Fat         float64  `json:"fat"`
	Fiber       float64  `json:"fiber"`
	Barcode     *string  `json:"barcode"`
	Labels      []string `json:"labels"`
	Image       *string  `json:"image"`
	ImageURL    *string  `json:"imageUrl"`
}

type packageIngredient struct {
	Food        string  `json:"food"`
	Quantity    float64 `json:"quantity"`
	ServingUnit string  `json:"servingUnit"`
}

type packageStep struct {
	Text     string  `json:"text"`
	Image    *string `json:"image"`
	ImageURL *string `json:"imageUrl"`
}

type packageRecipe struct {
	Ref           string              `json:"ref"`
	Name          string              `json:"name"`
	TotalServings float64             `json:"totalServings"`
	CookedWeight  *float64            `json:"cookedWeight"`
	Image         *string             `json:"image"`
	Ingredients   []packageIngredient `json:"ingredients"`
	// Steps is nil in a package made before recipes had steps.
	Steps []packageStep `json:"steps"`
}

type manifest struct {
	FormatVersion float64
	ExportedAt    *string
	Foods         []*packageFood
	Recipes       []*packageRecipe
}

type packageFile struct {
	manifest manifest
	// hash of the uploaded bytes ties a commit to the file its preview was made
	// from.
	hash string
	// readImages inflates just these paths of the manifest; missing and oversized
	// entries are absent.
	readImages func(paths []string) (map[string][]byte, error)
}

// Only the exporter's own paths, so that no other entry is ever inflated.
var imagePath = regexp.MustCompile(`^images/[a-z0-9]+\.(webp|jpe?g|png)$`)

var manifestPath = regexp.MustCompile(`^([^/]+/)bissbilanz-foods\.json$`)

const (
	unrecognized  = "Unrecognized file: expected a Bissbilanz food package"
	accountExport = "This is a full account export — import it under Settings → Import data instead"
)

// manifestPrefix is the folder of the manifest: the root, or one top-level folder
// of a file zipped again by a file manager.
func manifestPrefix(name string) (string, bool) {
	if name == manifestName {
		return "", true
	}
	if match := manifestPath.FindStringSubmatch(name); match != nil {
		return match[1], true
	}
	return "", false
}

func parseManifest(data []byte) (manifest, error) {
	var out manifest
	raw, err := account.ParseJSON(strings.TrimPrefix(js.DecodeText(data), "\uFEFF"))
	if err != nil {
		return out, api.Fail(400, unrecognized)
	}
	switch header := raw.(type) {
	case []any:
		return out, api.Fail(400, unrecognized)
	case *js.Object:
		format := header.Get("format")
		if format != packageFormat {
			if !js.IsUndefined(header.Get("foods")) && !js.IsUndefined(header.Get("formatVersion")) && js.IsUndefined(format) {
				return out, api.Fail(400, accountExport)
			}
			return out, api.Fail(400, unrecognized)
		}
		if version, ok := header.Get("formatVersion").(float64); ok && version > packageVersion {
			return out, api.Fail(400, "This package was made by a newer version of Bissbilanz — update first")
		}
	}
	parsed, invalid := zod.ParseInto[*js.Object]("foodPackageManifestSchema", raw)
	if invalid != nil {
		return out, invalidPackage(invalid)
	}
	out.FormatVersion, _ = parsed.Get("formatVersion").(float64)
	if exported, ok := parsed.Get("exportedAt").(string); ok {
		out.ExportedAt = &exported
	}
	foods, _ := parsed.Get("foods").([]any)
	for _, item := range foods {
		food := &packageFood{}
		if err := zod.Decode(item, food); err != nil {
			return out, err
		}
		food.obj, _ = item.(*js.Object)
		out.Foods = append(out.Foods, food)
	}
	recipes, _ := parsed.Get("recipes").([]any)
	for _, item := range recipes {
		recipe := &packageRecipe{}
		if err := zod.Decode(item, recipe); err != nil {
			return out, err
		}
		out.Recipes = append(out.Recipes, recipe)
	}
	return out, nil
}

func invalidPackage(invalid *zod.Error) error {
	where, message := "", "unreadable"
	if len(invalid.Issues) > 0 {
		issue := invalid.Issues[0]
		path, _ := issue.Get("path").([]any)
		parts := make([]string, len(path))
		for i, part := range path {
			switch p := part.(type) {
			case string:
				parts[i] = p
			case float64:
				parts[i] = js.NumberString(p)
			}
		}
		where = strings.Join(parts, ".")
		if text, ok := issue.Get("message").(string); ok {
			message = text
		}
	}
	if where == "" {
		where = "file"
	}
	return api.Fail(400, "Invalid food package: "+where+" — "+message)
}

// readPackage opens an uploaded package without trusting any of its sizes: only
// the manifest is inflated up front, and only below a cap.
func readPackage(data []byte) (*packageFile, error) {
	if len(data) == 0 {
		return nil, api.Fail(400, "The file is empty")
	}
	if len(data) > maxPackageBytes {
		return nil, tooLarge()
	}
	sum := sha256.Sum256(data)
	out := &packageFile{hash: hex.EncodeToString(sum[:])}
	var err error

	if !account.IsZip(data) {
		if len(data) > maxManifest {
			return nil, api.Fail(400, unrecognized)
		}
		out.readImages = func([]string) (map[string][]byte, error) { return nil, nil }
		out.manifest, err = parseManifest(data)
		return out, err
	}

	entries, found, fullExport := 0, false, false
	root := ""
	files, err := zipfile.Unzip(data, func(file zipfile.Member) (bool, error) {
		if entries++; entries > maxZipEntries {
			return false, api.Fail(400, "The archive has too many files")
		}
		if prefix, ok := manifestPrefix(file.Name); ok && !found && file.OriginalSize <= maxManifest {
			root, found = prefix, true
			return true, nil
		}
		if strings.HasSuffix(file.Name, "bissbilanz.json") {
			fullExport = true
		}
		return false, nil
	})
	if err != nil {
		var refused *api.Error
		if errors.As(err, &refused) {
			return nil, err
		}
		return nil, api.Fail(400, "The archive is damaged and cannot be read")
	}
	if len(files) == 0 || !found {
		if fullExport {
			return nil, api.Fail(400, accountExport)
		}
		return nil, api.Fail(400, "The archive does not contain a readable bissbilanz-foods.json")
	}
	if out.manifest, err = parseManifest(files[0].Data); err != nil {
		return nil, err
	}

	out.readImages = func(paths []string) (map[string][]byte, error) {
		wanted := map[string]bool{}
		for _, path := range paths {
			if imagePath.MatchString(path) {
				wanted[root+path] = true
			}
		}
		if len(wanted) == 0 {
			return nil, nil
		}
		total := int64(0)
		inflated, err := zipfile.Unzip(data, func(file zipfile.Member) (bool, error) {
			if !wanted[file.Name] || file.OriginalSize > maxImageEntry || total+file.OriginalSize > maxInflated {
				return false, nil
			}
			total += file.OriginalSize
			return true, nil
		})
		if err != nil {
			return nil, err
		}
		images := map[string][]byte{}
		for _, file := range inflated {
			if len(file.Data) > maxImageEntry {
				continue
			}
			images[file.Name[len(root):]] = file.Data
		}
		return images, nil
	}
	return out, nil
}

// imageBatches reads the paths a slice at a time. When a slice reaches the cap on
// inflated bytes, readImages leaves the rest out, which a further batch reads.
func (p *packageFile) imageBatches(paths []string, size int, run func(paths []string, images map[string][]byte) error) error {
	for offset := 0; offset < len(paths); offset += size {
		pending := paths[offset:min(offset+size, len(paths))]
		for len(pending) > 0 {
			images, err := p.readImages(pending)
			if err != nil {
				return err
			}
			inflated := 0
			for _, data := range images {
				inflated += len(data)
			}
			done, rest := pending, []string(nil)
			if inflated > maxInflated-maxImageEntry {
				done = nil
				for _, path := range pending {
					if _, ok := images[path]; ok {
						done = append(done, path)
					} else {
						rest = append(rest, path)
					}
				}
			}
			if err := run(done, images); err != nil {
				return err
			}
			pending = rest
		}
	}
	return nil
}
