package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"sort"
	"sync"
	"time"
)

// Public, read-only site traffic totals for the danbot lab Visitors iPhone
// widget. Only aggregate counts and page paths are exposed: no IPs, sessions,
// referrers or locations. Counts follow the daily report: human traffic only,
// visitors = distinct IPs, days in the server's local time.

const (
	siteStatsDays    = 30
	siteStatsTopDays = 7
	siteStatsTopN    = 10
	siteStatsTTL     = time.Minute
)

type siteCount struct {
	Visitors int `json:"visitors"`
	Views    int `json:"views"`
}

type siteDay struct {
	Date     string `json:"date"`
	Visitors int    `json:"visitors"`
	Views    int    `json:"views"`
}

type sitePage struct {
	Path  string `json:"path"`
	Views int    `json:"views"`
}

type siteStats struct {
	Today     siteCount  `json:"today"`
	Total     siteCount  `json:"total"`
	Daily     []siteDay  `json:"daily"`
	TopDays   int        `json:"topDays"`
	TopPages  []sitePage `json:"topPages"`
	Generated string     `json:"generated"`
}

var (
	siteStatsMu    sync.Mutex
	siteStatsCache []byte
	siteStatsAt    time.Time
)

// countRange returns human views and distinct visitors with from <= ts < to
// (both RFC3339 UTC). Empty bounds are open.
func countRange(from, to string) siteCount {
	var c siteCount
	q := `SELECT COUNT(*), COUNT(DISTINCT ip_address) FROM page_events WHERE is_bot = 0`
	var args []any
	if from != "" {
		q += ` AND ts >= ?`
		args = append(args, from)
	}
	if to != "" {
		q += ` AND ts < ?`
		args = append(args, to)
	}
	if err := analyticsDB.QueryRow(q, args...).Scan(&c.Views, &c.Visitors); err != nil {
		fmt.Fprintf(os.Stderr, "site stats count error: %v\n", err)
	}
	return c
}

func buildSiteStats(now time.Time) siteStats {
	utc := func(t time.Time) string { return t.UTC().Format(time.RFC3339) }
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())

	s := siteStats{TopDays: siteStatsTopDays, Generated: utc(now)}
	s.Today = countRange(utc(today), "")
	s.Total = countRange("", "")

	s.Daily = make([]siteDay, 0, siteStatsDays)
	for i := siteStatsDays - 1; i >= 0; i-- {
		start := today.AddDate(0, 0, -i)
		end := start.AddDate(0, 0, 1)
		c := countRange(utc(start), utc(end))
		s.Daily = append(s.Daily, siteDay{Date: start.Format("2006-01-02"), Visitors: c.Visitors, Views: c.Views})
	}

	stats := queryPageStats(utc(today.AddDate(0, 0, -(siteStatsTopDays-1))), utc(today.AddDate(0, 0, 1)))
	sort.Slice(stats, func(i, j int) bool {
		if stats[i].Views != stats[j].Views {
			return stats[i].Views > stats[j].Views
		}
		return stats[i].Path < stats[j].Path
	})
	s.TopPages = make([]sitePage, 0, siteStatsTopN)
	for _, p := range stats {
		if len(s.TopPages) >= siteStatsTopN {
			break
		}
		s.TopPages = append(s.TopPages, sitePage{Path: cleanText(p.Path, 120), Views: p.Views})
	}
	return s
}

func handleSiteStats(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if analyticsDB == nil {
		http.Error(w, "Analytics DB unavailable", http.StatusServiceUnavailable)
		return
	}

	// Cache briefly: the endpoint is public and each build runs ~33 queries.
	siteStatsMu.Lock()
	if siteStatsCache == nil || time.Since(siteStatsAt) > siteStatsTTL {
		body, err := json.Marshal(buildSiteStats(time.Now()))
		if err != nil {
			siteStatsMu.Unlock()
			http.Error(w, "Encode failed", http.StatusInternalServerError)
			return
		}
		siteStatsCache, siteStatsAt = body, time.Now()
	}
	body := siteStatsCache
	siteStatsMu.Unlock()

	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "public, max-age=60")
	w.Write(body)
}

func registerSiteStatsRoutes() {
	http.HandleFunc("/stats.json", cors(handleSiteStats))
	registerRoute("GET", "/stats.json", "Public site traffic totals: today, all time, last 30 days, top pages")
}
