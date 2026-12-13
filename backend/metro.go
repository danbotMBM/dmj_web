package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"regexp"
	"strings"
)

// Metro List: a per-player checklist of visited WMATA stations.
//
// Identity works exactly like the Daily Board: the browser generates a
// 16-char player ID (shared localStorage key "dmj-player-id"), keeps its
// checklist in localStorage, and mirrors it here keyed by that ID so it can be
// restored on another device by entering the same ID. Conflicts resolve
// last-write-wins on the client-supplied last_updated timestamp.

const metroMaxStations = 200 // comfortably above the ~98 real stations

var metroStationIDRe = regexp.MustCompile(`^[a-z0-9-]{1,48}$`)

func initMetroTable() {
	if analyticsDB == nil {
		return
	}
	_, err := analyticsDB.Exec(`CREATE TABLE IF NOT EXISTS metro_visits (
		player_id    TEXT PRIMARY KEY,
		visited      TEXT NOT NULL,
		last_updated TEXT NOT NULL
	)`)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to create metro_visits table: %v\n", err)
	}
}

type metroVisitsRecord struct {
	PlayerID    string   `json:"player_id"`
	Visited     []string `json:"visited"`
	LastUpdated string   `json:"last_updated"`
}

// validateMetroVisited checks the station list and returns it de-duplicated.
func validateMetroVisited(ids []string) ([]string, bool) {
	if len(ids) > metroMaxStations {
		return nil, false
	}
	seen := make(map[string]bool, len(ids))
	out := make([]string, 0, len(ids))
	for _, id := range ids {
		if !metroStationIDRe.MatchString(id) {
			return nil, false
		}
		if !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	return out, true
}

func handleMetroVisitedUpload(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if analyticsDB == nil {
		http.Error(w, "DB unavailable", http.StatusServiceUnavailable)
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, 16<<10)
	var body metroVisitsRecord
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "Invalid JSON", http.StatusBadRequest)
		return
	}
	if !isValidPlayerID(body.PlayerID) {
		http.Error(w, "Invalid player_id", http.StatusBadRequest)
		return
	}
	if body.LastUpdated == "" || len(body.LastUpdated) > 40 {
		http.Error(w, "Invalid last_updated", http.StatusBadRequest)
		return
	}
	visited, ok := validateMetroVisited(body.Visited)
	if !ok {
		http.Error(w, "Invalid visited list", http.StatusBadRequest)
		return
	}

	visitedJSON, _ := json.Marshal(visited)
	_, err := analyticsDB.Exec(`
		INSERT INTO metro_visits (player_id, visited, last_updated)
		VALUES (?, ?, ?)
		ON CONFLICT(player_id) DO UPDATE SET
			visited = excluded.visited,
			last_updated = excluded.last_updated
	`, body.PlayerID, string(visitedJSON), body.LastUpdated)
	if err != nil {
		fmt.Fprintf(os.Stderr, "metro_visits upsert error: %v\n", err)
		http.Error(w, "DB error", http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusOK)
}

func handleMetroVisitedGet(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if analyticsDB == nil {
		http.Error(w, "DB unavailable", http.StatusServiceUnavailable)
		return
	}

	id := strings.TrimPrefix(r.URL.Path, "/metro/visited/")
	if !isValidPlayerID(id) {
		http.Error(w, "Invalid player_id", http.StatusBadRequest)
		return
	}

	var visitedStr, lastUpdated string
	err := analyticsDB.QueryRow(
		`SELECT visited, last_updated FROM metro_visits WHERE player_id = ?`, id,
	).Scan(&visitedStr, &lastUpdated)
	if err == sql.ErrNoRows {
		http.Error(w, "Not found", http.StatusNotFound)
		return
	}
	if err != nil {
		http.Error(w, "DB error", http.StatusInternalServerError)
		return
	}

	var visited []string
	if err := json.Unmarshal([]byte(visitedStr), &visited); err != nil || visited == nil {
		visited = []string{}
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(metroVisitsRecord{
		PlayerID:    id,
		Visited:     visited,
		LastUpdated: lastUpdated,
	})
}

func registerMetroRoutes() {
	initMetroTable()

	http.HandleFunc("/metro/visited", cors(handleMetroVisitedUpload))
	registerRoute("POST", "/metro/visited", "Upload/overwrite a player's visited metro stations")

	http.HandleFunc("/metro/visited/", cors(handleMetroVisitedGet))
	registerRoute("GET", "/metro/visited/{id}", "Fetch a player's visited metro stations")
}
