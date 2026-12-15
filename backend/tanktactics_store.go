package main

import (
	"context"
	"database/sql"
	"fmt"
	"os"
	"strings"
	"sync"
	"time"
)

// Every AI build (successful or not) is saved to tank_tactics.db so the
// instructions, compiled Tactics, tags and API cost can be looked at later.

var (
	ttDBOnce sync.Once
	ttDB     *sql.DB
)

func ttOpenDB() *sql.DB {
	ttDBOnce.Do(func() {
		path := os.Getenv("TANK_TACTICS_DB")
		if path == "" {
			path = "tank_tactics.db"
		}
		db, err := sql.Open("sqlite", path)
		if err != nil {
			fmt.Fprintf(os.Stderr, "tank-tactics: open db: %v\n", err)
			return
		}
		db.Exec("PRAGMA journal_mode=WAL")
		db.Exec("PRAGMA busy_timeout=5000")
		_, err = db.Exec(`CREATE TABLE IF NOT EXISTS tt_builds (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			created_at TEXT NOT NULL,
			status TEXT NOT NULL,          -- ok | error
			error TEXT,
			name TEXT NOT NULL,
			first_word TEXT NOT NULL,
			second_word TEXT NOT NULL,
			instructions TEXT NOT NULL,
			word_count INTEGER NOT NULL,
			tactics TEXT,                  -- raw JSON from the model
			readable TEXT,                 -- one rule per line, plain English
			tags TEXT,                     -- comma separated
			api_calls INTEGER NOT NULL,
			input_tokens INTEGER NOT NULL,
			cache_write_tokens INTEGER NOT NULL,
			cache_read_tokens INTEGER NOT NULL,
			output_tokens INTEGER NOT NULL,
			cost_usd REAL NOT NULL,
			seconds REAL NOT NULL,
			ip_address TEXT,
			user_agent TEXT
		);
		CREATE INDEX IF NOT EXISTS idx_tt_builds_created ON tt_builds(created_at);`)
		if err != nil {
			fmt.Fprintf(os.Stderr, "tank-tactics: create table: %v\n", err)
			db.Close()
			return
		}
		// Columns added after the first version of the table.
		db.Exec(`ALTER TABLE tt_builds ADD COLUMN model TEXT`)
		db.Exec(`ALTER TABLE tt_builds ADD COLUMN effort TEXT`)
		db.Exec(`ALTER TABLE tt_builds ADD COLUMN player_id TEXT`)
		db.Exec(`CREATE INDEX IF NOT EXISTS idx_tt_builds_player ON tt_builds(player_id)`)
		ttCreatePlayTables(db)
		ttDB = db
	})
	return ttDB
}

// ttUsage adds up the tokens and cost of every Claude call in one build.
type ttUsage struct {
	mu                             sync.Mutex
	calls                          int
	in, cacheWrite, cacheRead, out int64
	cost                           float64
}

type ttUsageKey struct{}

func ttWithUsage(ctx context.Context, u *ttUsage) context.Context {
	return context.WithValue(ctx, ttUsageKey{}, u)
}

func ttAddUsage(ctx context.Context, in, cw, cr, out int64, cost float64) {
	u, _ := ctx.Value(ttUsageKey{}).(*ttUsage)
	if u == nil {
		return
	}
	u.mu.Lock()
	defer u.mu.Unlock()
	u.calls++
	u.in += in
	u.cacheWrite += cw
	u.cacheRead += cr
	u.out += out
	u.cost += cost
}

type ttBuildRecord struct {
	Status, Error, First, Second, Instructions, Tactics string
	Model, Effort, Player                               string
	Readable, Tags                                      []string
	Usage                                               *ttUsage
	Took                                                time.Duration
	IP, UA                                              string
}

// ttSaveBuild stores one build and returns its id (0 if it couldn't be saved).
func ttSaveBuild(b ttBuildRecord) int64 {
	db := ttOpenDB()
	if db == nil {
		return 0
	}
	u := b.Usage
	u.mu.Lock()
	defer u.mu.Unlock()
	res, err := db.Exec(`INSERT INTO tt_builds (created_at, status, error, name, first_word, second_word,
		instructions, word_count, tactics, readable, tags, api_calls, input_tokens, cache_write_tokens,
		cache_read_tokens, output_tokens, cost_usd, seconds, ip_address, user_agent, model, effort, player_id)
		VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		time.Now().UTC().Format(time.RFC3339), b.Status, b.Error, strings.TrimSpace(b.First+" "+b.Second), b.First, b.Second,
		b.Instructions, len(strings.Fields(b.Instructions)), b.Tactics, strings.Join(b.Readable, "\n"),
		strings.Join(b.Tags, ","), u.calls, u.in, u.cacheWrite, u.cacheRead, u.out, u.cost,
		b.Took.Seconds(), b.IP, b.UA, b.Model, b.Effort, b.Player)
	if err != nil {
		fmt.Fprintf(os.Stderr, "tank-tactics: save build: %v\n", err)
		return 0
	}
	id, _ := res.LastInsertId()
	return id
}
