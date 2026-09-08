package main

import (
	"database/sql"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func setupPageDB(t *testing.T) {
	t.Helper()
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	prev := analyticsDB
	analyticsDB = db
	t.Cleanup(func() {
		db.Close()
		analyticsDB = prev
	})
	initPageAnalytics()
}

func insertView(t *testing.T, viewID, session, path, ip, ts string, isBot int, dur *int) {
	t.Helper()
	_, err := analyticsDB.Exec(
		`INSERT INTO page_events (view_id, session_id, path, referrer, ip_address, user_agent, is_bot, ts, duration_ms)
		 VALUES (?, ?, ?, '', ?, 'test-agent', ?, ?, ?)`,
		viewID, session, path, ip, isBot, ts, dur)
	if err != nil {
		t.Fatalf("insert: %v", err)
	}
}

func TestBuildDailyReport(t *testing.T) {
	setupPageDB(t)

	day := time.Date(2026, 9, 6, 0, 0, 0, 0, time.Local)
	at := func(hour int) string {
		return day.Add(time.Duration(hour) * time.Hour).UTC().Format(time.RFC3339)
	}
	ms := func(v int) *int { return &v }

	// /blogs/ddns/: fewer views, but read for much longer.
	insertView(t, "aaaaaaaaaaaaaaa1", "sess000000000001", "/blogs/ddns/", "1.1.1.1", at(9), 0, ms(240000))
	insertView(t, "aaaaaaaaaaaaaaa2", "sess000000000002", "/blogs/ddns/", "2.2.2.2", at(10), 0, ms(180000))
	// /: most views, short visits.
	insertView(t, "aaaaaaaaaaaaaaa3", "sess000000000001", "/", "1.1.1.1", at(9), 0, ms(5000))
	insertView(t, "aaaaaaaaaaaaaaa4", "sess000000000002", "/", "2.2.2.2", at(10), 0, ms(7000))
	insertView(t, "aaaaaaaaaaaaaaa5", "sess000000000003", "/", "3.3.3.3", at(11), 0, ms(6000))
	// Bot traffic and a different day must both be excluded.
	insertView(t, "aaaaaaaaaaaaaaa6", "sess000000000004", "/botpage", "4.4.4.4", at(11), 1, ms(1000))
	insertView(t, "aaaaaaaaaaaaaaa7", "sess000000000005", "/otherday", "5.5.5.5",
		day.AddDate(0, 0, -3).UTC().Format(time.RFC3339), 0, ms(1000))

	report, err := buildDailyReport(day)
	if err != nil {
		t.Fatalf("buildDailyReport: %v", err)
	}

	if !strings.Contains(report, "5 views · 3 sessions · 3 unique visitors") {
		t.Errorf("wrong totals in report:\n%s", report)
	}
	if strings.Contains(report, "/botpage") {
		t.Error("bot traffic leaked into the report")
	}
	if strings.Contains(report, "/otherday") {
		t.Error("traffic from another day leaked into the report")
	}

	visited := strings.Index(report, "**Most visited**")
	longest := strings.Index(report, "**Longest time on page**")
	if visited < 0 || longest < 0 {
		t.Fatalf("missing sections:\n%s", report)
	}
	// "/" wins on volume, "/blogs/ddns/" wins on time spent.
	if !strings.Contains(report[visited:longest], "1. `/` — 3 views") {
		t.Errorf("expected / to top most-visited:\n%s", report)
	}
	if !strings.Contains(report[longest:], "1. `/blogs/ddns/` — 3m 30s avg") {
		t.Errorf("expected /blogs/ddns/ to top longest-read:\n%s", report)
	}
}

func TestBuildDailyReportEmptyDay(t *testing.T) {
	setupPageDB(t)

	report, err := buildDailyReport(time.Date(2026, 9, 6, 0, 0, 0, 0, time.Local))
	if err != nil {
		t.Fatalf("buildDailyReport: %v", err)
	}
	if !strings.Contains(report, "No human traffic recorded") {
		t.Errorf("expected empty-day message, got:\n%s", report)
	}
}

// Single-view pages are excluded from the time ranking so one idle tab left
// open can't top the list.
func TestLongestReadIgnoresSingleViewPages(t *testing.T) {
	setupPageDB(t)

	day := time.Date(2026, 9, 6, 0, 0, 0, 0, time.Local)
	at := day.Add(9 * time.Hour).UTC().Format(time.RFC3339)
	ms := func(v int) *int { return &v }

	insertView(t, "bbbbbbbbbbbbbbb1", "sess000000000001", "/idle-tab", "1.1.1.1", at, 0, ms(3600000))
	insertView(t, "bbbbbbbbbbbbbbb2", "sess000000000002", "/real", "2.2.2.2", at, 0, ms(20000))
	insertView(t, "bbbbbbbbbbbbbbb3", "sess000000000003", "/real", "3.3.3.3", at, 0, ms(20000))

	report, err := buildDailyReport(day)
	if err != nil {
		t.Fatalf("buildDailyReport: %v", err)
	}

	longest := strings.Index(report, "**Longest time on page**")
	if longest < 0 {
		t.Fatalf("missing longest-read section:\n%s", report)
	}
	if strings.Contains(report[longest:], "/idle-tab") {
		t.Errorf("single-view page should not appear in time ranking:\n%s", report)
	}
}

func TestIsBotUA(t *testing.T) {
	bots := []string{
		"", "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
		"curl/8.4.0", "python-requests/2.31.0", "Mozilla/5.0 ... HeadlessChrome/120",
		"facebookexternalhit/1.1",
	}
	for _, ua := range bots {
		if !isBotUA(ua) {
			t.Errorf("expected bot: %q", ua)
		}
	}

	humans := []string{
		"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
		"Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
	}
	for _, ua := range humans {
		if isBotUA(ua) {
			t.Errorf("expected human: %q", ua)
		}
	}
}

func TestDescribeDevice(t *testing.T) {
	cases := map[string]string{
		"Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1": "iPhone / Safari",
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36":                         "Windows / Chrome",
		"Mozilla/5.0 (X11; Linux x86_64; rv:126.0) Gecko/20100101 Firefox/126.0":                                                                  "Linux / Firefox",
	}
	for ua, want := range cases {
		if got := describeDevice(ua); got != want {
			t.Errorf("describeDevice(%q) = %q, want %q", ua, got, want)
		}
	}
}

// Visitor-supplied text reaches a Discord message, so formatting characters
// must not survive.
func TestCleanTextStripsFormatting(t *testing.T) {
	got := cleanText("/page\n**fake bold**\n`code`", 512)
	if strings.ContainsAny(got, "\n`") {
		t.Errorf("cleanText left newlines or backticks: %q", got)
	}
}

func TestBuildVisitMessage(t *testing.T) {
	ua := "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
	geo := &geoInfo{City: "Wellington", Region: "Wellington", Country: "New Zealand", ISP: "Spark NZ"}

	msg := buildVisitMessage("/blogs/ddns/", "https://news.ycombinator.com/", ua, "", "", geo)
	for _, want := range []string{
		"**New visitor** on `/blogs/ddns/`",
		"Location: Wellington, Wellington, New Zealand (Spark NZ)",
		"Device: iPhone / Safari",
		"Came from: <https://news.ycombinator.com/>",
	} {
		if !strings.Contains(msg, want) {
			t.Errorf("missing %q in:\n%s", want, msg)
		}
	}

	named := buildVisitMessage("/games/holdem/", "", ua, "Dan", "holdem", geo)
	if !strings.Contains(named, "**Dan** is on `/games/holdem/`") {
		t.Errorf("expected the known name in the header:\n%s", named)
	}
	if !strings.Contains(named, "Known from: holdem") {
		t.Errorf("expected the name source:\n%s", named)
	}

	direct := buildVisitMessage("/", "", ua, "", "", nil)
	if !strings.Contains(direct, "Came from: direct") {
		t.Errorf("expected direct-visit wording:\n%s", direct)
	}
	if !strings.Contains(direct, "unknown location") {
		t.Errorf("expected unknown-location fallback:\n%s", direct)
	}
}

func TestResolveVisitorName(t *testing.T) {
	setupPageDB(t)

	// The tables the names live in belong to other features; page analytics
	// only reads them.
	mustExec(t, `CREATE TABLE player_names (player_id TEXT PRIMARY KEY, name TEXT NOT NULL, updated_at TEXT NOT NULL)`)
	mustExec(t, `CREATE TABLE holdem_events (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL,
		player_id TEXT NOT NULL, player_name TEXT NOT NULL, event_type TEXT NOT NULL, word TEXT, score INTEGER)`)
	mustExec(t, `CREATE TABLE voice_players (token TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL, updated_at TEXT NOT NULL)`)

	triviaID := "aaaaaaaaaaaaaaaa"
	holdemID := "bbbbbbbbbbbbbbbb"
	voiceToken := "3f2504e0-4f89-11d3-9a0c-0305e82c3301"

	mustExec(t, `INSERT INTO player_names VALUES (?, 'TriviaDan', '2026-09-06')`, triviaID)
	mustExec(t, `INSERT INTO holdem_events (ts, player_id, player_name, event_type) VALUES (1, ?, 'OldName', 'join')`, holdemID)
	mustExec(t, `INSERT INTO holdem_events (ts, player_id, player_name, event_type) VALUES (2, ?, 'PokerDan', 'join')`, holdemID)
	mustExec(t, `INSERT INTO voice_players VALUES (?, 'VoiceDan', '#fff', '2026-09-06')`, voiceToken)

	cases := []struct {
		desc              string
		playerID, token   string
		wantName, wantSrc string
	}{
		{"trivia name wins", triviaID, "", "TriviaDan", "trivia"},
		{"falls back to most recent holdem name", holdemID, "", "PokerDan", "holdem"},
		{"falls back to the voice token", "", voiceToken, "VoiceDan", "voice"},
		{"unknown player", "cccccccccccccccc", "", "", ""},
		{"no ids at all", "", "", "", ""},
		{"malformed ids are not queried", "'; DROP TABLE player_names; --", "not-a-uuid", "", ""},
	}
	for _, c := range cases {
		name, src := resolveVisitorName(c.playerID, c.token)
		if name != c.wantName || src != c.wantSrc {
			t.Errorf("%s: got (%q, %q), want (%q, %q)", c.desc, name, src, c.wantName, c.wantSrc)
		}
	}
}

// A player-chosen name reaches Discord, so it must not be able to carry
// formatting or a channel-wide mention out of the game and into the channel.
func TestResolveVisitorNameStripsFormatting(t *testing.T) {
	setupPageDB(t)
	mustExec(t, `CREATE TABLE player_names (player_id TEXT PRIMARY KEY, name TEXT NOT NULL, updated_at TEXT NOT NULL)`)

	id := "dddddddddddddddd"
	mustExec(t, `INSERT INTO player_names VALUES (?, ?, '2026-09-06')`, id, "ev`il\nname")

	name, _ := resolveVisitorName(id, "")
	if strings.ContainsAny(name, "`\n") {
		t.Errorf("name kept formatting characters: %q", name)
	}
}

func mustExec(t *testing.T, query string, args ...any) {
	t.Helper()
	if _, err := analyticsDB.Exec(query, args...); err != nil {
		t.Fatalf("exec %q: %v", query, err)
	}
}

func TestIsSafeVoiceToken(t *testing.T) {
	if !isSafeVoiceToken("3f2504e0-4f89-11d3-9a0c-0305e82c3301") {
		t.Error("valid uuid rejected")
	}
	for _, bad := range []string{"", "not-a-uuid", "3f2504e04f8911d39a0c0305e82c3301",
		"3f2504e0-4f89-11d3-9a0c-0305e82c330", "3f2504e0-4f89-11d3-9a0c-0305e82c330g"} {
		if isSafeVoiceToken(bad) {
			t.Errorf("invalid token accepted: %q", bad)
		}
	}
}

func TestIsSafeID(t *testing.T) {
	if !isSafeID("abcDEF1234567890") {
		t.Error("valid id rejected")
	}
	for _, bad := range []string{"", "short", "abcDEF123456789", "abcDEF1234567890x", "abcDEF-234567890"} {
		if isSafeID(bad) {
			t.Errorf("invalid id accepted: %q", bad)
		}
	}
}
