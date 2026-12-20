package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/anthropics/anthropic-sdk-go/v2"
)

func TestPartyCompileNeedsRoomKey(t *testing.T) {
	motion.Lock()
	motion.rooms["TEST"] = &motionRoom{key: "0123456789abcdef01234567", pads: map[string]*motionConn{}}
	motion.Unlock()
	defer func() { motion.Lock(); delete(motion.rooms, "TEST"); motion.Unlock() }()
	post := func(body string) int {
		w := httptest.NewRecorder()
		handlePartyCompile(w, httptest.NewRequest(http.MethodPost, "/party/compile", strings.NewReader(body)))
		return w.Code
	}
	for _, body := range []string{
		`{"room":"TEST","key":"","game":"sumo","text":"hi"}`,
		`{"room":"TEST","key":"wrong","game":"sumo","text":"hi"}`,
		`{"room":"NOPE","key":"0123456789abcdef01234567","game":"sumo","text":"hi"}`,
	} {
		if c := post(body); c != http.StatusForbidden {
			t.Errorf("%s: got %d, want 403", body, c)
		}
	}
	if c := post(`{"room":"test","key":"0123456789abcdef01234567","game":"sumo","text":"  "}`); c != http.StatusBadRequest {
		t.Errorf("empty text: got %d, want 400", c)
	}
}

func TestPartyAllowCapsARoom(t *testing.T) {
	now := time.Now()
	for i := 0; i < partyPerRoomHour; i++ {
		if !partyAllow("CAPS", now) {
			t.Fatalf("refused at %d", i)
		}
	}
	if partyAllow("CAPS", now) {
		t.Error("room went over its cap")
	}
	if !partyAllow("CAPS", now.Add(61*time.Minute)) {
		t.Error("cap did not reset after an hour")
	}
}

func TestPartySchemaKeepsFieldOrder(t *testing.T) {
	var g partyGame
	in := `{"schema":{"type":"object","properties":{"zeta":{"type":"string"},"alpha":{"type":"string"}}}}`
	if err := json.Unmarshal([]byte(in), &g); err != nil {
		t.Fatal(err)
	}
	out, err := json.Marshal(anthropic.JSONOutputFormatParam{Schema: g.Schema.params()})
	if err != nil {
		t.Fatal(err)
	}
	z, a := strings.Index(string(out), "zeta"), strings.Index(string(out), "alpha")
	if z < 0 || a < 0 || z > a {
		t.Fatalf("schema fields were reordered or lost: %s", out)
	}
}
