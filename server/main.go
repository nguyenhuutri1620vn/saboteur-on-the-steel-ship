// Package main is the Steel Mutiny Nakama Go runtime plugin.
package main

import (
	"context"
	"database/sql"

	"github.com/heroiclabs/nakama-common/runtime"

	"steelmutiny/server/match"
	"steelmutiny/server/protocol"
)

// InitModule is called by Nakama when the plugin is loaded.
func InitModule(ctx context.Context, logger runtime.Logger, db *sql.DB, nk runtime.NakamaModule, initializer runtime.Initializer) error {
	if err := initializer.RegisterRpc("healthcheck", healthcheckRPC); err != nil {
		return err
	}
	reg := match.NewRegistry()
	if err := initializer.RegisterMatch(match.ModuleName, match.NewHandler(reg)); err != nil {
		return err
	}
	if err := initializer.RegisterRpc(protocol.RPCCreateRoom, createRoomRPC(reg, randomIntn())); err != nil {
		return err
	}
	if err := initializer.RegisterRpc(protocol.RPCFindRoom, findRoomRPC(reg)); err != nil {
		return err
	}
	logger.WithField("version", ServerVersion).Info("steel-mutiny module loaded")
	return nil
}
