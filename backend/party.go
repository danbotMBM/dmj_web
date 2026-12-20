package main

// ---------------------------------------------------------------------------
// Party game: turns a player's coaching into a spec for their AI toy.
//
// POST /party/compile {room, key, game, class, color, text} -> {spec}
//
// Only the page that owns a live relay room may ask (it proves it with the room
// key). The prompt and the JSON schema for each game come from the game's own
// code (games/party/engine/compiler-cli.mjs). Numeric ranges can't be expressed
// in the schema, so the page clamps the result (validateSpec in brain.js). The
// page has an offline reader to fall back on, so every failure here is survivable.
// ---------------------------------------------------------------------------

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/anthropics/anthropic-sdk-go/v2"
	"github.com/anthropics/anthropic-sdk-go/v2/option"
)

const (
	partyDefaultModel = "claude-haiku-5-5"
	partyMaxChars     = 600
	partyPerRoomHour  = 150 // 10 players, 7 games, twice over
	partyPerDay       = 3000
	partyTimeout      = 14 * time.Second // the page gives up at 12 s
)

// orderedSchema keeps each part of a JSON schema as the raw text the game wrote.
// Go maps come out with sorted keys, and the model fills fields in schema order:
// sorted, it had to pick an order's action before its condition, and some
// replies came back as empty placeholders.
type orderedSchema map[string]json.RawMessage

func (s orderedSchema) params() map[string]any {
	out := make(map[string]any, len(s))
	for k, v := range s {
		out[k] = v
	}
	return out
}

type partyGame struct {
	System  string        `json:"system"`
	Schema  orderedSchema `json:"schema"`
	Classes []string      `json:"classes"`
}

var party = struct {
	sync.Mutex
	ready   bool
	games   map[string]partyGame
	client  anthropic.Client
	rooms   map[string][]time.Time
	day     string
	dayUsed int
	slots   chan struct{}
}{rooms: map[string][]time.Time{}, slots: make(chan struct{}, 20)}

func partyDir() string {
	if d := os.Getenv("PARTY_DIR"); d != "" {
		return d
	}
	return filepath.Join("..", "games", "party")
}

func partyModel() string {
	if m := os.Getenv("PARTY_MODEL"); m != "" {
		return m
	}
	return partyDefaultModel
}

// partySetup loads the prompts and the API key on first use. A failure isn't remembered.
func partySetup() error {
	party.Lock()
	defer party.Unlock()
	if party.ready {
		return nil
	}
	key, err := ttAPIKey()
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), ttNodeTimeout)
	defer cancel()
	out, err := exec.CommandContext(ctx, ttNodeBin(), "--no-warnings", filepath.Join(partyDir(), "engine", "compiler-cli.mjs")).Output()
	if err != nil {
		return fmt.Errorf("compiler-cli: %w", err)
	}
	games := map[string]partyGame{}
	if err := json.Unmarshal(out, &games); err != nil {
		return err
	}
	party.games = games
	party.client = anthropic.NewClient(option.WithAPIKey(key), option.WithRequestTimeout(partyTimeout), option.WithMaxRetries(1))
	party.ready = true
	return nil
}

// partyAllow applies the per-room and daily caps, counting the call if allowed.
func partyAllow(room string, now time.Time) bool {
	party.Lock()
	defer party.Unlock()
	if d := now.Format("2006-01-02"); d != party.day {
		party.day, party.dayUsed = d, 0
		party.rooms = map[string][]time.Time{}
	}
	recent := party.rooms[room][:0]
	for _, t := range party.rooms[room] {
		if now.Sub(t) < time.Hour {
			recent = append(recent, t)
		}
	}
	if len(recent) >= partyPerRoomHour || party.dayUsed >= partyPerDay {
		party.rooms[room] = recent
		return false
	}
	party.rooms[room] = append(recent, now)
	party.dayUsed++
	return true
}

func partyCompile(ctx context.Context, g partyGame, class, color, text string) (json.RawMessage, error) {
	text = strings.NewReplacer("<coaching>", "", "</coaching>", "").Replace(text)
	msg, err := party.client.Messages.New(ctx, anthropic.MessageNewParams{
		Model:     anthropic.Model(partyModel()),
		MaxTokens: 4000,
		System:    []anthropic.TextBlockParam{{Text: g.System, CacheControl: anthropic.NewCacheControlEphemeralParam()}},
		Messages: []anthropic.MessageParam{anthropic.NewUserMessage(anthropic.NewTextBlock(
			fmt.Sprintf("My toy is %s and its class is %s.\n<coaching>\n%s\n</coaching>", color, class, text)))},
		OutputConfig: anthropic.OutputConfigParam{
			Effort: anthropic.OutputConfigEffortLow,
			Format: anthropic.JSONOutputFormatParam{Schema: g.Schema.params()},
		},
	})
	if err != nil {
		return nil, err
	}
	if msg.StopReason != anthropic.StopReasonEndTurn {
		return nil, fmt.Errorf("stopped early: %s", msg.StopReason)
	}
	var b strings.Builder
	for _, block := range msg.Content {
		if t, ok := block.AsAny().(anthropic.TextBlock); ok {
			b.WriteString(t.Text)
		}
	}
	if !json.Valid([]byte(b.String())) {
		return nil, errors.New("reply was not JSON")
	}
	return json.RawMessage(b.String()), nil
}

func handlePartyCompile(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		ttError(w, http.StatusMethodNotAllowed, "POST only")
		return
	}
	var req struct{ Room, Key, Game, Class, Color, Text string }
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<10)).Decode(&req); err != nil {
		ttError(w, http.StatusBadRequest, "Bad request.")
		return
	}
	if !motionOwnsRoom(req.Room, req.Key) {
		ttError(w, http.StatusForbidden, "Not a room owner.")
		return
	}
	text := strings.TrimSpace(req.Text)
	if text == "" || len(text) > partyMaxChars*4 {
		ttError(w, http.StatusBadRequest, "Bad instructions.")
		return
	}
	if err := partySetup(); err != nil {
		fmt.Fprintf(os.Stderr, "party: setup: %v\n", err)
		ttError(w, http.StatusServiceUnavailable, "Compiler unavailable.")
		return
	}
	g, ok := party.games[req.Game]
	if !ok || !ttContains(g.Classes, req.Class) || !partyColorOK(req.Color) {
		ttError(w, http.StatusBadRequest, "Unknown game or class.")
		return
	}
	if !partyAllow(strings.ToUpper(req.Room), time.Now()) {
		ttError(w, http.StatusTooManyRequests, "Too many builds.")
		return
	}
	select {
	case party.slots <- struct{}{}:
		defer func() { <-party.slots }()
	default:
		ttError(w, http.StatusServiceUnavailable, "Busy.")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), partyTimeout)
	defer cancel()
	start := time.Now()
	spec, err := partyCompile(ctx, g, req.Class, req.Color, text)
	if err != nil {
		fmt.Fprintf(os.Stderr, "party: compile %s: %v\n", req.Game, err)
		ttError(w, http.StatusBadGateway, "Compile failed.")
		return
	}
	fmt.Printf("party: compiled %s in %s\n", req.Game, time.Since(start).Round(10*time.Millisecond))
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"spec": spec})
}

// partyColorOK: a player color is a short lowercase word.
func partyColorOK(c string) bool {
	if len(c) < 3 || len(c) > 10 {
		return false
	}
	for _, r := range c {
		if r < 'a' || r > 'z' {
			return false
		}
	}
	return true
}

func registerPartyRoutes() {
	http.HandleFunc("/party/compile", cors(handlePartyCompile))
	registerRoute("POST", "/party/compile", "Turn party-game coaching into AI settings (Claude)")
}
