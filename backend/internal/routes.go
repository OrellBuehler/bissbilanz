// Package internal lists the routes this server answers itself.
package internal

import (
	"log"

	"github.com/OrellBuehler/bissbilanz/backend/internal/account"
	"github.com/OrellBuehler/bissbilanz/backend/internal/admin"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/authroutes"
	chatroutes "github.com/OrellBuehler/bissbilanz/backend/internal/chat/routes"
	"github.com/OrellBuehler/bissbilanz/backend/internal/dayproperties"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/enrichment"
	"github.com/OrellBuehler/bissbilanz/backend/internal/fasting"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foodpackage"
	foodroutes "github.com/OrellBuehler/bissbilanz/backend/internal/foods/routes"
	"github.com/OrellBuehler/bissbilanz/backend/internal/goals"
	"github.com/OrellBuehler/bissbilanz/backend/internal/images"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	mcproutes "github.com/OrellBuehler/bissbilanz/backend/internal/mcp/routes"
	"github.com/OrellBuehler/bissbilanz/backend/internal/mealtypes"
	"github.com/OrellBuehler/bissbilanz/backend/internal/openfoodfacts"
	"github.com/OrellBuehler/bissbilanz/backend/internal/planner"
	preferencesroutes "github.com/OrellBuehler/bissbilanz/backend/internal/preferences/routes"
	"github.com/OrellBuehler/bissbilanz/backend/internal/push"
	"github.com/OrellBuehler/bissbilanz/backend/internal/recaps"
	"github.com/OrellBuehler/bissbilanz/backend/internal/reminders"
	"github.com/OrellBuehler/bissbilanz/backend/internal/report"
	signinroutes "github.com/OrellBuehler/bissbilanz/backend/internal/signin/routes"
	"github.com/OrellBuehler/bissbilanz/backend/internal/sleep"
	"github.com/OrellBuehler/bissbilanz/backend/internal/stats"
	"github.com/OrellBuehler/bissbilanz/backend/internal/supplements"
	"github.com/OrellBuehler/bissbilanz/backend/internal/swissfoods"
	tasksroutes "github.com/OrellBuehler/bissbilanz/backend/internal/tasks/routes"
	"github.com/OrellBuehler/bissbilanz/backend/internal/training"
	"github.com/OrellBuehler/bissbilanz/backend/internal/web"
	"github.com/OrellBuehler/bissbilanz/backend/internal/weight"
	widgetroutes "github.com/OrellBuehler/bissbilanz/backend/internal/widgets/routes"
)

func Routes() *web.Router {
	r := &web.Router{}
	r.Handle("/api/health", web.Methods{GET: health})
	images.Routes(r)
	openfoodfacts.Routes(r)
	swissfoods.Routes(r)
	weight.Routes(r)
	preferencesroutes.Routes(r)
	chatroutes.Routes(r)
	goals.Routes(r)
	dayproperties.Routes(r)
	fasting.Routes(r)
	sleep.Routes(r)
	mealtypes.Routes(r)
	reminders.Routes(r)
	training.Routes(r)
	mcproutes.Routes(r)
	foodroutes.Routes(r)
	stats.Routes(r)
	recaps.Routes(r)
	enrichment.Routes(r)
	admin.Routes(r)
	planner.Routes(r)
	authroutes.Routes(r)
	signinroutes.Routes(r)
	supplements.Routes(r)
	push.Routes(r)
	account.Routes(r)
	foodpackage.Routes(r)
	widgetroutes.Routes(r)
	tasksroutes.Routes(r)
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
