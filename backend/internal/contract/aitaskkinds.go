// Package contract keeps the values older clients know.
package contract

// LegacyAITaskProcessor is legacyAiTaskProcessor: shipped builds call the
// server's assistant "assistant".
func LegacyAITaskProcessor(kind string) string {
	if kind == "claude" {
		return "assistant"
	}
	return kind
}

// LegacyProcessedBy is legacyProcessedBy.
func LegacyProcessedBy(kind *string) *string {
	if kind != nil && *kind == "claude" {
		assistant := "assistant"
		return &assistant
	}
	return kind
}
