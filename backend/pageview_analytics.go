package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	// One Discord ping per visitor session, further throttled per IP so a
	// visitor who clears sessionStorage can't turn the webhook into a firehose.
	visitNotifyCooldown = 30 * time.Minute
	// Hard ceiling on visit pings per hour. The pageview endpoint is public and
	// unauthenticated, so without this a scripted client could use it to spam
	// the Discord channel.
	visitNotifyHourlyCap = 30
	// Per-IP write budget for the public pageview endpoints.
	pageWriteWindow = time.Minute
	pageWriteMax    = 60

	maxPathLen     = 512
	maxReferrerLen = 512
	maxDurationMs  = 6 * 60 * 60 * 1000
)

func initPageAnalytics() {
	if analyticsDB == nil {
		return
	}
	schema := `CREATE TABLE IF NOT EXISTS page_events (
		view_id     TEXT PRIMARY KEY,
		session_id  TEXT NOT NULL,
		path        TEXT NOT NULL,
		referrer    TEXT,
		ip_address  TEXT,
		user_agent  TEXT,
		is_bot      INTEGER NOT NULL DEFAULT 0,
		ts          TEXT NOT NULL,
		duration_ms INTEGER,
		player_id   TEXT
	);
	CREATE INDEX IF NOT EXISTS idx_page_events_ts ON page_events(ts);
	CREATE INDEX IF NOT EXISTS idx_page_events_path ON page_events(path);
	CREATE INDEX IF NOT EXISTS idx_page_events_session ON page_events(session_id);`

	if _, err := analyticsDB.Exec(schema); err != nil {
		fmt.Fprintf(os.Stderr, "Failed to create page_events schema: %v\n", err)
		return
	}
	addColumnIfMissing("page_events", "player_id", "TEXT")
	fmt.Println("Page analytics initialized")
}

// --- input hygiene ---

// isSafeID reports whether an id is the 16-char alphanumeric form the beacon
// generates. Anything else is a client we didn't write.
func isSafeID(s string) bool {
	if len(s) != 16 {
		return false
	}
	for _, c := range s {
		if !((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')) {
			return false
		}
	}
	return true
}

// cleanText strips control characters and caps length. Values from here end up
// in Discord messages, so newlines and backticks are removed to keep visitor
// input from breaking out of the formatting it's placed in.
func cleanText(s string, max int) string {
	s = strings.Map(func(r rune) rune {
		if r < 32 || r == 127 || r == '`' {
			return -1
		}
		return r
	}, s)
	s = strings.TrimSpace(s)
	if len(s) > max {
		s = s[:max]
	}
	return s
}

var botPatterns = []string{
	"bot", "crawl", "spider", "slurp", "scrap", "monitor", "preview",
	"facebookexternalhit", "embedly", "quora link", "pinterest",
	"curl/", "wget/", "python-requests", "python-urllib", "go-http-client",
	"headlesschrome", "phantomjs", "lighthouse", "pingdom", "uptime",
}

// isBotUA flags obvious non-human traffic. An empty user agent counts: every
// real browser sends one.
func isBotUA(ua string) bool {
	if strings.TrimSpace(ua) == "" {
		return true
	}
	ua = strings.ToLower(ua)
	for _, p := range botPatterns {
		if strings.Contains(ua, p) {
			return true
		}
	}
	return false
}

// describeDevice renders a user agent as a short "OS / Browser" label.
func describeDevice(ua string) string {
	l := strings.ToLower(ua)

	osName := "Unknown OS"
	switch {
	case strings.Contains(l, "iphone"):
		osName = "iPhone"
	case strings.Contains(l, "ipad"):
		osName = "iPad"
	case strings.Contains(l, "android"):
		osName = "Android"
	case strings.Contains(l, "windows"):
		osName = "Windows"
	case strings.Contains(l, "mac os x"), strings.Contains(l, "macintosh"):
		osName = "macOS"
	case strings.Contains(l, "cros"):
		osName = "ChromeOS"
	case strings.Contains(l, "linux"):
		osName = "Linux"
	}

	browser := "Unknown browser"
	switch {
	case strings.Contains(l, "edg/"):
		browser = "Edge"
	case strings.Contains(l, "opr/"), strings.Contains(l, "opera"):
		browser = "Opera"
	case strings.Contains(l, "firefox/"):
		browser = "Firefox"
	case strings.Contains(l, "chrome/"), strings.Contains(l, "crios/"):
		browser = "Chrome"
	case strings.Contains(l, "safari/"):
		browser = "Safari"
	}

	return osName + " / " + browser
}

// --- public write rate limiting ---

type writeBudget struct {
	count       int
	windowStart time.Time
}

var (
	pageWriteMu  sync.Mutex
	pageWrites   = map[string]*writeBudget{}
	pageWritesAt time.Time
)

func pageWriteAllowed(ip string) bool {
	pageWriteMu.Lock()
	defer pageWriteMu.Unlock()
	now := time.Now()

	if now.Sub(pageWritesAt) > 10*time.Minute {
		for k, v := range pageWrites {
			if now.Sub(v.windowStart) > pageWriteWindow {
				delete(pageWrites, k)
			}
		}
		pageWritesAt = now
	}

	b := pageWrites[ip]
	if b == nil || now.Sub(b.windowStart) > pageWriteWindow {
		pageWrites[ip] = &writeBudget{count: 1, windowStart: now}
		return true
	}
	b.count++
	return b.count <= pageWriteMax
}

// --- handlers ---

func handlePageView(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if analyticsDB == nil {
		w.WriteHeader(http.StatusOK)
		return
	}

	ip := getClientIP(r)
	if !pageWriteAllowed(ip) {
		http.Error(w, "Too many requests", http.StatusTooManyRequests)
		return
	}

	var body struct {
		ViewID     string `json:"view_id"`
		SessionID  string `json:"session_id"`
		Path       string `json:"path"`
		Referrer   string `json:"referrer"`
		PlayerID   string `json:"player_id"`
		VoiceToken string `json:"voice_token"`
	}
	// The beacon sends text/plain to stay a CORS-simple request, so the body is
	// decoded regardless of Content-Type.
	if err := json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&body); err != nil {
		http.Error(w, "Invalid JSON", http.StatusBadRequest)
		return
	}
	if !isSafeID(body.ViewID) || !isSafeID(body.SessionID) {
		http.Error(w, "Invalid id", http.StatusBadRequest)
		return
	}

	path := cleanText(body.Path, maxPathLen)
	if path == "" {
		http.Error(w, "Missing path", http.StatusBadRequest)
		return
	}
	referrer := cleanText(body.Referrer, maxReferrerLen)
	ua := cleanText(r.Header.Get("User-Agent"), 512)
	bot := isBotUA(ua)
	ts := time.Now().UTC().Format(time.RFC3339)

	playerID := ""
	if isValidPlayerID(body.PlayerID) {
		playerID = body.PlayerID
	}

	go func() {
		botVal := 0
		if bot {
			botVal = 1
		}
		_, err := analyticsDB.Exec(
			`INSERT OR IGNORE INTO page_events (view_id, session_id, path, referrer, ip_address, user_agent, is_bot, ts, player_id)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			body.ViewID, body.SessionID, path, referrer, ip, ua, botVal, ts, playerID,
		)
		if err != nil {
			fmt.Fprintf(os.Stderr, "page_events insert error: %v\n", err)
		}
	}()

	if !bot {
		warmGeoCache([]string{ip})
		notifyVisit(body.SessionID, ip, path, referrer, ua, playerID, body.VoiceToken)
	}

	w.WriteHeader(http.StatusOK)
}

func handlePageViewEnd(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if analyticsDB == nil {
		w.WriteHeader(http.StatusOK)
		return
	}

	if !pageWriteAllowed(getClientIP(r)) {
		http.Error(w, "Too many requests", http.StatusTooManyRequests)
		return
	}

	var body struct {
		ViewID     string `json:"view_id"`
		DurationMs int    `json:"duration_ms"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1024)).Decode(&body); err != nil {
		http.Error(w, "Invalid JSON", http.StatusBadRequest)
		return
	}
	if !isSafeID(body.ViewID) {
		http.Error(w, "Invalid id", http.StatusBadRequest)
		return
	}
	if body.DurationMs < 0 {
		body.DurationMs = 0
	}
	if body.DurationMs > maxDurationMs {
		body.DurationMs = maxDurationMs
	}

	go func() {
		_, err := analyticsDB.Exec(
			`UPDATE page_events SET duration_ms = ? WHERE view_id = ?`,
			body.DurationMs, body.ViewID,
		)
		if err != nil {
			fmt.Fprintf(os.Stderr, "page_events duration update error: %v\n", err)
		}
	}()

	w.WriteHeader(http.StatusOK)
}

// --- live visit notification ---

var (
	visitNotifyMu     sync.Mutex
	visitNotifiedSess = map[string]time.Time{}
	visitNotifiedIP   = map[string]time.Time{}
	visitNotifyHour   time.Time
	visitNotifyCount  int
)

// visitNotifyAllowed reports whether this session/IP earns a Discord ping right
// now, and records the decision.
func visitNotifyAllowed(sessionID, ip string) bool {
	visitNotifyMu.Lock()
	defer visitNotifyMu.Unlock()
	now := time.Now()

	if now.Sub(visitNotifyHour) > time.Hour {
		visitNotifyHour = now
		visitNotifyCount = 0
		for k, t := range visitNotifiedSess {
			if now.Sub(t) > visitNotifyCooldown {
				delete(visitNotifiedSess, k)
			}
		}
		for k, t := range visitNotifiedIP {
			if now.Sub(t) > visitNotifyCooldown {
				delete(visitNotifiedIP, k)
			}
		}
	}
	if visitNotifyCount >= visitNotifyHourlyCap {
		return false
	}
	if t, ok := visitNotifiedSess[sessionID]; ok && now.Sub(t) < visitNotifyCooldown {
		return false
	}
	if t, ok := visitNotifiedIP[ip]; ok && now.Sub(t) < visitNotifyCooldown {
		return false
	}

	visitNotifiedSess[sessionID] = now
	visitNotifiedIP[ip] = now
	visitNotifyCount++
	return true
}

// notifyVisit posts a Discord message for the first page view of a session.
// Fire-and-forget: it never blocks the request.
func notifyVisit(sessionID, ip, path, referrer, ua, playerID, voiceToken string) {
	if !visitNotifyAllowed(sessionID, ip) {
		return
	}

	go func() {
		defer func() {
			if rec := recover(); rec != nil {
				fmt.Fprintf(os.Stderr, "notifyVisit panic: %v\n", rec)
			}
		}()

		// Cache-only lookup: the resolving call happens in warmGeoCache, off the
		// request path. A first-ever visitor may show as unknown until then.
		name, nameSource := resolveVisitorName(playerID, voiceToken)
		msg := buildVisitMessage(path, referrer, ua, name, nameSource, lookupGeoCached([]string{ip})[ip])
		if err := postDiscordAs("Site Visits", msg); err != nil {
			fmt.Fprintf(os.Stderr, "visit notify error: %v\n", err)
		}
	}()
}

// isSafeVoiceToken reports whether s is the UUID crypto.randomUUID() produces.
func isSafeVoiceToken(s string) bool {
	if len(s) != 36 {
		return false
	}
	for i, c := range s {
		if i == 8 || i == 13 || i == 18 || i == 23 {
			if c != '-' {
				return false
			}
			continue
		}
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')) {
			return false
		}
	}
	return true
}

// resolveVisitorName finds the display name a visitor last chose in any game,
// along with which game it came from. Names are read from the database rather
// than taken from the request: a client-supplied name would let anyone put
// arbitrary text into the Discord channel.
func resolveVisitorName(playerID, voiceToken string) (name, source string) {
	if analyticsDB == nil {
		return "", ""
	}

	if isValidPlayerID(playerID) {
		if n := cleanText(getPlayerName(playerID), 64); n != "" {
			return n, "trivia"
		}
		var holdemName string
		err := analyticsDB.QueryRow(`
			SELECT player_name FROM holdem_events
			WHERE player_id = ? AND player_name != ''
			ORDER BY ts DESC LIMIT 1`, playerID).Scan(&holdemName)
		if err == nil {
			if n := cleanText(holdemName, 64); n != "" {
				return n, "holdem"
			}
		}
	}

	if isSafeVoiceToken(voiceToken) {
		var voiceName string
		err := analyticsDB.QueryRow(`SELECT name FROM voice_players WHERE token = ?`, voiceToken).Scan(&voiceName)
		if err == nil {
			if n := cleanText(voiceName, 64); n != "" {
				return n, "voice"
			}
		}
	}

	return "", ""
}

func buildVisitMessage(path, referrer, ua, name, nameSource string, geo *geoInfo) string {
	location := "unknown location"
	if geo != nil {
		var parts []string
		for _, p := range []string{geo.City, geo.Region, geo.Country} {
			if p != "" {
				parts = append(parts, p)
			}
		}
		if len(parts) > 0 {
			location = strings.Join(parts, ", ")
		}
		if geo.ISP != "" {
			location += " (" + cleanText(geo.ISP, 60) + ")"
		}
	}

	var sb strings.Builder
	if name != "" {
		fmt.Fprintf(&sb, "**%s** is on `%s`\n", name, path)
		fmt.Fprintf(&sb, "Known from: %s\n", nameSource)
	} else {
		fmt.Fprintf(&sb, "**New visitor** on `%s`\n", path)
	}
	fmt.Fprintf(&sb, "Location: %s\n", location)
	fmt.Fprintf(&sb, "Device: %s\n", describeDevice(ua))
	if referrer != "" {
		// Angle brackets keep Discord from unfurling a preview of someone
		// else's site into the channel.
		fmt.Fprintf(&sb, "Came from: <%s>\n", referrer)
	} else {
		sb.WriteString("Came from: direct\n")
	}

	msg := sb.String()
	if len(msg) > discordMaxContent {
		msg = msg[:discordMaxContent-1] + "…"
	}
	return msg
}

// --- daily report ---

// dailyReportHour is the local hour the report is posted at.
func dailyReportHour() int {
	if v := os.Getenv("DAILY_REPORT_HOUR"); v != "" {
		if h, err := strconv.Atoi(v); err == nil && h >= 0 && h <= 23 {
			return h
		}
	}
	return 8
}

func startDailyReportScheduler() {
	go func() {
		for {
			now := time.Now()
			next := time.Date(now.Year(), now.Month(), now.Day(), dailyReportHour(), 0, 0, 0, now.Location())
			if !next.After(now) {
				next = next.AddDate(0, 0, 1)
			}
			time.Sleep(time.Until(next))

			// Report on the day that just ended.
			day := time.Now().AddDate(0, 0, -1)
			if err := postDailyReport(day); err != nil {
				fmt.Fprintf(os.Stderr, "daily report error: %v\n", err)
			}
		}
	}()
}

type pageStat struct {
	Path     string
	Views    int
	Sessions int
	AvgMs    float64
	TotalMs  int64
}

// postDailyReport builds and sends the traffic summary for the given local day.
func postDailyReport(day time.Time) error {
	msg, err := buildDailyReport(day)
	if err != nil {
		return err
	}
	return postDiscordAs("Site Analytics", msg)
}

func buildDailyReport(day time.Time) (string, error) {
	if analyticsDB == nil {
		return "", fmt.Errorf("analytics DB not initialized")
	}

	start := time.Date(day.Year(), day.Month(), day.Day(), 0, 0, 0, 0, day.Location())
	end := start.AddDate(0, 0, 1)
	from := start.UTC().Format(time.RFC3339)
	to := end.UTC().Format(time.RFC3339)
	label := start.Format("Mon 2 Jan 2006")

	var views, sessions, visitors int
	analyticsDB.QueryRow(`
		SELECT COUNT(*), COUNT(DISTINCT session_id), COUNT(DISTINCT ip_address)
		FROM page_events WHERE is_bot = 0 AND ts >= ? AND ts < ?`, from, to,
	).Scan(&views, &sessions, &visitors)

	var sb strings.Builder
	fmt.Fprintf(&sb, "**Daily site report — %s**\n", label)

	if views == 0 {
		sb.WriteString("\nNo human traffic recorded.\n")
		return sb.String(), nil
	}

	fmt.Fprintf(&sb, "%d views · %d sessions · %d unique visitors\n", views, sessions, visitors)

	stats := queryPageStats(from, to)

	byViews := make([]pageStat, len(stats))
	copy(byViews, stats)
	sort.Slice(byViews, func(i, j int) bool { return byViews[i].Views > byViews[j].Views })

	sb.WriteString("\n**Most visited**\n")
	for i, p := range byViews {
		if i >= 8 {
			break
		}
		fmt.Fprintf(&sb, "%d. `%s` — %d views, %s avg\n", i+1, p.Path, p.Views, formatDuration(p.AvgMs))
	}

	// Pages people actually read: ranked by average time, ignoring one-off views
	// where a single outlier would top the list.
	var byTime []pageStat
	for _, p := range stats {
		if p.Views >= 2 && p.AvgMs > 0 {
			byTime = append(byTime, p)
		}
	}
	sort.Slice(byTime, func(i, j int) bool { return byTime[i].AvgMs > byTime[j].AvgMs })
	if len(byTime) > 0 {
		sb.WriteString("\n**Longest time on page**\n")
		for i, p := range byTime {
			if i >= 5 {
				break
			}
			fmt.Fprintf(&sb, "%d. `%s` — %s avg (%d views)\n", i+1, p.Path, formatDuration(p.AvgMs), p.Views)
		}
	}

	if refs := queryTopValues(`
		SELECT referrer, COUNT(*) FROM page_events
		WHERE is_bot = 0 AND ts >= ? AND ts < ? AND referrer != ''
		GROUP BY referrer ORDER BY COUNT(*) DESC LIMIT 5`, from, to); len(refs) > 0 {
		sb.WriteString("\n**Top referrers**\n")
		for _, r := range refs {
			fmt.Fprintf(&sb, "• %s — %d\n", r.name, r.count)
		}
	}

	if locs := queryTopLocations(from, to); len(locs) > 0 {
		sb.WriteString("\n**Top locations**\n")
		for _, l := range locs {
			fmt.Fprintf(&sb, "• %s — %d visits\n", l.name, l.count)
		}
	}

	msg := sb.String()
	if len(msg) > discordMaxContent {
		msg = msg[:discordMaxContent-1] + "…"
	}
	return msg, nil
}

func queryPageStats(from, to string) []pageStat {
	rows, err := analyticsDB.Query(`
		SELECT path,
			COUNT(*),
			COUNT(DISTINCT session_id),
			COALESCE(AVG(duration_ms), 0),
			COALESCE(SUM(duration_ms), 0)
		FROM page_events
		WHERE is_bot = 0 AND ts >= ? AND ts < ?
		GROUP BY path`, from, to)
	if err != nil {
		fmt.Fprintf(os.Stderr, "page stats query error: %v\n", err)
		return nil
	}
	defer rows.Close()

	var out []pageStat
	for rows.Next() {
		var p pageStat
		if err := rows.Scan(&p.Path, &p.Views, &p.Sessions, &p.AvgMs, &p.TotalMs); err != nil {
			continue
		}
		out = append(out, p)
	}
	return out
}

type namedCount struct {
	name  string
	count int
}

func queryTopValues(query, from, to string) []namedCount {
	rows, err := analyticsDB.Query(query, from, to)
	if err != nil {
		fmt.Fprintf(os.Stderr, "analytics query error: %v\n", err)
		return nil
	}
	defer rows.Close()

	var out []namedCount
	for rows.Next() {
		var n namedCount
		var name sql.NullString
		if err := rows.Scan(&name, &n.count); err != nil {
			continue
		}
		n.name = cleanText(name.String, 80)
		if n.name == "" {
			continue
		}
		out = append(out, n)
	}
	return out
}

// queryTopLocations resolves the day's IPs (filling any geo-cache gaps) and
// ranks the cities they map to.
func queryTopLocations(from, to string) []namedCount {
	rows, err := analyticsDB.Query(`
		SELECT ip_address, COUNT(*) FROM page_events
		WHERE is_bot = 0 AND ts >= ? AND ts < ? AND ip_address != ''
		GROUP BY ip_address`, from, to)
	if err != nil {
		return nil
	}
	counts := map[string]int{}
	var ips []string
	for rows.Next() {
		var ip string
		var c int
		if err := rows.Scan(&ip, &c); err != nil {
			continue
		}
		counts[ip] = c
		ips = append(ips, ip)
	}
	rows.Close()

	if len(ips) == 0 {
		return nil
	}

	geo := resolveGeoIPs(ips)
	byPlace := map[string]int{}
	for ip, c := range counts {
		place := "Unknown"
		if g := geo[ip]; g != nil {
			switch {
			case g.City != "" && g.Country != "":
				place = g.City + ", " + g.Country
			case g.Country != "":
				place = g.Country
			}
		}
		byPlace[place] += c
	}

	var out []namedCount
	for name, c := range byPlace {
		out = append(out, namedCount{name: cleanText(name, 80), count: c})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].count > out[j].count })
	if len(out) > 5 {
		out = out[:5]
	}
	return out
}

func formatDuration(ms float64) string {
	s := ms / 1000
	if s < 60 {
		return fmt.Sprintf("%.0fs", s)
	}
	return fmt.Sprintf("%dm %ds", int(s)/60, int(s)%60)
}

// handleDailyReportTrigger posts a report on demand, for testing the format
// without waiting for the scheduled run. Accepts ?date=YYYY-MM-DD.
func handleDailyReportTrigger(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	token := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !validateToken(token) {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	day := time.Now().AddDate(0, 0, -1)
	if d := r.URL.Query().Get("date"); d != "" {
		parsed, err := time.ParseInLocation("2006-01-02", d, time.Local)
		if err != nil {
			http.Error(w, "Invalid date", http.StatusBadRequest)
			return
		}
		day = parsed
	}

	if err := postDailyReport(day); err != nil {
		http.Error(w, "Report failed: "+err.Error(), http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusOK)
	w.Write([]byte("OK"))
}

func registerPageAnalyticsRoutes() {
	http.HandleFunc("/analytics/pageview", cors(handlePageView))
	registerRoute("POST", "/analytics/pageview", "Record a page view (public)")

	http.HandleFunc("/analytics/pageview/end", cors(handlePageViewEnd))
	registerRoute("POST", "/analytics/pageview/end", "Record time spent on a page view (public)")

	http.HandleFunc("/analytics/daily-report", cors(handleDailyReportTrigger))
	registerRoute("POST", "/analytics/daily-report", "Send the daily traffic report now (auth required)")
}
