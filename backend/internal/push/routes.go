package push

import (
	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
)

func notConfigured() *web.Response {
	return web.JSONStatus(404, api.ErrorBody("Push notifications are not configured"))
}

func Routes(r *web.Router) {
	r.Handle("/api/push/vapid-public-key", web.Methods{
		GET: api.Authed(func(*web.Event, string) (*web.Response, error) {
			vapid, ok := Config()
			if !ok {
				return web.JSON(js.NewObject("enabled", false)), nil
			}
			return web.JSON(js.NewObject("enabled", true, "publicKey", vapid.PublicKey)), nil
		}),
	})

	r.Handle("/api/push/subscriptions", web.Methods{
		POST: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			if _, ok := Config(); !ok {
				return notConfigured(), nil
			}
			input, err := api.Parse[Subscription](e, "pushSubscriptionSchema")
			if err != nil {
				return nil, err
			}
			var userAgent *string
			if value, ok := e.LookupHeader("user-agent"); ok {
				userAgent = &value
			}
			if err := Save(e.Ctx(), userID, input, userAgent); err != nil {
				return nil, err
			}
			return web.JSONStatus(201, js.NewObject("subscribed", true)), nil
		}),
		DELETE: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			input, err := api.Parse[Subscription](e, "pushSubscriptionDeleteSchema")
			if err != nil {
				return nil, err
			}
			if err := Delete(e.Ctx(), userID, input.Endpoint); err != nil {
				return nil, err
			}
			return web.JSON(js.NewObject("subscribed", false)), nil
		}),
	})

	r.Handle("/api/push/test", web.Methods{
		POST: api.Authed(func(e *web.Event, userID string) (*web.Response, error) {
			if _, ok := Config(); !ok {
				return notConfigured(), nil
			}
			delivered, err := sendTest(e.Ctx(), userID)
			if err != nil {
				return nil, err
			}
			if delivered == 0 {
				return web.JSONStatus(404, api.ErrorBody("No active push subscriptions")), nil
			}
			return web.JSON(js.NewObject("delivered", delivered)), nil
		}),
	})
}
