package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func motionDial(t *testing.T, ctx context.Context, url string) *websocket.Conn {
	t.Helper()
	c, _, err := websocket.Dial(ctx, url, &websocket.DialOptions{HTTPHeader: http.Header{"Origin": {"https://danbotlab.com"}}})
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	return c
}

func motionSend(t *testing.T, ctx context.Context, c *websocket.Conn, v any) {
	t.Helper()
	b, _ := json.Marshal(v)
	if err := c.Write(ctx, websocket.MessageText, b); err != nil {
		t.Fatalf("write: %v", err)
	}
}

func motionRecv(t *testing.T, ctx context.Context, c *websocket.Conn) map[string]any {
	t.Helper()
	_, b, err := c.Read(ctx)
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	var m map[string]any
	json.Unmarshal(b, &m)
	return m
}

func TestMotionRelayPairing(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(motionWS))
	defer srv.Close()
	url := "ws" + strings.TrimPrefix(srv.URL, "http")
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	host := motionDial(t, ctx, url)
	defer host.CloseNow()
	motionSend(t, ctx, host, map[string]any{"t": "host"})
	room := motionRecv(t, ctx, host)
	if room["t"] != "room" || len(room["room"].(string)) != 4 || len(room["key"].(string)) != 24 {
		t.Fatalf("bad room grant: %v", room)
	}
	code, key := room["room"].(string), room["key"].(string)

	pad := motionDial(t, ctx, url)
	defer pad.CloseNow()
	motionSend(t, ctx, pad, map[string]any{"t": "join", "room": strings.ToLower(code), "info": map[string]any{"os": "iOS"}})
	if j := motionRecv(t, ctx, pad); j["t"] != "joined" || j["host"] != true {
		t.Fatalf("bad join: %v", j)
	}
	peer := motionRecv(t, ctx, host)
	if peer["t"] != "peer" || peer["info"].(map[string]any)["os"] != "iOS" {
		t.Fatalf("bad peer: %v", peer)
	}
	id := peer["id"].(string)

	motionSend(t, ctx, pad, map[string]any{"t": "up", "d": map[string]any{"k": "throw", "v": 3.5}})
	if f := motionRecv(t, ctx, host); f["t"] != "from" || f["id"] != id || f["d"].(map[string]any)["v"] != 3.5 {
		t.Fatalf("bad up: %v", f)
	}
	motionSend(t, ctx, host, map[string]any{"t": "to", "id": id, "d": map[string]any{"k": "ack"}})
	if d := motionRecv(t, ctx, pad); d["t"] != "down" || d["d"].(map[string]any)["k"] != "ack" {
		t.Fatalf("bad down: %v", d)
	}

	// A wrong key gets a fresh room; the right key reclaims and replaces the old tab.
	stranger := motionDial(t, ctx, url)
	defer stranger.CloseNow()
	motionSend(t, ctx, stranger, map[string]any{"t": "host", "room": code, "key": strings.Repeat("0", 24)})
	if r := motionRecv(t, ctx, stranger); r["room"] == code {
		t.Fatalf("stranger got someone else's room")
	}
	reload := motionDial(t, ctx, url)
	defer reload.CloseNow()
	motionSend(t, ctx, reload, map[string]any{"t": "host", "room": code, "key": key})
	if r := motionRecv(t, ctx, reload); r["room"] != code {
		t.Fatalf("reclaim failed: %v", r)
	}
	if p := motionRecv(t, ctx, reload); p["t"] != "peer" || p["id"] != id {
		t.Fatalf("reclaim did not re-announce the pad: %v", p)
	}
	if r := motionRecv(t, ctx, host); r["t"] != "replaced" {
		t.Fatalf("old tab not told it was replaced: %v", r)
	}
	if b := motionRecv(t, ctx, pad); b["t"] != "host-back" {
		t.Fatalf("pad not told host is back: %v", b)
	}

	// Pad leaving is reported to the current host.
	pad.Close(websocket.StatusNormalClosure, "")
	if g := motionRecv(t, ctx, reload); g["t"] != "peer-gone" || g["id"] != id {
		t.Fatalf("bad peer-gone: %v", g)
	}

	// A bad origin is refused.
	if _, _, err := websocket.Dial(ctx, url, &websocket.DialOptions{HTTPHeader: http.Header{"Origin": {"https://evil.example"}}}); err == nil {
		t.Fatalf("foreign origin accepted")
	}
}
