package foodpackage

import (
	"context"
	"strconv"
	"sync"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/auth"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/images"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/labels"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
)

const (
	imageConcurrency = 4
	imageBatchSize   = 200
)

type imageJob struct {
	path, name, ref string
	// key identifies the image within the import.
	key string
}

func stepImageKey(recipeRef string, index int) string { return recipeRef + "s" + strconv.Itoa(index+1) }

type renderedImages struct {
	byKey   map[string]string
	written []string
	sizes   map[string]int
	issues  []issue
}

// render makes and writes the thumbnails of a batch, a few at a time, and says
// what failed in the order the original reports it: a missing image as soon as a
// lane takes it, a broken one when its rendering ends.
func (r *renderedImages) render(ctx context.Context, jobs []imageJob, found map[string][]byte) error {
	type outcome struct {
		filename string
		size     int
		broken   bool
		err      error
	}
	outcomes := make([]outcome, len(jobs))
	lanes := make(chan struct{}, imageConcurrency)
	var wg sync.WaitGroup
	for i, job := range jobs {
		data, ok := found[job.path]
		if !ok {
			continue
		}
		lanes <- struct{}{}
		wg.Go(func() {
			defer func() { <-lanes }()
			webp, err := images.RenderThumbnail(ctx, data, images.Options{})
			if err != nil {
				outcomes[i].broken = true
				return
			}
			outcomes[i].filename, outcomes[i].err = images.WriteUploadFile(webp)
			outcomes[i].size = len(webp)
		})
	}
	wg.Wait()

	var failed error
	for i, o := range outcomes {
		if o.err != nil {
			failed = o.err
		} else if o.filename != "" {
			r.written = append(r.written, o.filename)
			r.sizes[o.filename] = o.size
			r.byKey[jobs[i].key] = "/uploads/" + o.filename
		}
	}

	var rendering []int
	for next := 0; next < len(jobs) || len(rendering) > 0; {
		for next < len(jobs) && len(rendering) < imageConcurrency {
			if _, ok := found[jobs[next].path]; ok {
				rendering = append(rendering, next)
			} else {
				r.issues = append(r.issues, issue{jobs[next].ref, `"` + jobs[next].name + `": image missing from the package`})
			}
			next++
		}
		if len(rendering) == 0 {
			continue
		}
		if i := rendering[0]; outcomes[i].broken {
			r.issues = append(r.issues, issue{jobs[i].ref, `"` + jobs[i].name + `": image could not be read`})
		}
		rendering = rendering[1:]
	}
	return failed
}

// foodFields are what a package food carries onto the stored row.
func foodFields(food *packageFood) *js.Object {
	var brand any
	if b := trimmed(food.Brand); b != nil {
		brand = *b
	}
	row := js.NewObject(
		"name", food.Name, "brand", brand, "servingSize", food.ServingSize, "servingUnit", food.ServingUnit,
		"calories", food.Calories, "protein", food.Protein, "carbs", food.Carbs, "fat", food.Fat, "fiber", food.Fiber,
	).Assign(nutrients.Pick(food.obj))
	for _, key := range []string{"nutriScore", "novaGroup", "additives", "ingredientsText"} {
		if v := food.obj.Get(key); !js.IsNullish(v) {
			row.Set(key, v)
		} else {
			row.Set(key, nil)
		}
	}
	return row
}

type counts struct {
	Foods   int `json:"foods"`
	Recipes int `json:"recipes"`
}

type importResult struct {
	Created  counts  `json:"created"`
	Replaced counts  `json:"replaced"`
	KeptBoth counts  `json:"keptBoth"`
	Skipped  counts  `json:"skipped"`
	Images   int     `json:"images"`
	Issues   []issue `json:"issues"`
}

func insertChunks(ctx context.Context, tx *db.Tx, table *db.Table, rows []*js.Object, suffix string) error {
	for i := 0; i < len(rows); i += 500 {
		statement := db.InsertInto(table, rows[i:min(i+500, len(rows))]...)
		if suffix != "" {
			statement = statement.Append(db.Raw(suffix))
		}
		if _, err := db.Exec(ctx, tx, statement); err != nil {
			return err
		}
	}
	return nil
}

func stringOrNil(value *string) any {
	if value == nil {
		return nil
	}
	return *value
}

// commit applies a package with the user's choices, all or nothing. The plan is
// made again from the database: when something a choice was made against has
// changed, nothing is written.
func commit(ctx context.Context, userID string, pkg *packageFile, chosen *resolutions) (*importResult, error) {
	if chosen.PackageHash != pkg.hash {
		return nil, api.Fail(409, "package_changed")
	}
	m := &pkg.manifest
	current, err := loadContext(ctx, userID)
	if err != nil {
		return nil, err
	}
	matched := match(m, current.foods, current.recipes)
	ops, err := resolve(m, matched, chosen, current.foods)
	if err != nil {
		return nil, err
	}

	// Images are written before the transaction and their uploads rows inside it,
	// so a rollback leaves bare files, which are removed here.
	var paths []string
	jobsByPath := map[string][]imageJob{}
	add := func(path *string, name, ref, key string) {
		if path == nil {
			return
		}
		if _, ok := jobsByPath[*path]; !ok {
			paths = append(paths, *path)
		}
		jobsByPath[*path] = append(jobsByPath[*path], imageJob{*path, name, ref, key})
	}
	for _, op := range ops.foods {
		if op.kind != "skip" {
			add(op.food.Image, op.food.Name, op.food.Ref, op.food.Ref)
		}
	}
	for _, op := range ops.recipes {
		if op.kind == "skip" {
			continue
		}
		add(op.recipe.Image, op.recipe.Name, op.recipe.Ref, op.recipe.Ref)
		for i, step := range op.recipe.Steps {
			add(step.Image, op.recipe.Name+", step "+strconv.Itoa(i+1), op.recipe.Ref, stepImageKey(op.recipe.Ref, i))
		}
	}
	pictures := &renderedImages{byKey: map[string]string{}, sizes: map[string]int{}}
	err = pkg.imageBatches(paths, imageBatchSize, func(batch []string, found map[string][]byte) error {
		var jobs []imageJob
		for _, path := range batch {
			jobs = append(jobs, jobsByPath[path]...)
		}
		return pictures.render(ctx, jobs, found)
	})
	if err != nil {
		images.DropUploadFiles(ctx, pictures.written)
		return nil, err
	}

	imageFor := func(key string, url *string) *string {
		if image, ok := pictures.byKey[key]; ok {
			return &image
		}
		return packageImageURL(url)
	}
	stepRows := func(recipeID string, recipe *packageRecipe) []*js.Object {
		var rows []*js.Object
		for i, step := range recipe.Steps {
			rows = append(rows, js.NewObject("recipeId", recipeID, "sortOrder", i, "text", step.Text,
				"imageUrl", stringOrNil(imageFor(stepImageKey(recipe.Ref, i), step.ImageURL))))
		}
		return rows
	}

	now := clock.Now()
	var superseded []string
	var supersededSteps []*string
	result := &importResult{}
	err = app.DB().Tx(ctx, func(tx *db.Tx) error {
		foodIDs := map[string]string{}
		var uploads []*js.Object
		for _, filename := range pictures.written {
			uploads = append(uploads, js.NewObject("filename", filename, "userId", userID, "sizeBytes", pictures.sizes[filename]))
		}
		if err := insertChunks(ctx, tx, db.Uploads, uploads, ""); err != nil {
			return err
		}

		type labelWrite struct {
			foodID   string
			labels   []string
			existing int
		}
		var inserts []*js.Object
		var labelWrites []labelWrite
		var replaces []*foodOp
		var replaceIDs []string
		for _, op := range ops.foods {
			switch op.kind {
			case "skip":
				foodIDs[op.food.Ref] = op.id
				result.Skipped.Foods++
			case "insert":
				id := auth.NewUUID()
				foodIDs[op.food.Ref] = id
				inserts = append(inserts, js.NewObject("id", id, "userId", userID, "kind", "food").
					Assign(foodFields(op.food)).
					Set("barcode", stringOrNil(op.barcode)).
					Set("isFavorite", false).
					Set("imageUrl", stringOrNil(imageFor(op.food.Ref, op.food.ImageURL))).
					Set("createdAt", now).
					Set("updatedAt", now))
				labelWrites = append(labelWrites, labelWrite{id, op.food.Labels, 0})
				if op.keptBoth {
					result.KeptBoth.Foods++
				} else {
					result.Created.Foods++
				}
			case "replace":
				replaces = append(replaces, op)
				replaceIDs = append(replaceIDs, op.id)
			}
		}
		if err := insertChunks(ctx, tx, db.Foods, inserts, ""); err != nil {
			return err
		}

		type current struct {
			ID       string  `db:"id"`
			ImageURL *string `db:"image_url"`
		}
		rows, err := collect(replaceIDs, func(part []string) ([]current, error) {
			return db.All[current](ctx, tx, db.F("select id, image_url from foods where user_id = ? and ?",
				userID, db.In(db.Raw("foods.id"), part)))
		})
		if err != nil {
			return err
		}
		currentImage := map[string]*string{}
		for _, row := range rows {
			currentImage[row.ID] = row.ImageURL
		}
		labelled, err := collect(replaceIDs, func(part []string) ([]string, error) {
			return db.All[string](ctx, tx, db.F("select food_id from food_labels where ?",
				db.In(db.Raw("food_labels.food_id"), part)))
		})
		if err != nil {
			return err
		}
		labelCount := map[string]int{}
		for _, id := range labelled {
			labelCount[id]++
		}
		for _, op := range replaces {
			oldImage, ok := currentImage[op.id]
			if !ok {
				return api.Fail(409, stalePreview)
			}
			image := imageFor(op.food.Ref, op.food.ImageURL)
			set := foodFields(op.food)
			if op.barcode != nil {
				set.Set("barcode", *op.barcode)
			}
			if image != nil {
				set.Set("imageUrl", *image)
			}
			set.Set("updatedAt", now)
			if _, err := db.Exec(ctx, tx, db.F("update foods set ? where id = ? and user_id = ?",
				db.UpdateSet(db.Foods, set), op.id, userID)); err != nil {
				return err
			}
			if image != nil && oldImage != nil && *oldImage != "" && *oldImage != *image {
				superseded = append(superseded, *oldImage)
			}
			foodIDs[op.food.Ref] = op.id
			labelWrites = append(labelWrites, labelWrite{op.id, op.food.Labels, labelCount[op.id]})
			result.Replaced.Foods++
		}

		// Imported labels are someone else's classification: source external, next
		// to what the importer already has.
		var labelRows []*js.Object
		for _, write := range labelWrites {
			list := labels.NormalizeAll(write.labels)
			for _, label := range capped(list, max(0, labels.MaxPerFood-write.existing)) {
				labelRows = append(labelRows, js.NewObject("foodId", write.foodID, "userId", userID, "label", label, "source", "external"))
			}
		}
		if err := insertChunks(ctx, tx, db.FoodLabels, labelRows, "on conflict do nothing"); err != nil {
			return err
		}

		var recipeInserts, ingredientInserts, stepInserts []*js.Object
		addIngredients := func(recipeID string, recipe *packageRecipe) {
			for i, ingredient := range recipe.Ingredients {
				ingredientInserts = append(ingredientInserts, js.NewObject("recipeId", recipeID,
					"foodId", foodIDs[ingredient.Food], "quantity", ingredient.Quantity,
					"servingUnit", ingredient.ServingUnit, "sortOrder", i))
			}
		}
		for _, op := range ops.recipes {
			if op.kind == "skip" {
				result.Skipped.Recipes++
				continue
			}
			image := imageFor(op.recipe.Ref, nil)
			if op.kind == "insert" {
				id := auth.NewUUID()
				recipeInserts = append(recipeInserts, js.NewObject("id", id, "userId", userID, "name", op.recipe.Name,
					"totalServings", op.recipe.TotalServings, "cookedWeight", op.recipe.CookedWeight,
					"isFavorite", false, "imageUrl", stringOrNil(image), "createdAt", now, "updatedAt", now))
				addIngredients(id, op.recipe)
				stepInserts = append(stepInserts, stepRows(id, op.recipe)...)
				if op.keptBoth {
					result.KeptBoth.Recipes++
				} else {
					result.Created.Recipes++
				}
				continue
			}
			old, err := db.One[current](ctx, tx, db.F("select id, image_url from recipes where id = ? and user_id = ?", op.id, userID))
			if err != nil {
				return err
			}
			if old == nil {
				return api.Fail(409, stalePreview)
			}
			set := js.NewObject("name", op.recipe.Name, "totalServings", op.recipe.TotalServings,
				"cookedWeight", op.recipe.CookedWeight)
			if image != nil {
				set.Set("imageUrl", *image)
			}
			set.Set("updatedAt", now)
			if _, err := db.Exec(ctx, tx, db.F("update recipes set ? where id = ? and user_id = ?",
				db.UpdateSet(db.Recipes, set), op.id, userID)); err != nil {
				return err
			}
			if _, err := db.Exec(ctx, tx, db.F("delete from recipe_ingredients where recipe_id = ?", op.id)); err != nil {
				return err
			}
			addIngredients(op.id, op.recipe)
			// A package without a list of steps predates them: the recipe keeps its own.
			if op.recipe.Steps != nil {
				oldSteps, err := db.All[current](ctx, tx, db.F("select id, image_url from recipe_steps where recipe_id = ?", op.id))
				if err != nil {
					return err
				}
				if _, err := db.Exec(ctx, tx, db.F("delete from recipe_steps where recipe_id = ?", op.id)); err != nil {
					return err
				}
				rows := stepRows(op.id, op.recipe)
				stepInserts = append(stepInserts, rows...)
				kept := map[any]bool{}
				for _, row := range rows {
					kept[row.Get("imageUrl")] = true
				}
				for _, step := range oldSteps {
					if step.ImageURL != nil && *step.ImageURL != "" && !kept[*step.ImageURL] {
						supersededSteps = append(supersededSteps, step.ImageURL)
					}
				}
			}
			if image != nil && old.ImageURL != nil && *old.ImageURL != "" && *old.ImageURL != *image {
				superseded = append(superseded, *old.ImageURL)
			}
			result.Replaced.Recipes++
		}
		if err := insertChunks(ctx, tx, db.Recipes, recipeInserts, ""); err != nil {
			return err
		}
		if err := insertChunks(ctx, tx, db.RecipeIngredients, ingredientInserts, ""); err != nil {
			return err
		}
		return insertChunks(ctx, tx, db.RecipeSteps, stepInserts, "")
	})
	if err != nil {
		images.DropUploadFiles(ctx, pictures.written)
		// Another import or an edit took a barcode between the plan and the write.
		if db.IsUnique(err, "barcode") {
			return nil, api.Fail(409, stalePreview)
		}
		return nil, err
	}

	images.UnlinkUploads(ctx, superseded, userID)
	if err := foods.UnlinkUnreferencedUploads(ctx, supersededSteps, userID); err != nil {
		return nil, err
	}

	result.Images = len(pictures.written)
	result.Issues = append(append(append([]issue{}, matched.issues...), ops.issues...), pictures.issues...)
	result.Issues = capped(result.Issues, maxIssues)
	return result, nil
}
