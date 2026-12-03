// Package movement is the Go port of client/src/physics (layout.ts, movement.ts).
// Both sides must produce identical results; parity_test.go enforces it.
package movement

import (
	_ "embed"
	"encoding/json"
)

// Rect is [minX, minZ, maxX, maxZ] in ship-local metres.
type Rect [4]float64

// Wall is an axis-aligned collision box.
type Wall struct {
	Box  Rect    `json:"box"`
	H    float64 `json:"h"`
	Kind string  `json:"kind"`
}

// Level is one walkable floor.
type Level struct {
	ID     string  `json:"id"`
	FloorY float64 `json:"floorY"`
	Walls  []Wall  `json:"walls"`
}

// Space maps a rectangle of a level to a space id (deck, bridge, hold).
type Space struct {
	ID    string `json:"id"`
	Level string `json:"level"`
	Rect  Rect   `json:"rect"`
}

// Transition moves a player to another level when they enter Rect.
type Transition struct {
	ID     string     `json:"id"`
	Kind   string     `json:"kind"`
	From   string     `json:"from"`
	Rect   Rect       `json:"rect"`
	To     string     `json:"to"`
	Arrive [2]float64 `json:"arrive"`
}

// Station is where a task (step) is done.
type Station struct {
	ID    string     `json:"id"`
	Task  string     `json:"task"`
	Level string     `json:"level"`
	Pos   [2]float64 `json:"pos"`
}

// Layout is the shared ship layout.
type Layout struct {
	Version       int          `json:"version"`
	PlayerRadius  float64      `json:"playerRadius"`
	StationRadius float64      `json:"stationRadius"`
	Stations      []Station    `json:"stations"`
	Levels        []Level      `json:"levels"`
	Spaces        []Space      `json:"spaces"`
	Transitions   []Transition `json:"transitions"`
	Spawns        [][2]float64 `json:"spawns"`
}

// shipLayoutJSON is a copy of client/src/shared/shipLayout.json (TestLayoutMatchesClient).
//
//go:embed ship_layout.json
var shipLayoutJSON []byte

// ShipLayout is the parsed ship layout.
var ShipLayout = mustParse(shipLayoutJSON)

func mustParse(b []byte) *Layout {
	var l Layout
	if err := json.Unmarshal(b, &l); err != nil {
		panic("bad ship_layout.json: " + err.Error())
	}
	return &l
}

// InsideRect reports whether (x, z) is inside r (edges included).
func InsideRect(r Rect, x, z float64) bool {
	return x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3]
}

// SpaceAt returns the space at a point (first match in Spaces order), or "".
func (l *Layout) SpaceAt(level string, x, z float64) string {
	for _, s := range l.Spaces {
		if s.Level == level && InsideRect(s.Rect, x, z) {
			return s.ID
		}
	}
	return ""
}

// FindLevel returns the level with the given id, or nil.
func (l *Layout) FindLevel(id string) *Level {
	for i := range l.Levels {
		if l.Levels[i].ID == id {
			return &l.Levels[i]
		}
	}
	return nil
}

// FindStation returns the station with the given id, or nil.
func (l *Layout) FindStation(id string) *Station {
	for i := range l.Stations {
		if l.Stations[i].ID == id {
			return &l.Stations[i]
		}
	}
	return nil
}

// LevelIndex returns the index of a level id (used on the wire), or -1.
func (l *Layout) LevelIndex(id string) int {
	for i, lv := range l.Levels {
		if lv.ID == id {
			return i
		}
	}
	return -1
}
