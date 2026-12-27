// Package internal lists the routes this server answers itself.
package internal

import (
	"log"

	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/images"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/openfoodfacts"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	"github.com/OrellBuehler/bissbilanz/backend/internal/swissfoods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weight"
)

func Routes() *web.Router {
	r := &web.Router{}
	r.Handle("/api/health", web.Methods{GET: health})
	images.Routes(r)
	openfoodfacts.Routes(r)
	swissfoods.Routes(r)
	weight.Routes(r)
	return r
}

func health(e *web.Event) (*web.Response, error) {
	if _, err := db.Exec(e.Ctx(), app.DB(), db.Raw("select 1")); err != nil {
		log.Printf("[health] Database check failed: %v", err)
		report.Error(e.Ctx(), err, report.Job("health"))
		return web.JSONStatus(503, js.NewObject("status", "degraded")), nil
	}
	return web.JSON(js.NewObject("status", "ok", "version", app.Config().App.Version)), nil
}
