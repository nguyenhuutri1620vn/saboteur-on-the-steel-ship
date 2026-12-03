package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"math/rand/v2"

	"github.com/heroiclabs/nakama-common/runtime"

	"steelmutiny/server/match"
	"steelmutiny/server/protocol"
	"steelmutiny/server/rules"
)

// Nakama runtime error codes (gRPC status codes).
const (
	codeInvalidArgument = 3
	codeNotFound        = 5
	codeInternal        = 13
	codeUnauthenticated = 16
)

// devModeEnv enables starting with MinPlayersDev players (R11). Set in infra/nakama/local.yml.
const devModeEnv = "STEELMUTINY_DEV_MODE"

type rpcFunc = func(context.Context, runtime.Logger, *sql.DB, runtime.NakamaModule, string) (string, error)

func devMode(ctx context.Context) bool {
	env, _ := ctx.Value(runtime.RUNTIME_CTX_ENV).(map[string]string)
	return env[devModeEnv] == "true"
}

func requireUser(ctx context.Context) error {
	if id, _ := ctx.Value(runtime.RUNTIME_CTX_USER_ID).(string); id == "" {
		return runtime.NewError("a player session is required", codeUnauthenticated)
	}
	return nil
}

// createRoomRPC creates a room match with a fresh invite code.
func createRoomRPC(reg *match.Registry, intn func(int) int) rpcFunc {
	return func(ctx context.Context, logger runtime.Logger, _ *sql.DB, nk runtime.NakamaModule, _ string) (string, error) {
		if err := requireUser(ctx); err != nil {
			return "", err
		}
		for attempt := 0; attempt < 10; attempt++ {
			code := rules.NewInviteCode(intn)
			if !reg.Reserve(code) {
				continue
			}
			matchID, err := nk.MatchCreate(ctx, match.ModuleName, map[string]interface{}{
				match.ParamCode:       code,
				match.ParamMinPlayers: rules.MinPlayersFor(devMode(ctx)),
				match.ParamDevMode:    devMode(ctx),
			})
			if err != nil {
				reg.Remove(code, "")
				logger.Error("create room: %v", err)
				return "", runtime.NewError("could not create room", codeInternal)
			}
			reg.Put(code, matchID)
			out, _ := json.Marshal(protocol.CreateRoomResponse{MatchID: matchID, Code: code})
			return string(out), nil
		}
		return "", runtime.NewError("could not allocate an invite code", codeInternal)
	}
}

// findRoomRPC returns the match id for an invite code.
func findRoomRPC(reg *match.Registry) rpcFunc {
	return func(ctx context.Context, logger runtime.Logger, _ *sql.DB, nk runtime.NakamaModule, payload string) (string, error) {
		if err := requireUser(ctx); err != nil {
			return "", err
		}
		var req protocol.FindRoomRequest
		if err := json.Unmarshal([]byte(payload), &req); err != nil {
			return "", runtime.NewError("invalid request", codeInvalidArgument)
		}
		code, ok := rules.NormalizeInviteCode(req.Code)
		if !ok {
			return "", runtime.NewError("invalid invite code", codeInvalidArgument)
		}
		matchID, ok := reg.Get(code)
		if !ok {
			return "", runtime.NewError("room not found", codeNotFound)
		}
		if m, err := nk.MatchGet(ctx, matchID); err != nil || m == nil {
			logger.Info("room %s is gone, removing", code)
			reg.Remove(code, matchID)
			return "", runtime.NewError("room not found", codeNotFound)
		}
		out, _ := json.Marshal(protocol.FindRoomResponse{MatchID: matchID})
		return string(out), nil
	}
}

func randomIntn() func(int) int {
	return rand.IntN // math/rand/v2's global source is randomly seeded
}
