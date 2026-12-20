package main

// ---------------------------------------------------------------------------
// Motion relay: pairs a phone ("pad") with a desktop page ("host") by a short
// room code, forwards WebRTC signaling between them, and relays their data
// whenever peer-to-peer is not up. Ported from the motionlab repo's
// server/relay.js; the wire protocol is unchanged so games/motion/link.js
// speaks to either.
//
//   host -> server  {t:'host', room?, key?}       claim a new room, or reclaim one
//   server -> host  {t:'room', room, key}          room granted (key lets a reload reclaim it)
//   server -> host  {t:'peer', id, info}           a pad joined (also sent on reclaim)
//   server -> host  {t:'peer-gone', id}
//   server -> host  {t:'replaced'}                 another tab reclaimed this room
//   host -> server  {t:'to', id, d}                forward d to one pad ('*' = all)
//   server -> host  {t:'from', id, d}              d sent up by a pad
//
//   pad -> server   {t:'join', room, info}
//   server -> pad   {t:'joined', id, room, host:bool}
//   server -> pad   {t:'host-back'} / {t:'host-gone'}
//   server -> pad   {t:'err', code}                'no-room' | 'full' | 'busy'
//   pad -> server   {t:'up', d}                    forward d to the host
//   server -> pad   {t:'down', d}                  d sent by the host
//
// `d` is opaque to the server. State is in memory only.
//
// POST /motion/rec stores a recorded take (flick calibration) as JSON under
// MOTION_RECORD_DIR. Only a page that currently owns a room, proven with the
// room key, may upload.
// ---------------------------------------------------------------------------

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
)

const (
	motionAlphabet   = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
	motionMaxPads    = 24 // the party game seats 10; a phone that drops and returns can hold two slots for up to 35 s
	motionMaxRooms   = 2000
	motionMaxMsg     = 16 * 1024
	motionRatePerSec = 400 // per connection; motion is ~60-200/s
	motionRoomTTL    = 30 * time.Minute
	motionSendQueue  = 256 // per-connection outbound queue; full = drop (stale motion is worthless)
	motionMaxRec     = 3 << 20
	motionMaxFiles   = 5000
)

var (
	motionCodeRe = regexp.MustCompile(`^[A-Z2-9]{4,8}$`)
	motionKeyRe  = regexp.MustCompile(`^[0-9a-f]{24}$`)
	motionSafeRe = regexp.MustCompile(`[^A-Za-z0-9_-]`)
)

type motionConn struct {
	c    *websocket.Conn
	out  chan []byte
	role string // "", "host", "pad"
	room string
	id   string
	info json.RawMessage
}

// push queues a message without blocking; drops it if the client is too slow.
func (m *motionConn) push(v any) {
	if m == nil {
		return
	}
	b, err := json.Marshal(v)
	if err != nil {
		return
	}
	select {
	case m.out <- b:
	default:
	}
}

type motionRoom struct {
	key        string
	host       *motionConn
	pads       map[string]*motionConn
	padOrder   []string
	emptySince time.Time // zero while anyone is connected
}

var motion = struct {
	sync.Mutex
	rooms     map[string]*motionRoom
	nextPadID int
}{rooms: map[string]*motionRoom{}, nextPadID: 1}

type motionMsg struct {
	T    string          `json:"t"`
	Room string          `json:"room"`
	Key  string          `json:"key"`
	ID   string          `json:"id"`
	Info json.RawMessage `json:"info"`
	D    json.RawMessage `json:"d"`
	C    json.RawMessage `json:"c"`
}

func registerMotionRoutes() {
	http.HandleFunc("/motion/ws", motionWS)
	registerRoute("GET", "/motion/ws", "WebSocket relay pairing phones with desktop pages")
	http.HandleFunc("/motion/health", cors(motionHealth))
	registerRoute("GET", "/motion/health", "Motion relay status")
	http.HandleFunc("/motion/rec", cors(motionSaveRecording))
	registerRoute("POST", "/motion/rec", "Store a motion calibration take (room owners only)")
	go motionJanitor()
}

func motionRandHex(n int) string {
	b := make([]byte, n)
	rand.Read(b)
	return hex.EncodeToString(b)
}

// motionNewCode must be called with motion locked.
func motionNewCode() string {
	b := make([]byte, 4)
	for i := 0; i < 50; i++ {
		rand.Read(b)
		code := make([]byte, 4)
		for j := range b {
			code[j] = motionAlphabet[int(b[j])%len(motionAlphabet)]
		}
		if _, taken := motion.rooms[string(code)]; !taken {
			return string(code)
		}
	}
	return ""
}

func motionWS(w http.ResponseWriter, r *http.Request) {
	origins := []string{
		"danbotlab.com", "*.danbotlab.com",
		"danbotlab", "*.danbotlab", "localhost", "localhost:*",
	}
	// Pages the API already accepts (CORS_ORIGIN) may open the socket too, for LAN testing.
	for _, o := range strings.Split(corsOrigin, ",") {
		if u, err := url.Parse(strings.TrimSpace(o)); err == nil && u.Host != "" {
			origins = append(origins, u.Host)
		}
	}
	c, err := websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: origins})
	if err != nil {
		return
	}
	c.SetReadLimit(motionMaxMsg)

	ctx, cancel := context.WithCancel(context.Background())
	m := &motionConn{c: c, out: make(chan []byte, motionSendQueue)}

	// Writer: the only goroutine that writes to c.
	go func() {
		ping := time.NewTicker(20 * time.Second)
		defer ping.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case b := <-m.out:
				wctx, wcancel := context.WithTimeout(ctx, 5*time.Second)
				err := c.Write(wctx, websocket.MessageText, b)
				wcancel()
				if err != nil {
					cancel()
					return
				}
			case <-ping.C:
				pctx, pcancel := context.WithTimeout(ctx, 15*time.Second)
				err := c.Ping(pctx)
				pcancel()
				if err != nil {
					cancel()
					return
				}
			}
		}
	}()

	defer func() {
		cancel()
		motionLeave(m)
		c.CloseNow()
	}()

	budget, budgetAt := motionRatePerSec, time.Now()
	for {
		typ, raw, err := c.Read(ctx)
		if err != nil {
			return
		}
		if now := time.Now(); now.Sub(budgetAt) >= time.Second {
			budget, budgetAt = motionRatePerSec, now
		}
		if budget--; budget < 0 || typ != websocket.MessageText {
			continue // over budget, or binary: drop silently
		}
		var msg motionMsg
		if json.Unmarshal(raw, &msg) != nil {
			continue
		}
		motionHandle(m, &msg)
	}
}

func motionHandle(m *motionConn, msg *motionMsg) {
	switch msg.T {
	case "host":
		if m.role == "" || m.role == "host" {
			motionClaimHost(m, msg)
		}
	case "join":
		if m.role == "" {
			motionJoin(m, msg)
		}
	case "to":
		if m.role != "host" {
			return
		}
		motion.Lock()
		r := motion.rooms[m.room]
		var targets []*motionConn
		if r != nil && r.host == m {
			if msg.ID == "*" {
				for _, id := range r.padOrder {
					targets = append(targets, r.pads[id])
				}
			} else if p := r.pads[msg.ID]; p != nil {
				targets = append(targets, p)
			}
		}
		motion.Unlock()
		for _, p := range targets {
			p.push(map[string]any{"t": "down", "d": msg.D})
		}
	case "up":
		if m.role != "pad" {
			return
		}
		motion.Lock()
		var host *motionConn
		if r := motion.rooms[m.room]; r != nil {
			host = r.host
		}
		motion.Unlock()
		host.push(map[string]any{"t": "from", "id": m.id, "d": msg.D})
	case "ping":
		m.push(map[string]any{"t": "pong", "c": msg.C})
	}
}

func motionClaimHost(m *motionConn, msg *motionMsg) {
	room := strings.ToUpper(msg.Room)
	key := ""
	if motionKeyRe.MatchString(msg.Key) {
		key = msg.Key
	}

	motion.Lock()
	r := motion.rooms[room]
	if r != nil && r.key != key {
		r, room = nil, "" // someone else's room: issue a fresh one
	}
	if r == nil {
		if len(motion.rooms) >= motionMaxRooms {
			motion.Unlock()
			m.push(map[string]any{"t": "err", "code": "busy"})
			return
		}
		// A remembered code that has since expired is reissued to the tab that held it.
		_, taken := motion.rooms[room]
		reuse := motionCodeRe.MatchString(room) && !taken && key != ""
		if !reuse {
			room = motionNewCode()
			key = motionRandHex(12)
			if room == "" {
				motion.Unlock()
				m.push(map[string]any{"t": "err", "code": "busy"})
				return
			}
		}
		r = &motionRoom{key: key, pads: map[string]*motionConn{}}
		motion.rooms[room] = r
	}
	old := r.host // a replaced tab stops owning the room: "to" and leave both check r.host
	r.host = m
	r.emptySince = time.Time{}
	m.role, m.room = "host", room
	type peerMsg struct {
		pad  *motionConn
		info json.RawMessage
		id   string
	}
	var peers []peerMsg
	for _, id := range r.padOrder {
		p := r.pads[id]
		peers = append(peers, peerMsg{p, p.info, id})
	}
	roomKey := r.key
	motion.Unlock()

	if old != nil && old != m {
		old.push(map[string]any{"t": "replaced"})
	}
	m.push(map[string]any{"t": "room", "room": room, "key": roomKey})
	for _, p := range peers {
		m.push(map[string]any{"t": "peer", "id": p.id, "info": p.info})
		p.pad.push(map[string]any{"t": "host-back"})
	}
}

func motionJoin(m *motionConn, msg *motionMsg) {
	room := strings.ToUpper(msg.Room)
	info := msg.Info
	if len(info) == 0 || info[0] != '{' {
		info = json.RawMessage(`{}`)
	}

	motion.Lock()
	r := motion.rooms[room]
	if r == nil {
		motion.Unlock()
		m.push(map[string]any{"t": "err", "code": "no-room"})
		return
	}
	if len(r.pads) >= motionMaxPads {
		motion.Unlock()
		m.push(map[string]any{"t": "err", "code": "full"})
		return
	}
	id := "p" + strconv.Itoa(motion.nextPadID)
	motion.nextPadID++
	m.role, m.room, m.id, m.info = "pad", room, id, info
	r.pads[id] = m
	r.padOrder = append(r.padOrder, id)
	r.emptySince = time.Time{}
	host := r.host
	motion.Unlock()

	m.push(map[string]any{"t": "joined", "id": id, "room": room, "host": host != nil})
	host.push(map[string]any{"t": "peer", "id": id, "info": info})
}

func motionLeave(m *motionConn) {
	motion.Lock()
	r := motion.rooms[m.room]
	if r == nil {
		motion.Unlock()
		return
	}
	var notify []*motionConn
	var msg map[string]any
	if m.role == "host" && r.host == m {
		r.host = nil
		for _, id := range r.padOrder {
			notify = append(notify, r.pads[id])
		}
		msg = map[string]any{"t": "host-gone"}
	} else if m.role == "pad" && r.pads[m.id] == m {
		delete(r.pads, m.id)
		for i, id := range r.padOrder {
			if id == m.id {
				r.padOrder = append(r.padOrder[:i], r.padOrder[i+1:]...)
				break
			}
		}
		if r.host != nil {
			notify = append(notify, r.host)
		}
		msg = map[string]any{"t": "peer-gone", "id": m.id}
	}
	if r.host == nil && len(r.pads) == 0 {
		r.emptySince = time.Now()
	}
	motion.Unlock()
	for _, n := range notify {
		n.push(msg)
	}
}

func motionJanitor() {
	for range time.Tick(20 * time.Second) {
		motion.Lock()
		for code, r := range motion.rooms {
			if !r.emptySince.IsZero() && time.Since(r.emptySince) > motionRoomTTL {
				delete(motion.rooms, code)
			}
		}
		motion.Unlock()
	}
}

func motionHealth(w http.ResponseWriter, r *http.Request) {
	motion.Lock()
	n := len(motion.rooms)
	motion.Unlock()
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "rooms": n})
}

// motionOwnsRoom reports whether key is the host key of a live room.
func motionOwnsRoom(room, key string) bool {
	motion.Lock()
	defer motion.Unlock()
	r := motion.rooms[strings.ToUpper(room)]
	return r != nil && key != "" && r.key == key
}

// ---- recordings ------------------------------------------------------------

var motionRec = struct {
	sync.Mutex
	count int // -1 until counted
}{count: -1}

func motionRecordDir() string {
	if d := os.Getenv("MOTION_RECORD_DIR"); d != "" {
		return d
	}
	return "motion_recordings"
}

func motionSaveRecording(w http.ResponseWriter, r *http.Request) {
	done := func(code int, v any) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(code)
		json.NewEncoder(w).Encode(v)
	}
	if r.Method != http.MethodPost {
		done(http.StatusMethodNotAllowed, map[string]string{"error": "POST only"})
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, motionMaxRec+1))
	if err != nil {
		done(400, map[string]string{"error": "bad recording"})
		return
	}
	if len(body) > motionMaxRec {
		done(413, map[string]string{"error": "too big"})
		return
	}
	var rec map[string]any
	if json.Unmarshal(body, &rec) != nil {
		done(400, map[string]string{"error": "bad recording"})
		return
	}
	str := func(k string) string { s, _ := rec[k].(string); return s }
	safe := func(k string) string {
		if rec[k] == nil {
			return ""
		}
		s := motionSafeRe.ReplaceAllString(fmt.Sprint(rec[k]), "")
		if len(s) > 40 {
			s = s[:40]
		}
		return s
	}

	motion.Lock()
	room := motion.rooms[strings.ToUpper(str("room"))]
	owner := room != nil && str("key") != "" && room.key == str("key")
	motion.Unlock()
	if !owner {
		done(403, map[string]string{"error": "not a room owner"})
		return
	}
	session, prompt := safe("session"), safe("prompt")
	if _, ok := rec["frames"].([]any); !ok || session == "" || prompt == "" {
		done(400, map[string]string{"error": "bad recording"})
		return
	}

	motionRec.Lock()
	defer motionRec.Unlock()
	base := motionRecordDir()
	if motionRec.count < 0 {
		motionRec.count = 0
		dirs, _ := os.ReadDir(base)
		for _, d := range dirs {
			if d.IsDir() {
				files, _ := os.ReadDir(filepath.Join(base, d.Name()))
				motionRec.count += len(files)
			}
		}
	}
	if motionRec.count >= motionMaxFiles {
		done(507, map[string]string{"error": "recording store full"})
		return
	}
	dir := filepath.Join(base, session)
	if err := os.MkdirAll(dir, 0o750); err != nil {
		done(500, map[string]string{"error": "cannot store"})
		return
	}
	delete(rec, "key")
	name := fmt.Sprintf("%s-%s-%d.json", prompt, safe("take"), time.Now().UnixMilli())
	out, _ := json.Marshal(rec)
	if err := os.WriteFile(filepath.Join(dir, name), out, 0o640); err != nil {
		done(500, map[string]string{"error": "cannot store"})
		return
	}
	motionRec.count++
	done(200, map[string]string{"ok": "true", "file": session + "/" + name})
}
