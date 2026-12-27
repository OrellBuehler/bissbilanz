// Package app holds what every part of the server shares: the database and the
// configuration, set once at startup like the modules of the original.
package app

import (
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
)

var (
	database *db.DB
	settings *config.Config
)

func Start(c *config.Config, d *db.DB) { settings, database = c, d }

// DB is getDB().
func DB() *db.DB { return database }

func Config() *config.Config { return settings }
