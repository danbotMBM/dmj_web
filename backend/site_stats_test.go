package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestBuildSiteStats(t *testing.T) {
	setupPageDB(t)

	now := time.Date(2026, 12, 17, 15, 0, 0, 0, time.Local)
	today := time.Date(2026, 12, 17, 0, 0, 0, 0, time.Local)
	at := func(day, hour int) string {
		return today.AddDate(0, 0, day).Add(time.Duration(hour) * time.Hour).UTC().Format(time.RFC3339)
	}

	insertView(t, "bbbbbbbbbbbbbbb1", "sess000000000001", "/", "1.1.1.1", at(0, 9), 0, nil)
	insertView(t, "bbbbbbbbbbbbbbb2", "sess000000000001", "/games/", "1.1.1.1", at(0, 9), 0, nil)
	insertView(t, "bbbbbbbbbbbbbbb3", "sess000000000002", "/", "2.2.2.2", at(0, 10), 0, nil)
	insertView(t, "bbbbbbbbbbbbbbb4", "sess000000000003", "/bot", "9.9.9.9", at(0, 10), 1, nil)
	insertView(t, "bbbbbbbbbbbbbbb5", "sess000000000004", "/blogs/", "3.3.3.3", at(-2, 12), 0, nil)
	insertView(t, "bbbbbbbbbbbbbbb6", "sess000000000005", "/old/", "4.4.4.4", at(-40, 12), 0, nil)

	s := buildSiteStats(now)

	if s.Today != (siteCount{Visitors: 2, Views: 3}) {
		t.Errorf("today = %+v, want 2 visitors, 3 views", s.Today)
	}
	if s.Total != (siteCount{Visitors: 4, Views: 5}) {
		t.Errorf("total = %+v, want 4 visitors, 5 views", s.Total)
	}
	if len(s.Daily) != siteStatsDays {
		t.Fatalf("daily has %d days, want %d", len(s.Daily), siteStatsDays)
	}
	last := s.Daily[len(s.Daily)-1]
	if last.Date != "2026-12-17" || last.Visitors != 2 {
		t.Errorf("last day = %+v", last)
	}
	if d := s.Daily[len(s.Daily)-3]; d.Visitors != 1 {
		t.Errorf("two days ago = %+v, want 1 visitor", d)
	}
	if len(s.TopPages) == 0 || s.TopPages[0].Path != "/" || s.TopPages[0].Views != 2 {
		t.Errorf("top pages = %+v", s.TopPages)
	}
	for _, p := range s.TopPages {
		if p.Path == "/bot" || p.Path == "/old/" {
			t.Errorf("unexpected page in top list: %s", p.Path)
		}
	}
}

func TestHandleSiteStatsJSON(t *testing.T) {
	setupPageDB(t)
	siteStatsCache = nil

	rec := httptest.NewRecorder()
	handleSiteStats(rec, httptest.NewRequest(http.MethodGet, "/stats.json", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("status %d", rec.Code)
	}
	body := rec.Body.String()
	for _, banned := range []string{"ip_address", "session", "referrer", "1.1.1.1"} {
		if strings.Contains(body, banned) {
			t.Errorf("response leaks %q", banned)
		}
	}
	var got map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("bad JSON: %v", err)
	}
	if _, ok := got["today"].(map[string]any)["visitors"].(float64); !ok {
		t.Errorf("today.visitors missing: %s", body)
	}

	rec = httptest.NewRecorder()
	handleSiteStats(rec, httptest.NewRequest(http.MethodPost, "/stats.json", nil))
	if rec.Code != http.StatusMethodNotAllowed {
		t.Errorf("POST status %d, want 405", rec.Code)
	}
}
