package main

// Tank Tactics AI designer.
//
// A player picks a two-word name from the word banks and writes instructions
// (at most ttMaxWords words). One Claude call compiles the instructions into a
// Tactics (the JSON rule list the game's AI runs), checked by the game's own
// validator through Node, with one repair round if it complains. A second,
// separate call reads only the compiled rules (never the instructions) and
// picks three tags from ttTags. The player gets the name, the tags and the
// Tactics; the page never shows the Tactics itself.

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/anthropics/anthropic-sdk-go/v2"
	"github.com/anthropics/anthropic-sdk-go/v2/option"
)

//go:embed tank_tactics_prompt.md
var ttPromptTemplate string

const (
	ttDefaultModel = "claude-haiku-5-5"
	ttRepairRounds = 2 // extra tries when the validator finds problems
	ttMaxWords     = 1000
	ttMaxChars     = 9000
	ttPerIPHour    = 6   // builds per IP per hour
	ttGlobalDay    = 300 // builds per day, all players
	ttConcurrent   = 4   // builds running at once
	ttNodeTimeout  = 20 * time.Second
	ttCallTimeout  = 8 * time.Minute
)

var ttFirstWords = []string{
	"Iron", "Silent", "Crimson", "Rusty", "Lucky", "Grim", "Swift", "Patient",
	"Feral", "Hollow", "Golden", "Restless", "Stubborn", "Clever", "Wild", "Quiet",
	"Brass", "Frozen", "Burning", "Midnight", "Thunder", "Velvet", "Savage", "Sly",
	"Steady", "Reckless", "Shadow", "Copper", "Neon", "Ancient", "Polite", "Furious",
	"Sneaky", "Gentle", "Static", "Lonely", "Bold", "Cosmic", "Dusty", "Electric",
}

var ttSecondWords = []string{
	"Badger", "Comet", "Fortress", "Hornet", "Turtle", "Wolf", "Viper", "Anvil",
	"Raven", "Bulldog", "Phantom", "Mantis", "Hammer", "Lantern", "Cobra", "Boulder",
	"Falcon", "Goblin", "Kettle", "Moth", "Otter", "Pebble", "Rhino", "Scorpion",
	"Spider", "Thistle", "Walrus", "Yak", "Juggernaut", "Ghost", "Weasel", "Bison",
	"Mongoose", "Porcupine", "Specter", "Tortoise", "Jackal", "Gargoyle", "Hedgehog", "Kraken",
}

// What a tank's play can be labelled with. The tagger picks exactly three.
var ttTags = []string{
	// overall stance
	"Aggressive", "Defensive", "Balanced", "Reckless", "Cautious", "Patient", "Relentless", "Opportunist",
	"Methodical", "Unpredictable", "Stubborn", "Adaptive", "Calculating", "Impulsive", "Steady", "Erratic",
	// movement
	"Charger", "Flanker", "Circler", "Strafer", "Kiter", "Retreater", "Camper", "Wall Hugger",
	"Roamer", "Hunter", "Stalker", "Pursuer", "Evader", "Dodger", "Center Holder", "Corner Dweller",
	"Gap Controller", "Space Keeper", "Closer", "Long Range",
	// shooting
	"Sharpshooter", "Bank Shot Artist", "Spray and Pray", "Sniper", "Point Blank", "Leading Shooter", "Snap Shooter", "Patient Shooter",
	"Ammo Saver", "Ammo Burner", "Bullet Blocker", "Shell Wall", "Double Tapper", "Ricochet Fan", "Pressure Shooter", "Suppressor",
	// mines
	"Mine Layer", "Trapper", "Gap Miner", "Retreat Miner", "Remote Detonator", "Minefield Builder", "Bait and Blast", "Mine Shy",
	// cover and deception
	"Cover Lover", "Peeker", "Ambusher", "Baiter", "Trickster", "Feinter", "Lurker", "Hide and Seek",
	"Shadow Dancer", "Bluffer",
	// thinking style
	"Mood Reader", "Grudge Holder", "Counter Puncher", "Mirror", "Score Watcher", "Clock Watcher", "Strategist", "Analyst",
	"Memory Keeper", "Pattern Reader", "Mode Switcher", "Calm Under Fire", "Panicky", "Tilt Prone", "Comeback Kid", "Closer Under Pressure",
	// personality
	"Brawler", "Duelist", "Gentleman", "Bully", "Coward", "Daredevil", "Showoff", "Minimalist",
	"Overthinker", "Wildcard", "Tank Buster", "Survivor", "Hothead", "Iceman",
}

type ttValidation struct {
	OK       bool            `json:"ok"`
	Notes    []string        `json:"notes"`
	Errors   []string        `json:"errors"`
	Readable []string        `json:"readable"`
	Tactics  json.RawMessage `json:"tactics"`
}

type ttServer struct {
	setupMu sync.Mutex
	ready   bool
	client  anthropic.Client
	system  string

	mu      sync.Mutex
	perIP   map[string][]time.Time
	day     string
	dayUsed int
	slots   chan struct{}
}

var tt = &ttServer{perIP: map[string][]time.Time{}, slots: make(chan struct{}, ttConcurrent)}

func ttJSDir() string {
	if d := os.Getenv("TANK_TACTICS_DIR"); d != "" {
		return d
	}
	return filepath.Join("..", "games", "tank-tactics")
}

func ttNodeBin() string {
	if b := os.Getenv("NODE_BIN"); b != "" {
		return b
	}
	return "node"
}

// The key lives outside the repo: ANTHROPIC_API_KEY, or the file named by
// ANTHROPIC_API_KEY_FILE, or ~/.config/dmj_web/anthropic_api_key.
func ttAPIKey() (string, error) {
	if k := strings.TrimSpace(os.Getenv("ANTHROPIC_API_KEY")); k != "" {
		return k, nil
	}
	path := os.Getenv("ANTHROPIC_API_KEY_FILE")
	if path == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return "", err
		}
		path = filepath.Join(home, ".config", "dmj_web", "anthropic_api_key")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return "", fmt.Errorf("no Anthropic API key: %w", err)
	}
	k := strings.TrimSpace(string(data))
	if k == "" {
		return "", fmt.Errorf("%s is empty", path)
	}
	return k, nil
}

func ttNode(ctx context.Context, stdin []byte, args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, ttNodeTimeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, ttNodeBin(), append([]string{"--no-warnings", filepath.Join(ttJSDir(), "compiler-cli.mjs")}, args...)...)
	var out, errb bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &errb
	if stdin != nil {
		cmd.Stdin = bytes.NewReader(stdin)
	}
	if err := cmd.Run(); err != nil {
		return nil, fmt.Errorf("node %s: %v: %s", args[0], err, strings.TrimSpace(errb.String()))
	}
	return out.Bytes(), nil
}

// setup builds the client and the system prompt (vocabulary and examples come
// from the game's own code) the first time a build is asked for. A failure
// (say, no key yet) isn't remembered, so adding the key needs no restart.
func (s *ttServer) setup() error {
	s.setupMu.Lock()
	defer s.setupMu.Unlock()
	if s.ready {
		return nil
	}
	key, err := ttAPIKey()
	if err != nil {
		return err
	}
	vocab, err := ttNode(context.Background(), nil, "vocab")
	if err != nil {
		return err
	}
	examples, err := ttNode(context.Background(), nil, "examples")
	if err != nil {
		return err
	}
	s.system = strings.NewReplacer("{{VOCAB}}", string(vocab), "{{EXAMPLES}}", string(examples)).Replace(ttPromptTemplate)
	s.client = anthropic.NewClient(option.WithAPIKey(key), option.WithRequestTimeout(ttCallTimeout))
	s.ready = true
	return nil
}

// ttPerIPLimit is builds per IP per hour: TANK_TACTICS_PER_IP_HOUR (for local
// testing), else ttPerIPHour.
func ttPerIPLimit() int {
	if n, err := strconv.Atoi(os.Getenv("TANK_TACTICS_PER_IP_HOUR")); err == nil && n > 0 {
		return n
	}
	return ttPerIPHour
}

// allow applies the per-IP and daily limits; it counts the build if allowed.
func (s *ttServer) allow(ip string) (bool, string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	if today := now.Format("2006-01-02"); today != s.day {
		s.day, s.dayUsed = today, 0
	}
	if s.dayUsed >= ttGlobalDay {
		return false, "The AI workshop is closed for today. Try again tomorrow."
	}
	recent := s.perIP[ip][:0]
	for _, t := range s.perIP[ip] {
		if now.Sub(t) < time.Hour {
			recent = append(recent, t)
		}
	}
	if limit := ttPerIPLimit(); len(recent) >= limit {
		s.perIP[ip] = recent
		return false, fmt.Sprintf("You can build %d AIs an hour. Try again a little later.", limit)
	}
	s.perIP[ip] = append(recent, now)
	s.dayUsed++
	return true, ""
}

// ttModel is the model builds use: TANK_TACTICS_MODEL, else Haiku 5.5.
func ttModel() string {
	if m := os.Getenv("TANK_TACTICS_MODEL"); m != "" {
		return m
	}
	return ttDefaultModel
}

// ttCompileEffort is the compile call's effort: TANK_TACTICS_EFFORT, else medium.
func ttCompileEffort() anthropic.BetaOutputConfigEffort {
	if e := os.Getenv("TANK_TACTICS_EFFORT"); e != "" {
		return anthropic.BetaOutputConfigEffort(e)
	}
	return anthropic.BetaOutputConfigEffortMedium
}

// ttPrices are list prices in dollars per million tokens:
// input, 5-minute cache write, cache read, output.
var ttPrices = map[string][4]float64{
	"claude-haiku-5-5":  {0.10, 0.125, 0.01, 0.50},
	"claude-sonnet-5-5": {2, 2.5, 0.10, 10},
	"claude-opus-5-5":   {4, 5, 0.20, 20},
}

func ttBetaParams(system string, msgs []anthropic.BetaMessageParam, effort anthropic.BetaOutputConfigEffort, maxTokens int64) anthropic.BetaMessageNewParams {
	p := anthropic.BetaMessageNewParams{
		Model:     ttModel(),
		MaxTokens: maxTokens,
		System: []anthropic.BetaTextBlockParam{{
			Text:         system,
			CacheControl: anthropic.NewBetaCacheControlEphemeralParam(),
		}},
		Messages:     msgs,
		OutputConfig: anthropic.BetaOutputConfigParam{Effort: effort},
	}
	// On a policy decline the API re-runs the request on a fallback model.
	// Haiku has no server-side fallback.
	if !strings.HasPrefix(p.Model, "claude-haiku") {
		p.Betas = []anthropic.AnthropicBeta{anthropic.AnthropicBetaServerSideFallback2026_07_01}
		p.Fallbacks = anthropic.BetaFallbacksParamOfDefault()
	}
	return p
}

// call streams one request (long thinking can outlast a plain request) and
// returns the finished message.
func (s *ttServer) call(ctx context.Context, p anthropic.BetaMessageNewParams) (*anthropic.BetaMessage, error) {
	stream := s.client.Beta.Messages.NewStreaming(ctx, p)
	msg := anthropic.BetaMessage{}
	for stream.Next() {
		if err := msg.Accumulate(stream.Current()); err != nil {
			return nil, err
		}
	}
	if err := stream.Err(); err != nil {
		return nil, err
	}
	u := msg.Usage
	pr, ok := ttPrices[string(msg.Model)]
	if !ok {
		pr = ttPrices["claude-opus-5-5"]
	}
	cost := (float64(u.InputTokens)*pr[0] + float64(u.CacheCreationInputTokens)*pr[1] +
		float64(u.CacheReadInputTokens)*pr[2] + float64(u.OutputTokens)*pr[3]) / 1e6
	ttAddUsage(ctx, u.InputTokens, u.CacheCreationInputTokens, u.CacheReadInputTokens, u.OutputTokens, cost)
	fmt.Printf("tank-tactics: usage %s in=%d cache_write=%d cache_read=%d out=%d ~$%.4f\n",
		msg.Model, u.InputTokens, u.CacheCreationInputTokens, u.CacheReadInputTokens, u.OutputTokens, cost)
	switch msg.StopReason {
	case anthropic.BetaStopReasonRefusal:
		return nil, errors.New("the model declined these instructions")
	case anthropic.BetaStopReasonMaxTokens:
		return nil, errors.New("the model ran out of room")
	}
	return &msg, nil
}

func ttText(msg *anthropic.BetaMessage) string {
	var b strings.Builder
	for _, block := range msg.Content {
		if t, ok := block.AsAny().(anthropic.BetaTextBlock); ok {
			b.WriteString(t.Text)
		}
	}
	return b.String()
}

var ttFence = regexp.MustCompile("(?s)```(?:json)?\\s*(\\{.*\\})\\s*```")

func ttExtractJSON(text string) string {
	if m := ttFence.FindStringSubmatch(text); m != nil {
		return m[1]
	}
	if i, j := strings.Index(text, "{"), strings.LastIndex(text, "}"); i >= 0 && j > i {
		return text[i : j+1]
	}
	return text
}

func (s *ttServer) validate(ctx context.Context, raw string) (*ttValidation, error) {
	out, err := ttNode(ctx, []byte(raw), "validate")
	if err != nil {
		return nil, err
	}
	var v ttValidation
	if err := json.Unmarshal(out, &v); err != nil {
		return nil, fmt.Errorf("validator output: %w", err)
	}
	return &v, nil
}

// Notes the validator always adds that aren't worth a repair round.
func ttWorthRepair(v *ttValidation) bool {
	if !v.OK {
		return true
	}
	for _, n := range v.Notes {
		if !strings.HasPrefix(n, "added a fallback rule") {
			return true
		}
	}
	return false
}

// compile turns instructions into a validated Tactics. Returns the Tactics
// JSON as the model wrote it (the page validates it again itself) and the
// validator's readable view, which is all the tagger gets to see.
func (s *ttServer) compile(ctx context.Context, instructions string) (string, *ttValidation, error) {
	msgs := []anthropic.BetaMessageParam{anthropic.NewBetaUserMessage(anthropic.NewBetaTextBlock(
		"<instructions>\n" + instructions + "\n</instructions>"))}
	var raw string
	var v *ttValidation
	for attempt := 0; attempt <= ttRepairRounds; attempt++ {
		msg, err := s.call(ctx, ttBetaParams(s.system, msgs, ttCompileEffort(), 32000))
		if err != nil {
			return "", nil, err
		}
		raw = ttExtractJSON(ttText(msg))
		v, err = s.validate(ctx, raw)
		if err != nil {
			return "", nil, err
		}
		if !ttWorthRepair(v) {
			break
		}
		if attempt < ttRepairRounds {
			report, _ := json.Marshal(map[string][]string{"errors": v.Errors, "notes": v.Notes})
			msgs = append(msgs, msg.ToParam(), anthropic.NewBetaUserMessage(anthropic.NewBetaTextBlock(
				"The validator reported these problems with that Tactics:\n"+string(report)+
					"\nFix them and reply with the complete corrected Tactics in one ```json code block, and nothing else.")))
		}
	}
	if !v.OK {
		return "", nil, fmt.Errorf("compiled Tactics failed validation: %s", strings.Join(v.Errors, "; "))
	}
	return raw, v, nil
}

const ttTaggerSystem = `You label AI tanks in Tank Tactics, a top-down 1v1 tank game. Each tank is driven by a rule list: ten times a second the first rule whose conditions all hold runs.

You'll get one tank's rules, in plain English and as JSON. Pick the 3 tags from the allowed list that best describe how this tank will actually play, judging by what the rules make it do most of the time. Prefer tags that set this tank apart over generic ones, and don't pick two tags that say the same thing.`

func (s *ttServer) tag(ctx context.Context, v *ttValidation) ([]string, error) {
	compact, _ := json.Marshal(json.RawMessage(v.Tactics))
	user := "<rules>\n" + strings.Join(v.Readable, "\n") + "\n</rules>\n<rules_json>\n" + string(compact) + "\n</rules_json>"
	p := ttBetaParams(ttTaggerSystem, []anthropic.BetaMessageParam{anthropic.NewBetaUserMessage(anthropic.NewBetaTextBlock(user))},
		anthropic.BetaOutputConfigEffortMedium, 16000)
	p.OutputConfig.Format = anthropic.BetaJSONOutputFormatParam{Schema: map[string]any{
		"type": "object",
		"properties": map[string]any{
			"tags": map[string]any{"type": "array", "items": map[string]any{"type": "string", "enum": ttTags}},
		},
		"required":             []string{"tags"},
		"additionalProperties": false,
	}}
	msg, err := s.call(ctx, p)
	if err != nil {
		return nil, err
	}
	var out struct {
		Tags []string `json:"tags"`
	}
	if err := json.Unmarshal([]byte(ttText(msg)), &out); err != nil {
		return nil, fmt.Errorf("tagger output: %w", err)
	}
	allowed := map[string]bool{}
	for _, t := range ttTags {
		allowed[t] = true
	}
	seen := map[string]bool{}
	tags := []string{}
	for _, t := range out.Tags {
		if allowed[t] && !seen[t] && len(tags) < 3 {
			seen[t] = true
			tags = append(tags, t)
		}
	}
	if len(tags) < 3 {
		return nil, fmt.Errorf("tagger gave %d usable tags", len(tags))
	}
	return tags, nil
}

func ttContains(list []string, w string) bool {
	for _, x := range list {
		if x == w {
			return true
		}
	}
	return false
}

func ttError(w http.ResponseWriter, code int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(map[string]string{"error": msg})
}

func handleTTOptions(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		ttError(w, http.StatusMethodNotAllowed, "GET only")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{
		"first": ttFirstWords, "second": ttSecondWords, "tags": ttTags, "maxWords": ttMaxWords,
	})
}

func handleTTBuild(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		ttError(w, http.StatusMethodNotAllowed, "POST only")
		return
	}
	var req struct {
		First        string `json:"first"`
		Second       string `json:"second"`
		Instructions string `json:"instructions"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&req); err != nil {
		ttError(w, http.StatusBadRequest, "Bad request.")
		return
	}
	playerID := r.Header.Get("X-Player-ID")
	if !isValidPlayerID(playerID) {
		ttError(w, http.StatusBadRequest, "Missing player ID.")
		return
	}
	// The name is optional here: players usually name the tank after seeing its tags.
	if (req.First != "" || req.Second != "") && (!ttContains(ttFirstWords, req.First) || !ttContains(ttSecondWords, req.Second)) {
		ttError(w, http.StatusBadRequest, "Pick both words of the name from the word banks.")
		return
	}
	instr := strings.TrimSpace(req.Instructions)
	if n := len(strings.Fields(instr)); n == 0 {
		ttError(w, http.StatusBadRequest, "Write some instructions for your AI first.")
		return
	} else if n > ttMaxWords || len(instr) > ttMaxChars {
		ttError(w, http.StatusBadRequest, fmt.Sprintf("Instructions are limited to %d words.", ttMaxWords))
		return
	}
	if err := tt.setup(); err != nil {
		fmt.Fprintf(os.Stderr, "tank-tactics: setup: %v\n", err)
		ttError(w, http.StatusServiceUnavailable, "The AI workshop isn't set up on this server yet.")
		return
	}
	if ok, msg := tt.allow(getClientIP(r)); !ok {
		ttError(w, http.StatusTooManyRequests, msg)
		return
	}
	select {
	case tt.slots <- struct{}{}:
		defer func() { <-tt.slots }()
	default:
		ttError(w, http.StatusServiceUnavailable, "The workshop is busy. Try again in a minute.")
		return
	}

	usage := &ttUsage{}
	ctx, cancel := context.WithTimeout(ttWithUsage(r.Context(), usage), 12*time.Minute)
	defer cancel()
	started := time.Now()
	rec := ttBuildRecord{First: req.First, Second: req.Second, Instructions: instr, Usage: usage,
		IP: getClientIP(r), UA: r.Header.Get("User-Agent"), Player: playerID,
		Model: ttModel(), Effort: string(ttCompileEffort())}
	fail := func(err error) {
		rec.Status, rec.Error, rec.Took = "error", err.Error(), time.Since(started)
		ttSaveBuild(rec)
	}
	raw, v, err := tt.compile(ctx, instr)
	if err != nil {
		fail(err)
		fmt.Fprintf(os.Stderr, "tank-tactics: compile: %v\n", err)
		ttError(w, http.StatusBadGateway, "Couldn't build your AI this time. Try again, or reword your instructions.")
		return
	}
	rec.Tactics, rec.Readable = raw, v.Readable
	tags, err := tt.tag(ctx, v)
	if err != nil {
		fail(err)
		fmt.Fprintf(os.Stderr, "tank-tactics: tag: %v\n", err)
		ttError(w, http.StatusBadGateway, "Couldn't build your AI this time. Try again.")
		return
	}
	rec.Status, rec.Tags, rec.Took = "ok", tags, time.Since(started)
	id := ttSaveBuild(rec)
	fmt.Printf("tank-tactics: built #%d %s %s in %s, ~$%.3f\n", id, req.First, req.Second, rec.Took.Round(time.Second), usage.cost)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]any{
		"id":      id,
		"name":    strings.TrimSpace(req.First + " " + req.Second),
		"tags":    tags,
		"tactics": json.RawMessage(raw),
	})
}

func registerTankTacticsRoutes() {
	ttOpenDB()
	registerTankTacticsPlayRoutes()
	http.HandleFunc("/tank-tactics/options", cors(handleTTOptions))
	registerRoute("GET", "/tank-tactics/options", "Tank Tactics name words and tags")
	http.HandleFunc("/tank-tactics/build", cors(handleTTBuild))
	registerRoute("POST", "/tank-tactics/build", "Compile Tank Tactics instructions into an AI (Claude)")
}
