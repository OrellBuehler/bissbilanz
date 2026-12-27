package claude

import (
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
)

const (
	Anthropic  = "anthropic"
	OpenRouter = "openrouter"
)

// Providers are modelProviderValues.
var Providers = []string{Anthropic, OpenRouter}

// ProviderOf is providerOf.
func ProviderOf(model string) string {
	if strings.HasPrefix(model, config.OpenRouterPrefix) {
		return OpenRouter
	}
	return Anthropic
}

// OpenRouterModelID is openRouterModelId.
func OpenRouterModelID(slug string) string { return config.OpenRouterPrefix + slug }

// Configured is isClaudeConfigured.
func Configured() bool { return app.Config().Claude.Configured }

// OpenRouterConfigured is isOpenRouterConfigured.
func OpenRouterConfigured() bool { return app.Config().OpenRouterAPIKey != "" }
