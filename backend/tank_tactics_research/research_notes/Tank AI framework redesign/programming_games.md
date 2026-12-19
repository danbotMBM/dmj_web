# Player-authored AI in games: authoring models, concurrency, fairness, readability

Scope note: this is a time-boxed survey of about 15 searches and fetches. Primary sources are official docs and wikis (RoboWiki, Robocode API, Screeps docs, Gladiabots wiki, Battlecode specs). Gamer sentiment comes from reviews and Steam threads, and those items are marked as **[opinion]**. Some items come only from search-result snippets, not full-page fetches, and are marked **[snippet]**.

## Gambit and tactics systems (FFXII, Dragon Age): rationale and criticisms

### Takeaway
FFXII's gambits were designed to let players run a real-time party without micromanaging it. The model is an ordered list of condition and action pairs where the first match wins and each character gets one action. Dragon Age: Origins' deep tactics menus were well liked, and Inquisition's simpler version drew criticism. I found almost no primary designer material on the weaknesses of priority lists. The criticisms below are partly inference from the structure of these systems.

### Cited Findings
- FFXII designer Takashi Katano said Hiroyuki Ito's Final Fantasy IV monster AI was the precedent: "that precedent allowed us to manage the party without micromanaging the characters". He also said having the player command every party member "would have taken away from what was supposed to be the fun of the game", and "We didn't want it to be overwhelming, so we went with the Gambit system." — [Game Developer](https://gamedeveloper.com/design/why-i-final-fantasy-iv-i-was-key-to-i-ffxii-i-s-ai-driven-gambit-system)
- Katano admitted "Maybe Gambits were a little more complicated" than the FFIV precedent. He also gave an emergent side effect: an autonomous party member "might wander off over there" and trigger a cutscene. — [Game Developer](https://gamedeveloper.com/design/why-i-final-fantasy-iv-i-was-key-to-i-ffxii-i-s-ai-driven-gambit-system)
- The FFIV version of the idea was AI for enemy monsters, not for party members (Hiroaki Kato). Kato also said the team wanted battles to flow smoothly in real time, and gambits were how they solved that. — [GamesRadar](https://www.gamesradar.com/the-men-behind-final-fantasy-xii) / [SpazioGames, Italian translation, snippet](https://www.spaziogames.it/notizie/square-enix-sui-gambit-di-final-fantasy-xii-343461) **[snippet]**
- Satoru Koyama, lead battle programmer on FFVII Remake, said "My goal is to surpass Final Fantasy XII's Gambit system". Developers still treat gambits as a high-water mark. — [GamesRadar](https://gamesradar.com/lead-final-fantasy-7-remake-combat-dev-wants-to-surpass-one-of-ff12s-most-praised-features) **[snippet]**
- PC Gamer has published an opinion piece calling for modern developers to "take another pass" at FFXII's gambit system. — [PC Gamer](https://www.pcgamer.com/au/games/final-fantasy/turn-based-rpgs-are-officially-back-in-fashion-but-i-want-more-its-time-for-modern-developers-to-take-another-pass-at-ff12s-gambit-system/) **[opinion, title only]**
- Dragon Age: Inquisition: one review said "the behaviour options are very disappointing when compared to the Tactics menus of Origins and II". GameStar said Inquisition's tactical orders are "much simpler than in Origins". A blog critique praised Origins because you could "pick which abilities/spells they use in what order". — [Co-optimus](https://www.co-optimus.com/blog/article-poster/2874/5-things-dragon-age-inquisition-did-so-wrong.html); [GameStar](https://www.gamestar.de/artikel/dragon-age-inquisition-groesse-ist-nicht-alles,3080182,seite4.html) **[opinion, snippet]**
- Dragon Age: The Veilguard later removed the tactical camera and direct control of companions. BioWare said the combat was "more technically demanding on the player", which is why players control only one character. — [PC Gamer](https://pcgamer.com/games/dragon-age/dragon-age-the-veilguard-s-combat-is-more-technically-demanding-on-the-player-bioware-says-which-is-why-we-ll-only-be-controlling-one-character); [TechRadar](https://www.techradar.com/gaming/consoles-pc/dragon-age-the-veilguard-has-removed-the-tactical-camera-and-wont-let-you-control-your-companions) **[snippet]**

### Inferences
- Gambits were built to reduce cognitive load for a party of helpers, not to make each unit distinctive. That matches the owner's complaint: a flat priority list with one action per decision is a delegation tool, not a personality tool. Two lists that share their top rules ("shoot if in range", "heal if low") play almost the same.
- Players were drawn to the ordering itself: which abilities, in what order. Expressiveness came from choosing and ranking. Cutting that (Inquisition) was criticised, so any redesign should keep explicit priorities somewhere, even if it adds concurrency.

### Gaps
- I found no primary source (GDC talk or postmortem) that systematically lists criticisms of priority lists, such as ordering puzzles or the inability to express multi-step plans. These are well known in the community but unsourced here.
- I did not verify Dragon Age: Origins' tactic-slot counts or how it handled the "one action" limit.

## Robot programming games: authoring models

### Takeaway
The best-regarded robot-programming games split a unit into independently controlled parts, or let the author queue several non-blocking commands per tick. Robocode, the clearest precedent for a tank game, separates body, gun and radar, each with its own turn-rate limit, and fixes the order in which each tick is resolved. Visual systems (Gladiabots, Carnage Heart) keep "one action at a time" but add structure: sub-trees, connectors, flowchart loops and a node budget.

### Cited Findings
**Robocode** (Java, tanks)
- A robot "consists of three individual parts": the body moves and turns, the gun is mounted on the body and turns and fires, and the radar is mounted on the gun and scans "when moved", which generates `onScannedRobot()` events. — [RoboWiki: Robot Anatomy](https://robowiki.net/wiki/Robocode/Robot_Anatomy)
- Turn rates: the body turns at most (10 − 0.75·|velocity|) degrees per turn, the gun 20 degrees per turn on top of the body's rotation, and the radar 45 degrees per turn on top of the gun's. Acceleration is 1 px/turn², deceleration 2, and maximum speed 8 px/turn. — [RoboWiki: Game Physics](https://robowiki.net/wiki/Robocode/Game_Physics)
- Firepower trade-offs: damage is 4·p, plus 2·(p−1) when p > 1. Bullet speed is 20 − 3p. Gun heat per shot is 1 + p/5, the gun cannot fire while hot, and all guns start hot. A hit returns 3·p energy to the shooter. — [RoboWiki: Game Physics](https://robowiki.net/wiki/Robocode/Game_Physics)
- Fixed tick order: robots run until they act, then time advances, bullets move and collide, robots move, scans run, robots resume, and event queues are processed. Within movement, the order is gun, radar, heading, acceleration, velocity, distance. Firing happens before the gun turns on the same tick. — [RoboWiki: Game Physics](https://robowiki.net/wiki/Robocode/Game_Physics)
- AdvancedRobot `setTurnGunRight` and the other `set*` calls are non-blocking. They queue commands and return immediately, and `execute()` must be called or "these calls will never get executed". This is how one robot drives, aims and scans in the same tick. — [Robocode API: AdvancedRobot](https://robocode.sourceforge.io/docs/robocode/robocode/AdvancedRobot.html)
- Time budget: `onSkippedTurn` fires "when the robot takes too much time between actions". The robot is forced to skip a turn, and you "must take an action every turn in order to participate". — [Robocode API: SkippedTurnEvent](https://jd12.github.io/RobocodeInitial/robocode/SkippedTurnEvent.html) **[snippet]**
- Common community pattern for dependent commands: fire only once `getGunTurnRemaining() < 0.001`, after the gun has finished turning. Coordinating the parts is left to the author. — [FAU lecture slides](https://www5.cs.fau.de/de/fileadmin/lectures/2012s/Lecture.2012s.RoboCode/robocode_short_topic_migrating_to_advanced_robot.pdf) **[snippet]**
- The newer Robocode Tank Royale has bot APIs for multiple languages (for example .NET). — [Tank Royale API](https://robocode-dev.github.io/tank-royale/api/dotnet/api/Robocode.TankRoyale.BotApi.Bot.html)

**Gladiabots** (visual AI graph, squad of bots)
- Node types: one Root, Action nodes (rectangles, valid if the bot can perform the action), Condition nodes (ovals, which gate their children), Connector nodes (diamonds, always valid, linking every parent to every child), and Sub-AI nodes (a whole AI reused, and nestable). AND, OR and XOR are built by arranging condition nodes. — [Gladiabots wiki: Bot programming](https://wiki.gladiabots.com/index.php?title=Bot_programming)
- Evaluation is depth-first from the root, checking children "counterclockwise, searching for the first valid branch leading to an action". It backtracks when a branch yields nothing and idles if no action is found. "Bots perform only one action at a time." — [Gladiabots wiki: Bot programming](https://wiki.gladiabots.com/index.php?title=Bot_programming). A Steam guide describes the order as "left to right, top to bottom", which conflicts with "counterclockwise". — [Steam guide](https://steamcommunity.com/sharedfiles/filedetails/?id=1759851189) **[snippet]**
- Evaluation is "instant and is not wasting any time from the current tick". Decisions use the previous tick's actions and start-of-tick health, shield and range. — [Gladiabots wiki](https://wiki.gladiabots.com/index.php?title=Bot_programming)
- Tagging and counting actions run immediately. Other actions become instructions carried out over the next 10 turns. Only actions and conditions count toward the node limit, and a sub-AI used several times counts each time, which a Steam user found surprising. — [Gladiabots wiki: Advanced](https://wiki.gladiabots.com/index.php?title=Advanced); [Steam discussion](https://steamcommunity.com/app/871930/discussions/0/1642039362988268518/) **[snippet]**
- The community strategy guide has class-specific tactics: shotgun closes to medium range and waits for at least two targets, sniper prioritises the enemy sniper, and machine gun holds bases. It also covers focus fire, target persistence ("avoid wasted time switching"), retreating "only as long as someone is attacking", and avoiding being flanked. — [Gladiabots wiki: Strategies](https://wiki.gladiabots.com/index.php?title=Strategies)

**Carnage Heart** (PS1, 1995)
- Players program OKE mechs by placing chips on a grid. The CPU chosen in hardware design sets the grid size. Control starts at the top-left, follows chip connections, and loops back to the top-left when it leaves the board. Chips cover movement, aiming and firing, scanning, projectile detection, random numbers, variables and checks, and inter-unit communication over coloured channels. Hardware (body, weapons, engine, CPU, fuel, armour) is designed first, and there is no direct control in battle. — [Wikipedia: Carnage Heart](https://en.wikipedia.org/wiki/Carnage_Heart)
- Reception: Next Generation called it possibly "the most innovative, sophisticated, and complicated strategy game ever released for a console system", but said most players would find it overwhelming. EGM's label was "Game you Need a Ph.D. to Play". — [Wikipedia: Carnage Heart](https://en.wikipedia.org/wiki/Carnage_Heart) **[opinion, via Wikipedia]**

**Screeps, Battlecode**: see the fairness section.

### Inferences
- Robocode's split into body, gun and radar fits Tank Tactics directly. A tank naturally runs three or more concurrent "channels" (movement, turret aim, fire decision, possibly sensing or abilities), each with its own physical rate limit. Expressiveness comes from combining channel behaviours, not from choosing one action.
- Gladiabots shows that you can keep first-match-wins semantics and still get structure. Hierarchy (sub-AIs), shared conditions (connectors) and a node budget all help. Its "one action at a time" is tolerable because actions there are higher-level and last up to 10 turns.
- Carnage Heart ties program size to a hardware choice (CPU sets board size). Bounding complexity through loadout is a good idea in principle, but the raw flowchart was widely seen as too hard. For Tank Tactics, the LLM takes the place of the hard editor.

### Gaps
- Not researched within the tool budget: Colobot, CodeCombat, Bitburner, Halite, CodinGame, and the Zachtronics games (constraint-as-design rationale, histograms of solution cost). The writer should not make claims about these from these notes.
- I could not confirm a primary source for how Gladiabots highlights the active node path in its replay or debug viewer.

## Concurrency models

### Takeaway
There are two dominant patterns. One is "parallel channels" (Robocode's non-blocking `set*` commands for body, gun and radar, all applied each tick). The other is "single action, but durative" (Gladiabots actions last up to 10 turns, and Robocode's blocking `Robot` class runs one action to completion). Polled re-evaluation every tick, with events feeding state, is the norm.

### Cited Findings
- Robocode resolves gun, radar, heading and movement on every tick in a fixed order. Non-blocking `set*` calls let one robot issue all of them in a single turn. — [RoboWiki: Game Physics](https://robowiki.net/wiki/Robocode/Game_Physics); [Robocode API](https://robocode.sourceforge.io/docs/robocode/robocode/AdvancedRobot.html)
- Robocode is event-driven for sensing (`onScannedRobot`, `onSkippedTurn` and others) with a per-robot event queue processed each tick. — [RoboWiki: Game Physics](https://robowiki.net/wiki/Robocode/Game_Physics); [Robot Anatomy](https://robowiki.net/wiki/Robocode/Robot_Anatomy)
- Gladiabots is a polled tree. Each node behaves like a selector that re-evaluates frequently (a Steam reviewer said "every frame"). Only one action is chosen, but immediate bookkeeping actions (tag, count) run alongside it. — [Gladiabots wiki: Advanced](https://wiki.gladiabots.com/index.php?title=Advanced); [Steam reviews](https://steamcommunity.com/app/871930/reviews/?browsefilter=toprated) **[snippet]**
- In Carnage Heart, a single program counter walks a flowchart that loops forever, so all concurrency has to be interleaved by hand. — [Wikipedia](https://en.wikipedia.org/wiki/Carnage_Heart)

### Inferences
- A good fit for Tank Tactics: re-evaluate every tick (or at a fixed decision rate). Within a decision, choose one behaviour per channel (move, aim, fire, and optionally utility), with a separate priority list or scoring per channel. This keeps gambit-style readability but lets "strafe while tracking target and holding fire for a charged shot" happen at once.
- Durative actions (Gladiabots' 10-turn instructions) cut jitter and make behaviour look intentional. Some commitment or hysteresis is worth adding so tanks don't flip-flop, which the owner described as feeling "random".

### Gaps
- I found no source comparing player satisfaction between parallel-channel and single-action models directly.

## Fairness and determinism: budgets, decision rates, replays

### Takeaway
Competitive programming games bound player code with a per-turn compute budget. Battlecode counts bytecodes exactly, Screeps uses wall-clock CPU in milliseconds with a bucket, and Robocode skips the turns of slow robots. Exact instruction counting is the deterministic choice. Wall-clock budgets are not deterministic.

### Cited Findings
- Battlecode counts bytecodes at checkpoints. When the running total passes `BYTECODE_LIMIT`, the robot's execution halts, the next robot runs, and the halted code resumes on its next turn, so the robot may end a turn without attacking. — [Battlecode guide (xsquare)](https://battlecode.org/assets/files/battlecode-guide-xsquare.pdf) **[snippet]**
- Battlecode limits change each year. One guide says limits are "typically in the 6-10k range", and the 2026 postmortem cites 17,500 bytecodes per turn. The 2025 engine has separate robot and tower bytecode limits. — [xsquare guide](https://battlecode.org/assets/files/battlecode-guide-xsquare.pdf); [2026 postmortem](https://battlecode.org/assets/files/postmortem-2026-generalized-strokes-theorem.pdf); [GameConstants 2025](https://releases.battlecode.org/javadoc/battlecode25/3.1.0/battlecode/common/GameConstants.html) **[snippet]**
- Bytecode compilation lets Battlecode "track exactly how many instructions your bot executes". — [cory.li: Java bytecode hacking](https://cory.li/bytecode-hacking/) **[snippet]**
- Screeps gives a per-tick CPU limit in milliseconds, 20 by default or more with CPU Unlock. Unused CPU goes into a bucket of up to 10,000, which can fund ticks of up to 500 CPU. Execution is terminated at the limit even when work is unfinished. — [Screeps docs: CPU limit](https://docs.screeps.com/cpu-limit.html)
- In 2018 Screeps moved player code into an `isolated-vm` sandbox. Its author noted V8 can sometimes generate infinite loops "which cannot be stopped", which makes isolated-vm panic. — [Screeps PTR changelog 2018-01-18](https://screeps.com/forum/post/9700) **[snippet]**
- Robocode forces a skipped turn on robots that take too long between actions. — [SkippedTurnEvent](https://jd12.github.io/RobocodeInitial/robocode/SkippedTurnEvent.html) **[snippet]**
- Gladiabots bounds complexity with a node-count limit that counts only actions and conditions, so program size is the budget rather than CPU. — [Gladiabots wiki: Advanced](https://wiki.gladiabots.com/index.php?title=Advanced) **[snippet]**

### Inferences
- Tank Tactics needs exact replays, so its budget should be counted in abstract units: nodes evaluated, queries issued, or a static program-size limit like Gladiabots' node cap. Wall time must never be the budget. Over-budget behaviour must also be deterministic, for example "evaluation stops and last tick's commands are held", in the spirit of Battlecode.
- A JSON DSL interpreted by the engine avoids the need for a sandbox entirely. Screeps' experience with isolated-vm shows how hard sandboxing arbitrary code is.

### Gaps
- I did not find an explicit official statement on Battlecode's deterministic replay mechanism. It is implied by exact bytecode counting but not confirmed here.
- Nothing found on Robocode's determinism guarantees (seeded RNG and similar).

## Expressiveness vs accessibility, and keeping the meta varied

### Takeaway
Visual and flowchart systems trade expressiveness for approachability. Carnage Heart was deep but famously hard, and Gladiabots is approachable but its editor is described as limited. Variety in these games comes mostly from hardware or class asymmetry and from situational tactics (focus fire, retreat, flank), not from the scripting language.

### Cited Findings
- Carnage Heart's depth was praised, but most players found it overwhelming. It shipped with a strategy guide and a voice-guided tutorial disc to soften the learning curve. — [Wikipedia](https://en.wikipedia.org/wiki/Carnage_Heart)
- Gladiabots' classes have distinct roles and range sweet spots, and the strategy guide's tactics are class-specific: shotgun pushes to medium range, sniper hunts the sniper, machine gun holds bases. — [Gladiabots wiki: Strategies](https://wiki.gladiabots.com/index.php?title=Strategies)
- Gladiabots' in-game editor has been described as "relatively limited" in community material. — [Gladiabots subreddit wiki mirror](https://reddit.birdcat.cafe/r/Gladiabots/wiki/index) **[snippet, opinion]**
- In Robocode, firepower creates an explicit trade-off (high power means more damage but slower bullets and more heat, and hits refund energy). That spawned distinct, well-documented strategy families on RoboWiki, such as head-on targeting and wave surfing. — [RoboWiki: Game Physics](https://robowiki.net/wiki/Robocode/Game_Physics); [Head-On Targeting mirror](https://www.cse.chalmers.se/~bergert/robowiki-mirror/RoboWiki/robowiki.net/wiki/Head-on_targeting-2.html)

### Inferences
- Tanks feel similar when every program converges on the same dominant rules. Robocode and Gladiabots both get variety from continuous trade-off parameters (bullet power against speed and heat, turn rate against speed) and from role asymmetry. A redesign should give the DSL knobs that matter: preferred range, aggression, shot power, dodge style, and target persistence. Those turn "personality" into mechanical differences.
- The LLM compiler removes most of the authoring difficulty that sank Carnage Heart. The DSL can therefore be richer than a visual editor would allow, as long as the debug view stays readable.

### Gaps
- I found no designer interview on balancing player-authored AI metas, and no data on dominant strategies for Gladiabots or Robocode, beyond the targeting and movement families named above.
- I did not research parameterised presets, sliders or trait systems in games such as Halite or CodinGame.

## Readability for spectators and debugging

### Takeaway
Every successful system offers some in-world visualisation of intent. Gladiabots draws lines to action targets and has a debug window for the AI state. Screeps provides RoomVisual drawing primitives that only the owner sees. Robocode lists graphical debugging (onPaint) among its RoboWiki topics.

### Cited Findings
- Gladiabots: "While executing an action, each bot has lines drawn to the target of that action." Selecting an allied bot shows its AI state in a debugging window. Players also build an action-less "debugging sub-AI" of condition nodes placed first under the root, so it shows what the bot senses. — [Gladiabots wiki: Bot programming](https://wiki.gladiabots.com/index.php?title=Bot_programming)
- Screeps RoomVisual draws lines, circles, rectangles, polygons and text in a room, visible only to the player who drew them. Community extensions add speech bubbles, structure previews and animated position markers. — [screepers/RoomVisual](https://github.com/screepers/RoomVisual); [Screeps visual API (Rust bindings)](https://docs.rs/screeps-game-api/0.14.0/screeps/objects/visual/index.html) **[snippet]**
- The xxscreeps backend rewrite adds source maps and line-by-line stepping for player scripts. — [xxscreeps](https://github.com/laverdet/xxscreeps?ref=pkgstats.com) **[snippet]**
- Robocode lists "Graphical debugging" (onPaint) as a RoboWiki topic, but I did not fetch its content. — [RoboWiki Game Physics mirror](https://www.cse.chalmers.se/~bergert/robowiki-mirror/RoboWiki/robowiki.net/wiki/Ticks.html) **[snippet]**

### Inferences
- For Tank Tactics, give each channel its own intent overlay: a movement destination line, an aim line to the predicted target, and a fire-intent marker. Add a side panel that highlights which rule or behaviour won in each channel this tick. That is Gladiabots' target lines plus its AI-state window, extended to concurrent channels.
- Speech-bubble labels (Screeps community style) are cheap to build and make intent readable for spectators.

### Gaps
- I did not confirm how Robocode's onPaint works or whether Gladiabots' replays highlight the active node.
