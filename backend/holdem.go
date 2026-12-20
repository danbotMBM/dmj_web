package main

import (
	"bufio"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math/big"
	"math/bits"
	mrand "math/rand"
	"net/http"
	"os"
	"sort"
	"strings"
	"sync"
	"time"
)

// ---------------------------------------------------------------------------
// Word Hold'em — a Texas Hold'em style word game played with letter tiles.
// Single shared table, max 6 seats, overflow players wait in a queue.
// State is in-memory only; a restart resets the table (casual game).
// Clients drive the UI by polling GET /holdem/state (~1s).
// ---------------------------------------------------------------------------

const (
	holdemWordsFile = "holdem_words.txt"
	maxSeats        = 10
	holeTiles       = 4 // private tiles per player
	streetTiles     = 2 // shared tiles per reveal
	communityTiles  = 3 * streetTiles
	maxWordLen      = holeTiles + communityTiles
	startingChips   = 100
	smallBlind      = 1
	bigBlind        = 2
	turnSeconds     = 60 // per-turn betting timer (+50% to allow time to compose a word)
	submitSeconds   = 20 // showdown window for players to finalize their word
	handOverSeconds = 8  // pause to show showdown results
	disconnectGrace = 15 * time.Second
)

// Phases of a hand.
const (
	phaseWaiting        = "WAITING"         // fewer than 2 players — can't start
	phaseReady          = "READY"           // enough players; waiting for someone to start
	phaseBetPreflop     = "BET_PREFLOP"     // after hole tiles dealt
	phaseBetFlop        = "BET_FLOP"        // after first 2 community tiles
	phaseBetTurn        = "BET_TURN"        // after next 2 community tiles
	phaseBetRiver       = "BET_RIVER"       // after final 2 community tiles
	phaseShowdownSubmit = "SHOWDOWN_SUBMIT" // contenders finalize their word (timed)
	phaseShowdown       = "SHOWDOWN"        // results shown, brief pause
)

// ---------------------------------------------------------------------------
// Tiles
// ---------------------------------------------------------------------------

type Tile struct {
	Letter string `json:"letter"` // "A".."Z", or "" for a blank
	Points int    `json:"points"`
	Blank  bool   `json:"blank"`
}

// Custom letter distribution, minus blanks (99 tiles).
type letterSpec struct {
	letter string
	points int
	count  int
}

var letterSpecs = []letterSpec{
	{"A", 2, 9}, {"B", 4, 2}, {"C", 4, 2}, {"D", 3, 4}, {"E", 2, 12},
	{"F", 5, 2}, {"G", 3, 3}, {"H", 5, 2}, {"I", 2, 9}, {"J", 7, 1},
	{"K", 6, 2}, {"L", 2, 4}, {"M", 4, 2}, {"N", 2, 6}, {"O", 2, 8},
	{"P", 3, 2}, {"Q", 9, 1}, {"R", 2, 6}, {"S", 2, 4}, {"T", 2, 6},
	{"U", 2, 4}, {"V", 5, 2}, {"W", 5, 2}, {"X", 7, 1}, {"Y", 5, 2},
	{"Z", 9, 1},
}

func newBag() []Tile {
	var bag []Tile
	for _, s := range letterSpecs {
		for i := 0; i < s.count; i++ {
			bag = append(bag, Tile{Letter: s.letter, Points: s.points})
		}
	}
	mrand.Shuffle(len(bag), func(i, j int) { bag[i], bag[j] = bag[j], bag[i] })
	return bag
}

// ---------------------------------------------------------------------------
// Players & table
// ---------------------------------------------------------------------------

type Player struct {
	ID       string
	Name     string
	Seat     int // index into Table.Players, or -1 when queued
	Chips    int
	Hole     []Tile
	Bet      int // chips committed this betting round
	Total    int // chips committed over the whole hand (decides side pots)
	Folded   bool
	AllIn    bool
	HasActed bool // acted at least once in the current betting round
	InHand   bool // dealt into the current hand
	LastSeen time.Time
	// Key identifies the player to other clients. Unlike ID, it isn't a secret.
	Key int
	// LastAction describes their latest action this round, e.g. "Calls 4".
	LastAction string
	// Done means they've finished their word during the showdown window.
	Done bool
	// Disconnected is set when the player misses the heartbeat grace. They stay
	// seated through the current hand (folded) and are evicted once it ends.
	Disconnected bool

	// The player's chosen word for the current hand. We keep the highest-scoring
	// valid word they submit (ties replace). Empty means none submitted yet.
	SubmittedWord  string
	SubmittedScore int

	// CPU players are driven server-side by the game loop. Difficulty is one of
	// cpuLow / cpuMedium / cpuHigh (see holdem_cpu.go).
	IsCPU      bool
	Difficulty string
}

// showdownEntry is one player's result at showdown. Folded players are included
// (with Folded=true) so their submitted word is still revealed, but they're
// ineligible to win.
type showdownEntry struct {
	Key    int          `json:"key"` // matches the player's seat key
	Name   string       `json:"name"`
	Word   string       `json:"word"`
	Score  int          `json:"score"`
	Hole   []Tile       `json:"hole"`
	Won    bool         `json:"won"`
	Amount int          `json:"amount"` // chips collected from the pot
	Folded bool         `json:"folded"`
	Play   *bestPlayDTO `json:"play"` // best play spelled out in tiles
}

type handResult struct {
	Entries   []showdownEntry `json:"entries"`
	Community []Tile          `json:"community"`
	Pot       int             `json:"pot"`
	WinnerMsg string          `json:"winnerMsg"`
}

type Table struct {
	mu sync.Mutex

	Phase     string
	Players   [maxSeats]*Player
	Queue     []*Player
	Community []Tile
	bag       []Tile

	Pot        int
	CurrentBet int // highest Bet committed this round
	MinRaise   int // minimum raise increment
	Button     int // dealer seat
	Acting     int // seat whose turn it is (-1 if none)

	Deadline   time.Time // turn timer or hand-over timer
	LastResult *handResult

	// Event counters so clients can play sound effects. ActionSeq increments on
	// each betting action (with the action's type); DealSeq increments whenever
	// tiles are dealt (hand start or a community reveal).
	ActionSeq      int
	LastActionType string
	DealSeq        int
	HandSeq        int // increments each hand
	nextKey        int

	// leftTotals holds what players who left mid-hand had put in the pot.
	leftTotals []int

	// Past holds chip totals for players who've been kicked from the table so
	// they can rejoin (within pastPlayerTTL) and pick up where they left off.
	Past map[string]*PastPlayer
}

// PastPlayer is the slice of state we hold onto after a player leaves so they
// can resume with their previous chip count on rejoin.
type PastPlayer struct {
	Name     string
	Chips    int
	LastSeen time.Time
}

const pastPlayerTTL = time.Hour

var table = &Table{Phase: phaseWaiting, Acting: -1, Past: map[string]*PastPlayer{}}

// ---------------------------------------------------------------------------
// Word list & best-word scoring
// ---------------------------------------------------------------------------

// wordSigs maps a sorted-letter signature (e.g. "AET") to an example word with
// those letters, so any anagram subset of tiles can be validated in O(1).
var wordSigs = map[string]string{}

// holdemWordSet holds every accepted word (exact spelling). Player submissions
// are checked against this — unlike wordSigs, which only matches anagrams.
var holdemWordSet = map[string]bool{}

// holdemWordsBlob is the newline-joined word list served to clients so they can
// validate and score words instantly as the player types (the server still has
// final authority on submit).
var holdemWordsBlob []byte

// letterPoints maps A..Z (index 0..25) to its Scrabble point value, derived from
// letterSpecs. A word's score is the sum of its letters' points.
var letterPoints [26]int

// holdemLettersBlob is the letter distribution (letter, points, count) served to
// clients so the UI's "letter values" reference and the client-side scoring
// share a single source of truth with letterSpecs — no duplicated tables.
var holdemLettersBlob []byte

func initLetterPoints() {
	for _, s := range letterSpecs {
		letterPoints[s.letter[0]-'A'] = s.points
	}

	type letterInfo struct {
		Letter string `json:"letter"`
		Points int    `json:"points"`
		Count  int    `json:"count"`
	}
	infos := make([]letterInfo, len(letterSpecs))
	for i, s := range letterSpecs {
		infos[i] = letterInfo{s.letter, s.points, s.count}
	}
	holdemLettersBlob, _ = json.Marshal(infos)
}

// scoreWord returns the total point value of an (uppercase A–Z) word.
func scoreWord(word string) int {
	s := 0
	for i := 0; i < len(word); i++ {
		c := word[i]
		if c < 'A' || c > 'Z' {
			return 0
		}
		s += letterPoints[c-'A']
	}
	return s
}

// sigFromCounts builds the canonical signature for a letter-count histogram:
// each letter repeated count times, in A–Z order.
func sigFromCounts(counts [26]int) string {
	var b strings.Builder
	for c := 0; c < 26; c++ {
		for k := 0; k < counts[c]; k++ {
			b.WriteByte(byte('A' + c))
		}
	}
	return b.String()
}

func loadHoldemWords() {
	initLetterPoints()

	f, err := os.Open(holdemWordsFile)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to open holdem words file: %v\n", err)
		return
	}
	defer f.Close()

	count := 0
	var blob strings.Builder
	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		w := strings.ToUpper(strings.TrimSpace(scanner.Text()))
		if len(w) < 2 || len(w) > maxWordLen {
			continue
		}
		var counts [26]int
		ok := true
		for i := 0; i < len(w); i++ {
			if w[i] < 'A' || w[i] > 'Z' {
				ok = false
				break
			}
			counts[w[i]-'A']++
		}
		if !ok {
			continue
		}
		sig := sigFromCounts(counts)
		// Keep the shortest example word per signature for tidy display.
		if ex, seen := wordSigs[sig]; !seen || len(w) < len(ex) {
			wordSigs[sig] = w
		}
		if !holdemWordSet[w] {
			holdemWordSet[w] = true
			blob.WriteString(w)
			blob.WriteByte('\n')
		}
		count++
	}
	holdemWordsBlob = []byte(blob.String())
	fmt.Printf("Loaded %d holdem words (%d distinct words, %d distinct anagrams)\n",
		count, len(holdemWordSet), len(wordSigs))
}

// canForm reports whether `word` (uppercase A–Z) can be spelled using the letters
// available in hole + community tiles (a multiset subset check).
func canForm(word string, hole, community []Tile) bool {
	var avail, need [26]int
	for _, t := range hole {
		if t.Letter != "" {
			avail[t.Letter[0]-'A']++
		}
	}
	for _, t := range community {
		if t.Letter != "" {
			avail[t.Letter[0]-'A']++
		}
	}
	for i := 0; i < len(word); i++ {
		c := word[i]
		if c < 'A' || c > 'Z' {
			return false
		}
		need[c-'A']++
	}
	for i := 0; i < 26; i++ {
		if need[i] > avail[i] {
			return false
		}
	}
	return true
}

// validateWord normalizes a raw submission and checks it: 2–10 letters, all A–Z,
// in the dictionary, and formable from the player's tiles. It returns the
// normalized word, its score, and an error describing the first failed rule.
func validateWord(raw string, hole, community []Tile) (string, int, error) {
	word := strings.ToUpper(strings.TrimSpace(raw))
	if len(word) < 2 {
		return "", 0, fmt.Errorf("word must be at least 2 letters")
	}
	if len(word) > maxWordLen {
		return "", 0, fmt.Errorf("word too long")
	}
	for i := 0; i < len(word); i++ {
		if word[i] < 'A' || word[i] > 'Z' {
			return "", 0, fmt.Errorf("letters only")
		}
	}
	if !holdemWordSet[word] {
		return "", 0, fmt.Errorf("not in the word list")
	}
	if !canForm(word, hole, community) {
		return "", 0, fmt.Errorf("you don't have the tiles for that")
	}
	return word, scoreWord(word), nil
}

// solveTiles finds the single highest-scoring valid word formable from `tiles`.
// It returns the chosen word-subset (a bitmask over `tiles`, at most one), an
// example word for every subset (`wword[sub]`), and the word's score (the sum of
// the point values of the tiles it uses). Ties on score prefer the longer word.
func solveTiles(tiles []Tile) (subsets []int, wword []string, score int) {
	n := len(tiles)
	if n == 0 {
		return nil, nil, 0
	}
	full := (1 << n) - 1

	wword = make([]string, 1<<n)
	bestMask := -1
	bestScore := -1
	for mask := 1; mask <= full; mask++ {
		if bits.OnesCount(uint(mask)) < 2 {
			continue // single tiles and the empty set aren't words
		}
		var counts [26]int
		sc := 0
		for i := 0; i < n; i++ {
			if mask&(1<<i) != 0 {
				counts[tiles[i].Letter[0]-'A']++
				sc += tiles[i].Points
			}
		}
		ex, ok := wordSigs[sigFromCounts(counts)]
		if !ok {
			continue
		}
		wword[mask] = ex
		if sc > bestScore || (sc == bestScore && bestMask >= 0 && len(ex) > len(wword[bestMask])) {
			bestScore = sc
			bestMask = mask
		}
	}

	if bestMask < 0 {
		return nil, wword, 0
	}
	return []int{bestMask}, wword, bestScore
}

// wordCandidate is one playable word (an example per anagram) and its score.
type wordCandidate struct {
	word  string
	score int
}

// rankedWords returns every distinct playable word formable from `tiles` (one
// example per anagram signature) sorted by score descending. Used by CPUs to pick
// a word of a chosen quality rather than always the maximum.
func rankedWords(tiles []Tile) []wordCandidate {
	n := len(tiles)
	if n < 2 {
		return nil
	}
	full := (1 << n) - 1
	seen := map[string]bool{}
	var out []wordCandidate
	for mask := 1; mask <= full; mask++ {
		if bits.OnesCount(uint(mask)) < 2 {
			continue
		}
		var counts [26]int
		sc := 0
		for i := 0; i < n; i++ {
			if mask&(1<<i) != 0 {
				counts[tiles[i].Letter[0]-'A']++
				sc += tiles[i].Points
			}
		}
		sig := sigFromCounts(counts)
		if seen[sig] {
			continue
		}
		ex, ok := wordSigs[sig]
		if !ok {
			continue
		}
		seen[sig] = true
		out = append(out, wordCandidate{ex, sc})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].score > out[j].score })
	return out
}

// bestTileDTO is one tile in a rendered best play.
type bestTileDTO struct {
	Letter string `json:"letter"`
	Points int    `json:"points"`
	River  bool   `json:"river"` // true if the tile came from the community
}

// bestPlayDTO is the structured best play for client rendering: each chosen word
// spelled out in its specific tiles, which community tiles get consumed, and the
// player's leftover (unused) hole tiles.
type bestPlayDTO struct {
	Words         [][]bestTileDTO `json:"words"`
	Leftover      []bestTileDTO   `json:"leftover"`
	Score         int             `json:"score"`
	UsedCommunity []bool          `json:"usedCommunity"`
}

// computePlayForWord renders a specific (already validated) word as the player's
// play: it binds each letter to a concrete tile (hole tiles first), shades the
// consumed community tiles, and lists the leftover hole tiles. Returns nil for an
// empty word or one that can't be fully bound.
func computePlayForWord(word string, hole, community []Tile) *bestPlayDTO {
	if word == "" {
		return nil
	}
	tiles := append(append([]Tile{}, hole...), community...)
	nHole := len(hole)
	n := len(tiles)

	res := &bestPlayDTO{UsedCommunity: make([]bool, len(community))}
	assigned := 0
	var wt []bestTileDTO
	for k := 0; k < len(word); k++ {
		bound := false
		for i := 0; i < n; i++ {
			if assigned&(1<<i) == 0 && tiles[i].Letter != "" && tiles[i].Letter[0] == word[k] {
				assigned |= 1 << i
				river := i >= nHole
				if river {
					res.UsedCommunity[i-nHole] = true
				}
				wt = append(wt, bestTileDTO{tiles[i].Letter, tiles[i].Points, river})
				res.Score += tiles[i].Points
				bound = true
				break
			}
		}
		if !bound {
			return nil // not formable from these tiles (shouldn't happen post-validation)
		}
	}
	res.Words = append(res.Words, wt)

	for i := 0; i < nHole; i++ {
		if assigned&(1<<i) == 0 {
			res.Leftover = append(res.Leftover, bestTileDTO{tiles[i].Letter, tiles[i].Points, false})
		}
	}
	return res
}

// ---------------------------------------------------------------------------
// Seat / player helpers (caller holds table.mu)
// ---------------------------------------------------------------------------

func (t *Table) findPlayer(id string) *Player {
	for _, p := range t.Players {
		if p != nil && p.ID == id {
			return p
		}
	}
	for _, p := range t.Queue {
		if p.ID == id {
			return p
		}
	}
	return nil
}

func (t *Table) seatedCount() int {
	n := 0
	for _, p := range t.Players {
		if p != nil {
			n++
		}
	}
	return n
}

// firstFreeSeat returns the lowest empty seat index, or -1 if full.
func (t *Table) firstFreeSeat() int {
	for i, p := range t.Players {
		if p == nil {
			return i
		}
	}
	return -1
}

// seatPlayer places a player at a free seat if one exists; otherwise queues.
func (t *Table) seatPlayer(p *Player) {
	t.nextKey++
	p.Key = t.nextKey
	seat := t.firstFreeSeat()
	if seat >= 0 {
		p.Seat = seat
		t.Players[seat] = p
	} else {
		p.Seat = -1
		t.Queue = append(t.Queue, p)
	}
}

// archivePlayer stashes a (human) player's chip total into Past so they can
// rejoin within pastPlayerTTL and pick up where they left off. CPUs and zero
// already-archived entries are skipped.
func (t *Table) archivePlayer(p *Player) {
	if p == nil || p.IsCPU {
		return
	}
	if t.Past == nil {
		t.Past = map[string]*PastPlayer{}
	}
	t.Past[p.ID] = &PastPlayer{Name: p.Name, Chips: p.Chips, LastSeen: p.LastSeen}
}

// removePlayer frees a seat or removes from the queue.
func (t *Table) removePlayer(id string) {
	for i, p := range t.Players {
		if p != nil && p.ID == id {
			if p.InHand && p.Total > 0 {
				t.leftTotals = append(t.leftTotals, p.Total)
			}
			t.Players[i] = nil
			return
		}
	}
	for i, p := range t.Queue {
		if p.ID == id {
			t.Queue = append(t.Queue[:i], t.Queue[i+1:]...)
			return
		}
	}
}

// promoteQueue moves queued players into any free seats (preserving order).
func (t *Table) promoteQueue() {
	for len(t.Queue) > 0 {
		seat := t.firstFreeSeat()
		if seat < 0 {
			return
		}
		p := t.Queue[0]
		t.Queue = t.Queue[1:]
		p.Seat = seat
		t.Players[seat] = p
	}
}

// activePlayers returns seated players currently in the hand and not folded.
func (t *Table) inHandNotFolded() []*Player {
	var ps []*Player
	for _, p := range t.Players {
		if p != nil && p.InHand && !p.Folded {
			ps = append(ps, p)
		}
	}
	return ps
}

// nextOccupiedInHand returns the next seat (clockwise from `from`, exclusive)
// holding a player still in the hand who can act (not folded, not all-in).
func (t *Table) nextActable(from int) int {
	for i := 1; i <= maxSeats; i++ {
		s := (from + i) % maxSeats
		p := t.Players[s]
		if p != nil && p.InHand && !p.Folded && !p.AllIn && p.Chips > 0 {
			return s
		}
	}
	return -1
}

// noBettingLeft reports whether no further betting is possible: at most one
// player still has chips to bet, and they don't owe a call.
func (t *Table) noBettingLeft() bool {
	n := 0
	for _, p := range t.inHandNotFolded() {
		if p.AllIn || p.Chips == 0 {
			continue
		}
		if p.Bet < t.CurrentBet {
			return false
		}
		n++
	}
	return n < 2
}

// ---------------------------------------------------------------------------
// Hand progression (caller holds table.mu)
// ---------------------------------------------------------------------------

func (t *Table) eligibleToPlay() []*Player {
	var ps []*Player
	for _, p := range t.Players {
		if p != nil && p.Chips > 0 {
			ps = append(ps, p)
		}
	}
	return ps
}

func (t *Table) startHand() {
	t.promoteQueue()
	eligible := t.eligibleToPlay()
	if len(eligible) < 2 {
		t.Phase = phaseWaiting
		t.Acting = -1
		t.Community = nil
		return
	}

	t.bag = newBag()
	t.Community = nil
	t.Pot = 0
	t.CurrentBet = 0
	t.MinRaise = bigBlind
	t.LastResult = nil
	t.leftTotals = nil
	t.HandSeq++

	for _, p := range t.Players {
		if p == nil {
			continue
		}
		p.Bet = 0
		p.Total = 0
		p.LastAction = ""
		p.Done = false
		p.Folded = false
		p.AllIn = false
		p.HasActed = false
		p.Hole = nil
		p.SubmittedWord = ""
		p.SubmittedScore = 0
		p.InHand = p.Chips > 0
	}

	// Move the button to the next eligible seat.
	t.Button = t.nextInHandSeat(t.Button)

	// Deal the hole tiles to each in-hand player.
	for i := 0; i < holeTiles; i++ {
		for _, p := range t.Players {
			if p != nil && p.InHand {
				p.Hole = append(p.Hole, t.draw())
			}
		}
	}
	t.DealSeq++

	// Post blinds. Heads-up: button posts small blind.
	sbSeat := t.nextInHandSeat(t.Button)
	bbSeat := t.nextInHandSeat(sbSeat)
	if t.countInHand() == 2 {
		sbSeat = t.Button
		bbSeat = t.nextInHandSeat(t.Button)
	}
	t.postBlind(sbSeat, smallBlind)
	t.postBlind(bbSeat, bigBlind)
	t.CurrentBet = bigBlind

	t.Phase = phaseBetPreflop
	// First to act is left of the big blind.
	t.Acting = t.nextActable(bbSeat)
	if t.Acting < 0 || t.noBettingLeft() {
		// The blinds put everyone all-in; just run it out.
		t.advancePhase()
		return
	}
	t.Deadline = time.Now().Add(turnSeconds * time.Second)
}

func (t *Table) countInHand() int {
	n := 0
	for _, p := range t.Players {
		if p != nil && p.InHand {
			n++
		}
	}
	return n
}

// nextInHandSeat returns the next seat holding an in-hand player.
func (t *Table) nextInHandSeat(from int) int {
	for i := 1; i <= maxSeats; i++ {
		s := (from + i) % maxSeats
		if p := t.Players[s]; p != nil && p.InHand {
			return s
		}
	}
	return from
}

func (t *Table) draw() Tile {
	tile := t.bag[len(t.bag)-1]
	t.bag = t.bag[:len(t.bag)-1]
	return tile
}

func (t *Table) postBlind(seat, amount int) {
	p := t.Players[seat]
	if p == nil {
		return
	}
	if amount >= p.Chips {
		amount = p.Chips
		p.AllIn = true
	}
	p.Chips -= amount
	p.Bet += amount
	p.Total += amount
	t.Pot += amount
}

// applyAction applies a validated betting action for the acting player.
func (t *Table) applyAction(p *Player, action string, amount int) error {
	toCall := t.CurrentBet - p.Bet
	switch action {
	case "fold":
		p.Folded = true
	case "check":
		if toCall > 0 {
			return fmt.Errorf("cannot check facing a bet")
		}
	case "call":
		if toCall <= 0 {
			return fmt.Errorf("nothing to call")
		}
		pay := toCall
		if pay >= p.Chips {
			pay = p.Chips
			p.AllIn = true
		}
		p.Chips -= pay
		p.Bet += pay
		p.Total += pay
		t.Pot += pay
	case "bet", "raise":
		// `amount` is the total chips the player wants their Bet to become.
		if amount <= t.CurrentBet {
			return fmt.Errorf("raise must exceed current bet")
		}
		raiseBy := amount - t.CurrentBet
		if raiseBy < t.MinRaise && (amount-p.Bet) < p.Chips {
			return fmt.Errorf("raise too small (min raise %d)", t.MinRaise)
		}
		pay := amount - p.Bet
		if pay >= p.Chips {
			pay = p.Chips
			amount = p.Bet + pay
			p.AllIn = true
		}
		p.Chips -= pay
		p.Bet += pay
		p.Total += pay
		t.Pot += pay
		if p.Bet > t.CurrentBet {
			t.MinRaise = p.Bet - t.CurrentBet
			t.CurrentBet = p.Bet
			// A raise reopens action for everyone else.
			for _, op := range t.Players {
				if op != nil && op.InHand && !op.Folded && !op.AllIn && op != p {
					op.HasActed = false
				}
			}
		}
	default:
		return fmt.Errorf("unknown action %q", action)
	}
	p.HasActed = true
	p.LastAction = describeAction(p, action, toCall)
	// Feed the opponent model (used by high-difficulty CPUs). toCall>0 means the
	// player was facing a bet when they chose this action.
	cpuObserve(p, action, toCall > 0)
	// Record the event for client sound effects ("bet" plays as "raise").
	t.ActionSeq++
	if action == "bet" {
		t.LastActionType = "raise"
	} else {
		t.LastActionType = action
	}
	t.afterAction()
	return nil
}

// describeAction words an action that was just applied, for the other players.
func describeAction(p *Player, action string, toCall int) string {
	switch {
	case action == "fold":
		return "Folded"
	case p.AllIn:
		return "All in"
	case action == "check":
		return "Checks"
	case action == "call":
		return fmt.Sprintf("Calls %d", toCall)
	case p.Bet > 0 && toCall == 0 && action == "bet":
		return fmt.Sprintf("Bets %d", p.Bet)
	default:
		return fmt.Sprintf("Raises to %d", p.Bet)
	}
}

// afterAction advances the turn or the phase after a player acts.
func (t *Table) afterAction() {
	// Win by fold-out.
	if len(t.inHandNotFolded()) == 1 {
		t.enterShowdown()
		return
	}
	if t.bettingComplete() {
		t.advancePhase()
		return
	}
	t.Acting = t.nextActable(t.Acting)
	if t.Acting < 0 {
		t.advancePhase()
		return
	}
	t.Deadline = time.Now().Add(turnSeconds * time.Second)
}

// bettingComplete reports whether the current betting round is finished.
func (t *Table) bettingComplete() bool {
	for _, p := range t.Players {
		if p == nil || !p.InHand || p.Folded || p.AllIn {
			continue
		}
		if !p.HasActed || p.Bet != t.CurrentBet {
			return false
		}
	}
	return true
}

// advancePhase reveals the next community tiles or proceeds to showdown.
func (t *Table) advancePhase() {
	// Reset per-round betting state.
	resetRound := func() {
		t.CurrentBet = 0
		t.MinRaise = bigBlind
		for _, p := range t.Players {
			if p != nil {
				p.Bet = 0
				p.HasActed = false
				if !p.Folded && !p.AllIn {
					p.LastAction = ""
				}
			}
		}
		t.Acting = t.nextActable(t.Button)
		if t.noBettingLeft() {
			t.Acting = -1
		}
		if t.Acting < 0 {
			// No one left to act (all-in) — keep revealing until showdown.
			t.Deadline = time.Time{}
		} else {
			t.Deadline = time.Now().Add(turnSeconds * time.Second)
		}
	}

	switch t.Phase {
	case phaseBetPreflop:
		t.dealCommunity(streetTiles)
		t.Phase = phaseBetFlop
		resetRound()
	case phaseBetFlop:
		t.dealCommunity(streetTiles)
		t.Phase = phaseBetTurn
		resetRound()
	case phaseBetTurn:
		t.dealCommunity(streetTiles)
		t.Phase = phaseBetRiver
		resetRound()
	case phaseBetRiver:
		t.enterShowdown()
		return
	default:
		return
	}

	// If nobody can act (all remaining are all-in), auto-run to the next phase.
	if t.Acting < 0 && t.Phase != phaseShowdown {
		t.advancePhase()
	}
}

func (t *Table) dealCommunity(n int) {
	for i := 0; i < n; i++ {
		t.Community = append(t.Community, t.draw())
	}
	t.DealSeq++
}

// enterShowdown reveals the rest of the board and decides how to reach results.
// A fold-out (one or zero contenders) is settled immediately. Otherwise CPUs lock
// in their word now and, if any human is still in the hand, a timed submit window
// opens so players can finalize their word before the pot is awarded.
func (t *Table) enterShowdown() {
	contenders := t.inHandNotFolded()

	// Betting is over: the last bets are part of the pot now.
	t.CurrentBet = 0
	for _, p := range t.Players {
		if p != nil {
			p.Bet = 0
		}
	}

	// Make sure all community tiles are out (e.g. fold-out before the river).
	for len(t.Community) < communityTiles && len(t.bag) > 0 {
		t.Community = append(t.Community, t.draw())
	}

	if len(contenders) <= 1 {
		t.finalizeShowdown()
		return
	}

	// CPUs pick their word now; how good it is scales with difficulty.
	anyHuman := false
	for _, p := range contenders {
		if p.IsCPU {
			w, s := t.cpuChooseWord(p)
			p.SubmittedWord, p.SubmittedScore = w, s
		} else {
			anyHuman = true
		}
	}
	if !anyHuman {
		// Only CPUs left — nothing to wait for.
		t.finalizeShowdown()
		return
	}

	t.LastResult = nil
	t.Phase = phaseShowdownSubmit
	t.Acting = -1
	t.Deadline = time.Now().Add(submitSeconds * time.Second)
}

// splitPot decides how much of the pot each contender wins. Someone all-in for
// less than the others can only win that much from each player, so the pot is
// settled in layers: each is contested by the contenders who paid into it.
// Equal scores split a layer, odd chips going to the earliest seat.
func (t *Table) splitPot(contenders []*Player, scores map[*Player]int) map[*Player]int {
	won := map[*Player]int{}
	if len(contenders) == 0 {
		return won
	}
	paid := append([]int{}, t.leftTotals...)
	for _, p := range t.Players {
		if p != nil && p.InHand {
			paid = append(paid, p.Total)
		}
	}
	var levels []int
	for _, p := range contenders {
		levels = append(levels, p.Total)
	}
	sort.Ints(levels)

	remaining, floor := t.Pot, 0
	for i, level := range levels {
		last := i == len(levels)-1
		if level == floor && !last {
			continue
		}
		size := 0
		for _, amt := range paid {
			size += max(0, min(amt, level)-floor)
		}
		size = min(size, remaining)
		if last {
			size = remaining // includes folded bets above every contender's
		}
		var winners []*Player
		for _, p := range contenders {
			switch {
			case p.Total < level:
			case len(winners) == 0 || scores[p] > scores[winners[0]]:
				winners = []*Player{p}
			case scores[p] == scores[winners[0]]:
				winners = append(winners, p)
			}
		}
		for j, p := range winners {
			won[p] += size / len(winners)
			if j < size%len(winners) {
				won[p]++
			}
		}
		remaining -= size
		floor = level
	}
	return won
}

// wordsFinished reports whether every human still in the hand is done.
func (t *Table) wordsFinished() bool {
	for _, p := range t.inHandNotFolded() {
		if !p.IsCPU && !p.Done {
			return false
		}
	}
	return true
}

// finalizeShowdown scores each contender's kept word, awards the pot, and starts
// the brief results pause.
func (t *Table) finalizeShowdown() {
	contenders := t.inHandNotFolded()

	res := &handResult{Community: append([]Tile{}, t.Community...), Pot: t.Pot}

	type scored struct {
		p      *Player
		word   string
		score  int
		play   *bestPlayDTO
		folded bool
	}
	// Build entries for every player dealt into this hand — including folded
	// ones, so their submitted word is still revealed. Folded players can't win.
	var results []scored
	best := -1
	for s := 0; s < maxSeats; s++ {
		p := t.Players[s]
		if p == nil || !p.InHand {
			continue
		}
		w, sc := "", 0
		var play *bestPlayDTO
		// On a fold-out (only one contender) the lone winner's word is still
		// hidden — they didn't have to commit. Folded players' words always show.
		if len(contenders) > 1 || p.Folded {
			w = p.SubmittedWord
			sc = p.SubmittedScore
			play = computePlayForWord(w, p.Hole, t.Community)
		}
		results = append(results, scored{p, w, sc, play, p.Folded})
		if !p.Folded && len(contenders) > 1 && sc > best {
			best = sc
		}
	}

	scores := map[*Player]int{}
	for _, r := range results {
		scores[r.p] = r.score
	}
	won := t.splitPot(contenders, scores)
	var winners []*Player // in seat order
	for _, p := range contenders {
		if won[p] > 0 {
			p.Chips += won[p]
			winners = append(winners, p)
		}
	}

	// Sort by score descending so the showdown reads as a leaderboard; folded
	// players appear in the same order, just marked "(fold)" in the UI.
	sort.SliceStable(results, func(i, j int) bool {
		if results[i].score != results[j].score {
			return results[i].score > results[j].score
		}
		return results[i].p.Seat < results[j].p.Seat
	})
	for _, r := range results {
		res.Entries = append(res.Entries, showdownEntry{
			Key:    r.p.Key,
			Name:   r.p.Name,
			Word:   r.word,
			Score:  r.score,
			Hole:   append([]Tile{}, r.p.Hole...),
			Won:    won[r.p] > 0,
			Amount: won[r.p],
			Folded: r.folded,
			Play:   r.play,
		})
	}

	names := make([]string, len(winners))
	for i, w := range winners {
		names[i] = fmt.Sprintf("%s wins %d", w.Name, won[w])
	}
	res.WinnerMsg = strings.Join(names, ", ")
	switch {
	case len(contenders) == 1:
		res.WinnerMsg += " (everyone folded)"
	case best <= 0:
		res.WinnerMsg = "No words played: " + res.WinnerMsg
	}

	t.LastResult = res
	t.Pot = 0
	t.Phase = phaseShowdown
	t.Acting = -1
	t.Deadline = time.Now().Add(handOverSeconds * time.Second)
}

// ---------------------------------------------------------------------------
// Game loop — advances timers even when no one is polling.
// ---------------------------------------------------------------------------

func runGameLoop() {
	ticker := time.NewTicker(500 * time.Millisecond)
	defer ticker.Stop()
	for range ticker.C {
		table.tick()
	}
}

func (t *Table) tick() {
	t.mu.Lock()
	defer t.mu.Unlock()

	// Handle disconnected players (haven't polled within the grace period). CPUs
	// never poll, so they're exempt — they only leave via /holdem/removecpu.
	// Seated players in a live hand are kept (marked Disconnected + folded) so
	// the hand can finish; they're evicted at hand end. Players sitting at a
	// non-hand phase are removed immediately.
	now := time.Now()
	for _, p := range t.Players {
		if p == nil || p.IsCPU || now.Sub(p.LastSeen) <= disconnectGrace {
			continue
		}
		inLiveHand := p.InHand && !p.Folded &&
			t.Phase != phaseWaiting && t.Phase != phaseReady && t.Phase != phaseShowdown
		if inLiveHand {
			if !p.Disconnected {
				p.Disconnected = true
				p.Folded = true
				p.LastAction = "Folded"
				p.HasActed = true
				// If folding them ends the hand or it was their turn, advance.
				if len(t.inHandNotFolded()) == 1 {
					t.enterShowdown()
				} else if t.Acting == p.Seat {
					t.Acting = t.nextActable(t.Acting)
					if t.Acting < 0 || t.bettingComplete() {
						t.advancePhase()
					} else {
						t.Deadline = time.Now().Add(turnSeconds * time.Second)
					}
				}
			}
		} else {
			t.handlePlayerLeaving(p)
		}
	}
	var keep []*Player
	for _, p := range t.Queue {
		if p.IsCPU || now.Sub(p.LastSeen) <= disconnectGrace {
			keep = append(keep, p)
		} else {
			t.archivePlayer(p)
		}
	}
	t.Queue = keep

	// Cull Past entries past their TTL.
	for id, pp := range t.Past {
		if now.Sub(pp.LastSeen) > pastPlayerTTL {
			delete(t.Past, id)
		}
	}

	switch t.Phase {
	case phaseWaiting, phaseReady:
		// Seat any queued players; a hand only begins when someone hits Start.
		t.promoteQueue()
		if len(t.eligibleToPlay()) >= 2 {
			t.Phase = phaseReady
		} else {
			t.Phase = phaseWaiting
		}
	case phaseShowdownSubmit:
		// Players have a fixed window to finalize their word; then we score.
		if now.After(t.Deadline) || t.wordsFinished() {
			t.finalizeShowdown()
		}
	case phaseShowdown:
		if now.After(t.Deadline) {
			// Hand over — evict anyone who disconnected mid-hand before promoting
			// the queue, then park until someone starts the next hand.
			for _, p := range t.Players {
				if p != nil && p.Disconnected {
					t.archivePlayer(p)
					t.removePlayer(p.ID)
				}
			}
			t.promoteQueue()
			t.Acting = -1
			if len(t.eligibleToPlay()) >= 2 {
				t.Phase = phaseReady
			} else {
				t.Phase = phaseWaiting
			}
		}
	default: // a betting phase
		// A CPU whose turn it is acts after a short think delay (see driveCPU).
		if t.Acting >= 0 {
			if ap := t.Players[t.Acting]; ap != nil && ap.IsCPU {
				t.driveCPU(ap, now)
				break
			}
		}
		if t.Acting >= 0 && !t.Deadline.IsZero() && now.After(t.Deadline) {
			t.autoAct()
		}
	}
}

// autoAct performs the default action for a player who timed out: check if
// possible, otherwise fold.
func (t *Table) autoAct() {
	p := t.Players[t.Acting]
	if p == nil {
		t.Acting = t.nextActable(t.Acting)
		return
	}
	if t.CurrentBet-p.Bet > 0 {
		t.applyAction(p, "fold", 0)
	} else {
		t.applyAction(p, "check", 0)
	}
}

// handlePlayerLeaving removes a player; if they were in a live hand it folds
// them first so the hand can continue.
func (t *Table) handlePlayerLeaving(p *Player) {
	wasActing := p.Seat == t.Acting
	inLiveHand := p.InHand && !p.Folded && t.Phase != phaseWaiting && t.Phase != phaseShowdown
	if inLiveHand {
		p.Folded = true
		p.HasActed = true
	}
	if !p.IsCPU {
		recordHoldemEvent(p.ID, p.Name, "leave", "", 0)
	}
	t.archivePlayer(p)
	t.removePlayer(p.ID)
	if inLiveHand {
		if len(t.inHandNotFolded()) == 1 {
			t.enterShowdown()
		} else if wasActing {
			t.Acting = t.nextActable(t.Acting)
			if t.Acting < 0 || t.bettingComplete() {
				t.advancePhase()
			} else {
				t.Deadline = time.Now().Add(turnSeconds * time.Second)
			}
		}
	}
}

// ---------------------------------------------------------------------------
// HTTP handlers
// ---------------------------------------------------------------------------

func registerHoldemRoutes() {
	loadHoldemWords()
	go runGameLoop()

	http.HandleFunc("/holdem/join", cors(holdemJoin))
	registerRoute("POST", "/holdem/join", "Join the table")

	http.HandleFunc("/holdem/rename", cors(holdemRename))
	registerRoute("POST", "/holdem/rename", "Change your display name")

	http.HandleFunc("/holdem/state", cors(holdemState))
	registerRoute("GET", "/holdem/state", "Get personalized table state (poll)")

	http.HandleFunc("/holdem/action", cors(holdemAction))
	registerRoute("POST", "/holdem/action", "Submit a betting action")

	http.HandleFunc("/holdem/leave", cors(holdemLeave))
	registerRoute("POST", "/holdem/leave", "Leave the table")

	http.HandleFunc("/holdem/start", cors(holdemStart))
	registerRoute("POST", "/holdem/start", "Deal the next hand (any seated player)")

	http.HandleFunc("/holdem/redeal", cors(holdemRedeal))
	registerRoute("POST", "/holdem/redeal", "Reset your chips to the starting amount")

	http.HandleFunc("/holdem/word", cors(holdemWord))
	registerRoute("POST", "/holdem/word", "Submit/refine your word for the hand")

	http.HandleFunc("/holdem/done", cors(holdemDone))
	registerRoute("POST", "/holdem/done", "Finish your word before the showdown window closes")

	http.HandleFunc("/holdem/words", cors(holdemWords))
	registerRoute("GET", "/holdem/words", "Download the word list (client validation)")

	http.HandleFunc("/holdem/letters", cors(holdemLetters))
	registerRoute("GET", "/holdem/letters", "Get the letter distribution (points + counts)")

	registerCPURoutes()
}

// holdemWords serves the accepted word list so clients can validate and score as
// the player types. It's static for the server's lifetime.
func holdemWords(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("Cache-Control", "public, max-age=86400")
	w.Write(holdemWordsBlob)
}

// holdemLetters serves the letter distribution (letter, points, count) so the
// client can render the reference table and score words without a duplicated
// copy of letterSpecs. Never cached, because the values change between
// releases and must match the tiles.
func holdemLetters(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.Write(holdemLettersBlob)
}

// holdemWord records a word submission for the current hand. It's accepted during
// any betting phase or the showdown submit window, from an in-hand player who
// hasn't folded. The server keeps the player's highest-scoring valid word for the
// hand (a tie replaces the stored word).
func holdemWord(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	id := r.Header.Get("X-Player-ID")
	var body struct {
		Word string `json:"word"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "Invalid JSON", http.StatusBadRequest)
		return
	}

	table.mu.Lock()
	defer table.mu.Unlock()

	p := table.findPlayer(id)
	if p == nil {
		http.Error(w, "Not at the table", http.StatusForbidden)
		return
	}
	p.LastSeen = time.Now()
	if !p.InHand || p.Folded {
		http.Error(w, "Not in the hand", http.StatusConflict)
		return
	}
	if !(strings.HasPrefix(table.Phase, "BET_") || table.Phase == phaseShowdownSubmit) {
		http.Error(w, "Can't submit a word now", http.StatusConflict)
		return
	}

	word, score, err := validateWord(body.Word, p.Hole, table.Community)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	// Keep the highest-scoring word; ties replace so a fresh word can be chosen.
	replaced := false
	if score >= p.SubmittedScore {
		p.SubmittedWord = word
		p.SubmittedScore = score
		replaced = true
	}
	recordHoldemEvent(p.ID, p.Name, "word", word, score)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{
		"ok":       true,
		"replaced": replaced,
		"word":     p.SubmittedWord,
		"score":    p.SubmittedScore,
	})
}

// holdemDone marks the caller's word as finished. Once every human in the hand
// is done, the showdown is scored without waiting out the window.
func holdemDone(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	table.mu.Lock()
	defer table.mu.Unlock()

	p := table.findPlayer(r.Header.Get("X-Player-ID"))
	if p == nil || !p.InHand || p.Folded || table.Phase != phaseShowdownSubmit {
		http.Error(w, "Not choosing a word", http.StatusConflict)
		return
	}
	p.LastSeen = time.Now()
	p.Done = true
	if table.wordsFinished() {
		table.finalizeShowdown()
	}
	w.Header().Set("Content-Type", "application/json")
	w.Write([]byte(`{"ok":true}`))
}

// holdemStart deals the next hand. Any seated player may trigger it once the
// table is READY (at least two players with chips, no hand in progress).
func holdemStart(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	id := r.Header.Get("X-Player-ID")

	table.mu.Lock()
	defer table.mu.Unlock()

	p := table.findPlayer(id)
	if p == nil || p.Seat < 0 {
		http.Error(w, "Must be seated to start", http.StatusForbidden)
		return
	}
	if table.Phase != phaseReady {
		http.Error(w, "Cannot start now", http.StatusConflict)
		return
	}
	if len(table.eligibleToPlay()) < 2 {
		http.Error(w, "Need at least 2 players", http.StatusConflict)
		return
	}
	p.LastSeen = time.Now()
	table.startHand()

	w.Header().Set("Content-Type", "application/json")
	w.Write([]byte(`{"ok":true}`))
}

// holdemRedeal resets the caller's chip count back to startingChips. Refused
// while the caller is in a live hand so they can't dodge a losing bet.
func holdemRedeal(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	id := r.Header.Get("X-Player-ID")
	if id == "" {
		http.Error(w, "Missing X-Player-ID", http.StatusBadRequest)
		return
	}

	table.mu.Lock()
	defer table.mu.Unlock()

	p := table.findPlayer(id)
	if p != nil {
		inLiveHand := p.InHand && !p.Folded &&
			(strings.HasPrefix(table.Phase, "BET_") || table.Phase == phaseShowdownSubmit)
		if inLiveHand {
			http.Error(w, "Can't redeal mid-hand", http.StatusConflict)
			return
		}
		p.Chips = startingChips
		p.AllIn = false
		p.LastSeen = time.Now()
		p.Disconnected = false
	}
	delete(table.Past, id)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"chips": startingChips})
}

func newPlayerID() string {
	b := make([]byte, 8)
	rand.Read(b)
	return hex.EncodeToString(b)
}

func sanitizeName(name string) string {
	name = strings.TrimSpace(name)
	if name == "" {
		// random-ish fallback
		n, _ := rand.Int(rand.Reader, big.NewInt(9000))
		return fmt.Sprintf("Player%d", n.Int64()+1000)
	}
	if len(name) > 16 {
		name = name[:16]
	}
	return name
}

func holdemJoin(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	var body struct {
		Name string `json:"name"`
	}
	json.NewDecoder(r.Body).Decode(&body)

	id := r.Header.Get("X-Player-ID")
	if id == "" {
		id = newPlayerID()
	}

	table.mu.Lock()
	defer table.mu.Unlock()

	p := table.findPlayer(id)
	if p == nil {
		chips := startingChips
		name := sanitizeName(body.Name)
		if pp, ok := table.Past[id]; ok {
			chips = pp.Chips
			if body.Name == "" {
				name = pp.Name
			}
			delete(table.Past, id)
		}
		p = &Player{ID: id, Name: name, Chips: chips, Seat: -1}
		p.LastSeen = time.Now()
		table.seatPlayer(p)
		recordHoldemEvent(id, name, "join", "", 0)
	} else {
		// Already at the table: update name and refresh heartbeat.
		if body.Name != "" {
			p.Name = sanitizeName(body.Name)
		}
		p.LastSeen = time.Now()
		p.Disconnected = false
	}

	seated := p.Seat >= 0
	queuePos := 0
	if !seated {
		for i, qp := range table.Queue {
			if qp.ID == id {
				queuePos = i + 1
				break
			}
		}
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{
		"playerId": id,
		"name":     p.Name,
		"seated":   seated,
		"seat":     p.Seat,
		"queuePos": queuePos,
	})
}

func holdemRename(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	id := r.Header.Get("X-Player-ID")
	if id == "" {
		http.Error(w, "Missing X-Player-ID", http.StatusBadRequest)
		return
	}
	var body struct {
		Name string `json:"name"`
	}
	json.NewDecoder(r.Body).Decode(&body)
	if strings.TrimSpace(body.Name) == "" {
		http.Error(w, "Name required", http.StatusBadRequest)
		return
	}

	table.mu.Lock()
	defer table.mu.Unlock()

	p := table.findPlayer(id)
	if p == nil {
		http.Error(w, "Player not found", http.StatusNotFound)
		return
	}
	p.Name = sanitizeName(body.Name)
	p.LastSeen = time.Now()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"name": p.Name})
}

// --- state snapshot DTOs ---

type seatDTO struct {
	Seat     int    `json:"seat"`
	Key      int    `json:"key"` // stays the same while a player is at the table
	Action   string `json:"action"`
	Name     string `json:"name"`
	Chips    int    `json:"chips"`
	Bet      int    `json:"bet"`
	Folded   bool   `json:"folded"`
	AllIn    bool   `json:"allIn"`
	InHand   bool   `json:"inHand"`
	IsYou    bool   `json:"isYou"`
	IsTurn   bool   `json:"isTurn"`
	IsButton bool   `json:"isButton"`
	IsCPU    bool   `json:"isCpu"`
	Diff     string `json:"diff"` // CPU difficulty label, empty for humans
	Hole     []Tile `json:"hole"` // populated only for you (or at showdown)
}

type stateDTO struct {
	Phase      string      `json:"phase"`
	Seats      []seatDTO   `json:"seats"`
	Community  []Tile      `json:"community"`
	Pot        int         `json:"pot"`
	CurrentBet int         `json:"currentBet"`
	Joined     bool        `json:"joined"`
	Seated     bool        `json:"seated"`
	QueuePos   int         `json:"queuePos"`
	QueueLen   int         `json:"queueLen"`
	YourTurn   bool        `json:"yourTurn"`
	ToCall     int         `json:"toCall"`
	MinRaise   int         `json:"minRaise"`
	MaxBet     int         `json:"maxBet"`
	YourChips  int         `json:"yourChips"`
	TimeLeftMs int64       `json:"timeLeftMs"`
	Result     *handResult `json:"result"`
	MaxSeats   int         `json:"maxSeats"`
	CanStart   bool        `json:"canStart"` // you may deal the next hand
	// Word submission: whether you can submit right now, the word you've locked in
	// for this hand and its score, and (during the showdown window) the countdown.
	CanSubmitWord  bool   `json:"canSubmitWord"`
	YourWord       string `json:"yourWord"`
	YourWordScore  int    `json:"yourWordScore"`
	SubmitOpen     bool   `json:"submitOpen"`
	SubmitMsLeft   int64  `json:"submitMsLeft"`
	TurnSeconds    int    `json:"turnSeconds"`
	SubmitSecondsT int    `json:"submitSeconds"`
	// Event counters for client sound effects.
	ActionSeq      int    `json:"actionSeq"`
	LastActionType string `json:"lastActionType"`
	DealSeq        int    `json:"dealSeq"`
	HandSeq        int    `json:"handSeq"`
	HandTiles      int    `json:"handTiles"`
	SharedTiles    int    `json:"sharedTiles"`
	StartingChips  int    `json:"startingChips"`
	WordDone       bool   `json:"wordDone"`
}

func holdemState(w http.ResponseWriter, r *http.Request) {
	id := r.Header.Get("X-Player-ID")

	table.mu.Lock()
	defer table.mu.Unlock()

	me := table.findPlayer(id)
	if me != nil {
		me.LastSeen = time.Now()
		me.Disconnected = false
	}

	st := stateDTO{
		Phase:          table.Phase,
		Community:      table.Community,
		Pot:            table.Pot,
		CurrentBet:     table.CurrentBet,
		MinRaise:       table.MinRaise,
		MaxSeats:       maxSeats,
		Result:         table.LastResult,
		TurnSeconds:    turnSeconds,
		SubmitSecondsT: submitSeconds,
		ActionSeq:      table.ActionSeq,
		LastActionType: table.LastActionType,
		DealSeq:        table.DealSeq,
		HandSeq:        table.HandSeq,
		HandTiles:      holeTiles,
		SharedTiles:    communityTiles,
		StartingChips:  startingChips,
	}
	if st.Community == nil {
		st.Community = []Tile{}
	}

	showdownOpen := table.Phase == phaseShowdown
	for i, p := range table.Players {
		if p == nil {
			continue
		}
		s := seatDTO{
			Seat:     i,
			Key:      p.Key,
			Action:   p.LastAction,
			Name:     p.Name,
			Chips:    p.Chips,
			Bet:      p.Bet,
			Folded:   p.Folded,
			AllIn:    p.AllIn,
			InHand:   p.InHand,
			IsYou:    me != nil && p.ID == me.ID,
			IsTurn:   table.Acting == i,
			IsButton: table.Button == i && table.Phase != phaseWaiting,
			IsCPU:    p.IsCPU,
			Diff:     p.Difficulty,
		}
		// Reveal hole tiles only to the owner, or to everyone at showdown
		// for players who reached the showdown (in hand, not folded).
		if s.IsYou || (showdownOpen && p.InHand && !p.Folded) {
			s.Hole = p.Hole
		}
		st.Seats = append(st.Seats, s)
	}

	if me != nil {
		st.Joined = true
		st.Seated = me.Seat >= 0
		st.YourChips = me.Chips
		st.WordDone = me.Done
		st.CanStart = st.Seated && table.Phase == phaseReady && len(table.eligibleToPlay()) >= 2
		// Word you've locked in for this hand, and whether you can still change it.
		st.YourWord = me.SubmittedWord
		st.YourWordScore = me.SubmittedScore
		inHand := me.InHand && !me.Folded
		st.CanSubmitWord = inHand &&
			(strings.HasPrefix(table.Phase, "BET_") || table.Phase == phaseShowdownSubmit)
		if table.Phase == phaseShowdownSubmit && inHand {
			st.SubmitOpen = true
			if !table.Deadline.IsZero() {
				st.SubmitMsLeft = time.Until(table.Deadline).Milliseconds()
				if st.SubmitMsLeft < 0 {
					st.SubmitMsLeft = 0
				}
			}
		}
		if !st.Seated {
			for qi, qp := range table.Queue {
				if qp.ID == me.ID {
					st.QueuePos = qi + 1
				}
			}
		}
		if table.Acting >= 0 && table.Players[table.Acting] == me {
			st.YourTurn = true
			st.ToCall = table.CurrentBet - me.Bet
			st.MaxBet = me.Bet + me.Chips // total your bet can reach
			if !table.Deadline.IsZero() {
				st.TimeLeftMs = time.Until(table.Deadline).Milliseconds()
				if st.TimeLeftMs < 0 {
					st.TimeLeftMs = 0
				}
			}
		}
	}
	st.QueueLen = len(table.Queue)

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(st)
}

func holdemAction(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}
	id := r.Header.Get("X-Player-ID")
	var body struct {
		Action string `json:"action"`
		Amount int    `json:"amount"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		http.Error(w, "Invalid JSON", http.StatusBadRequest)
		return
	}

	table.mu.Lock()
	defer table.mu.Unlock()

	if table.Acting < 0 || table.Players[table.Acting] == nil || table.Players[table.Acting].ID != id {
		http.Error(w, "Not your turn", http.StatusConflict)
		return
	}
	p := table.Players[table.Acting]
	p.LastSeen = time.Now()
	if err := table.applyAction(p, body.Action, body.Amount); err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.Write([]byte(`{"ok":true}`))
}

func holdemLeave(w http.ResponseWriter, r *http.Request) {
	id := r.Header.Get("X-Player-ID")
	table.mu.Lock()
	defer table.mu.Unlock()
	if p := table.findPlayer(id); p != nil {
		table.handlePlayerLeaving(p)
	}
	w.Header().Set("Content-Type", "application/json")
	w.Write([]byte(`{"ok":true}`))
}
