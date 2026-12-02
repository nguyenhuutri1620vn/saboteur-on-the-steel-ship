// Package main is the Steel Mutiny Nakama Go runtime plugin.
package main

import (
	"context"
	"database/sql"

	"github.com/heroiclabs/nakama-common/runtime"
)

// InitModule is called by Nakama when the plugin is loaded.
func InitModule(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, initializer runtime.Initializer) error {
	if err := initializer.RegisterRpc("healthcheck", healthcheckRPC); err != nil {
		return err
	}
	logger.WithField("version", ServerVersion).Info("steel-mutiny module loaded")
	return nil
}
