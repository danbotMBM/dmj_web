package main

import "testing"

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
