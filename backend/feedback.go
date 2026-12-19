package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

const (
	feedbackMaxLen = 1500 // characters; keep in step with MAX_LENGTH in feedback.js
	// The endpoint is public and posts to Discord, so it is capped both per
	// visitor and in total: a script must not be able to flood the channel.
	feedbackWindow   = time.Hour
	feedbackMaxPerIP = 5
	feedbackMaxTotal = 40
)

var (
	feedbackMu   sync.Mutex
	feedbackSent []feedbackEntry // sends within the last feedbackWindow

	// postFeedback is a variable so tests don't reach Discord.
	postFeedback = func(msg string) error { return postDiscordAs("Site Feedback", msg) }
)

type feedbackEntry struct {
	ip string
	at time.Time
}

// feedbackAllowed reports whether ip may send feedback now, and counts it.
func feedbackAllowed(ip string, now time.Time) bool {
	feedbackMu.Lock()
	defer feedbackMu.Unlock()

	recent := feedbackSent[:0]
	fromIP := 0
	for _, e := range feedbackSent {
		if now.Sub(e.at) >= feedbackWindow {
			continue
		}
		recent = append(recent, e)
		if e.ip == ip {
			fromIP++
		}
	}
	feedbackSent = recent

	if len(feedbackSent) >= feedbackMaxTotal || fromIP >= feedbackMaxPerIP {
		return false
	}
	feedbackSent = append(feedbackSent, feedbackEntry{ip, now})
	return true
}

// cleanFeedback drops control characters but, unlike cleanText, keeps line breaks.
func cleanFeedback(s string) string {
	s = strings.Map(func(r rune) rune {
		if r != '\n' && (r < 32 || r == 127) {
			return -1
		}
		return r
	}, strings.ReplaceAll(s, "\r\n", "\n"))
	return strings.TrimSpace(s)
}

func buildFeedbackMessage(message, path, name, ua string) string {
	from := "a visitor"
	if name != "" {
		from = "**" + name + "**"
	}
	// ">>> " quotes everything after it, so the visitor's text can't pass
	// itself off as the lines above.
	return fmt.Sprintf("Feedback from %s on `%s`\nDevice: %s\n>>> %s", from, path, describeDevice(ua), message)
}

func handleFeedback(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var body struct {
		Message  string `json:"message"`
		Path     string `json:"path"`
		PlayerID string `json:"player_id"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 16*1024)).Decode(&body); err != nil {
		http.Error(w, "Invalid JSON", http.StatusBadRequest)
		return
	}
	message := cleanFeedback(body.Message)
	if message == "" {
		http.Error(w, "Missing message", http.StatusBadRequest)
		return
	}
	if utf8.RuneCountInString(message) > feedbackMaxLen {
		http.Error(w, "Message too long", http.StatusBadRequest)
		return
	}
	path := cleanText(body.Path, 100)
	if path == "" {
		path = "unknown page"
	}

	if !feedbackAllowed(getClientIP(r), time.Now()) {
		http.Error(w, "Too many requests", http.StatusTooManyRequests)
		return
	}

	name, _ := resolveVisitorName(body.PlayerID)
	// Sent before replying, so "Sent" on the page means it reached Discord.
	if err := postFeedback(buildFeedbackMessage(message, path, name, r.Header.Get("User-Agent"))); err != nil {
		fmt.Fprintf(os.Stderr, "feedback post error: %v\n", err)
		http.Error(w, "Could not deliver feedback", http.StatusBadGateway)
		return
	}
	w.WriteHeader(http.StatusOK)
}

func registerFeedbackRoutes() {
	http.HandleFunc("/feedback", cors(handleFeedback))
	registerRoute("POST", "/feedback", "Send visitor feedback to Discord (public)")
}
