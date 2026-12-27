package zod

import (
	"slices"
	"strings"

	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

var pushServiceHosts = []string{
	"fcm.googleapis.com",
	"android.googleapis.com",
	"web.push.apple.com",
	".push.services.mozilla.com",
	".notify.windows.com",
}

// IsPushServiceEndpoint is isPushServiceEndpoint.
func IsPushServiceEndpoint(value string) bool {
	u, ok := parseURL(value)
	if !ok || u.protocol != "https:" || u.username != "" || u.password != "" {
		return false
	}
	host := js.ToLower(u.hostname)
	return slices.ContainsFunc(pushServiceHosts, func(allowed string) bool {
		if strings.HasPrefix(allowed, ".") {
			return strings.HasSuffix(host, allowed) && len(host) > len(allowed)
		}
		return host == allowed
	})
}

func pushEndpoint(v any) bool { return IsPushServiceEndpoint(str(v)) }

var _ = refine(
	"574ccb5398e0af536d705a70e4b2b0398cd42a24f52ef59f0755200ab2638c13",
	pushEndpoint,
	"pushSubscriptionSchema.endpoint#1.refine")
