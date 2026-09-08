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
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36":                        "Windows / Chrome",
		"Mozilla/5.0 (X11; Linux x86_64; rv:126.0) Gecko/20100101 Firefox/126.0":                                                                 "Linux / Firefox",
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

	msg := buildVisitMessage("/blogs/ddns/", "https://news.ycombinator.com/", ua, geo)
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

	direct := buildVisitMessage("/", "", ua, nil)
	if !strings.Contains(direct, "Came from: direct") {
		t.Errorf("expected direct-visit wording:\n%s", direct)
	}
	if !strings.Contains(direct, "unknown location") {
		t.Errorf("expected unknown-location fallback:\n%s", direct)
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
