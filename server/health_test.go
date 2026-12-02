package main

import (
	"context"
	"encoding/json"
	"testing"
)

func TestHealthcheckRPC(t *testing.T) {
	out, err := healthcheckRPC(context.Background(), nil, nil, nil, "")
	if err != nil {
		t.Fatal(err)
	}
	var got struct {
		OK      bool   `json:"ok"`
		Version string `json:"version"`
	}
	if err := json.Unmarshal([]byte(out), &got); err != nil {
		t.Fatal(err)
	}
	if !got.OK || got.Version != ServerVersion {
		t.Fatalf("got %+v", got)
	}
}

func TestHealthcheckRPCIgnoresPayload(t *testing.T) {
	if _, err := healthcheckRPC(context.Background(), nil, nil, nil, "{not json"); err != nil {
		t.Fatal(err)
	}
}
