package main

// ---------------------------------------------------------------------------
// Party game metrics: what people wrote, what they picked, and how it went.
//
// POST /party/results {room, key, ...one finished game}   the big screen reports
// GET  /party/stats?days=30                               totals (auth required)
//
// Only the page that owns a live relay room may report. No names, phone ids or
// IP addresses are stored. A party is a random id, so a retry can't count twice.
// ---------------------------------------------------------------------------

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	partyMaxReport    = 96 << 10
	partyGamesPerDay  = 2000
	partyPromptsShown = 300
)

var partyIDRe = regexp.MustCompile(`^[a-z0-9]{1,24}$`)

var partyStore struct {
	sync.Mutex
	db *sql.DB
}

// partyDB opens party.db on first use. A failure isn't remembered.
func partyDB() *sql.DB {
	partyStore.Lock()
	defer partyStore.Unlock()
	if partyStore.db != nil {
		return partyStore.db
	}
	path := os.Getenv("PARTY_DB")
	if path == "" {
		path = "party.db"
	}
	db, err := sql.Open("sqlite", path+"?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)")
	if err == nil {
		_, err = db.Exec(`CREATE TABLE IF NOT EXISTS party_games (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			created_at TEXT NOT NULL,
			party TEXT NOT NULL,
			round INTEGER NOT NULL,
			rounds INTEGER NOT NULL,
			game TEXT NOT NULL,
			players INTEGER NOT NULL,
			humans INTEGER NOT NULL,
			seconds REAL NOT NULL,
			votes TEXT NOT NULL,            -- JSON {game offered: votes from people}
			UNIQUE (party, round)
		);
		CREATE INDEX IF NOT EXISTS idx_party_games_created ON party_games(created_at);
		CREATE TABLE IF NOT EXISTS party_toys (
			game_id INTEGER NOT NULL REFERENCES party_games(id),
			cpu INTEGER NOT NULL,
			class TEXT NOT NULL,
			side TEXT NOT NULL,             -- one-sided games: which side; otherwise empty
			team INTEGER NOT NULL,          -- -1 when there are no teams
			place INTEGER NOT NULL,         -- 1 is best, ties share
			win REAL NOT NULL,              -- 1, 0, or a share of a tie
			fair REAL NOT NULL,             -- the win an average toy would get here
			beat REAL NOT NULL,             -- share of opponents finished ahead of; 0.5 is average
			result TEXT NOT NULL,           -- the number on screen at the end
			prompt TEXT NOT NULL,
			source TEXT NOT NULL,           -- claude | offline | blank | cpu
			summary TEXT NOT NULL,
			spec TEXT NOT NULL,
			lock_seconds REAL               -- null: time ran out
		);
		CREATE INDEX IF NOT EXISTS idx_party_toys_game ON party_toys(game_id);`)
	}
	if err != nil {
		fmt.Fprintf(os.Stderr, "party: open db: %v\n", err)
		if db != nil {
			db.Close()
		}
		return nil
	}
	partyStore.db = db
	return db
}

type partyToy struct {
	CPU     bool            `json:"cpu"`
	Class   string          `json:"class"`
	Side    string          `json:"side"`
	Team    int             `json:"team"`
	Place   int             `json:"place"`
	Result  string          `json:"result"`
	Prompt  string          `json:"prompt"`
	Source  string          `json:"source"`
	Summary string          `json:"summary"`
	Spec    json.RawMessage `json:"spec"`
	Lock    *float64        `json:"lock"`

	win, fair, beat float64
}

type partyReport struct {
	Room, Key, Party, Game string
	Round, Rounds          int
	Seconds                float64
	Votes                  map[string]int
	Toys                   []partyToy
}

// partyScoreToys works out wins from the places alone.
func partyScoreToys(toys []partyToy) {
	if toys[0].Team >= 0 {
		top := map[int]bool{}
		for _, t := range toys {
			if t.Place == 1 {
				top[t.Team] = true
			}
		}
		for i := range toys {
			t := &toys[i]
			t.fair = 0.5
			if len(top) > 1 {
				t.win = 0.5
			} else if t.Place == 1 {
				t.win = 1
			}
			t.beat = t.win
		}
		return
	}
	first := 0
	for _, t := range toys {
		if t.Place == 1 {
			first++
		}
	}
	for i := range toys {
		t := &toys[i]
		t.fair = 1 / float64(len(toys))
		if t.Place == 1 {
			t.win = 1 / float64(first)
		}
		for j, o := range toys {
			if i != j && o.Place > t.Place {
				t.beat++
			} else if i != j && o.Place == t.Place {
				t.beat += 0.5
			}
		}
		t.beat /= float64(len(toys) - 1)
	}
}

func partyCheckReport(rep *partyReport) bool {
	if !partyIDRe.MatchString(rep.Party) || !partyIDRe.MatchString(rep.Game) || rep.Round < 1 || rep.Round > 50 ||
		rep.Rounds < rep.Round || rep.Rounds > 50 || rep.Seconds < 0 || rep.Seconds > 3600 ||
		len(rep.Toys) < 2 || len(rep.Toys) > 10 || len(rep.Votes) > 10 {
		return false
	}
	for g, n := range rep.Votes {
		if !partyIDRe.MatchString(g) || n < 0 || n > 10 {
			return false
		}
	}
	winners := 0
	for i := range rep.Toys {
		t := &rep.Toys[i]
		if !partyIDRe.MatchString(t.Class) || (t.Side != "" && !partyIDRe.MatchString(t.Side)) ||
			t.Team < -1 || t.Team > 1 || (t.Team < 0) != (rep.Toys[0].Team < 0) || t.Place < 1 || t.Place > len(rep.Toys) ||
			!ttContains([]string{"claude", "offline", "blank", "cpu"}, t.Source) || len(t.Spec) > 8<<10 {
			return false
		}
		if t.Place == 1 {
			winners++
		}
		line := func(s string, max int) string {
			return strings.ToValidUTF8(cleanText(strings.Join(strings.Fields(s), " "), max), "")
		}
		t.Prompt, t.Summary, t.Result = line(t.Prompt, partyMaxChars*4), line(t.Summary, 600), line(t.Result, 60)
	}
	return winners > 0
}

func handlePartyResults(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		ttError(w, http.StatusMethodNotAllowed, "POST only")
		return
	}
	var rep partyReport
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, partyMaxReport)).Decode(&rep); err != nil {
		ttError(w, http.StatusBadRequest, "Bad request.")
		return
	}
	if !motionOwnsRoom(rep.Room, rep.Key) {
		ttError(w, http.StatusForbidden, "Not a room owner.")
		return
	}
	if !partyCheckReport(&rep) {
		ttError(w, http.StatusBadRequest, "Bad report.")
		return
	}
	db := partyDB()
	if db == nil {
		ttError(w, http.StatusServiceUnavailable, "Not saved.")
		return
	}
	var today int
	if err := db.QueryRow(`SELECT COUNT(*) FROM party_games WHERE created_at >= ?`, time.Now().UTC().Format("2006-01-02")).Scan(&today); err != nil || today >= partyGamesPerDay {
		ttError(w, http.StatusServiceUnavailable, "Not saved.")
		return
	}
	if err := partySave(db, &rep, time.Now()); err != nil {
		fmt.Fprintf(os.Stderr, "party: save results: %v\n", err)
		ttError(w, http.StatusInternalServerError, "Not saved.")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true})
}

func partySave(db *sql.DB, rep *partyReport, now time.Time) error {
	partyScoreToys(rep.Toys)
	humans := 0
	for _, t := range rep.Toys {
		if !t.CPU {
			humans++
		}
	}
	if rep.Votes == nil {
		rep.Votes = map[string]int{}
	}
	votes, _ := json.Marshal(rep.Votes)
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	res, err := tx.Exec(`INSERT OR IGNORE INTO party_games (created_at, party, round, rounds, game, players, humans, seconds, votes)
		VALUES (?,?,?,?,?,?,?,?,?)`, now.UTC().Format(time.RFC3339), rep.Party, rep.Round, rep.Rounds, rep.Game, len(rep.Toys), humans, rep.Seconds, string(votes))
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil // a retry of one already saved
	}
	id, err := res.LastInsertId()
	if err != nil {
		return err
	}
	for _, t := range rep.Toys {
		if _, err := tx.Exec(`INSERT INTO party_toys (game_id, cpu, class, side, team, place, win, fair, beat, result, prompt, source, summary, spec, lock_seconds)
			VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, t.CPU, t.Class, t.Side, t.Team, t.Place, t.win, t.fair, t.beat, t.Result, t.Prompt, t.Source, t.Summary, string(t.Spec), t.Lock); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// partyTally is how often something was played and how well it did.
type partyTally struct {
	Game   string  `json:"game"`
	Side   string  `json:"side,omitempty"`
	Key    string  `json:"key"`
	Played int     `json:"played"`
	Won    float64 `json:"won"`
	Fair   float64 `json:"fair"` // wins an average toy would have had
	Beat   float64 `json:"beat"` // mean share of opponents beaten
}

type partyTallies map[string]*partyTally

func (m partyTallies) add(game, side, key string, win, fair, beat float64) {
	id := game + "\x00" + side + "\x00" + key
	t := m[id]
	if t == nil {
		t = &partyTally{Game: game, Side: side, Key: key}
		m[id] = t
	}
	t.Played++
	t.Won += win
	t.Fair += fair
	t.Beat += beat
}

func (m partyTallies) list() []partyTally {
	out := make([]partyTally, 0, len(m))
	for _, t := range m {
		c := *t
		c.Beat /= float64(c.Played)
		out = append(out, c)
	}
	sort.Slice(out, func(i, j int) bool {
		a, b := out[i], out[j]
		if a.Game != b.Game {
			return a.Game < b.Game
		}
		if a.Side != b.Side {
			return a.Side < b.Side
		}
		if a.Beat != b.Beat {
			return a.Beat > b.Beat
		}
		return a.Key < b.Key
	})
	return out
}

type partyGameTally struct {
	Game    string  `json:"game"`
	Played  int     `json:"played"`
	Seconds float64 `json:"seconds"`
	Offered int     `json:"offered"`
	Votes   int     `json:"votes"`
	Cast    int     `json:"cast"` // all votes in the ballots it was on
}

type partyPrompt struct {
	At      string   `json:"at"`
	Game    string   `json:"game"`
	Side    string   `json:"side,omitempty"`
	Class   string   `json:"class"`
	Players int      `json:"players"`
	Place   int      `json:"place"`
	Team    bool     `json:"team"`
	Win     float64  `json:"win"`
	Result  string   `json:"result"`
	Prompt  string   `json:"prompt"`
	Source  string   `json:"source"`
	Summary string   `json:"summary"`
	Lock    *float64 `json:"lock"`
}

func handlePartyStats(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		ttError(w, http.StatusMethodNotAllowed, "GET only")
		return
	}
	if !validateToken(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")) {
		ttError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	db := partyDB()
	if db == nil {
		ttError(w, http.StatusServiceUnavailable, "No database.")
		return
	}
	days, _ := strconv.Atoi(r.URL.Query().Get("days"))
	if days < 1 || days > 3650 {
		days = 3650
	}
	out, err := partyStats(db, time.Now().AddDate(0, 0, -days))
	if err != nil {
		fmt.Fprintf(os.Stderr, "party: stats: %v\n", err)
		ttError(w, http.StatusInternalServerError, "Query failed.")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(out)
}

func partyStats(db *sql.DB, since time.Time) (map[string]any, error) {
	from := since.UTC().Format(time.RFC3339)
	rows, err := db.Query(`SELECT party, game, seconds, votes FROM party_games WHERE created_at >= ?`, from)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	games, parties, played := map[string]*partyGameTally{}, map[string]bool{}, 0
	at := func(id string) *partyGameTally {
		if games[id] == nil {
			games[id] = &partyGameTally{Game: id}
		}
		return games[id]
	}
	for rows.Next() {
		var party, game, votes string
		var secs float64
		if err := rows.Scan(&party, &game, &secs, &votes); err != nil {
			return nil, err
		}
		parties[party] = true
		played++
		at(game).Played++
		at(game).Seconds += secs
		ballot, cast := map[string]int{}, 0
		json.Unmarshal([]byte(votes), &ballot)
		for _, n := range ballot {
			cast += n
		}
		if cast > 0 {
			for id, n := range ballot {
				g := at(id)
				g.Offered++
				g.Votes += n
				g.Cast += cast
			}
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	gameList := []partyGameTally{}
	for _, g := range games {
		if g.Played > 0 {
			g.Seconds /= float64(g.Played)
		}
		gameList = append(gameList, *g)
	}
	sort.Slice(gameList, func(i, j int) bool {
		if gameList[i].Played != gameList[j].Played {
			return gameList[i].Played > gameList[j].Played
		}
		return gameList[i].Game < gameList[j].Game
	})

	toys, err := db.Query(`SELECT g.created_at, g.game, g.players, t.cpu, t.class, t.side, t.team, t.place, t.win, t.fair, t.beat,
		t.result, t.prompt, t.source, t.summary, t.spec, t.lock_seconds
		FROM party_toys t JOIN party_games g ON g.id = t.game_id WHERE g.created_at >= ? ORDER BY g.id DESC, t.place`, from)
	if err != nil {
		return nil, err
	}
	defer toys.Close()
	people, cpus, moves, sources, ideas := partyTallies{}, partyTallies{}, partyTallies{}, partyTallies{}, partyTallies{}
	prompts, humans := []partyPrompt{}, 0
	for toys.Next() {
		var p partyPrompt
		var cpu bool
		var team int
		var fair, beat float64
		var spec string
		var lock sql.NullFloat64
		if err := toys.Scan(&p.At, &p.Game, &p.Players, &cpu, &p.Class, &p.Side, &team, &p.Place, &p.Win, &fair, &beat,
			&p.Result, &p.Prompt, &p.Source, &p.Summary, &spec, &lock); err != nil {
			return nil, err
		}
		if cpu {
			cpus.add(p.Game, p.Side, p.Class, p.Win, fair, beat)
			ideas.add(p.Game, p.Side, p.Prompt, p.Win, fair, beat)
			continue
		}
		humans++
		people.add(p.Game, p.Side, p.Class, p.Win, fair, beat)
		sources.add("", "", p.Source, p.Win, fair, beat)
		var s struct{ Favor []string }
		json.Unmarshal([]byte(spec), &s)
		for _, a := range s.Favor {
			moves.add(p.Game, p.Side, a, p.Win, fair, beat)
		}
		if p.Prompt != "" && len(prompts) < partyPromptsShown {
			p.Team = team >= 0
			if lock.Valid {
				p.Lock = &lock.Float64
			}
			prompts = append(prompts, p)
		}
	}
	if err := toys.Err(); err != nil {
		return nil, err
	}
	return map[string]any{"parties": len(parties), "games_played": played, "people_toys": humans, "games": gameList,
		"classes": people.list(), "cpu_classes": cpus.list(), "moves": moves.list(), "sources": sources.list(), "ideas": ideas.list(), "prompts": prompts}, nil
}

func registerPartyStatsRoutes() {
	http.HandleFunc("/party/results", cors(handlePartyResults))
	registerRoute("POST", "/party/results", "Save one finished party game for the stats (room owners only)")
	http.HandleFunc("/party/stats", cors(handlePartyStats))
	registerRoute("GET", "/party/stats", "Party game stats: classes, plans, win rates (auth required)")
}
