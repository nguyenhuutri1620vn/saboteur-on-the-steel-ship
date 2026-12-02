package main

import (
	"context"
	"database/sql"
	"encoding/json"

	"github.com/heroiclabs/nakama-common/runtime"
)

type healthcheckResponse struct {
	OK      bool   `json:"ok"`
	Version string `json:"version"`
}

// healthcheckRPC reports that the plugin is loaded. The request payload is ignored.
func healthcheckRPC(_ context.Context, _ runtime.Logger, _ *sql.DB, _ runtime.NakamaModule, _ string) (string, error) {
	out, err := json.Marshal(healthcheckResponse{OK: true, Version: ServerVersion})
	if err != nil {
		return "", err
	}
	return string(out), nil
}
