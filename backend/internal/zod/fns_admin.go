package zod

import (
	"regexp"
	"slices"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// CatalogModelEnabled is catalogEntry(id)?.enabled === true for an OpenRouter
// model id; the server sets it to its model catalog.
var CatalogModelEnabled = func(id string) bool { return false }

const openRouterPrefix = "openrouter:"

var openRouterSlug = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]*/[a-z0-9][a-z0-9._-]*(:[a-z0-9-]+)?$`)

func isOpenRouterSlug(slug string) bool {
	return js.Len(slug) <= 200 && openRouterSlug.MatchString(slug) && !strings.HasSuffix(slug, ":online")
}

func isOpenRouterModelID(id string) bool {
	rest, ok := strings.CutPrefix(id, openRouterPrefix)
	return ok && isOpenRouterSlug(rest)
}

func isSelectableModel(id string) bool {
	return slices.Contains(anthropicModels, id) || (strings.HasPrefix(id, openRouterPrefix) && CatalogModelEnabled(id))
}

func openRouterSlugOK(v any) bool { return isOpenRouterSlug(str(v)) }

func openRouterModelOK(v any) bool { return isOpenRouterModelID(str(v)) }

func assignableModel(v any) bool { return isSelectableModel(str(v)) || isOpenRouterModelID(str(v)) }

func anyDefined(keys ...string) func(any) bool {
	return func(v any) bool {
		return slices.ContainsFunc(keys, func(key string) bool { return !js.IsUndefined(prop(v, key)) })
	}
}

var _ = refine(
	"c04a623abfbc9f0ade708b380356347df75398988816b2945c5c5a724959a97c",
	openRouterSlugOK,
	"adminAiModelCreateSchema.slug#2.refine")

var _ = refine(
	"be542ebabf90d6f8d308eb26ea296ecb2c11eab5b3c14207d465c210f97a3da4",
	openRouterModelOK,
	"adminAiModelIdSchema.id.refine")

var _ = refine(
	"ace0d1b9c876928e815364ed4d4b17822853df01854ade7e89beeb9e1ad9b7fd",
	assignableModel,
	"adminClaudeAccessUpdateSchema.model.refine")

var _ = refine(
	"149a0adeaa2ed39a3fd9b7a1c1e1a52dadad2369e8db496334bf3ed136359c67",
	anyModelField,
	"adminAiModelUpdateSchema.refine")

var _ = refine(
	"f89369abf6662d9968160306400e0ea9c88bdfa2ca3be47d405d636e1d49377d",
	anyAccessField,
	"adminClaudeAccessUpdateSchema.refine")

var _ = refine(
	"ab4aac50632abbf8b684d454f0e4b66e0ea7b1bafb223f073cc46a31ccfff479",
	anySettingsField,
	"adminClaudeSettingsUpdateSchema.refine")

var anyModelField = anyDefined("enabled", "label", "inputUsdPerMtok", "outputUsdPerMtok", "cacheReadUsdPerMtok", "cacheWriteUsdPerMtok")

var anyAccessField = anyDefined("enabled", "monthlyBudgetUsd", "note", "model", "fallbackModels", "taskModel", "taskFallbackModels")

var anySettingsField = anyDefined("enabled", "defaultModels", "chatMaxOutputTokens")
