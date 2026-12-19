package main

import (
	"net/http/httptest"
	"testing"
)

// showdownTable seats three players contesting a 90-chip pot; seat 0 has folded.
func showdownTable(foldedScore, score1, score2 int) (*Table, []*Player) {
	tb := &Table{Phase: phaseShowdownSubmit, Pot: 90}
	var ps []*Player
	for i, sc := range []int{foldedScore, score1, score2} {
		p := &Player{ID: string(rune('a' + i)), Name: string(rune('A' + i)), Seat: i, InHand: true, SubmittedScore: sc}
		tb.Players[i] = p
		ps = append(ps, p)
	}
	ps[0].Folded = true
	return tb, ps
}

func TestFoldedPlayerNeverWins(t *testing.T) {
	cases := []struct {
		name                 string
		folded, s1, s2       int
		wantChip1, wantChip2 int
	}{
		{"folded ties the best score", 10, 10, 5, 90, 0},
		{"folded has the best score", 20, 10, 5, 90, 0},
		{"nobody played a word", 0, 0, 0, 45, 45},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			tb, ps := showdownTable(c.folded, c.s1, c.s2)
			tb.finalizeShowdown()
			if ps[0].Chips != 0 {
				t.Errorf("folded player won %d chips", ps[0].Chips)
			}
			if ps[1].Chips != c.wantChip1 || ps[2].Chips != c.wantChip2 {
				t.Errorf("contenders got %d/%d, want %d/%d", ps[1].Chips, ps[2].Chips, c.wantChip1, c.wantChip2)
			}
			for _, e := range tb.LastResult.Entries {
				if e.Folded && e.Won {
					t.Errorf("folded player %s marked as winner", e.Name)
				}
			}
		})
	}
}

// Someone all-in for less than the others wins only their share from each player.
func TestSidePots(t *testing.T) {
	type pl struct {
		total, score int
		folded       bool
		want         int
	}
	cases := []struct {
		name    string
		players []pl
		left    []int // paid by players who have since left
	}{
		{"short all-in wins the main pot only", []pl{{5, 30, false, 15}, {50, 20, false, 90}, {50, 10, false, 0}}, nil},
		{"best word at full stake takes everything", []pl{{5, 10, false, 0}, {50, 30, false, 105}, {50, 20, false, 0}}, nil},
		{"unmatched chips come back", []pl{{10, 30, false, 20}, {40, 5, false, 30}}, nil},
		{"folded chips stay in the pot", []pl{{20, 99, true, 0}, {20, 30, false, 60}, {20, 10, false, 0}}, nil},
		{"folded bet above every contender", []pl{{40, 0, true, 0}, {20, 30, false, 60}}, nil},
		{"chips of players who left", []pl{{5, 30, false, 15}, {20, 10, false, 30}}, []int{20}},
		{"tie splits with the odd chip to the first seat", []pl{{7, 12, false, 11}, {7, 12, false, 10}, {7, 3, false, 0}}, nil},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			tb := &Table{Phase: phaseShowdownSubmit, leftTotals: c.left}
			for _, l := range c.left {
				tb.Pot += l
			}
			for i, p := range c.players {
				tb.Pot += p.total
				tb.Players[i] = &Player{Seat: i, InHand: true, Folded: p.folded, Total: p.total, SubmittedScore: p.score}
			}
			tb.finalizeShowdown()
			for i, p := range c.players {
				if got := tb.Players[i].Chips; got != p.want {
					t.Errorf("seat %d got %d, want %d", i, got, p.want)
				}
			}
		})
	}
}

// Each hand deals 4 private tiles and reveals the board two tiles at a time.
func TestDealSizes(t *testing.T) {
	tb := newTableWithCPUs(cpuLow, cpuLow, cpuLow)
	tb.startHand()
	for _, p := range tb.Players[:3] {
		if len(p.Hole) != 4 {
			t.Fatalf("dealt %d tiles, want 4", len(p.Hole))
		}
	}
	for _, want := range []int{2, 4, 6} {
		tb.advancePhase()
		if len(tb.Community) != want {
			t.Fatalf("board has %d tiles, want %d", len(tb.Community), want)
		}
	}
}

// With everyone else all-in, the last player with chips isn't asked to bet.
func TestNoBettingAgainstAllIns(t *testing.T) {
	tb := &Table{Phase: phaseBetPreflop, Acting: -1, bag: newBag()}
	for i := range 2 {
		tb.Players[i] = &Player{ID: string(rune('a' + i)), Seat: i, InHand: true, Chips: 50, Hole: tiles("C", "A", "T", "S")}
	}
	tb.Players[0].Chips = 10
	tb.Acting = 0
	tb.applyAction(tb.Players[0], "bet", 10)
	tb.applyAction(tb.Players[1], "call", 0)
	if tb.Phase != phaseShowdownSubmit || len(tb.Community) != communityTiles {
		t.Fatalf("phase %s with %d tiles, want the board run out", tb.Phase, len(tb.Community))
	}
}

// The showdown ends early only once every human is done.
func TestDoneEndsShowdown(t *testing.T) {
	table = &Table{Phase: phaseShowdownSubmit, Pot: 10}
	for i := range 2 {
		table.Players[i] = &Player{ID: string(rune('a' + i)), Seat: i, InHand: true, Total: 5, SubmittedScore: i}
	}
	done := func(id string) {
		req := httptest.NewRequest("POST", "/holdem/done", nil)
		req.Header.Set("X-Player-ID", id)
		holdemDone(httptest.NewRecorder(), req)
	}
	done("a")
	if table.Phase != phaseShowdownSubmit {
		t.Fatal("ended before everyone was done")
	}
	done("b")
	if table.Phase != phaseShowdown || table.Players[1].Chips != 10 {
		t.Fatalf("phase %s, winner has %d", table.Phase, table.Players[1].Chips)
	}
}

// Once the pot is paid, no chips are still shown as bet.
func TestBetsClearedAtShowdown(t *testing.T) {
	tb := newTableWithCPUs(cpuLow, cpuLow)
	tb.startHand()
	tb.applyAction(tb.Players[tb.Acting], "fold", 0)
	if tb.Phase != phaseShowdown || tb.Pot != 0 {
		t.Fatalf("phase %s with pot %d, want the hand settled", tb.Phase, tb.Pot)
	}
	for _, p := range tb.Players[:2] {
		if p.Bet != 0 {
			t.Errorf("%s still has %d bet", p.Name, p.Bet)
		}
	}
}
