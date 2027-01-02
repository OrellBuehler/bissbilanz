package claude

import (
	"context"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// ModelOption is one of CLAUDE_MODELS.
type ModelOption struct {
	ID            string  `json:"id"`
	Label         string  `json:"label"`
	InputPerMtok  float64 `json:"inputUsdPerMtok"`
	OutputPerMtok float64 `json:"outputUsdPerMtok"`
}

// Models are the Anthropic models an admin can choose.
var Models = func() []ModelOption {
	var out []ModelOption
	for _, r := range pricingTable {
		if r.selectable {
			out = append(out, ModelOption{ID: r.id, Label: r.label, InputPerMtok: r.price.Input, OutputPerMtok: r.price.Output})
		}
	}
	return out
}()

// IsSelectableModel is isSelectableModel. An admin's OpenRouter model counts
// once the catalog is loaded and while it is enabled.
func IsSelectableModel(id string) bool {
	if slices.ContainsFunc(Models, func(m ModelOption) bool { return m.ID == id }) {
		return true
	}
	if ProviderOf(id) != OpenRouter {
		return false
	}
	entry, ok := Catalog(id)
	return ok && entry.Enabled
}

// ModelLabel is claudeModelLabel.
func ModelLabel(id string) string {
	if r, ok := pricingRows[id]; ok {
		return r.label
	}
	if entry, ok := Catalog(id); ok {
		return entry.Label
	}
	return id
}

// MaxListedModels is the length of one list: the first choice and its fallbacks.
const MaxListedModels = 5

// The features a model list is for.
const (
	TaskModels = "task"
	ChatModels = "chat"
)

// ModelChoice holds the lists claude_access stores: a first model and the ones
// tried after it, for the chat and for AI tasks.
type ModelChoice struct {
	Model              *string  `db:"model"`
	FallbackModels     []string `db:"fallback_models"`
	TaskModel          *string  `db:"task_model"`
	TaskFallbackModels []string `db:"task_fallback_models"`
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// A Claude model that is no longer offered runs as the server default, so a
// release that retires one locks nobody out. Only a Claude default stands in: a
// list never gains a provider.
func currentModel(id string) string {
	model := app.Config().Claude.Model
	if ProviderOf(id) == Anthropic && !IsSelectableModel(id) && ProviderOf(model) == Anthropic {
		return model
	}
	return id
}

// ModelList is modelList: the models of a feature in the admin's order, the
// user's own list, else the defaults. access may be nil.
func ModelList(access *ModelChoice, feature string, defaults []string) []string {
	var choice ModelChoice
	if access != nil {
		choice = *access
	}
	list := defaults
	if model := deref(choice.Model); model != "" {
		list = append([]string{model}, choice.FallbackModels...)
	}
	if task := deref(choice.TaskModel); feature == TaskModels && task != "" {
		list = append([]string{task}, choice.TaskFallbackModels...)
	}
	out := []string{}
	for _, id := range list {
		if id = currentModel(id); !slices.Contains(out, id) {
			out = append(out, id)
		}
	}
	return out
}

// UsableModels is usableModels: the models of a list that can run now, offered
// and with the key of their provider set.
func UsableModels(list []string) []string {
	cfg := app.Config().Claude
	out := []string{}
	for _, id := range list {
		if IsModelUsable(id, cfg.Configured) && (ProviderOf(id) != Anthropic || IsSelectableModel(id) || id == cfg.Model) {
			out = append(out, id)
		}
	}
	return out
}

// LeadingModel is leadingModel: the first usable model of a list, else (nothing
// can run) its first.
func LeadingModel(list []string) string {
	if usable := UsableModels(list); len(usable) > 0 {
		return usable[0]
	}
	if len(list) > 0 {
		return list[0]
	}
	return ""
}

// PrepareModels is prepareModels: it loads the catalog when one of these ids is
// an OpenRouter model.
func PrepareModels(ctx context.Context, ids []string) error {
	if slices.ContainsFunc(ids, func(id string) bool { return id != "" && ProviderOf(id) == OpenRouter }) {
		return LoadModelCatalog(ctx)
	}
	return nil
}

// ListedIDs is listedIds; access may be nil.
func ListedIDs(access *ModelChoice) []string {
	if access == nil {
		return nil
	}
	ids := append([]string{deref(access.Model)}, access.FallbackModels...)
	ids = append(ids, deref(access.TaskModel))
	return append(ids, access.TaskFallbackModels...)
}

// LoadModelList is loadModelList: ModelList with what it needs loaded, the
// default list (only without an own one) and the catalog.
func LoadModelList(ctx context.Context, q db.Q, access *ModelChoice, feature string) ([]string, error) {
	own := access != nil && (deref(access.Model) != "" || (feature == TaskModels && deref(access.TaskModel) != ""))
	var defaults []string
	if !own {
		var err error
		if defaults, err = DefaultModels(ctx, q); err != nil {
			return nil, err
		}
	}
	if err := PrepareModels(ctx, append(ListedIDs(access), defaults...)); err != nil {
		return nil, err
	}
	return ModelList(access, feature, defaults), nil
}

// ModelSupport is what a resolved model can take.
type ModelSupport struct {
	Images, Tools bool
	// ContextLength is nil when it is not known.
	ContextLength *int
}

// SupportOf is modelSupport. Every Anthropic model reads photos; an OpenRouter
// model says so in the catalog. A model the catalog does not know supports
// nothing.
func SupportOf(model string) ModelSupport {
	if ProviderOf(model) == Anthropic {
		return ModelSupport{Images: true, Tools: true}
	}
	entry, ok := Catalog(model)
	if !ok {
		return ModelSupport{}
	}
	return ModelSupport{Images: entry.SupportsImages, Tools: entry.SupportsTools, ContextLength: &entry.ContextLength}
}

// IsModelUsable is isModelUsable: an Anthropic model when the key is there, an
// OpenRouter one with its key while the catalog has it enabled.
func IsModelUsable(model string, anthropicConfigured bool) bool {
	if ProviderOf(model) == Anthropic {
		return anthropicConfigured
	}
	if !OpenRouterConfigured() {
		return false
	}
	entry, ok := Catalog(model)
	return ok && entry.Enabled
}

// WebSearchTool is webSearchTool.
func WebSearchTool(model string, maxUses float64) *js.Object {
	kind := webSearchCurrent
	if r, ok := pricingRows[model]; ok {
		kind = r.webSearch
	}
	return js.NewObject("type", kind, "name", "web_search", "max_uses", maxUses)
}

// WebFetchTool is webFetchTool, nil for a model without web fetch.
func WebFetchTool(model string, maxUses float64) *js.Object {
	kind := webFetchCurrent
	if r, ok := pricingRows[model]; ok {
		kind = r.webFetch
	}
	if kind == "" {
		return nil
	}
	return js.NewObject("type", kind, "name", "web_fetch", "max_uses", maxUses,
		"max_content_tokens", float64(WebFetchMaxContentTokens),
		"url_sources", js.NewObject("client_tool_results", js.NewObject("type", "none")))
}

// IsWebFetchTool is isWebFetchTool.
func IsWebFetchTool(tool any) bool {
	kind, ok := get(tool, "type").(string)
	return ok && strings.HasPrefix(kind, "web_fetch")
}

// Since these versions web search and fetch run inside code the API executes
// for them.
const webToolsWithCode = 20260209

var webToolVersion = regexp.MustCompile(`^web_(?:search|fetch)_(\d{8})$`)

func runsCode(tool any) bool {
	kind, _ := get(tool, "type").(string)
	version := webToolVersion.FindStringSubmatch(kind)
	if version == nil {
		return false
	}
	date, _ := strconv.Atoi(version[1])
	return date >= webToolsWithCode
}

// CallableToolNames are the names the tool calls of an answer to these tools
// can have: the declared ones, and the code execution that newer web tools bring
// along without a declaration.
func CallableToolNames(tools []any) map[string]bool {
	names := map[string]bool{}
	for _, tool := range tools {
		if t, ok := tool.(*js.Object); ok && t.Has("name") {
			name, _ := t.Get("name").(string)
			names[name] = true
		}
	}
	if slices.ContainsFunc(tools, runsCode) {
		for _, name := range []string{"code_execution", "bash_code_execution", "text_editor_code_execution"} {
			names[name] = true
		}
	}
	return names
}

// ServerTools is serverTools.
func ServerTools(model string, webSearches, webFetches float64) []any {
	tools := []any{}
	if webSearches > 0 {
		tools = append(tools, WebSearchTool(model, webSearches))
	}
	if webFetches > 0 {
		if fetch := WebFetchTool(model, webFetches); fetch != nil {
			tools = append(tools, fetch)
		}
	}
	return tools
}

var webFetchRejected, webFetchAccepted atomic.Bool

// IsWebFetchRejected is isWebFetchRejected.
func IsWebFetchRejected() bool { return webFetchRejected.Load() }

// IsWebFetchAccepted is isWebFetchAccepted.
func IsWebFetchAccepted() bool { return webFetchAccepted.Load() }

// AcceptWebFetch is acceptWebFetch.
func AcceptWebFetch() { webFetchAccepted.Store(true) }

// RejectWebFetch is rejectWebFetch: true the first time.
func RejectWebFetch() bool { return !webFetchRejected.Swap(true) }

// TaskServerTools is taskServerTools. Web search and fetch are Anthropic server
// tools: an OpenRouter model gets neither.
func TaskServerTools(model string, webResearch bool) []any {
	if !webResearch || ProviderOf(model) != Anthropic {
		return []any{}
	}
	cfg := app.Config().Claude
	fetches := float64(cfg.MaxWebFetches)
	if IsWebFetchRejected() {
		fetches = 0
	}
	return ServerTools(model, float64(cfg.MaxWebSearches), fetches)
}
