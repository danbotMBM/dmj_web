package main

import (
	"encoding/json"
	"math"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func partyTestDB(t *testing.T) {
	t.Helper()
	t.Setenv("PARTY_DB", filepath.Join(t.TempDir(), "party.db"))
	partyStore.db = nil
	t.Cleanup(func() {
		if partyStore.db != nil {
			partyStore.db.Close()
		}
		partyStore.db = nil
	})
}

const partyTestReport = `{"room":"STAT","key":"0123456789abcdef01234567","party":"abc","game":"sumo","round":1,"rounds":3,"seconds":40,
	"votes":{"sumo":2,"tanks":1},"toys":[
	{"class":"steelie","team":-1,"place":1,"source":"claude","prompt":"hold\nthe middle","summary":"ok","spec":{"favor":["hold"]},"lock":12.5},
	{"class":"glassie","team":-1,"place":1,"source":"blank","spec":null},
	{"class":"steelie","team":-1,"place":3,"cpu":true,"source":"cpu","prompt":"an idea","spec":{"favor":["ram"]}}]}`

func TestPartyResultsAndStats(t *testing.T) {
	partyTestDB(t)
	motion.Lock()
	motion.rooms["STAT"] = &motionRoom{key: "0123456789abcdef01234567", pads: map[string]*motionConn{}}
	motion.Unlock()
	defer func() { motion.Lock(); delete(motion.rooms, "STAT"); motion.Unlock() }()
	post := func(body string) int {
		w := httptest.NewRecorder()
		handlePartyResults(w, httptest.NewRequest(http.MethodPost, "/party/results", strings.NewReader(body)))
		return w.Code
	}
	if c := post(strings.Replace(partyTestReport, "0123456789abcdef", "ffffffffffffffff", 1)); c != http.StatusForbidden {
		t.Fatalf("wrong key: %d", c)
	}
	for _, swap := range [][2]string{{`"place":3`, `"place":9`}, {`"source":"blank"`, `"source":"x"`}, {`"game":"sumo"`, `"game":"<b>"`}, {`"team":-1,"place":3`, `"team":1,"place":3`}} {
		if c := post(strings.Replace(partyTestReport, swap[0], swap[1], 1)); c != http.StatusBadRequest {
			t.Errorf("%s: %d, want 400", swap[1], c)
		}
	}
	for i := 0; i < 2; i++ { // the second is a retry and must not count
		if c := post(partyTestReport); c != http.StatusOK {
			t.Fatalf("report: %d", c)
		}
	}
	raw, err := partyStats(partyDB(), time.Now().Add(-time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(raw)
	var s struct {
		GamesPlayed int `json:"games_played"`
		Classes     []partyTally
		CPU         []partyTally `json:"cpu_classes"`
		Moves       []partyTally
		Games       []partyGameTally
		Prompts     []partyPrompt
	}
	json.Unmarshal(b, &s)
	if s.GamesPlayed != 1 || len(s.Classes) != 2 || len(s.CPU) != 1 || len(s.Prompts) != 1 || len(s.Moves) != 1 {
		t.Fatalf("bad totals: %s", b)
	}
	if c := s.Classes[0]; c.Won != 0.5 || c.Beat != 0.75 || math.Abs(c.Fair-1.0/3) > 1e-9 {
		t.Errorf("a tie for first of three should be half a win: %+v", c)
	}
	if s.Prompts[0].Prompt != "hold the middle" || s.Prompts[0].Lock == nil || *s.Prompts[0].Lock != 12.5 {
		t.Errorf("prompt: %+v", s.Prompts[0])
	}
	if g := s.Games[0]; g.Game != "sumo" || g.Votes != 2 || g.Cast != 3 || g.Offered != 1 {
		t.Errorf("votes: %+v", g)
	}

	w := httptest.NewRecorder()
	handlePartyStats(w, httptest.NewRequest(http.MethodGet, "/party/stats", nil))
	if w.Code != http.StatusUnauthorized {
		t.Errorf("stats without login: %d", w.Code)
	}
}

func TestPartyTeamScoring(t *testing.T) {
	win := []partyToy{{Team: 0, Place: 1}, {Team: 0, Place: 1}, {Team: 1, Place: 2}}
	partyScoreToys(win)
	draw := []partyToy{{Team: 0, Place: 1}, {Team: 1, Place: 1}}
	partyScoreToys(draw)
	if win[1].win != 1 || win[2].win != 0 || win[2].fair != 0.5 || draw[0].win != 0.5 || draw[1].win != 0.5 {
		t.Errorf("win %+v draw %+v", win, draw)
	}
}
