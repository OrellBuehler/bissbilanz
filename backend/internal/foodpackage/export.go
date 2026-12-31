package foodpackage

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strconv"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/images"
	"github.com/OrellBuehler/bissbilanz/backend/internal/intl"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/nutrients"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/zipfile"
)

// bytesPerItem is the rough JSON size of one item, for the estimate only.
const bytesPerItem = 1500

type summary struct {
	Foods           int  `json:"foods"`
	Recipes         int  `json:"recipes"`
	IngredientFoods int  `json:"ingredientFoods"`
	Images          int  `json:"images"`
	EstimatedBytes  int  `json:"estimatedBytes"`
	MaxBytes        int  `json:"maxBytes"`
	OverLimit       bool `json:"overLimit"`
}

// summarize is what an export would contain, without building it.
func summarize(ctx context.Context, userID string, request *selectionRequest) (*summary, error) {
	chosen, err := resolveSelection(ctx, userID, request)
	if err != nil {
		return nil, err
	}
	out := &summary{Recipes: len(chosen.recipes), MaxBytes: maxExportBytes}
	var urls []*string
	for _, food := range chosen.foods {
		urls = append(urls, food.ImageURL)
		if food.role == "selected" {
			out.Foods++
		} else {
			out.IngredientFoods++
		}
	}
	for _, recipe := range chosen.recipes {
		urls = append(urls, recipe.ImageURL)
	}
	for _, step := range chosen.steps {
		urls = append(urls, step.ImageURL)
	}
	var files []string
	for _, url := range urls {
		if name, ok := uploadName(url); ok {
			files = append(files, name)
		}
	}
	for _, name := range unique(files) {
		if info, err := os.Stat(filepath.Join(images.UploadDir(), name)); err == nil {
			out.Images++
			out.EstimatedBytes += int(info.Size())
		}
	}
	out.EstimatedBytes += (len(chosen.foods) + len(chosen.recipes) + len(chosen.steps)) * bytesPerItem
	out.OverLimit = out.EstimatedBytes > maxExportBytes
	return out, nil
}

func uploadName(url *string) (string, bool) {
	if url == nil {
		return "", false
	}
	return images.UploadFilename(*url)
}

type archiveImages struct {
	ctx   context.Context
	files []zipfile.File
	size  int
}

// add reads an uploaded image into the package and returns its path, nil without
// one. A missing file only leaves the item without its image.
func (a *archiveImages) add(url *string, ref string) (any, error) {
	name, ok := uploadName(url)
	if !ok {
		return nil, nil
	}
	data, err := os.ReadFile(filepath.Join(images.UploadDir(), name))
	if err != nil {
		report.Error(a.ctx, err, report.Extra("filename", name), report.Warning)
		return nil, nil
	}
	// Stored images past the limit could never be handed out.
	if a.size += len(data); a.size > maxExportBytes {
		return nil, exportTooLarge()
	}
	path := "images/" + ref + ".webp"
	a.files = append(a.files, zipfile.File{Name: path, Data: data, Stored: true})
	return path, nil
}

func exportTooLarge() error {
	return api.Fail(413, "The package is larger than "+js.NumberString(maxExportBytes/1024/1024)+"MB — export fewer foods at once")
}

// publicImageURL is what travels as a URL, for an image that does not travel as
// bytes.
func publicImageURL(path any, url *string) any {
	if path != nil {
		return nil
	}
	return stringOrNil(packageImageURL(url))
}

const readme = `Bissbilanz food package
=======================

A collection of foods and recipes to share with other Bissbilanz users.
Import it in Bissbilanz under Foods -> Import -> Food package.

bissbilanz-foods.json   Foods, recipes and their ingredients.
images/                 Photos of the foods, recipes and recipe steps.
`

type builtPackage struct {
	bytes    []byte
	filename string
}

func foodEntry(food *selectedFood, ref string, image any) (*js.Object, error) {
	parsed, err := js.Parse(js.Stringify(food.Food))
	if err != nil {
		return nil, err
	}
	row := parsed.(*js.Object)
	out := js.NewObject("ref", ref, "role", food.role)
	for _, key := range []string{"name", "brand", "servingSize", "servingUnit", "calories", "protein", "carbs", "fat", "fiber"} {
		out.Set(key, row.Get(key))
	}
	for _, key := range nutrients.AllKeys {
		out.Set(key, row.Get(key))
	}
	for _, key := range []string{"barcode", "nutriScore", "novaGroup", "additives", "ingredientsText"} {
		out.Set(key, row.Get(key))
	}
	return out.Set("labels", append([]string{}, food.Labels...)).
		Set("image", image).
		Set("imageUrl", publicImageURL(image, food.ImageURL)), nil
}

func build(ctx context.Context, userID string, request *selectionRequest) (*builtPackage, error) {
	chosen, err := resolveSelection(ctx, userID, request)
	if err != nil {
		return nil, err
	}
	if len(chosen.foods) == 0 && len(chosen.recipes) == 0 {
		return nil, api.Fail(400, "Nothing to export: the selection matches no foods or recipes")
	}

	sorted := slices.Clone(chosen.foods)
	slices.SortStableFunc(sorted, func(a, b selectedFood) int {
		return cmp.Or(intl.LocaleCompare(a.Name, b.Name), intl.LocaleCompare(a.ID, b.ID))
	})
	refs := map[string]string{}
	pictures := &archiveImages{ctx: ctx}

	manifestFoods := []any{}
	for i := range sorted {
		ref := "f" + strconv.Itoa(i+1)
		refs[sorted[i].ID] = ref
		image, err := pictures.add(sorted[i].ImageURL, ref)
		if err != nil {
			return nil, err
		}
		entry, err := foodEntry(&sorted[i], ref, image)
		if err != nil {
			return nil, err
		}
		manifestFoods = append(manifestFoods, entry)
	}

	// The original reads the files at once, so their order in the archive is the
	// order it usually finishes in: recipe images before step images.
	recipeImages := make([]any, len(chosen.recipes))
	for i, recipe := range chosen.recipes {
		if recipeImages[i], err = pictures.add(recipe.ImageURL, "r"+strconv.Itoa(i+1)); err != nil {
			return nil, err
		}
	}
	stepLists := make([][]any, len(chosen.recipes))
	for i, recipe := range chosen.recipes {
		stepLists[i] = []any{}
		for _, step := range chosen.steps {
			if step.RecipeID != recipe.ID {
				continue
			}
			image, err := pictures.add(step.ImageURL, "r"+strconv.Itoa(i+1)+"s"+strconv.Itoa(len(stepLists[i])+1))
			if err != nil {
				return nil, err
			}
			stepLists[i] = append(stepLists[i], js.NewObject("text", step.Text, "image", image, "imageUrl", publicImageURL(image, step.ImageURL)))
		}
	}

	manifestRecipes := []any{}
	var recipeNames []string
	for i, recipe := range chosen.recipes {
		ingredients := []any{}
		for _, row := range chosen.ingredients {
			if row.RecipeID != recipe.ID {
				continue
			}
			// An ingredient of a food that is not the user's has no ref to name.
			entry := js.NewObject("food", js.Undef, "quantity", row.Quantity, "servingUnit", row.ServingUnit)
			if ref, ok := refs[row.FoodID]; ok {
				entry.Set("food", ref)
			}
			ingredients = append(ingredients, entry)
		}
		manifestRecipes = append(manifestRecipes, js.NewObject("ref", "r"+strconv.Itoa(i+1), "name", recipe.Name,
			"totalServings", recipe.TotalServings, "cookedWeight", recipe.CookedWeight, "image", recipeImages[i],
			"ingredients", ingredients, "steps", stepLists[i]))
		recipeNames = append(recipeNames, recipe.Name)
	}

	var text bytes.Buffer
	if err := json.Indent(&text, js.Stringify(js.NewObject(
		"format", packageFormat,
		"formatVersion", packageVersion,
		"exportedAt", js.ISOString(clock.Now()),
		"foods", manifestFoods,
		"recipes", manifestRecipes,
	)), "", "\t"); err != nil {
		return nil, err
	}

	data, err := zipfile.Pack(append([]zipfile.File{
		{Name: "README.txt", Data: []byte(readme)},
		{Name: manifestName, Data: text.Bytes()},
	}, pictures.files...))
	if err != nil {
		return nil, err
	}
	if len(data) > maxExportBytes {
		return nil, exportTooLarge()
	}

	var foodNames []string
	for _, food := range chosen.foods {
		if food.role == "selected" {
			foodNames = append(foodNames, food.Name)
		}
	}
	return &builtPackage{bytes: data, filename: packageFilename(recipeNames, foodNames, clock.Now())}, nil
}
