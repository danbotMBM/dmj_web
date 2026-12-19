package main

import (
	"fmt"
	"os"
	"strings"
	"time"
)

// Most names listed per game, so a busy day can't crowd out the rest of the
// report (Discord caps a message at 2000 characters).
const gamesReportMaxNames = 10

// buildGamesReport is the daily report's section on who played The Daily Board
// and Texas Tile Tussle between start and end. Empty if nobody did.
func buildGamesReport(start, end time.Time) string {
	var sb strings.Builder
	sb.WriteString(dailyBoardReport(start, end))
	sb.WriteString(tileTussleReport(start, end))
	if sb.Len() == 0 {
		return ""
	}
	return "\n**Games**\n" + sb.String()
}

func dailyBoardReport(start, end time.Time) string {
	from, to := start.UTC().Format(time.RFC3339), end.UTC().Format(time.RFC3339)

	var players int
	if err := analyticsDB.QueryRow(`
		SELECT COUNT(DISTINCT player_id) FROM trivia_events
		WHERE event_type = 'answer_submit' AND player_id != '' AND timestamp >= ? AND timestamp < ?`,
		from, to).Scan(&players); err != nil {
		fmt.Fprintf(os.Stderr, "daily board report error: %v\n", err)
		return ""
	}

	rows, err := analyticsDB.Query(`
		SELECT COALESCE(n.name, ''), s.score, s.max_score
		FROM trivia_scores s LEFT JOIN player_names n ON n.player_id = s.player_id
		WHERE s.completed_at >= ? AND s.completed_at < ?
		ORDER BY s.score DESC`, from, to)
	if err != nil {
		fmt.Fprintf(os.Stderr, "daily board report error: %v\n", err)
		return ""
	}
	defer rows.Close()

	finished := 0
	var named []string
	for rows.Next() {
		var name string
		var score, maxScore int
		if err := rows.Scan(&name, &score, &maxScore); err != nil {
			continue
		}
		finished++
		if name = cleanText(name, 64); name != "" {
			named = append(named, fmt.Sprintf("%s %d/%d", name, score, maxScore))
		}
	}
	if players == 0 && finished == 0 {
		return ""
	}
	return fmt.Sprintf("The Daily Board: %s, %s finished%s\n",
		plural(players, "player"), plural(finished, "board"), listNames(named))
}

func tileTussleReport(start, end time.Time) string {
	// MAX(ts) makes SQLite take player_name from each player's latest event.
	rows, err := analyticsDB.Query(`
		SELECT player_name, COUNT(word), MAX(ts) FROM holdem_events
		WHERE ts >= ? AND ts < ? AND event_type IN ('join', 'word')
		GROUP BY player_id ORDER BY COUNT(word) DESC`, start.Unix(), end.Unix())
	if err != nil {
		fmt.Fprintf(os.Stderr, "tile tussle report error: %v\n", err)
		return ""
	}
	defer rows.Close()

	players, words := 0, 0
	var named []string
	for rows.Next() {
		var name string
		var n int
		var last int64
		if err := rows.Scan(&name, &n, &last); err != nil {
			continue
		}
		players++
		words += n
		if name = cleanText(name, 64); name != "" {
			named = append(named, name)
		}
	}
	if players == 0 {
		return ""
	}
	return fmt.Sprintf("Texas Tile Tussle: %s, %s played%s\n",
		plural(players, "player"), plural(words, "word"), listNames(named))
}

func plural(n int, noun string) string {
	if n == 1 {
		return "1 " + noun
	}
	return fmt.Sprintf("%d %ss", n, noun)
}

// listNames renders names as " (a, b, c and 4 more)", or "" for none.
func listNames(names []string) string {
	if len(names) == 0 {
		return ""
	}
	more := ""
	if extra := len(names) - gamesReportMaxNames; extra > 0 {
		names = names[:gamesReportMaxNames]
		more = fmt.Sprintf(" and %d more", extra)
	}
	return " (" + strings.Join(names, ", ") + more + ")"
}
