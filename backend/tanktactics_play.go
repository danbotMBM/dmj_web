package main

// Tank Tactics: players, their tanks, matchmaking and battle history.
//
// A player is the site's anonymous X-Player-ID. Each player has at most one
// active tank, which is what other players get matched against. Battles run
// in the browser; the result, seed and (when a person drove) the input log
// are posted here so they can be replayed later.

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"math/rand/v2"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	ttStreakGoal   = 5   // battles won in a row to complete a run
	ttGamesPerHour = 120 // recorded battles per player per hour
	ttMaxLogBytes  = 2 << 20
	ttMaxNameLen   = 20
)

// The built-in tanks. Their rules live in the game's own code (tactics.js);
// the server only needs a name and tags to offer them as opponents.
var ttPresets = []struct {
	Key, Name string
	Tags      []string
}{
	{"ambush", "Patient Ambush", []string{"Ambusher", "Patient", "Cover Lover"}},
	{"turtle", "Turtle", []string{"Camper", "Defensive", "Bullet Blocker"}},
	{"rusher", "Rusher", []string{"Charger", "Aggressive", "Point Blank"}},
	{"trapper", "Mine Trapper", []string{"Mine Layer", "Trapper", "Remote Detonator"}},
	{"baiter", "Baiter", []string{"Baiter", "Peeker", "Trickster"}},
	{"sniper", "Sniper", []string{"Sniper", "Long Range", "Bank Shot Artist"}},
	{"mood_reader", "Mood Reader", []string{"Mood Reader", "Mode Switcher", "Adaptive"}},
	{"grudge", "Grudge Keeper", []string{"Memory Keeper", "Remote Detonator", "Adaptive"}},
}

var ttMaps = []string{"open_box", "twin_barriers", "hallway"}

func ttCreatePlayTables(db *sql.DB) {
	_, err := db.Exec(`CREATE TABLE IF NOT EXISTS tt_players (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL,
		active_tank INTEGER,
		streak INTEGER NOT NULL DEFAULT 0,
		best_streak INTEGER NOT NULL DEFAULT 0,
		runs_won INTEGER NOT NULL DEFAULT 0,
		created_at TEXT NOT NULL,
		last_seen TEXT NOT NULL
	);
	CREATE TABLE IF NOT EXISTS tt_games (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		created_at TEXT NOT NULL,
		player_id TEXT NOT NULL,
		mode TEXT NOT NULL,            -- pilot (the player drove) | tactics (their tank's AI drove)
		my_tank INTEGER,               -- the player's tank in tactics mode
		my_name TEXT NOT NULL,
		my_tactics TEXT,
		opp TEXT NOT NULL,             -- t:<build id> or p:<preset key>
		opp_tank INTEGER,
		opp_name TEXT NOT NULL,
		opp_tags TEXT,
		opp_tactics TEXT,              -- snapshot, so replays survive later changes
		map TEXT NOT NULL,
		seed INTEGER NOT NULL,
		sim_version TEXT NOT NULL,
		result TEXT NOT NULL,          -- win | loss | draw, for the player
		rounds TEXT,
		inputs TEXT,                   -- pilot mode: the player's input log
		device TEXT,
		streak_after INTEGER NOT NULL
	);
	CREATE INDEX IF NOT EXISTS idx_tt_games_player ON tt_games(player_id, id);
	CREATE INDEX IF NOT EXISTS idx_tt_games_my_tank ON tt_games(my_tank);
	CREATE INDEX IF NOT EXISTS idx_tt_games_opp ON tt_games(opp);`)
	if err != nil {
		fmt.Fprintf(os.Stderr, "tank-tactics: create play tables: %v\n", err)
	}
	// A challenge is a battle the player picked from the leaderboard; it
	// counts for both tanks' records but not for the streak.
	db.Exec(`ALTER TABLE tt_games ADD COLUMN challenge INTEGER NOT NULL DEFAULT 0`)
}

// ---------------------------------------------------------------- helpers

func ttJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(v)
}

func ttNow() string { return time.Now().UTC().Format(time.RFC3339) }

// ttPlayer reads the caller's player ID and makes sure they have a row.
func ttPlayer(w http.ResponseWriter, r *http.Request) (string, *sql.DB, bool) {
	id := r.Header.Get("X-Player-ID")
	if !isValidPlayerID(id) {
		ttError(w, http.StatusBadRequest, "Missing player ID.")
		return "", nil, false
	}
	db := ttOpenDB()
	if db == nil {
		ttError(w, http.StatusServiceUnavailable, "Tank Tactics storage is unavailable.")
		return "", nil, false
	}
	now := ttNow()
	db.Exec(`INSERT INTO tt_players (id, name, created_at, last_seen) VALUES (?, ?, ?, ?)
		ON CONFLICT(id) DO UPDATE SET last_seen = excluded.last_seen`,
		id, "Player "+strings.ToUpper(id[:4]), now, now)
	return id, db, true
}

type ttRecord struct {
	W int `json:"w"`
	L int `json:"l"`
	D int `json:"d"`
}

func (rec ttRecord) rate() float64 {
	if n := rec.W + rec.L + rec.D; n > 0 {
		return float64(rec.W) / float64(n)
	}
	return -1
}

// ttTankStats splits a tank's battles in two. Defense: battles it fought as
// someone else's opponent (the result is the challenger's, so it is flipped).
// Offense: battles its owner sent it into. Battles the owner drove themselves
// count for neither. Presets only ever defend.
type ttTankStats struct {
	Defense ttRecord `json:"defense"`
	Offense ttRecord `json:"offense"`
}

func ttTankRecord(db *sql.DB, opp string, tankID int64) ttTankStats {
	var st ttTankStats
	rows, err := db.Query(`SELECT result, 0 FROM tt_games WHERE mode = 'tactics' AND my_tank = ? AND ? > 0
		UNION ALL SELECT result, 1 FROM tt_games WHERE opp = ?`, tankID, tankID, opp)
	if err != nil {
		return st
	}
	defer rows.Close()
	for rows.Next() {
		var res string
		var asOpp int
		rows.Scan(&res, &asOpp)
		rec := &st.Offense
		if asOpp == 1 {
			rec = &st.Defense
			res = map[string]string{"win": "loss", "loss": "win", "draw": "draw"}[res]
		}
		switch res {
		case "win":
			rec.W++
		case "loss":
			rec.L++
		default:
			rec.D++
		}
	}
	return st
}

type ttTank struct {
	ID      int64    `json:"id"`
	Name    string   `json:"name"`
	First   string   `json:"first"`
	Second  string   `json:"second"`
	Tags    []string `json:"tags"`
	Created string   `json:"created"`
	Active  bool     `json:"active"`
	ttTankStats
	Tactics json.RawMessage `json:"tactics,omitempty"`
}

func ttSplitTags(s string) []string {
	if s == "" {
		return []string{}
	}
	return strings.Split(s, ",")
}

// ttLoadTank reads one of the player's successful builds.
func ttLoadTank(db *sql.DB, player string, id int64, withTactics bool) (*ttTank, error) {
	t := &ttTank{ID: id}
	var tags, tactics string
	err := db.QueryRow(`SELECT name, first_word, second_word, COALESCE(tags,''), created_at, COALESCE(tactics,'')
		FROM tt_builds WHERE id = ? AND player_id = ? AND status = 'ok'`, id, player).
		Scan(&t.Name, &t.First, &t.Second, &tags, &t.Created, &tactics)
	if err != nil {
		return nil, err
	}
	t.Tags = ttSplitTags(tags)
	t.ttTankStats = ttTankRecord(db, "t:"+strconv.FormatInt(id, 10), id)
	if withTactics {
		t.Tactics = json.RawMessage(tactics)
	}
	return t, nil
}

// ---------------------------------------------------------------- /me

type ttMe struct {
	Name       string   `json:"name"`
	Streak     int      `json:"streak"`
	BestStreak int      `json:"bestStreak"`
	RunsWon    int      `json:"runsWon"`
	StreakGoal int      `json:"streakGoal"`
	Record     ttRecord `json:"record"`
	Active     *ttTank  `json:"active"`
}

// ttDisplayName is the player's site-wide display name (the one The Daily
// Board uses, stored by savePlayerName), or a stand-in made from their ID.
func ttDisplayName(player string) string {
	if n := getPlayerName(player); n != "" {
		return n
	}
	return "Player " + strings.ToUpper(player[:4])
}

func ttLoadMe(db *sql.DB, player string) ttMe {
	me := ttMe{StreakGoal: ttStreakGoal}
	var active sql.NullInt64
	db.QueryRow(`SELECT streak, best_streak, runs_won, active_tank FROM tt_players WHERE id = ?`, player).
		Scan(&me.Streak, &me.BestStreak, &me.RunsWon, &active)
	me.Name = ttDisplayName(player)
	db.QueryRow(`SELECT COALESCE(SUM(result='win'),0), COALESCE(SUM(result='loss'),0), COALESCE(SUM(result='draw'),0)
		FROM tt_games WHERE player_id = ?`, player).Scan(&me.Record.W, &me.Record.L, &me.Record.D)
	if active.Valid {
		if t, err := ttLoadTank(db, player, active.Int64, true); err == nil {
			t.Active = true
			me.Active = t
		}
	}
	return me
}

// GET returns the player; POST {name} renames them.
func handleTTMe(w http.ResponseWriter, r *http.Request) {
	player, db, ok := ttPlayer(w, r)
	if !ok {
		return
	}
	if r.Method == http.MethodPost {
		var req struct {
			Name string `json:"name"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<10)).Decode(&req); err != nil {
			ttError(w, http.StatusBadRequest, "Bad request.")
			return
		}
		if _, status, err := savePlayerName(player, req.Name); err != nil {
			ttError(w, status, err.Error())
			return
		}
	} else if r.Method != http.MethodGet {
		ttError(w, http.StatusMethodNotAllowed, "GET or POST only")
		return
	}
	ttJSON(w, ttLoadMe(db, player))
}

// ---------------------------------------------------------------- tanks

// GET /tank-tactics/tanks: the player's tanks, newest first.
func handleTTTanks(w http.ResponseWriter, r *http.Request) {
	player, db, ok := ttPlayer(w, r)
	if !ok {
		return
	}
	var active sql.NullInt64
	db.QueryRow(`SELECT active_tank FROM tt_players WHERE id = ?`, player).Scan(&active)
	rows, err := db.Query(`SELECT id FROM tt_builds WHERE player_id = ? AND status = 'ok' ORDER BY id DESC LIMIT 100`, player)
	if err != nil {
		ttError(w, http.StatusInternalServerError, "Couldn't load your tanks.")
		return
	}
	var ids []int64
	for rows.Next() {
		var id int64
		rows.Scan(&id)
		ids = append(ids, id)
	}
	rows.Close()
	tanks := []*ttTank{}
	for _, id := range ids {
		if t, err := ttLoadTank(db, player, id, false); err == nil {
			t.Active = active.Valid && active.Int64 == id
			tanks = append(tanks, t)
		}
	}
	ttJSON(w, map[string]any{"tanks": tanks})
}

// POST /tank-tactics/tanks/{id}/activate {first, second}: names the tank (if
// words are given) and makes it the player's active tank.
func handleTTActivate(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		ttError(w, http.StatusMethodNotAllowed, "POST only")
		return
	}
	player, db, ok := ttPlayer(w, r)
	if !ok {
		return
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		ttError(w, http.StatusBadRequest, "Bad tank.")
		return
	}
	var req struct {
		First  string `json:"first"`
		Second string `json:"second"`
	}
	json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<10)).Decode(&req)
	t, err := ttLoadTank(db, player, id, false)
	if err != nil {
		ttError(w, http.StatusNotFound, "That tank isn't yours.")
		return
	}
	if req.First != "" || req.Second != "" {
		if !ttContains(ttFirstWords, req.First) || !ttContains(ttSecondWords, req.Second) {
			ttError(w, http.StatusBadRequest, "Pick both words of the name from the word banks.")
			return
		}
		db.Exec(`UPDATE tt_builds SET first_word = ?, second_word = ?, name = ? WHERE id = ?`,
			req.First, req.Second, req.First+" "+req.Second, id)
	} else if t.First == "" {
		ttError(w, http.StatusBadRequest, "Name your tank first.")
		return
	}
	db.Exec(`UPDATE tt_players SET active_tank = ? WHERE id = ?`, id, player)
	ttJSON(w, ttLoadMe(db, player))
}

// ---------------------------------------------------------------- matchmaking

type ttOpponent struct {
	Opp     string          `json:"opp"` // t:<id> or p:<key>
	Name    string          `json:"name"`
	Owner   string          `json:"owner,omitempty"` // the player's name, for player tanks
	Tags    []string        `json:"tags"`
	Defense ttRecord        `json:"defense"` // its record when challenged
	WinRate float64         `json:"winRate"` // defensive win rate, -1 when it hasn't defended yet
	Preset  string          `json:"preset,omitempty"`
	Tactics json.RawMessage `json:"tactics,omitempty"`
	Map     string          `json:"map"`
	Seed    uint32          `json:"seed"`
	// Challenge is set when the player picked this opponent from the
	// leaderboard: the battle won't count for their streak.
	Challenge bool `json:"challenge,omitempty"`
}

// GET /tank-tactics/opponent?not=<opp>: a random opponent: another player's
// active tank or a built-in one, plus a map and seed for the battle.
func handleTTOpponent(w http.ResponseWriter, r *http.Request) {
	player, db, ok := ttPlayer(w, r)
	if !ok {
		return
	}
	pick := r.URL.Query().Get("opp")
	if pick != "" {
		if !ttChallengeable(db, player, pick) {
			ttError(w, http.StatusBadRequest, "That tank can't be challenged right now.")
			return
		}
		ttSendOpponent(w, db, pick, true)
		return
	}
	not := r.URL.Query().Get("not")
	pool := []string{}
	rows, err := db.Query(`SELECT p.active_tank FROM tt_players p JOIN tt_builds b ON b.id = p.active_tank
		WHERE p.id != ? AND b.status = 'ok' AND b.first_word != ''`, player)
	if err == nil {
		for rows.Next() {
			var id int64
			rows.Scan(&id)
			pool = append(pool, "t:"+strconv.FormatInt(id, 10))
		}
		rows.Close()
	}
	for _, p := range ttPresets {
		pool = append(pool, "p:"+p.Key)
	}
	if len(pool) > 1 {
		for i, o := range pool {
			if o == not {
				pool = append(pool[:i], pool[i+1:]...)
				break
			}
		}
	}
	ttSendOpponent(w, db, pool[rand.IntN(len(pool))], false)
}

// ttChallengeable: another player's active, named tank (what the leaderboard
// lists), or a house tank.
func ttChallengeable(db *sql.DB, player, opp string) bool {
	if key, ok := strings.CutPrefix(opp, "p:"); ok {
		for _, p := range ttPresets {
			if p.Key == key {
				return true
			}
		}
		return false
	}
	id, err := strconv.ParseInt(strings.TrimPrefix(opp, "t:"), 10, 64)
	if err != nil || !strings.HasPrefix(opp, "t:") {
		return false
	}
	var n int
	db.QueryRow(`SELECT COUNT(*) FROM tt_players p JOIN tt_builds b ON b.id = p.active_tank
		WHERE b.id = ? AND p.id != ? AND b.status = 'ok' AND b.first_word != ''`, id, player).Scan(&n)
	return n > 0
}

// ttSendOpponent answers with one opponent on a random map and seed.
func ttSendOpponent(w http.ResponseWriter, db *sql.DB, pick string, challenge bool) {
	o := ttOpponent{Opp: pick, Map: ttMaps[rand.IntN(len(ttMaps))], Seed: rand.Uint32(), Challenge: challenge}
	if key, isPreset := strings.CutPrefix(pick, "p:"); isPreset {
		for _, p := range ttPresets {
			if p.Key == key {
				o.Name, o.Tags, o.Preset = p.Name, p.Tags, p.Key
			}
		}
		o.Defense = ttTankRecord(db, pick, 0).Defense
	} else {
		id, _ := strconv.ParseInt(strings.TrimPrefix(pick, "t:"), 10, 64)
		var tags, tactics string
		var owner string
		if err := db.QueryRow(`SELECT name, COALESCE(tags,''), tactics, COALESCE(player_id,'') FROM tt_builds WHERE id = ?`, id).
			Scan(&o.Name, &tags, &tactics, &owner); err != nil {
			ttError(w, http.StatusInternalServerError, "Couldn't find an opponent.")
			return
		}
		o.Tags, o.Tactics = ttSplitTags(tags), json.RawMessage(tactics)
		if isValidPlayerID(owner) {
			o.Owner = ttDisplayName(owner)
		}
		o.Defense = ttTankRecord(db, pick, id).Defense
	}
	o.WinRate = o.Defense.rate()
	ttJSON(w, o)
}

// ---------------------------------------------------------------- games

var (
	ttGameMu    sync.Mutex
	ttGameTimes = map[string][]time.Time{}
)

func ttAllowGame(player string) bool {
	ttGameMu.Lock()
	defer ttGameMu.Unlock()
	now := time.Now()
	recent := ttGameTimes[player][:0]
	for _, t := range ttGameTimes[player] {
		if now.Sub(t) < time.Hour {
			recent = append(recent, t)
		}
	}
	if len(recent) >= ttGamesPerHour {
		ttGameTimes[player] = recent
		return false
	}
	ttGameTimes[player] = append(recent, now)
	return true
}

// POST /tank-tactics/games records a finished battle and updates the streak.
// GET lists the player's recent battles.
func handleTTGames(w http.ResponseWriter, r *http.Request) {
	player, db, ok := ttPlayer(w, r)
	if !ok {
		return
	}
	if r.Method == http.MethodGet {
		ttListGames(w, db, player)
		return
	}
	if r.Method != http.MethodPost {
		ttError(w, http.StatusMethodNotAllowed, "GET or POST only")
		return
	}
	var req struct {
		Opp        string          `json:"opp"`
		Mode       string          `json:"mode"`
		Map        string          `json:"map"`
		Seed       uint32          `json:"seed"`
		SimVersion string          `json:"simVersion"`
		Result     string          `json:"result"`
		Rounds     []string        `json:"rounds"`
		Inputs     json.RawMessage `json:"inputs"`
		Device     string          `json:"device"`
		Challenge  bool            `json:"challenge"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, ttMaxLogBytes)).Decode(&req); err != nil {
		ttError(w, http.StatusBadRequest, "Bad request.")
		return
	}
	if (req.Mode != "pilot" && req.Mode != "tactics") || !ttContains(ttMaps, req.Map) ||
		(req.Result != "win" && req.Result != "loss" && req.Result != "draw") || len(req.SimVersion) > 20 {
		ttError(w, http.StatusBadRequest, "Bad battle.")
		return
	}
	if !ttAllowGame(player) {
		ttError(w, http.StatusTooManyRequests, "That's a lot of battles. Take a breather and try again later.")
		return
	}

	// Who fought: the opponent as it is now, and the player's side.
	var oppTank sql.NullInt64
	var oppName, oppTags, oppTactics string
	if key, isPreset := strings.CutPrefix(req.Opp, "p:"); isPreset {
		for _, p := range ttPresets {
			if p.Key == key {
				oppName, oppTags = p.Name, strings.Join(p.Tags, ",")
			}
		}
	} else if id, err := strconv.ParseInt(strings.TrimPrefix(req.Opp, "t:"), 10, 64); err == nil && strings.HasPrefix(req.Opp, "t:") {
		if db.QueryRow(`SELECT name, COALESCE(tags,''), tactics FROM tt_builds WHERE id = ? AND status = 'ok'`, id).
			Scan(&oppName, &oppTags, &oppTactics) == nil {
			oppTank = sql.NullInt64{Int64: id, Valid: true}
		}
	}
	if oppName == "" {
		ttError(w, http.StatusBadRequest, "Unknown opponent.")
		return
	}
	me := ttLoadMe(db, player)
	myName, myTactics := me.Name, ""
	var myTank sql.NullInt64
	if req.Mode == "tactics" {
		if me.Active == nil {
			ttError(w, http.StatusBadRequest, "You don't have an active tank.")
			return
		}
		myTank = sql.NullInt64{Int64: me.Active.ID, Valid: true}
		myName, myTactics = me.Active.Name, string(me.Active.Tactics)
	}
	inputs := ""
	if req.Mode == "pilot" {
		inputs = string(req.Inputs)
	}

	// The streak: a win adds one, a loss resets it, a draw leaves it alone.
	// Reaching the goal completes a run and starts a new one.
	streak, runComplete := me.Streak, false
	switch {
	case req.Challenge:
		// Picked from the leaderboard: the streak stays where it was.
	case req.Result == "win":
		streak++
	case req.Result == "loss":
		streak = 0
	}
	best := max(me.BestStreak, streak)
	runs := me.RunsWon
	if streak >= ttStreakGoal {
		runComplete, runs, streak = true, runs+1, 0
	}
	rounds, _ := json.Marshal(req.Rounds)
	device := req.Device
	if device != "pc" && device != "mobile" {
		device = ""
	}
	res, err := db.Exec(`INSERT INTO tt_games (created_at, player_id, mode, my_tank, my_name, my_tactics, opp, opp_tank,
		opp_name, opp_tags, opp_tactics, map, seed, sim_version, result, rounds, inputs, device, streak_after, challenge)
		VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		ttNow(), player, req.Mode, myTank, myName, myTactics, req.Opp, oppTank, oppName, oppTags, oppTactics,
		req.Map, req.Seed, req.SimVersion, req.Result, string(rounds), inputs, device, streak, req.Challenge)
	if err != nil {
		fmt.Fprintf(os.Stderr, "tank-tactics: save game: %v\n", err)
		ttError(w, http.StatusInternalServerError, "Couldn't save that battle.")
		return
	}
	db.Exec(`UPDATE tt_players SET streak = ?, best_streak = ?, runs_won = ? WHERE id = ?`, streak, best, runs, player)
	id, _ := res.LastInsertId()
	out := ttLoadMe(db, player)
	ttJSON(w, map[string]any{"id": id, "runComplete": runComplete, "streakBefore": me.Streak, "me": out})
}

type ttGameSummary struct {
	ID      int64    `json:"id"`
	Created string   `json:"created"`
	Mode    string   `json:"mode"`
	MyName  string   `json:"myName"`
	OppName string   `json:"oppName"`
	OppTags []string `json:"oppTags"`
	Map     string   `json:"map"`
	Result  string   `json:"result"`
	Rounds  []string `json:"rounds"`
	Streak  int      `json:"streakAfter"`
}

func ttListGames(w http.ResponseWriter, db *sql.DB, player string) {
	rows, err := db.Query(`SELECT id, created_at, mode, my_name, opp_name, COALESCE(opp_tags,''), map, result,
		COALESCE(rounds,'[]'), streak_after FROM tt_games WHERE player_id = ? ORDER BY id DESC LIMIT 100`, player)
	if err != nil {
		ttError(w, http.StatusInternalServerError, "Couldn't load your battles.")
		return
	}
	defer rows.Close()
	games := []ttGameSummary{}
	for rows.Next() {
		var g ttGameSummary
		var tags, rounds string
		rows.Scan(&g.ID, &g.Created, &g.Mode, &g.MyName, &g.OppName, &tags, &g.Map, &g.Result, &rounds, &g.Streak)
		g.OppTags = ttSplitTags(tags)
		json.Unmarshal([]byte(rounds), &g.Rounds)
		games = append(games, g)
	}
	ttJSON(w, map[string]any{"games": games})
}

// GET /tank-tactics/games/{id}: everything needed to replay one of the
// player's battles.
func handleTTGame(w http.ResponseWriter, r *http.Request) {
	player, db, ok := ttPlayer(w, r)
	if !ok {
		return
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		ttError(w, http.StatusBadRequest, "Bad battle.")
		return
	}
	var g struct {
		ttGameSummary
		Opp        string          `json:"opp"`
		Seed       uint32          `json:"seed"`
		SimVersion string          `json:"simVersion"`
		MyTactics  json.RawMessage `json:"myTactics,omitempty"`
		OppTactics json.RawMessage `json:"oppTactics,omitempty"`
		Inputs     json.RawMessage `json:"inputs,omitempty"`
	}
	var tags, rounds, myT, oppT, inputs string
	err = db.QueryRow(`SELECT id, created_at, mode, my_name, opp_name, COALESCE(opp_tags,''), map, result,
		COALESCE(rounds,'[]'), streak_after, opp, seed, sim_version, COALESCE(my_tactics,''), COALESCE(opp_tactics,''),
		COALESCE(inputs,'') FROM tt_games WHERE id = ? AND player_id = ?`, id, player).
		Scan(&g.ID, &g.Created, &g.Mode, &g.MyName, &g.OppName, &tags, &g.Map, &g.Result, &rounds, &g.Streak,
			&g.Opp, &g.Seed, &g.SimVersion, &myT, &oppT, &inputs)
	if err != nil {
		ttError(w, http.StatusNotFound, "That battle isn't in your history.")
		return
	}
	g.OppTags = ttSplitTags(tags)
	json.Unmarshal([]byte(rounds), &g.Rounds)
	if myT != "" {
		g.MyTactics = json.RawMessage(myT)
	}
	if oppT != "" {
		g.OppTactics = json.RawMessage(oppT)
	}
	if inputs != "" {
		g.Inputs = json.RawMessage(inputs)
	}
	ttJSON(w, g)
}

// ---------------------------------------------------------------- leaderboard

type ttBoardRow struct {
	Rank    int      `json:"rank"`
	Opp     string   `json:"opp"` // t:<build id>, for challenging it
	Player  string   `json:"player"`
	Tank    string   `json:"tank"`
	Tags    []string `json:"tags"`
	Defense ttRecord `json:"defense"` // battles it fought as someone else's opponent
	Rate    float64  `json:"rate"`    // defensive win rate, -1 when it hasn't defended yet
	Mine    bool     `json:"mine,omitempty"`
}

// handleTTLeaderboard lists every player's active tank, ranked by how well it
// defends: wins as an opponent first, then win rate. ?q= filters by player name.
func handleTTLeaderboard(w http.ResponseWriter, r *http.Request) {
	player, db, ok := ttPlayer(w, r)
	if !ok {
		return
	}
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if len(q) > 40 {
		q = q[:40]
	}
	q = strings.ToLower(q)
	rows, err := db.Query(`
		WITH board AS (
			SELECT p.id AS pid, b.id AS bid, b.name AS tank, COALESCE(b.tags,'') AS tags,
				COALESCE(SUM(g.result = 'loss'), 0) AS w,
				COALESCE(SUM(g.result = 'win'), 0) AS l,
				COALESCE(SUM(g.result = 'draw'), 0) AS d
			FROM tt_players p
			JOIN tt_builds b ON b.id = p.active_tank AND b.status = 'ok' AND b.first_word != ''
			LEFT JOIN tt_games g ON g.opp = 't:' || b.id
			GROUP BY p.id
		), ranked AS (
			SELECT *, RANK() OVER (ORDER BY w DESC, CAST(w AS REAL) / MAX(1, w + l + d) DESC, l ASC) AS rnk FROM board
		)
		SELECT rnk, pid, bid, tank, tags, w, l, d FROM ranked ORDER BY rnk, tank`)
	if err != nil {
		ttError(w, http.StatusInternalServerError, "Couldn't load the leaderboard.")
		return
	}
	defer rows.Close()
	out := []ttBoardRow{}
	for rows.Next() {
		var row ttBoardRow
		var pid, tags string
		var bid int64
		if rows.Scan(&row.Rank, &pid, &bid, &row.Tank, &tags, &row.Defense.W, &row.Defense.L, &row.Defense.D) != nil {
			continue
		}
		// Names live in the site-wide store, so the search happens here.
		row.Player, row.Opp = ttDisplayName(pid), "t:"+strconv.FormatInt(bid, 10)
		if q != "" && !strings.Contains(strings.ToLower(row.Player), q) {
			continue
		}
		row.Tags, row.Rate, row.Mine = ttSplitTags(tags), row.Defense.rate(), pid == player
		out = append(out, row)
		if len(out) == 100 {
			break
		}
	}
	ttJSON(w, map[string]any{"tanks": out})
}

// ttMigrateNames copies names players set in Tank Tactics before it shared the
// site-wide name over to that store, for players with no site-wide name yet.
// Runs at startup, after the analytics DB is open; harmless to repeat.
func ttMigrateNames(db *sql.DB) {
	rows, err := db.Query(`SELECT id, name FROM tt_players WHERE name NOT LIKE 'Player %'`)
	if err != nil {
		return
	}
	var pending [][2]string
	for rows.Next() {
		var id, name string
		if rows.Scan(&id, &name) == nil {
			pending = append(pending, [2]string{id, name})
		}
	}
	rows.Close()
	for _, p := range pending {
		if getPlayerName(p[0]) == "" {
			if _, _, err := savePlayerName(p[0], p[1]); err == nil {
				fmt.Printf("tank-tactics: moved %s's name to the site-wide name\n", p[0][:4])
			}
		}
	}
}

func registerTankTacticsPlayRoutes() {
	if db := ttOpenDB(); db != nil {
		ttMigrateNames(db)
	}
	http.HandleFunc("/tank-tactics/leaderboard", cors(handleTTLeaderboard))
	registerRoute("GET", "/tank-tactics/leaderboard", "Every player's active tank and its defensive record (?q= player name)")
	http.HandleFunc("/tank-tactics/me", cors(handleTTMe))
	registerRoute("GET", "/tank-tactics/me", "Tank Tactics player: name, streak, record, active tank (X-Player-ID)")
	registerRoute("POST", "/tank-tactics/me", "Rename the Tank Tactics player")
	http.HandleFunc("/tank-tactics/tanks", cors(handleTTTanks))
	registerRoute("GET", "/tank-tactics/tanks", "The player's tanks with their records")
	http.HandleFunc("/tank-tactics/tanks/{id}/activate", cors(handleTTActivate))
	registerRoute("POST", "/tank-tactics/tanks/{id}/activate", "Name a tank and make it the player's active tank")
	http.HandleFunc("/tank-tactics/opponent", cors(handleTTOpponent))
	registerRoute("GET", "/tank-tactics/opponent", "A random opponent (another player's active tank or a preset)")
	http.HandleFunc("/tank-tactics/games", cors(handleTTGames))
	registerRoute("GET", "/tank-tactics/games", "The player's recent battles")
	registerRoute("POST", "/tank-tactics/games", "Record a finished battle and update the streak")
	http.HandleFunc("/tank-tactics/games/{id}", cors(handleTTGame))
	registerRoute("GET", "/tank-tactics/games/{id}", "Replay data for one of the player's battles")
}
