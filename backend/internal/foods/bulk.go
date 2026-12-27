package foods

import (
	"context"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/images"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/labels"
	"github.com/OrellBuehler/bissbilanz/backend/internal/lww"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrition"
	"github.com/OrellBuehler/bissbilanz/backend/internal/openfoodfacts"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zod"
)

// ImportSkipped is a row of an import the database already holds.
type ImportSkipped struct {
	Index  int    `json:"index"`
	Name   string `json:"name"`
	Reason string `json:"reason"`
}

type ImportOutcome struct {
	Foods   []Food          `json:"foods"`
	Skipped []ImportSkipped `json:"skipped"`
}

func identityKey(name, brand string, size float64, unit string) string {
	return js.ToLower(js.Trim(name)) + "\x00" + js.ToLower(js.Trim(brand)) + "\x00" + js.NumberString(size) + "\x00" + unit
}

// ImportFoods is importFoods: rows are parsed foodCreateSchema values, and
// those the user already has by name, brand and serving, or by barcode, are
// skipped. All of the others are created, or none.
func ImportFoods(ctx context.Context, userID string, rows []*js.Object) (ImportOutcome, error) {
	out := ImportOutcome{Foods: []Food{}, Skipped: []ImportSkipped{}}
	existing, err := db.All[struct {
		Name        string  `db:"name"`
		Brand       *string `db:"brand"`
		ServingSize float64 `db:"serving_size"`
		ServingUnit string  `db:"serving_unit"`
	}](ctx, app.DB(), db.F("select name, brand, serving_size, serving_unit from foods where foods.user_id = ? and foods.kind = ?",
		userID, "food"))
	if err != nil {
		return out, err
	}
	seen := map[string]bool{}
	for _, row := range existing {
		seen[identityKey(row.Name, deref(row.Brand), row.ServingSize, row.ServingUnit)] = true
	}
	taken, err := db.All[string](ctx, app.DB(), db.F("select barcode from foods where foods.user_id = ? and foods.barcode is not null", userID))
	if err != nil {
		return out, err
	}
	barcodes := map[string]bool{}
	for _, barcode := range taken {
		barcodes[barcode] = true
	}

	inserts := []*js.Object{}
	for index, row := range rows {
		name, _ := row.Get("name").(string)
		brand, _ := row.Get("brand").(string)
		size, _ := row.Get("servingSize").(float64)
		unit, _ := row.Get("servingUnit").(string)
		key := identityKey(name, brand, size, unit)
		if seen[key] {
			out.Skipped = append(out.Skipped, ImportSkipped{index, name, "duplicate"})
			continue
		}
		barcode, _ := row.Get("barcode").(string)
		barcode = js.Trim(barcode)
		if barcode != "" && barcodes[barcode] {
			out.Skipped = append(out.Skipped, ImportSkipped{index, name, "duplicate_barcode"})
			continue
		}
		seen[key] = true
		if barcode != "" {
			barcodes[barcode] = true
		}
		inserts = append(inserts, ToInsert(userID, row))
	}
	if len(inserts) == 0 {
		return out, nil
	}
	err = app.DB().Tx(ctx, func(tx *db.Tx) error {
		ids, err := db.All[string](ctx, tx, db.InsertInto(db.Foods, inserts...).Append(db.Raw(`returning "id"`)))
		if err != nil {
			return err
		}
		out.Foods, err = db.All[Food](ctx, tx, db.F("select ? from foods where foods.user_id = ? and ?",
			Columns(), userID, db.In(db.Raw("foods.id"), ids)))
		return err
	})
	if err != nil {
		return out, err
	}
	out.Foods = nutrition.Round(out.Foods)
	return out, nil
}

const (
	// MaxBulkCreateFoods is MAX_BULK_CREATE_FOODS.
	MaxBulkCreateFoods = 200
	// MaxBulkImageBytes is MAX_BULK_IMAGE_BYTES.
	MaxBulkImageBytes    = 200 * 1024
	bulkImageConcurrency = 4
	bulkChunk            = 500
)

var bulkUUID = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

// UsedUploadBytes is usedUploadBytes.
func UsedUploadBytes(ctx context.Context, userID string) (float64, error) {
	total, err := db.One[string](ctx, app.DB(), db.F("select coalesce(sum(size_bytes), 0) from uploads where uploads.user_id = ?", userID))
	if err != nil || total == nil {
		return 0, err
	}
	return js.ParseNumber(*total), nil
}

func issueMessage(invalid *zod.Error) string {
	messages := []string{}
	for _, issue := range invalid.Issues[:min(len(invalid.Issues), 3)] {
		message, _ := issue.Get("message").(string)
		if path, _ := issue.Get("path").([]any); len(path) > 0 {
			segments := make([]string, len(path))
			for i, segment := range path {
				switch s := segment.(type) {
				case string:
					segments[i] = s
				case int:
					segments[i] = strconv.Itoa(s)
				case float64:
					segments[i] = js.NumberString(s)
				}
			}
			message = strings.Join(segments, ".") + ": " + message
		}
		messages = append(messages, message)
	}
	return strings.Join(messages, "; ")
}

type bulkItem struct {
	index    int
	sent, id string
	data     *js.Object
}

type storedImage struct {
	id, filename string
	size         int
}

func chunks[T any](rows []T, run func(part []T) error) error {
	for part := range slices.Chunk(rows, bulkChunk) {
		if err := run(part); err != nil {
			return err
		}
	}
	return nil
}

func lookupOwners(ctx context.Context, items []bulkItem) (map[string]string, error) {
	owners := map[string]string{}
	if len(items) == 0 {
		return owners, nil
	}
	ids := make([]string, len(items))
	for i, item := range items {
		ids[i] = item.id
	}
	rows, err := db.All[struct {
		ID     string `db:"id"`
		UserID string `db:"user_id"`
	}](ctx, app.DB(), db.F("select id, user_id from foods where ?", db.In(db.Raw("foods.id"), ids)))
	for _, row := range rows {
		owners[row.ID] = row.UserID
	}
	return owners, err
}

// renderImages renders the pictures of the items that have one; note says why
// an item's picture is left out.
func renderImages(ctx context.Context, items []bulkItem, files map[string]*web.File, note map[string]string) (map[string][]byte, error) {
	var (
		mu       sync.Mutex
		workers  sync.WaitGroup
		rendered = map[string][]byte{}
		fault    error
		queue    = slices.Clone(items)
	)
	for range min(bulkImageConcurrency, len(items)) {
		workers.Go(func() {
			for {
				mu.Lock()
				if len(queue) == 0 || fault != nil {
					mu.Unlock()
					return
				}
				id := queue[0].id
				queue = queue[1:]
				file := files[id]
				var out []byte
				var err error
				why := ""
				switch {
				case !strings.HasPrefix(file.Type, "image/"):
					why = "image_invalid"
				case len(file.Bytes) > MaxBulkImageBytes:
					why = "image_too_large"
				default:
					mu.Unlock()
					out, err = images.RenderThumbnail(ctx, file.Bytes, images.Options{})
					mu.Lock()
					if _, refused := err.(*api.Error); refused {
						why, err = "image_invalid", nil
					}
				}
				switch {
				case err != nil:
					if fault == nil {
						fault = err
					}
				case why != "":
					note[id] = why
				default:
					rendered[id] = out
				}
				mu.Unlock()
			}
		})
	}
	workers.Wait()
	return rendered, fault
}

// BulkCreate is bulkCreateFoods: many foods with ids the client chose, each
// answered as { id, status, imageUrl?, message? }. An id that is already the
// user's is "exists", so a batch can be sent again.
func BulkCreate(ctx context.Context, userID string, rawItems []any, files map[string]*web.File, editedAt *time.Time) ([]*js.Object, error) {
	if len(rawItems) == 0 || len(rawItems) > MaxBulkCreateFoods {
		return nil, api.Fail(400, "foods must hold between 1 and "+strconv.Itoa(MaxBulkCreateFoods)+" items")
	}
	results := make([]*js.Object, len(rawItems))
	result := func(item bulkItem, status string) {
		results[item.index] = js.NewObject("id", item.sent, "status", status)
	}
	pending := []bulkItem{}
	seen := map[string]bool{}
	for index, raw := range rawItems {
		var id string
		ok := false
		if o, is := raw.(*js.Object); is {
			id, ok = o.Get("id").(string)
		}
		if !ok || !bulkUUID.MatchString(id) {
			return nil, api.Fail(400, "foods["+strconv.Itoa(index)+"].id must be a uuid")
		}
		data, invalid := zod.ParseInto[*js.Object]("foodBulkItemSchema", raw)
		switch {
		case invalid != nil:
			results[index] = js.NewObject("id", id, "status", "invalid", "message", issueMessage(invalid))
		case seen[js.ToLower(id)]:
			results[index] = js.NewObject("id", id, "status", "invalid", "message", "Duplicate id in request")
		default:
			lower := js.ToLower(id)
			seen[lower] = true
			pending = append(pending, bulkItem{index, id, lower, data})
		}
	}

	owners, err := lookupOwners(ctx, pending)
	if err != nil {
		return nil, err
	}
	candidates := []bulkItem{}
	requested := []string{}
	for _, item := range pending {
		switch owner := owners[item.id]; {
		case owner == userID:
			result(item, "exists")
		case owner != "":
			result(item, "id_conflict")
		default:
			candidates = append(candidates, item)
			if barcode, _ := item.data.Get("barcode").(string); barcode != "" {
				requested = append(requested, barcode)
			}
		}
	}

	takenBarcodes := map[string]bool{}
	if len(requested) > 0 {
		rows, err := db.All[*string](ctx, app.DB(), db.F("select barcode from foods where foods.user_id = ? and ?",
			userID, db.In(db.Raw("foods.barcode"), requested)))
		if err != nil {
			return nil, err
		}
		for _, barcode := range rows {
			takenBarcodes[deref(barcode)] = true
		}
	}
	toCreate := []bulkItem{}
	for _, item := range candidates {
		barcode, _ := item.data.Get("barcode").(string)
		if barcode != "" && takenBarcodes[barcode] {
			result(item, "duplicate_barcode")
			continue
		}
		if barcode != "" {
			takenBarcodes[barcode] = true
		}
		toCreate = append(toCreate, item)
	}

	note := map[string]string{}
	stored := []storedImage{}
	written := []string{}
	withImage := []bulkItem{}
	for _, item := range toCreate {
		if files[item.id] != nil {
			withImage = append(withImage, item)
		}
	}
	if len(withImage) > 0 {
		rendered, err := renderImages(ctx, withImage, files, note)
		if err != nil {
			return nil, err
		}
		used := 0.0
		if len(rendered) > 0 {
			if used, err = UsedUploadBytes(ctx, userID); err != nil {
				return nil, err
			}
		}
		quota := app.Config().UploadQuotaBytes
		for _, item := range withImage {
			data, ok := rendered[item.id]
			if !ok {
				continue
			}
			if used+float64(len(data)) > quota {
				note[item.id] = "quota_exceeded"
				continue
			}
			used += float64(len(data))
			filename, err := images.WriteUploadFile(data)
			if err != nil {
				images.DropUploadFiles(ctx, written)
				return nil, err
			}
			written = append(written, filename)
			stored = append(stored, storedImage{item.id, filename, len(data)})
		}
	}

	if len(toCreate) == 0 {
		return results, nil
	}
	imageOf := func(id string) *storedImage {
		if at := slices.IndexFunc(stored, func(s storedImage) bool { return s.id == id }); at >= 0 {
			return &stored[at]
		}
		return nil
	}

	stamp := lww.Stamp(editedAt)
	created := map[string]bool{}
	err = app.DB().Tx(ctx, func(tx *db.Tx) error {
		rows := make([]*js.Object, len(toCreate))
		for i, item := range toCreate {
			var imageURL any = orNil(item.data, "imageUrl")
			if image := imageOf(item.id); image != nil {
				imageURL = "/uploads/" + image.filename
			}
			rows[i] = ToInsert(userID, item.data).Set("id", item.id).Set("imageUrl", imageURL).Set("updatedAt", stamp)
		}
		if err := chunks(rows, func(part []*js.Object) error {
			ids, err := db.All[string](ctx, tx, db.InsertInto(db.Foods, part...).Append(db.Raw(`on conflict do nothing returning "id"`)))
			for _, id := range ids {
				created[id] = true
			}
			return err
		}); err != nil {
			return err
		}

		// The client's own labels are `external`; the categories seed `catalog`
		// labels after them.
		labelRows := []*js.Object{}
		for _, item := range toCreate {
			if !created[item.id] {
				continue
			}
			external := labels.NormalizeAll(stringsOf(item.data.Get("labels")))
			catalog := slices.DeleteFunc(openfoodfacts.LabelsFromCategoriesTags(stringsOf(item.data.Get("categoriesTags"))),
				func(label string) bool { return slices.Contains(external, label) })
			catalog = catalog[:min(len(catalog), max(0, labels.MaxPerFood-len(external)))]
			add := func(list []string, source string) {
				for _, label := range list {
					labelRows = append(labelRows, js.NewObject("foodId", item.id, "userId", userID, "label", label, "source", source))
				}
			}
			add(external, "external")
			add(catalog, "catalog")
		}
		if err := chunks(labelRows, func(part []*js.Object) error {
			_, err := db.Exec(ctx, tx, db.InsertInto(db.FoodLabels, part...).Append(db.Raw("on conflict do nothing")))
			return err
		}); err != nil {
			return err
		}

		uploadRows := []*js.Object{}
		for _, image := range stored {
			if created[image.id] {
				uploadRows = append(uploadRows, js.NewObject("filename", image.filename, "userId", userID, "sizeBytes", image.size))
			}
		}
		return chunks(uploadRows, func(part []*js.Object) error {
			_, err := db.Exec(ctx, tx, db.InsertInto(db.Uploads, part...))
			return err
		})
	})
	if err != nil {
		images.DropUploadFiles(ctx, written)
		return nil, err
	}

	lost := []bulkItem{}
	for _, item := range toCreate {
		if !created[item.id] {
			lost = append(lost, item)
		}
	}
	if len(lost) > 0 {
		// Another request took the id or the barcode after the lookups.
		owners, err := lookupOwners(ctx, lost)
		if err != nil {
			return nil, err
		}
		unused := []string{}
		for _, item := range lost {
			switch owner := owners[item.id]; {
			case owner == userID:
				result(item, "exists")
			case owner != "":
				result(item, "id_conflict")
			default:
				result(item, "duplicate_barcode")
			}
			if image := imageOf(item.id); image != nil {
				unused = append(unused, image.filename)
			}
		}
		images.DropUploadFiles(ctx, unused)
	}

	for _, item := range toCreate {
		if !created[item.id] {
			continue
		}
		result(item, "created")
		if image := imageOf(item.id); image != nil {
			results[item.index].Set("imageUrl", "/uploads/"+image.filename)
		}
		if message := note[item.id]; message != "" {
			results[item.index].Set("message", message)
		}
	}
	return results, nil
}
