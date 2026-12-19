package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// captureFeedback replaces the Discord post and resets the rate limiter.
func captureFeedback(t *testing.T, result error) *[]string {
	t.Helper()
	var sent []string
	prevPost, prevSent := postFeedback, feedbackSent
	feedbackSent = nil
	postFeedback = func(msg string) error {
		sent = append(sent, msg)
		return result
	}
	t.Cleanup(func() { postFeedback, feedbackSent = prevPost, prevSent })
	return &sent
}

func sendTestFeedback(message string) int {
	body, _ := json.Marshal(map[string]string{"message": message, "path": "/games/metro/"})
	req := httptest.NewRequest(http.MethodPost, "/feedback", strings.NewReader(string(body)))
	req.Header.Set("X-Real-IP", "1.2.3.4")
	rec := httptest.NewRecorder()
	handleFeedback(rec, req)
	return rec.Code
}

func TestFeedbackReachesDiscord(t *testing.T) {
	sent := captureFeedback(t, nil)
	if code := sendTestFeedback("  Great map!\r\nAdd buses.\x07 "); code != http.StatusOK {
		t.Fatalf("status %d", code)
	}
	if len(*sent) != 1 {
		t.Fatalf("sent %d messages, want 1", len(*sent))
	}
	msg := (*sent)[0]
	if !strings.Contains(msg, "`/games/metro/`") || !strings.HasSuffix(msg, "\n>>> Great map!\nAdd buses.") {
		t.Errorf("unexpected message: %q", msg)
	}
}

func TestFeedbackRejectsBadMessages(t *testing.T) {
	sent := captureFeedback(t, nil)
	for _, m := range []string{"", " \n ", strings.Repeat("é", feedbackMaxLen+1)} {
		if code := sendTestFeedback(m); code != http.StatusBadRequest {
			t.Errorf("%d-byte message: status %d, want 400", len(m), code)
		}
	}
	if len(*sent) != 0 {
		t.Errorf("rejected feedback was posted: %q", *sent)
	}
	if code := sendTestFeedback(strings.Repeat("é", feedbackMaxLen)); code != http.StatusOK {
		t.Errorf("longest allowed message: status %d", code)
	}
}

func TestFeedbackReportsDeliveryFailure(t *testing.T) {
	captureFeedback(t, errors.New("discord down"))
	if code := sendTestFeedback("hello"); code != http.StatusBadGateway {
		t.Errorf("status %d, want 502", code)
	}
}

func TestFeedbackRateLimit(t *testing.T) {
	captureFeedback(t, nil)
	now := time.Now()
	for i := 0; i < feedbackMaxPerIP; i++ {
		if !feedbackAllowed("1.1.1.1", now) {
			t.Fatalf("send %d refused", i+1)
		}
	}
	if feedbackAllowed("1.1.1.1", now) {
		t.Error("per-visitor cap not enforced")
	}
	if !feedbackAllowed("2.2.2.2", now) {
		t.Error("one visitor's cap blocked another")
	}
	for i := 0; i < feedbackMaxTotal; i++ {
		feedbackAllowed(string(rune('a'+i)), now)
	}
	if feedbackAllowed("3.3.3.3", now) {
		t.Error("total cap not enforced")
	}
	if !feedbackAllowed("1.1.1.1", now.Add(feedbackWindow)) {
		t.Error("cap did not expire")
	}
}
