package main

import (
	"database/sql"
	"encoding/json"
	"net/http"
)

// Account summary: what one player ID holds across every game that uses it,
// for the /link/ page, which compares this browser's account with the one a
// sign-in link would switch it to.
//
// Strictly read-only. The per-game endpoints are not safe for this:
// /tank-tactics/me creates a player row for any ID it is asked about, and a
// preview must not do that. The ID comes in the X-Player-ID header, so it
// stays out of URLs and access logs.

type accountTrivia struct {
	Games       int     `json:"games"`
	AvgPct      float64 `json:"avg_pct"` // mean of score/max over finished games, 0-100
	LastPlayed  string  `json:"last_played"`
	LastUpdated string  `json:"last_updated"`
}

type accountMetro struct {
	Visited     int    `json:"visited"`
	LastUpdated string `json:"last_updated"`
}

type accountTank struct {
	Wins       int    `json:"wins"`
	Losses     int    `json:"losses"`
	Draws      int    `json:"draws"`
	BestStreak int    `json:"best_streak"`
	Tanks      int    `json:"tanks"`
	ActiveTank string `json:"active_tank"`
}

type accountSummary struct {
	Name        string         `json:"name"`
	Trivia      *accountTrivia `json:"trivia"`       // null: no Daily Board stats saved
	Metro       *accountMetro  `json:"metro"`        // null: no Metro List saved
	TankTactics *accountTank   `json:"tank_tactics"` // null: never played
}

func loadAccountSummary(id string) accountSummary {
	sum := accountSummary{Name: getPlayerName(id)}

	if analyticsDB != nil {
		var historyStr, updated string
		if analyticsDB.QueryRow(`SELECT history, last_updated FROM player_stats WHERE player_id = ?`, id).
			Scan(&historyStr, &updated) == nil {
			var history []struct {
				D string  `json:"d"`
				S float64 `json:"s"`
				M float64 `json:"m"`
			}
			json.Unmarshal([]byte(historyStr), &history)
			t := &accountTrivia{Games: len(history), LastUpdated: updated}
			var pctSum float64
			var pctN int
			for _, h := range history {
				if h.D > t.LastPlayed {
					t.LastPlayed = h.D
				}
				if h.M > 0 {
					pctSum += h.S / h.M * 100
					pctN++
				}
			}
			if pctN > 0 {
				t.AvgPct = pctSum / float64(pctN)
			}
			sum.Trivia = t
		}

		var visitedStr string
		var m accountMetro
		if analyticsDB.QueryRow(`SELECT visited, last_updated FROM metro_visits WHERE player_id = ?`, id).
			Scan(&visitedStr, &m.LastUpdated) == nil {
			var visited []string
			json.Unmarshal([]byte(visitedStr), &visited)
			m.Visited = len(visited)
			sum.Metro = &m
		}
	}

	if db := ttOpenDB(); db != nil {
		var t accountTank
		var active sql.NullInt64
		if db.QueryRow(`SELECT best_streak, active_tank FROM tt_players WHERE id = ?`, id).
			Scan(&t.BestStreak, &active) == nil {
			db.QueryRow(`SELECT COALESCE(SUM(result='win'),0), COALESCE(SUM(result='loss'),0), COALESCE(SUM(result='draw'),0)
				FROM tt_games WHERE player_id = ?`, id).Scan(&t.Wins, &t.Losses, &t.Draws)
			db.QueryRow(`SELECT COUNT(*) FROM tt_builds WHERE player_id = ? AND status = 'ok'`, id).Scan(&t.Tanks)
			if active.Valid {
				db.QueryRow(`SELECT name FROM tt_builds WHERE id = ? AND player_id = ?`, active.Int64, id).Scan(&t.ActiveTank)
			}
			// A row with nothing in it is just a visit to the page.
			if t.Wins+t.Losses+t.Draws+t.Tanks > 0 {
				sum.TankTactics = &t
			}
		}
	}
	return sum
}

// GET /account/summary (X-Player-ID): the account's name and per-game totals.
func handleAccountSummary(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	id := r.Header.Get("X-Player-ID")
	if !isValidPlayerID(id) {
		http.Error(w, "Invalid player_id", http.StatusBadRequest)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	json.NewEncoder(w).Encode(loadAccountSummary(id))
}

func registerAccountRoutes() {
	http.HandleFunc("/account/summary", cors(handleAccountSummary))
	registerRoute("GET", "/account/summary", "Read-only summary of a player ID across games (X-Player-ID)")
}
