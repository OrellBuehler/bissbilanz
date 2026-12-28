// Package config reads the environment the TypeScript server reads.
package config

import (
	"math"
	"os"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// Lookup is os.LookupEnv or a test's replacement.
type Lookup func(string) (string, bool)

type LocalAccounts struct{ Enabled, Signup bool }

type Config struct {
	Database   db.Config
	Infomaniak struct{ ClientID, ClientSecret, RedirectURI string }
	Google     struct{ ClientID, ClientSecret string }
	Apple      struct{ ServicesID, TeamID, KeyID, PrivateKey, BundleID string }
	Session    struct{ Secret string }
	App        struct {
		URL           string
		SecureCookies bool
		Version       string
	}
	MCP struct{ Enabled bool }
	// SignupAllowedEmails is nil when anyone may sign up.
	SignupAllowedEmails []string
	LocalAccounts       LocalAccounts
	Push                struct{ PublicKey, PrivateKey, Subject string }
	APNs                struct{ KeyID, TeamID, PrivateKey, BundleID string }
	Claude              struct {
		APIKey, Model, Effort                        string
		MaxIterations, MaxWebSearches, MaxWebFetches int
		GlobalMonthlyBudgetUSD, DefaultUserBudgetUSD float64
		Configured                                   bool
		// BaseURL and CustomHeaders are what the Anthropic SDK reads from the
		// environment by itself.
		BaseURL, CustomHeaders string
	}
	OpenRouterAPIKey  string
	FDCAPIKey         string
	SwissFoodsEnabled bool

	TestMode      bool
	TestAuthToken string
	TestUserID    string

	NodeEnv           string
	UploadDir         string
	UploadQuotaBytes  float64
	TrustedProxyCount int

	Public struct{ SentryDSN, SentryEnvironment, StripeBuyButtonID, StripePublishableKey string }

	// TestUpstream and TestShift come from the comparison harness and are only read
	// in test mode: where every outgoing request goes, and what time it is.
	TestUpstream, TestUpstreamH2 string
	TestShift                    time.Duration
}

const (
	defaultModel          = "claude-sonnet-5-5"
	defaultGlobalBudget   = 90
	defaultUserBudget     = 10
	defaultEffort         = "medium"
	defaultMaxIterations  = 20
	maxIterationsLimit    = 50
	defaultMaxWebSearches = 8
	maxWebSearchesLimit   = 10
	defaultMaxWebFetches  = 5
	maxWebFetchesLimit    = 10

	OpenRouterPrefix = "openrouter:"
)

var (
	efforts          = []string{"low", "medium", "high", "xhigh", "max"}
	signupEntry      = regexp.MustCompile(`^[^\s@,]*@[^\s@,]+\.[^\s@,]+$`)
	digits           = regexp.MustCompile(`^\d+$`)
	databaseURL      = regexp.MustCompile(`^postgres(ql)?://`)
	appleIdentifier  = regexp.MustCompile(`^[A-Z0-9]{10}$`)
	bundleIdentifier = regexp.MustCompile(`^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$`)
	claudeModel      = regexp.MustCompile(`^claude-[a-z0-9-]+$`)
	openRouterSlug   = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]*/[a-z0-9][a-z0-9._-]*(:[a-z0-9-]+)?$`)
)

type env struct{ lookup Lookup }

func (e env) get(name string) string { v, _ := e.lookup(name); return v }

func (e env) trim(name string) string { return js.Trim(e.get(name)) }

func (e env) or(name, fallback string) string {
	if v, ok := e.lookup(name); ok {
		return v
	}
	return fallback
}

func (e env) number(name string, fallback float64) float64 {
	v := e.trim(name)
	if v == "" {
		return fallback
	}
	if n := js.ParseNumber(v); !math.IsNaN(n) && !math.IsInf(n, 0) {
		return n
	}
	return fallback
}

func signupAllowlist(value string) []string {
	var out []string
	for entry := range strings.SplitSeq(value, ",") {
		if entry = js.ToLower(js.Trim(entry)); entry != "" {
			out = append(out, entry)
		}
	}
	return out
}

func (e env) localAccounts() LocalAccounts {
	enabled := js.ToLower(e.trim("LOCAL_ACCOUNTS_ENABLED")) == "true"
	signup := js.ToLower(e.trim("LOCAL_SIGNUP_ENABLED"))
	open := signup == "true"
	if signup == "" {
		open = signupAllowlist(e.get("SIGNUP_ALLOWED_EMAILS")) == nil
	}
	return LocalAccounts{Enabled: enabled, Signup: enabled && open}
}

// IsOpenRouterModel is isOpenRouterModelId: whether the id names a model of
// OpenRouter.
func IsOpenRouterModel(id string) bool {
	slug, ok := strings.CutPrefix(id, OpenRouterPrefix)
	return ok && IsOpenRouterSlug(slug)
}

// IsOpenRouterSlug is author/model, optionally :variant. ':online' turns on
// OpenRouter's billed web search behind the budget's back, so it is never accepted.
func IsOpenRouterSlug(slug string) bool {
	return len(slug) <= 200 && openRouterSlug.MatchString(slug) && !strings.HasSuffix(slug, ":online")
}

// Load reads the configuration; Validate says what is wrong with it.
func Load(lookup Lookup) *Config {
	if lookup == nil {
		lookup = os.LookupEnv
	}
	e := env{lookup}
	c := &Config{Database: db.ConfigFromEnv(lookup)}
	c.Infomaniak.ClientID = e.get("INFOMANIAK_CLIENT_ID")
	c.Infomaniak.ClientSecret = e.get("INFOMANIAK_CLIENT_SECRET")
	c.Infomaniak.RedirectURI = e.get("INFOMANIAK_REDIRECT_URI")
	c.Google.ClientID, c.Google.ClientSecret = e.get("GOOGLE_CLIENT_ID"), e.get("GOOGLE_CLIENT_SECRET")
	c.Apple.ServicesID, c.Apple.TeamID = e.get("APPLE_SERVICES_ID"), e.get("APPLE_TEAM_ID")
	c.Apple.KeyID, c.Apple.PrivateKey = e.get("APPLE_KEY_ID"), e.get("APPLE_PRIVATE_KEY")
	c.Apple.BundleID = e.get("APPLE_BUNDLE_ID")
	c.Session.Secret = e.get("SESSION_SECRET")
	c.App.URL = e.get("PUBLIC_APP_URL")
	c.App.SecureCookies = strings.HasPrefix(c.App.URL, "https")
	c.App.Version = e.or("APP_VERSION", "dev")
	c.MCP.Enabled = e.get("MCP_ENDPOINT_ENABLED") == "true"
	c.SignupAllowedEmails = signupAllowlist(e.get("SIGNUP_ALLOWED_EMAILS"))
	c.LocalAccounts = e.localAccounts()
	c.Push.PublicKey, c.Push.PrivateKey, c.Push.Subject = e.trim("VAPID_PUBLIC_KEY"), e.trim("VAPID_PRIVATE_KEY"), e.trim("VAPID_SUBJECT")
	c.APNs.KeyID, c.APNs.TeamID = e.trim("APNS_KEY_ID"), e.trim("APNS_TEAM_ID")
	c.APNs.PrivateKey, c.APNs.BundleID = e.trim("APNS_PRIVATE_KEY"), e.trim("APNS_BUNDLE_ID")
	c.Claude.APIKey = e.trim("ANTHROPIC_API_KEY")
	c.Claude.Configured = c.Claude.APIKey != ""
	if c.Claude.Model = e.trim("CLAUDE_MODEL"); c.Claude.Model == "" {
		c.Claude.Model = defaultModel
	}
	if c.Claude.Effort = e.trim("CLAUDE_EFFORT"); !slices.Contains(efforts, c.Claude.Effort) {
		c.Claude.Effort = defaultEffort
	}
	c.Claude.MaxIterations = int(e.number("CLAUDE_MAX_ITERATIONS", defaultMaxIterations))
	c.Claude.MaxWebSearches = int(e.number("CLAUDE_MAX_WEB_SEARCHES", defaultMaxWebSearches))
	c.Claude.MaxWebFetches = int(e.number("CLAUDE_MAX_WEB_FETCHES", defaultMaxWebFetches))
	c.Claude.GlobalMonthlyBudgetUSD = e.number("CLAUDE_GLOBAL_MONTHLY_BUDGET_USD", defaultGlobalBudget)
	c.Claude.DefaultUserBudgetUSD = e.number("CLAUDE_DEFAULT_USER_BUDGET_USD", defaultUserBudget)
	c.Claude.BaseURL, c.Claude.CustomHeaders = e.trim("ANTHROPIC_BASE_URL"), e.trim("ANTHROPIC_CUSTOM_HEADERS")
	c.OpenRouterAPIKey = e.trim("OPENROUTER_API_KEY")
	c.FDCAPIKey = e.trim("FDC_API_KEY")
	c.SwissFoodsEnabled = js.ToLower(e.trim("SWISS_FOOD_DATABASE_ENABLED")) != "false"
	c.TestMode = e.get("TEST_MODE") == "true"
	c.TestAuthToken = e.get("TEST_AUTH_TOKEN")
	c.TestUserID = e.or("TEST_USER_ID", "00000000-0000-0000-0000-000000000001")
	c.NodeEnv = e.get("NODE_ENV")
	if c.UploadDir = e.get("UPLOAD_DIR"); c.UploadDir == "" {
		c.UploadDir = "./uploads"
	}
	if c.UploadQuotaBytes = js.ParseNumber(e.get("UPLOAD_QUOTA_BYTES")); !(c.UploadQuotaBytes > 0) || math.IsInf(c.UploadQuotaBytes, 0) {
		c.UploadQuotaBytes = 5 << 30
	}
	if n := js.ParseNumber(e.or("TRUSTED_PROXY_COUNT", "1")); n > 1 {
		c.TrustedProxyCount = int(min(n, 1<<30))
		// A fraction indexes no entry of X-Forwarded-For, which leaves the left-most.
		if n != math.Trunc(n) {
			c.TrustedProxyCount = 1 << 30
		}
	} else {
		c.TrustedProxyCount = 1
	}
	c.Public.SentryDSN, c.Public.SentryEnvironment = e.get("PUBLIC_SENTRY_DSN"), e.get("PUBLIC_SENTRY_ENVIRONMENT")
	c.Public.StripeBuyButtonID, c.Public.StripePublishableKey = e.get("PUBLIC_STRIPE_BUY_BUTTON_ID"), e.get("PUBLIC_STRIPE_PUBLISHABLE_KEY")
	if c.TestMode {
		c.TestUpstream, c.TestUpstreamH2 = e.get("PARITY_UPSTREAM"), e.get("PARITY_UPSTREAM_H2")
		if ms := js.ParseNumber(e.get("PARITY_SHIFT_MS")); js.IsSafeInteger(ms) {
			c.TestShift = time.Duration(ms) * time.Millisecond
		}
	}
	return c
}

// Validate lists the problems that keep the server from starting.
func Validate(lookup Lookup) []string {
	if lookup == nil {
		lookup = os.LookupEnv
	}
	e := env{lookup}
	var problems []string
	add := func(problem string) { problems = append(problems, problem) }
	set := func(names []string) (n int) {
		for _, name := range names {
			if e.trim(name) != "" {
				n++
			}
		}
		return n
	}
	together := func(names []string) bool {
		n := set(names)
		if n > 0 && n < len(names) {
			add(strings.Join(names, ", ") + " must be set together (or all left unset)")
		}
		return n > 0
	}

	for _, name := range []string{"DATABASE_URL", "SESSION_SECRET", "PUBLIC_APP_URL"} {
		if e.trim(name) == "" {
			add(name + " is required")
		}
	}
	if s := e.get("SESSION_SECRET"); s != "" && js.Len(s) < 32 {
		add("SESSION_SECRET must be at least 32 characters")
	}
	if u := e.get("DATABASE_URL"); u != "" && !databaseURL.MatchString(u) {
		add("DATABASE_URL must be a postgres:// connection string")
	}
	infomaniak := together([]string{"INFOMANIAK_CLIENT_ID", "INFOMANIAK_CLIENT_SECRET", "INFOMANIAK_REDIRECT_URI"})
	google := set([]string{"GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"})
	appleVars := []string{"APPLE_SERVICES_ID", "APPLE_TEAM_ID", "APPLE_KEY_ID", "APPLE_PRIVATE_KEY"}
	for _, name := range []string{"LOCAL_ACCOUNTS_ENABLED", "LOCAL_SIGNUP_ENABLED"} {
		if v := e.trim(name); v != "" && !strings.EqualFold(v, "true") && !strings.EqualFold(v, "false") {
			add(name + " must be true or false")
		}
	}
	if !infomaniak && google < 2 && set(appleVars) < len(appleVars) && !e.localAccounts().Enabled {
		add("Configure at least one way to sign in: LOCAL_ACCOUNTS_ENABLED=true, INFOMANIAK_*, GOOGLE_* or APPLE_* (web flow)")
	}
	for _, entry := range signupAllowlist(e.get("SIGNUP_ALLOWED_EMAILS")) {
		if !signupEntry.MatchString(entry) {
			add(`SIGNUP_ALLOWED_EMAILS entry "` + entry + `" must be an address (me@example.com) or a domain (@example.com)`)
		}
	}
	if google == 1 {
		add("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together (or both left unset)")
	}
	together([]string{"VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"})
	if s := e.trim("VAPID_SUBJECT"); s != "" && !strings.HasPrefix(s, "mailto:") && !strings.HasPrefix(s, "https://") {
		add("VAPID_SUBJECT must be a mailto: or https:// URL")
	}
	together(appleVars)
	together([]string{"APNS_KEY_ID", "APNS_TEAM_ID", "APNS_PRIVATE_KEY", "APNS_BUNDLE_ID"})
	for _, name := range []string{"APNS_KEY_ID", "APNS_TEAM_ID"} {
		if v := e.trim(name); v != "" && !appleIdentifier.MatchString(v) {
			add(name + " must be the 10-character identifier from the developer account")
		}
	}
	if v := e.trim("APNS_PRIVATE_KEY"); v != "" && !strings.Contains(v, "-----BEGIN PRIVATE KEY-----") {
		add("APNS_PRIVATE_KEY must be the contents of the .p8 key file")
	}
	if v := e.trim("APNS_BUNDLE_ID"); v != "" && !bundleIdentifier.MatchString(v) {
		add("APNS_BUNDLE_ID must be the iOS app bundle id, such as com.example.app")
	}
	model := e.trim("CLAUDE_MODEL")
	if strings.HasPrefix(model, OpenRouterPrefix) {
		if !IsOpenRouterModel(model) {
			add("CLAUDE_MODEL must look like openrouter:<author>/<model> (not :online)")
		}
	} else if model != "" && !claudeModel.MatchString(model) {
		add("CLAUDE_MODEL must look like claude-<name>")
	}
	if IsOpenRouterModel(model) && e.trim("OPENROUTER_API_KEY") == "" {
		add("CLAUDE_MODEL names an OpenRouter model, so OPENROUTER_API_KEY is required")
	}
	budget := func(name string, fallback float64) (float64, bool) {
		v := e.trim(name)
		if v == "" {
			return fallback, true
		}
		n := js.ParseNumber(v)
		return n, !math.IsNaN(n) && !math.IsInf(n, 0) && n >= 0
	}
	global, ok := budget("CLAUDE_GLOBAL_MONTHLY_BUDGET_USD", defaultGlobalBudget)
	if !ok || global > 10_000 {
		add("CLAUDE_GLOBAL_MONTHLY_BUDGET_USD must be a number between 0 and 10000")
	}
	if user, userOK := budget("CLAUDE_DEFAULT_USER_BUDGET_USD", defaultUserBudget); !userOK || (ok && user > global) {
		add("CLAUDE_DEFAULT_USER_BUDGET_USD must be a number between 0 and CLAUDE_GLOBAL_MONTHLY_BUDGET_USD")
	}
	if v := e.trim("CLAUDE_EFFORT"); v != "" && !slices.Contains(efforts, v) {
		add("CLAUDE_EFFORT must be one of " + strings.Join(efforts, ", "))
	}
	for _, limit := range []struct {
		name     string
		min, max float64
	}{{"CLAUDE_MAX_ITERATIONS", 1, maxIterationsLimit}, {"CLAUDE_MAX_WEB_SEARCHES", 0, maxWebSearchesLimit}, {"CLAUDE_MAX_WEB_FETCHES", 0, maxWebFetchesLimit}} {
		v := e.trim(limit.name)
		if v != "" && (!digits.MatchString(v) || js.ParseNumber(v) < limit.min || js.ParseNumber(v) > limit.max) {
			add(limit.name + " must be a whole number between " + js.NumberString(limit.min) + " and " + js.NumberString(limit.max))
		}
	}
	if v := e.trim("SWISS_FOOD_DATABASE_ENABLED"); v != "" && !strings.EqualFold(v, "true") && !strings.EqualFold(v, "false") {
		add("SWISS_FOOD_DATABASE_ENABLED must be true or false")
	}
	if e.get("TEST_MODE") == "true" {
		if e.get("NODE_ENV") == "production" {
			add("TEST_MODE must not be enabled in production")
		}
		if e.trim("TEST_AUTH_TOKEN") == "" {
			add("TEST_AUTH_TOKEN is required when TEST_MODE is enabled")
		}
	}
	return problems
}
