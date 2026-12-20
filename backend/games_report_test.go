package main

import (
	"strings"
	"testing"
	"time"
)

func TestGamesReport(t *testing.T) {
	setupPageDB(t)
	mustExec(t, `CREATE TABLE player_names (player_id TEXT PRIMARY KEY, name TEXT)`)
	mustExec(t, `CREATE TABLE trivia_events (event_type TEXT, timestamp TEXT, player_id TEXT)`)
	mustExec(t, `CREATE TABLE trivia_scores (player_id TEXT, score INTEGER, max_score INTEGER, completed_at TEXT)`)
	mustExec(t, `CREATE TABLE holdem_events (ts INTEGER, player_id TEXT, player_name TEXT, event_type TEXT, word TEXT)`)

	day := time.Date(2026, 9, 6, 0, 0, 0, 0, time.Local)
	end := day.AddDate(0, 0, 1)
	if got := buildGamesReport(day, end); got != "" {
		t.Errorf("nobody played, got %q", got)
	}

	noon, before := day.Add(12*time.Hour), day.Add(-time.Hour)
	iso := func(at time.Time) string { return at.UTC().Format(time.RFC3339) }
	mustExec(t, `INSERT INTO player_names VALUES ('a', 'Ann')`)
	for _, id := range []string{"a", "a", "b", "c"} {
		mustExec(t, `INSERT INTO trivia_events VALUES ('answer_submit', ?, ?)`, iso(noon), id)
	}
	mustExec(t, `INSERT INTO trivia_events VALUES ('grid_load', ?, 'looker')`, iso(noon))
	mustExec(t, `INSERT INTO trivia_scores VALUES ('a', 300, 900, ?), ('b', 100, 900, ?), ('a', 1, 900, ?)`,
		iso(noon), iso(noon), iso(before))
	for i, e := range [][]any{{"x", "Old", "join", nil}, {"x", "Xi", "word", "CAT"}, {"y", "Yo", "join", nil}} {
		mustExec(t, `INSERT INTO holdem_events VALUES (?, ?, ?, ?, ?)`, append([]any{noon.Unix() + int64(i)}, e...)...)
	}
	mustExec(t, `INSERT INTO holdem_events VALUES (?, 'z', 'Zed', 'join', NULL)`, end.Unix())

	want := "\n**Games**\n" +
		"The Daily Board: 3 players, 2 boards finished (Ann 300/900)\n" +
		"Texas Tile Tussle: 2 players, 1 word played (Xi, Yo)\n"
	if got := buildGamesReport(day, end); got != want {
		t.Errorf("got  %q\nwant %q", got, want)
	}
	report, err := buildDailyReport(day)
	if err != nil || !strings.Contains(report, want) {
		t.Errorf("games missing from the daily report (%v):\n%s", err, report)
	}
}

func TestListNamesCapsLongLists(t *testing.T) {
	got := listNames(strings.Split(strings.Repeat("n,", gamesReportMaxNames+2)+"n", ","))
	if !strings.HasSuffix(got, "n and 3 more)") {
		t.Errorf("got %q", got)
	}
}
