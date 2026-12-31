package config

import (
	"encoding/json"
	"os"
	"reflect"
	"testing"
)

func TestVectors(t *testing.T) {
	raw, err := os.ReadFile("testdata/vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	var vectors []struct {
		Env      map[string]string
		Problems []string
		Config   struct {
			Database struct {
				URL                                                                                        string
				PoolMax, IdleTimeoutSeconds, ConnectTimeoutSeconds, StatementTimeoutMs, MaxLifetimeSeconds float64
				ApplicationName                                                                            string
			}
			App struct {
				URL           string
				SecureCookies bool
				Version       string
			}
			MCP           struct{ Enabled bool }
			Signup        struct{ AllowedEmails []string }
			LocalAccounts LocalAccounts
			Push          struct{ PublicKey, PrivateKey, Subject string }
			APNs          struct{ KeyID, TeamID, PrivateKey, BundleID string }
			Claude        struct {
				APIKey, Model, Effort                        string
				MaxIterations, MaxWebSearches, MaxWebFetches float64
				GlobalMonthlyBudgetUSD, DefaultUserBudgetUSD float64
				Configured                                   bool
			}
			OpenRouter struct{ APIKey string }
			FDC        struct{ APIKey string }
			SwissFoods struct{ Enabled bool }
			TestMode   bool
			TestUserID string
		}
	}
	if err := json.Unmarshal(raw, &vectors); err != nil {
		t.Fatal(err)
	}
	for _, v := range vectors {
		lookup := func(name string) (string, bool) { s, ok := v.Env[name]; return s, ok }
		if got := Validate(lookup); len(got)+len(v.Problems) > 0 && !reflect.DeepEqual(got, v.Problems) {
			t.Errorf("%v:\n got %q\nwant %q", v.Env, got, v.Problems)
		}
		if len(v.Problems) > 0 {
			continue
		}
		c, w := Load(lookup), v.Config
		for name, pair := range map[string][2]any{
			"database": {any(struct{ a, b any }{c.Database.PoolMax, c.Database}), any(struct{ a, b any }{w.Database.PoolMax, c.Database})},
			"pool":     {[]float64{c.Database.IdleTimeoutSeconds, c.Database.ConnectTimeoutSeconds, c.Database.StatementTimeoutMs, c.Database.MaxLifetimeSeconds}, []float64{w.Database.IdleTimeoutSeconds, w.Database.ConnectTimeoutSeconds, w.Database.StatementTimeoutMs, w.Database.MaxLifetimeSeconds}},
			"name":     {c.Database.URL + c.Database.ApplicationName, w.Database.URL + w.Database.ApplicationName},
			"app":      {c.App.URL + c.App.Version, w.App.URL + w.App.Version},
			"secure":   {c.App.SecureCookies, w.App.SecureCookies},
			"mcp":      {c.MCP.Enabled, w.MCP.Enabled},
			"signup":   {len(c.SignupAllowedEmails), len(w.Signup.AllowedEmails)},
			"local":    {c.LocalAccounts, w.LocalAccounts},
			"push":     {c.Push.PublicKey + c.Push.PrivateKey + c.Push.Subject, w.Push.PublicKey + w.Push.PrivateKey + w.Push.Subject},
			"apns":     {c.APNs.KeyID + c.APNs.TeamID + c.APNs.PrivateKey + c.APNs.BundleID, w.APNs.KeyID + w.APNs.TeamID + w.APNs.PrivateKey + w.APNs.BundleID},
			"claude":   {c.Claude.APIKey + c.Claude.Model + c.Claude.Effort, w.Claude.APIKey + w.Claude.Model + w.Claude.Effort},
			"limits":   {[]int{c.Claude.MaxIterations, c.Claude.MaxWebSearches, c.Claude.MaxWebFetches}, []int{int(w.Claude.MaxIterations), int(w.Claude.MaxWebSearches), int(w.Claude.MaxWebFetches)}},
			"budgets":  {[]float64{c.Claude.GlobalMonthlyBudgetUSD, c.Claude.DefaultUserBudgetUSD}, []float64{w.Claude.GlobalMonthlyBudgetUSD, w.Claude.DefaultUserBudgetUSD}},
			"keys":     {[]any{c.Claude.Configured, c.OpenRouterAPIKey, c.FDCAPIKey, c.SwissFoodsEnabled}, []any{w.Claude.Configured, w.OpenRouter.APIKey, w.FDC.APIKey, w.SwissFoods.Enabled}},
			"test":     {[]any{c.TestMode, c.TestUserID}, []any{w.TestMode, w.TestUserID}},
		} {
			if !reflect.DeepEqual(pair[0], pair[1]) {
				t.Errorf("%v: %s: got %v, want %v", v.Env, name, pair[0], pair[1])
			}
		}
	}
}

// getRequestIp takes the entry that many from the right, and the left-most one
// where there is none: a fraction names no entry at all.
func TestTrustedProxyCount(t *testing.T) {
	for value, want := range map[string]int{"": 1, "0": 1, "nonsense": 1, "3": 3, "1.5": 1 << 30, "0.5": 1} {
		c := Load(func(name string) (string, bool) { return value, name == "TRUSTED_PROXY_COUNT" })
		if c.TrustedProxyCount != want {
			t.Errorf("%q: got %d, want %d", value, c.TrustedProxyCount, want)
		}
	}
}
