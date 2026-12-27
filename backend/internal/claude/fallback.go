package claude

import (
	"errors"
	"slices"
	"sync"

	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
)

const (
	ProviderPauseMs = 10 * 60_000
	ModelPauseMs    = 60_000
)

// Failures of the model or its provider, not of the request: another model can
// still answer.
var unavailableKinds = []string{
	KindCreditsExhausted, KindRateLimited, KindServer, KindTimeout, KindConnection, KindNoProvider, KindAuth,
}

func asAPIError(err error) *APIError {
	var e *APIError
	if errors.As(err, &e) {
		return e
	}
	return nil
}

func isUnavailable(err error) bool {
	e := asAPIError(err)
	return e != nil && (slices.Contains(unavailableKinds, e.Kind) || e.Status == 404 || e.Topic == TopicImagesUnsupported)
}

// No credit or a rejected key stops every model of the provider.
func stopsProvider(e *APIError) bool {
	return e.Kind == KindCreditsExhausted || (e.Kind == KindAuth && e.Status == 401)
}

// A fallback can be dearer than the first choice, or refuse a request the first
// one takes.
func isUnfit(err error) bool {
	var gate *GateError
	if errors.As(err, &gate) {
		return gate.Code != Disabled && gate.Code != NoAccess
	}
	e := asAPIError(err)
	return e != nil && e.Topic != TopicRefusal
}

// Per process and lost on a restart: a pause only spares calls that would fail
// again.
var pauses = struct {
	sync.Mutex
	until map[string]float64
}{until: map[string]float64{}}

func pause(model string, e *APIError, now float64) {
	if e.Topic == TopicImagesUnsupported {
		return
	}
	pauses.Lock()
	defer pauses.Unlock()
	if stopsProvider(e) {
		pauses.until[ProviderOf(model)] = now + ProviderPauseMs
		return
	}
	asked := 0.0
	if e.RetryAfterMs != nil {
		asked = min(*e.RetryAfterMs, ProviderPauseMs)
	}
	pauses.until[model] = now + max(asked, ModelPauseMs)
}

func isPaused(model string, now float64) bool {
	pauses.Lock()
	defer pauses.Unlock()
	return pauses.until[model] > now || pauses.until[ProviderOf(model)] > now
}

// ModelOrder is modelOrder: the usable models of a list in the order to try
// them, as the admin set it, the ones that failed a moment ago last. With
// photos, only models that read them, unless none does.
func ModelOrder(list []string, photos bool) []string {
	now := float64(clock.Millis())
	usable := UsableModels(list)
	models := usable
	if photos {
		var reading []string
		for _, model := range usable {
			if SupportOf(model).Images {
				reading = append(reading, model)
			}
		}
		if len(reading) > 0 {
			models = reading
		}
	}
	out := []string{}
	for _, wanted := range []bool{false, true} {
		for _, model := range models {
			if isPaused(model, now) == wanted {
				out = append(out, model)
			}
		}
	}
	return out
}

// ModelRoute is the models one run may use, one at a time. It moves on when the
// current model or its provider cannot answer, never back and never outside the
// list. It belongs to one run and is not safe for concurrent use.
type ModelRoute struct {
	models   []string
	first    string
	feature  string
	failures []error
	answered bool
}

// NewModelRoute fails with a GateError when no model of the list can run.
func NewModelRoute(list []string, feature string, photos bool) (*ModelRoute, error) {
	models := ModelOrder(list, photos)
	if len(models) == 0 {
		return nil, &GateError{Code: NotConfigured}
	}
	return &ModelRoute{models: models, first: UsableModels(list)[0], feature: feature}, nil
}

// Model is the current model.
func (r *ModelRoute) Model() string { return r.models[0] }

// HasNext reports whether Next(err) has a model to move to.
func (r *ModelRoute) HasNext(err error) bool { return r.movesOn(err) && len(r.remaining(err)) > 0 }

// Succeeded says that the current model answered: from here on its own errors
// count, not those of the ones before.
func (r *ModelRoute) Succeeded() {
	r.failures = nil
	r.answered = true
}

// Next moves to the next model after err on the current one; it fails when there
// is none or it would not help.
func (r *ModelRoute) Next(err error) (string, error) {
	if !r.movesOn(err) {
		return "", err
	}
	if isUnavailable(err) {
		pause(r.Model(), asAPIError(err), float64(clock.Millis()))
	}
	r.failures = append(r.failures, err)
	from := r.Model()
	r.models = r.remaining(err)
	if len(r.models) == 0 {
		r.models = []string{from}
		for _, failure := range r.failures {
			if e := asAPIError(failure); e != nil && e.Retryable {
				return "", failure
			}
		}
		return "", r.failures[0]
	}
	r.answered = false
	return r.Model(), nil
}

func (r *ModelRoute) movesOn(err error) bool {
	return isUnavailable(err) || (!r.answered && r.Model() != r.first && isUnfit(err))
}

func (r *ModelRoute) remaining(err error) []string {
	rest := slices.Clone(r.models[1:])
	if e := asAPIError(err); e != nil && stopsProvider(e) {
		rest = slices.DeleteFunc(rest, func(model string) bool { return ProviderOf(model) == ProviderOf(r.Model()) })
	}
	return rest
}
