# Designing distinct, readable, intentional enemy AI (for the Tank Tactics redesign)

Scope: real-time combat enemies. Questions covered: personality and archetype parameters, readability and telegraphing, commitment and anti-dithering, controlled randomness, getting many styles from few mechanics, and what players perceive as smart or fair. The Inferences sections apply findings to Tank Tactics: a 1v1 top-down tank game with bouncing shells, mines, walls and a deterministic sim, where an LLM compiles a plain-English personality into the tank's AI.

## 1. Archetypes and personality parameters: how games define enemy types with a few tunable traits

### Takeaway
Shipped games make enemies distinct with a shared behaviour set, a few per-archetype parameters, and gates on which behaviours an archetype may use. The parameters cover aggression, how easily it breaks, range and self-preservation. Gating what a character never does (Grunts flee, Jackals shield up, a defensive style can't charge) separates characters more than fine weight tuning does. Every trait must also produce behaviour the player can see, or it is wasted.

### Cited Findings
**Halo (Combat Evolved, 2002 GDC talk "The Illusion of Intelligence", Butcher and Griesemer, Bungie)**
- Design owned "racial personalities", "strategic purpose" and a "3 minute scope". Code owned "intelligent decisions", "instant reactions" and a "30 second scope". — [Butcher & Griesemer slides, GDC 2002](https://www.jmeiners.com/shamans/papers/ai/the_illusion_of_intelligence.pdf)
- The individual-level goals listed are "imitating the player's capabilities", "transparent thought process" and "racial personality". The group-level goals are "obvious strategic goals" and "clear racial roles". — [same](https://www.jmeiners.com/shamans/papers/ai/the_illusion_of_intelligence.pdf)
- Every race shares an "innate combat cycle" (charge, flee, seek cover, throw grenade, enter vehicle, check dead body) but has its own "black box" for choosing actions: "Grunts flee easily; Elites seek cover if hurt; Jackals carry shields." — [same](https://www.jmeiners.com/shamans/papers/ai/the_illusion_of_intelligence.pdf)
- Each race has a "breaking point" state that thwarts the player: "Flee in Terror, Berserk, Retreat, Defensive State". — [same](https://www.jmeiners.com/shamans/papers/ai/the_illusion_of_intelligence.pdf)

**Halo 2 (Damián Isla, GDC 2005, "Handling Complexity in the Halo 2 AI")**
- The core behaviour DAG had roughly 50 behaviours, shared by most characters. — [Isla, GDC 2005 proceedings](https://gamedeveloper.com/programming/gdc-2005-proceeding-handling-complexity-in-the-i-halo-2-i-ai)
- Character parameters live in `.character` files grouped into blocks (self-preservation, combat, weapon-firing). A character "defines only significant variations from its parent", and a "generic character" supplies the defaults. A white Elite "fights more aggressively and is tougher" than a red Elite, and only the fight and vitality blocks differ. — [same](https://gamedeveloper.com/programming/gdc-2005-proceeding-handling-complexity-in-the-i-halo-2-i-ai)
- "Styles" are allow and deny lists of behaviours: "a behavior cannot be considered unless it is explicitly allowed by the order's style." Defensive styles forbid charge and search, aggressive styles forbid self-preservation, and noncombatant styles allow only idle and retreat. — [same](https://gamedeveloper.com/programming/gdc-2005-proceeding-handling-complexity-in-the-i-halo-2-i-ai)
- Grunts are cowardly and get many retreat impulses. Marines get extra coordination behaviours. The Flood needed a fully custom DAG because they differ too much from the base. — [same](https://gamedeveloper.com/programming/gdc-2005-proceeding-handling-complexity-in-the-i-halo-2-i-ai)
- Halo 3's Objectives system (Isla, GDC 2008, "Building a Better Battle") gives designers a tree of prioritised tasks with capacities. Squads fall through it "like a Plinko machine" into the highest-priority open task. Designer controls include territory and behaviour such as aggressiveness and rules of engagement. — [WPI lecture slides summarising Isla 2008 (secondary)](https://web.cs.wpi.edu/~rich/courses/imgd4000-d09/lectures/halo3.pdf); [directxinfo summary (secondary)](https://directxinfo.blogspot.com/2008/02/building-better-battle-halo-3-ai.html)

**DOOM (2016)**
- The game has 16 AI archetypes, each with distinct behaviours and animations. Ranged demons (imp, cacodemon, mancubus) keep their distance, Pinkies charge to ram, Hell Knights lunge, and zombie fodder staggers quickly. Behaviours must be "immediately distinct and consistent", helped by exaggerated animation. The player's choice of which demon to kill first is called "combat chess". — [Game Developer, "Cyber Demons: The AI of DOOM (2016)"](https://www.gamedeveloper.com/design/cyber-demons-the-ai-of-doom-2016-)
- "Push forward combat" is a filter. Its pillars are fast movement, unique weapons, "strong AI archetypes" and the player's brute strength. Demons act as walking health and ammo packs, which pulls the player forward. — [GDC speaker Q&A, Loudy & Campbell](https://gdconf.com/news/speaker-qa-kurt-loudy-jake-campbell-break-combat-philosophy-doom); talk: [GDC Vault "Embracing Push Forward Combat in DOOM"](https://gdcvault.com/play/1024940/Embracing-Push-Forward-Combat-in)
- Demons deliberately stand in exposed positions near cover instead of hiding, so they stay visible and attackable. — [Game Developer](https://www.gamedeveloper.com/design/cyber-demons-the-ai-of-doom-2016-)

**The Last of Us (Naughty Dog; Game AI Pro 2 chapters by Mark Botta and Travis McIntosh)**
- Infected archetypes differ mostly in senses and speed. Runners are fast, have limited vision and attack in groups. Stalkers ambush from the dark and are the only class that uses cover to ambush. Clickers are blind and hunt by sound. Bloaters are blind, slow and armoured. Infected hearing is up to 6x more sensitive than Hunters'. — [Game Developer, "Endure and Survive: The AI of The Last of Us"](https://gamedeveloper.com/design/endure-and-survive-the-ai-of-the-last-of-us)
- Human Hunters are distinct because they coordinate. A Combat Coordination System assigns capped roles (Investigator, Flanker, Approacher, OpportunisticShooter, StayUpAndAimer), so a thrown brick doesn't send five investigators. Flank routes are chosen to avoid the player's "combat vector". — [same](https://gamedeveloper.com/design/endure-and-survive-the-ai-of-the-last-of-us)
- Clickers originally used echolocation. It was cut because playtesters couldn't understand how a blind creature "saw" them. — [same](https://gamedeveloper.com/design/endure-and-survive-the-ai-of-the-last-of-us)
- Botta's principle: "make our characters not stupid before making them smart." — [same](https://gamedeveloper.com/design/endure-and-survive-the-ai-of-the-last-of-us)

**Racing AI personalities (Game AI Pro ch. 38)**
- Skill is the primary trait. Secondary traits are aggression, vehicle control and mistakes. High aggression means following closer and needing less space to overtake. Low control "may take twice as long to push the throttle in". A high mistake trait causes random errors in corner-speed calculation. Exposed skill in [0,100] maps internally to only 98–99% of the grip limit, because 1% compounds over laps. — [Game AI Pro, "An Architecture Overview for AI in Racing Games"](https://www.gameaipro.com/GameAIPro/GameAIPro_Chapter38_An_Architecture_Overview_for_AI_in_Racing_Games.pdf)
- "Such color is only really worthwhile if the actions of the AI driver are distinguishable in the game." Back traits up with visible driver profiles or in-game signals such as commentary. — [same](https://www.gameaipro.com/GameAIPro/GameAIPro_Chapter38_An_Architecture_Overview_for_AI_in_Racing_Games.pdf)
- In iRacing, aggression is a roster attribute that controls car spacing and how often the AI tries to overtake. — [iRacing AI Rosters](https://www.iracing.com/airoster/)

**Shadow of Mordor Nemesis**
- Each orc captain has a few visible-once-discovered strengths (bodyguards, immunity to certain attacks) and weaknesses (vulnerable to stealth or headshots). The player learns them through intel or interrogation. — [GamesRadar](https://gamesradar.com/shadow-mordor-nemesis-system-amazing-how-works)
- The system lost impact late in the game because players needed to engage with captains less. — [GamesRadar](https://gamesradar.com/shadow-of-mordor-excellent-nemesis-system) (review-level source)

**Fighting game AI: Killer Instinct "Shadow" AI (Iron Galaxy, GDC 2016 "Designing AI for Competitive Games", Neal & Hayles)**
- Traditional fighting AI uses macros tuned by block frequency, block and counter accuracy, and timing. At high levels it gets near-perfect reactions but "doesn't fight like a human does". — [Game Developer, "The Killer Groove"](https://gamedeveloper.com/programming/the-killer-groove-the-shadow-ai-of-killer-instinct)
- Shadow AI records the player's matches and parses them into 400–700 "patterns" per match (setups, zoning, traps, combo breakers, taunts). It keeps up to 40 matches per opponent and retrieves patterns by nearest-neighbour over 40+ situation metrics, stored relative to the opponent (distance, health). — [same](https://gamedeveloper.com/programming/the-killer-groove-the-shadow-ai-of-killer-instinct)
- A shadow only does what its player has done ("if you never block... it will never block"), and personality carries over, so a taunter's shadow taunts. — [GamesRadar](https://gamesradar.com/future-fighting-game-ai); [Xbox Wire](https://news.xbox.com/en-us/?p=9995)

**Genre convention: colour-coded top-down tank enemies (Wii Play Tanks!-style)**
- In this genre each enemy colour changes one or two axes: mobility (stationary vs mobile), fire rate, shell speed, number of ricochets, mine-laying, and aiming method. One type uses predictive aim through 2 ricochets while the others aim at the player's current position. Types that lay mines also avoid mines. — [StrategyWiki, Wii Play/Tanks! (fan-compiled)](https://strategywiki.org/wiki/Wii_Play/Tanks!); [WPT Level Builder docs (fan)](https://rrsoftware.github.io/levelbuilder-docs/elements/tanks). Fan sources only, and they are not fully consistent.

### Inferences
- The strongest pattern across Halo, Doom and TLOU is: shared verbs, then per-archetype parameters, then hard gates on what the archetype never does, then a breaking-point state. For Tank Tactics, the LLM should produce a small trait vector (for example aggression, preferred range, risk tolerance, patience, mine affinity, bounce-shot appetite, and a breaking-point rule), plus explicit forbidden and preferred behaviours. It should not produce a free-form rule list where every tank keeps every option.
- Tanks converge because every tank can do everything optimally. Halo-style allow and deny lists, and Wii-style axes where one tank does one thing differently, force divergence.
- Traits that don't change visible behaviour (racing chapter, Clicker echolocation) should be rejected or flagged by the compiler.

### Gaps
- I found no primary source detailing Doom Eternal's per-demon role design, beyond the Doom 2016 coverage and the push-forward-combat Q&A.
- I found no primary source on StarCraft AI "personalities" (build-order styles).
- The Halo 3 Objectives details come from secondary lecture slides, not Isla's own deck.

## 2. Readability and telegraphing: making the AI's intent visible

### Takeaway
"Intelligible" was Bungie's first design goal. They deliberately rejected hidden internal state and used posture, gesture, focus of attention and barks so the player can read what the AI wants. F.E.A.R. took this furthest: "if the AI did not say it, it did not happen". Subtlety is listed as a thing to avoid. In a game with no speech, intent has to come through aim direction, movement commitment, wind-up pauses and consistent visual language.

### Cited Findings
- Halo's design goals were "Intelligible, Interactive, Unpredictable". Under "Communication of Intent" they discarded "hidden states" in favour of "Inform the Player: Language, Posture, Gesture, Focus of Attention" and "React to the Player: Dialogue, Animation". — [Butcher & Griesemer, GDC 2002](https://www.jmeiners.com/shamans/papers/ai/the_illusion_of_intelligence.pdf)
- Bungie's "Things to Avoid" were "Subtlety, Looking Broken, Insufficient Challenge". "Things to Refine" were "Communication, Animations, Engagement Distances". — [same](https://www.jmeiners.com/shamans/papers/ai/the_illusion_of_intelligence.pdf)
- Halo's combat dialogue system was driven by decisions and stimuli: 57 events, 166 dialogue types, 12 speaking characters and 5,147 lines. Barks are chosen by priority, context, uniqueness and relevance, and nearby characters can reply. — [same](https://www.jmeiners.com/shamans/papers/ai/the_illusion_of_intelligence.pdf)
- F.E.A.R.: Orkin's Game AI Pro chapter "Combat Dialogue in FEAR: The Illusion of Communication" opens with the principle "if the AI did not say it, it did not happen". Squad behaviours are announced so the player attributes coordination to them. — [Game AI Pro 2 ch. 2 (O'Reilly listing)](https://www.oreilly.com/library/view/game-ai-pro/9781482254792/K23980_C002.xhtml). F.E.A.R. characters run on an FSM with only three states (Goto, Animate, UseSmartObject), with goal-oriented planning on top. — [Orkin, GDC 2006 "Three States and a Plan" slides](https://pages.cs.wisc.edu/~dyer/cs540/handouts/gdc2006_orkin_jeff_fear.pdf)
- One commentary on F.E.A.R. notes that reinforcements "summoned" by dialogue were often already present. The dialogue made the player perceive a causal link that the AI didn't actually have. — [Grand Text Auto, 2008](https://grandtextauto.soe.ucsc.edu/2008/02/27/ep-62-beyond-compartmentalized-actions/) (secondary commentary)
- DOOM uses "Focus Tracking" through IK on head, chest and hips, so demons visibly face the player. Exaggerated animations make each archetype read clearly. — [Game Developer](https://www.gamedeveloper.com/design/cyber-demons-the-ai-of-doom-2016-)
- Telegraphs exist for fairness. The tell is usually the start of the attack animation. — [Game Developer, "Enemy Design and Enemy AI for Melee Combat Systems"](https://gamedeveloper.com/design/enemy-design-and-enemy-ai-for-melee-combat-systems). A Dark Souls 3 analysis credits fairness to clear animation phases with enough reaction time. — [Game Developer, "Anatomy of an Enemy Attack in Dark Souls 3"](https://www.gamedeveloper.com/game-platforms/anatomy-of-an-enemy-attack-in-dark-souls-3). Readability comes from a consistent visual language that matches the expected outcome. — [Game Developer, "Designing for Difficulty: Readability in ARPGs"](https://www.gamedeveloper.com/game-platforms/designing-for-difficulty-readability-in-arpgs)
- Human reaction to a visual signal is about 12–19 frames at 60fps (about 200–320 ms). That figure comes from the KI Shadow AI write-up as a human baseline. — [Game Developer, "The Killer Groove"](https://gamedeveloper.com/programming/the-killer-groove-the-shadow-ai-of-killer-instinct)
- Alien: Isolation searches its points of interest in a deliberately sub-optimal order, sometimes backtracking, to suggest doubt. The visible search pattern conveys the creature's mental state. — [Game Developer, "The Perfect Organism"](https://www.gamedeveloper.com/design/the-perfect-organism-the-ai-of-alien-isolation)
- Racing AI traits should be supported by pre-game driver profiles or in-game signals. — [Game AI Pro ch. 38](https://www.gameaipro.com/GameAIPro/GameAIPro_Chapter38_An_Architecture_Overview_for_AI_in_Racing_Games.pdf)

### Inferences
- A tank has no voice, so its "barks" have to be turret direction, movement commitment, a visible aim or charge pause before firing, mine-drop posture, and optional on-screen intent glyphs or text in a debug or spectator view. Halo's "focus of attention" maps directly onto turret aim. A turret that tracks its current target, rather than snapping, is the cheapest intent signal available.
- A per-tank "bark" channel (short intent labels like "flanking", "baiting a bounce", "retreating to reload") would serve the same role as F.E.A.R.'s dialogue. It would also be what a debug overlay displays.
- Pre-match "driver profile" cards that summarise the compiled personality set up expectations, as recommended for racing AI.

### Gaps
- I found no primary source specific to aim-line or laser-sight telegraphs for ranged enemies, and none on telegraphing in top-down shooters specifically.

## 3. Commitment, hysteresis, inertia and attention

### Takeaway
Dithering, meaning rapid flipping between two actions, is the main thing that makes AI look random rather than intentional. Isla says to avoid it "at all costs". Standard fixes are a hysteresis bonus for the current choice, minimum commitment or non-interruptible windows, per-behaviour cooldowns, short-lived stimulus impulses that still respect priority, and priority-graded interruption. Pacing systems (L4D, Alien) add minimum sustain and relax durations at the macro level.

### Cited Findings
- Isla: the AI must not appear to act "randomly" rather than "intentionally", and dithering must be avoided "at all costs". In competitive (score-based) selection, the previous tick's winner gets a bonus (hysteresis). In prioritised lists, only higher-priority siblings may interrupt. — [Isla, Halo 2, GDC 2005](https://gamedeveloper.com/programming/gdc-2005-proceeding-handling-complexity-in-the-i-halo-2-i-ai)
- Halo 2 "persistence": behaviours such as grenade throws are disabled for a period after their last successful use. Per-object, per-behaviour memory (for example, search failures) is stored outside the tree. — [same](https://gamedeveloper.com/programming/gdc-2005-proceeding-handling-complexity-in-the-i-halo-2-i-ai)
- Halo 2 "stimulus behaviours" are inserted into the tree by event handlers for a short window (1–2 seconds), for example "flee_because_leader_died". Because they sit in the tree rather than firing directly, higher-priority behaviours still win. — [same](https://gamedeveloper.com/programming/gdc-2005-proceeding-handling-complexity-in-the-i-halo-2-i-ai)
- DOOM: "AI is not permitted to start a new attack behaviour until it is completed". Attacks commit. A token pool per attack type (melee, ranged, charged) limits how many demons attack at once, with pool size set by difficulty. Better-positioned demons can steal tokens so nearby demons don't stand idle. — [Game Developer](https://www.gamedeveloper.com/design/cyber-demons-the-ai-of-doom-2016-)
- Alien: Isolation's job system gives each task a priority, and priority decides whether the alien finishes its current action, blends, or interrupts immediately. — [Game Developer](https://www.gamedeveloper.com/design/the-perfect-organism-the-ai-of-alien-isolation)
- Left 4 Dead's pacing state machine has explicit minimum durations. Build Up runs until intensity peaks. "Sustain Peak" holds for 3–5 s after the peak "to ensure minimum build up duration". "Peak Fade" waits for "a natural break in the action" before Relax. Relax lasts 30–45 s or until the survivors advance. — [Booth, "The AI Systems of Left 4 Dead", Valve 2009](https://cdn.fastly.steamstatic.com/apps/valve/2009/ai_systems_of_l4d_mike_booth.pdf)
- Survivor intensity rises with damage taken, incapacitation, ledge pulls and nearby infected deaths (inversely proportional to distance). It decays toward zero but does not decay while infected are actively engaging. — [same](https://cdn.fastly.steamstatic.com/apps/valve/2009/ai_systems_of_l4d_mike_booth.pdf)
- Alien: Isolation's menace gauge rises with proximity, line of sight and reachability. When it peaks, the director withdraws the alien to the vents or adjacent areas. — [Game Developer](https://www.gamedeveloper.com/design/the-perfect-organism-the-ai-of-alien-isolation)
- Practitioner guidance for utility AI: add a selection bonus to the running action and a minimum commit time. — [bugnet.io blog (practitioner, non-peer-reviewed)](https://bugnet.io/blog/how-to-fix-utility-ai-oscillating-between-actions). Each architecture needs its own brake against oscillation (thermostat-style hysteresis). — [Towards AI article (secondary)](https://pub.towardsai.net/how-a-video-game-character-decides-states-trees-and-scores-916cf35164dc)
- Halo split decision timescales: design owns a 3-minute strategic scope, code owns 30-second tactical decisions and instant reactions. — [Butcher & Griesemer, GDC 2002](https://www.jmeiners.com/shamans/papers/ai/the_illusion_of_intelligence.pdf)

### Inferences
- Tank Tactics' "rapid switching" problem matches Isla's dithering case. Concrete fixes: (a) the current plan gets a score bonus; (b) each plan or stance has a minimum hold time (for example 1–3 s), which can itself be a personality trait ("patience"), so impatient tanks visibly switch more and that switching reads as character, not noise; (c) only higher-priority stimuli (incoming shell, mine adjacency) can interrupt; (d) cooldowns after a behaviour completes.
- Halo's two timescales suggest two layers. A slow "stance" or "intention" layer chosen every few seconds (aggressive push, kite, turtle, ambush) would be the visible personality. A fast reflex layer (dodge shell, fire when a bounce line is clear) runs every tick but serves the current stance. This also fixes "only one rule at a time": the stance and the reflexes run together.
- L4D and Alien show a tank-level "tempo" meter (build, peak, relax) that would give each tank an organic rhythm of pressure and retreat. The thresholds and durations can be personality-driven.

### Gaps
- I found no published quantitative study measuring how commitment duration affects perceived intelligence. The evidence is developer testimony.
- The Game AI Pro "Dual-Utility" chapter does not discuss inertia or commitment (checked full text).

## 4. Controlled randomness: life vs erratic

### Takeaway
Bungie explicitly discarded randomness as the source of unpredictability. They wanted unpredictability to come from reacting to an unpredictable player and situation, with "analog" variation in position and timing, while reactions stay predictable. When randomness is used, it should only choose among plausible options. Dual-utility reasoning filters by rank and drops weak options before a weighted roll. Directors such as L4D vary pacing, not individual competence.

### Cited Findings
- Halo slide "Making the AI Unpredictable": "Discarded: Randomness". Instead they used "Reactive AI": unpredictable player, unpredictable situations, unpredictable reactions, plus "Analog Reactions: Position, Timing". They also discarded a "'Fuzzy' Emotion System" in favour of "Cause-Effect Stimuli" (discovery, weapon fire, damage, death). — [Butcher & Griesemer, GDC 2002](https://www.jmeiners.com/shamans/papers/ai/the_illusion_of_intelligence.pdf)
- Being "Fooled" requires "Limited knowledge" and "Predictable reactions". Players need to be able to predict how the AI will respond in order to exploit it. — [same](https://www.jmeiners.com/shamans/papers/ai/the_illusion_of_intelligence.pdf)
- Dill (Game AI Pro 2): absolute utility (always pick the best) "can become predictable". Weighted random gives variation, but "there is always some chance that an option with very low utility will be selected. This can easily make your AI look stupid." Dual-utility: (1) drop zero-weight options; (2) keep only the highest rank category; (3) drop options much worse than the best; (4) weighted-random among the rest, which leaves "plausible (not stupid) options". — [Dill, "Dual-Utility Reasoning", Game AI Pro 2](https://www.gameaipro.com/GameAIPro2/GameAIPro2_Chapter03_Dual-Utility_Reasoning.pdf)
- Killer Instinct Shadow AI usually picks the top-ranked action. With small probability it picks a lower-ranked one as a feint or bait, and it re-prioritises when an action keeps getting punished. — [Game Developer](https://gamedeveloper.com/programming/the-killer-groove-the-shadow-ai-of-killer-instinct)
- L4D's director draws on Counter-Strike's "spiky" pacing: "Constant, unchanging combat is fatiguing; long periods of inactivity are boring; unpredictable peaks and valleys of intensity create a powerfully compelling and replayable experience." — [Booth, Valve 2009](https://cdn.fastly.steamstatic.com/apps/valve/2009/ai_systems_of_l4d_mike_booth.pdf)
- Alien: Isolation's "psychopathic serendipity": the alien seems to be in the right place at the right time through systems, not scripting. Behaviour-tree branches (100+ nodes, about 30 top-level) unlock progressively so the alien appears to learn, but never in response to player deaths, which would feel unfair. Designers can mark zones the alien never searches, to prevent unfair ambushes. — [Game Developer](https://www.gamedeveloper.com/design/the-perfect-organism-the-ai-of-alien-isolation)
- Racing AI uses a "mistake" trait to inject bounded random errors into corner-speed calculations. The randomness is a named personality trait, not global noise. — [Game AI Pro ch. 38](https://www.gameaipro.com/GameAIPro/GameAIPro_Chapter38_An_Architecture_Overview_for_AI_in_Racing_Games.pdf)
- Black Rock (Pure) rejected speed-based rubber banding because "it's obvious when AI riders are going superhumanly fast or brain dead slow". — [Game Developer, "The Pure Advantage: Advanced Racing Game AI"](https://gamedeveloper.com/design/the-pure-advantage-advanced-racing-game-ai)

### Inferences
- For a deterministic sim: seed per-match RNG so variation is reproducible. Apply randomness to analog parameters (exact firing delay, exact position on a flank arc, which of two near-equal plans to take) and never to the choice between a sensible and a nonsensical plan. Dual-utility's "drop options much worse than the best" step should apply before any random choice.
- Randomness amplitude can be a personality trait (a "wild" or "erratic" tank), so erratic tanks are erratic on purpose and others are steady.
- Halo's "unpredictable because it reacts to an unpredictable player" suggests that personality-driven reactions to specific player actions (stimulus, then characteristic response) will feel alive without random noise.

### Gaps
- I found no source quantifying the threshold at which random variation starts to read as erratic to players.

## 5. Making a small number of mechanics yield very different styles

### Takeaway
Distinctness comes from changing a few axes sharply rather than many axes slightly: mobility, range, risk, aim method, the one special verb an archetype has, and the conditions under which it breaks. The colour-coded tank genre, Halo races, DOOM archetypes and TLOU Infected all differ on one to three axes with exaggerated, consistent expression. Learned or recorded play (KI Shadows) shows that style is mostly about which situations trigger which habitual patterns.

### Cited Findings
- Halo races share one combat cycle and differ by a few rules: Grunts flee easily, Elites take cover when hurt, Jackals carry shields. — [Butcher & Griesemer, GDC 2002](https://www.jmeiners.com/shamans/papers/ai/the_illusion_of_intelligence.pdf)
- A white versus red Elite differs only in the fight and vitality parameter blocks. — [Isla, GDC 2005](https://gamedeveloper.com/programming/gdc-2005-proceeding-handling-complexity-in-the-i-halo-2-i-ai)
- TLOU Infected differ mainly by senses (blind vs sighted, hearing sensitivity up to 6x) and speed, and each type has one signature tactic (Stalker ambush from cover, Runner group rush). — [Game Developer](https://gamedeveloper.com/design/endure-and-survive-the-ai-of-the-last-of-us)
- DOOM archetypes each have a signature movement verb (keep distance, charge, lunge) and are made "immediately distinct and consistent". — [Game Developer](https://www.gamedeveloper.com/design/cyber-demons-the-ai-of-doom-2016-)
- In the tank genre, enemy types vary in mobility (stationary vs mobile), fire rate, shell speed, ricochet count, mine-laying and aiming method (direct vs predictive with bounces). — [StrategyWiki (fan)](https://strategywiki.org/wiki/Wii_Play/Tanks!)
- KI Shadows encode style as situation-to-pattern mappings over 40+ relative-state metrics, including non-optimal personal habits (taunting). — [Game Developer](https://gamedeveloper.com/programming/the-killer-groove-the-shadow-ai-of-killer-instinct)
- Racing: aggression changes following distance and overtake space, and the control trait changes throttle ramp (up to 2x slower). These are a few multiplicative knobs on shared driving code. — [Game AI Pro ch. 38](https://www.gameaipro.com/GameAIPro/GameAIPro_Chapter38_An_Architecture_Overview_for_AI_in_Racing_Games.pdf)

### Inferences
- In Tank Tactics, the natural axes are preferred engagement range, direct vs bank-shot preference, mine usage (offensive trap, defensive wall, none), movement style (orbit, charge, hold position, hug walls), fire discipline (spray vs wait for a sure shot), and the reaction when threatened. A personality should pick extreme-ish values on 2–3 of these. Convergence on a few optimal styles suggests that currently everything is tuned toward the same optimum. One mitigation is to make the trade-offs real, for example a tank that commits to mines pays for it in fire rate or movement.
- A "signature move" per tank (one verb it uses more than any other, with a visible wind-up) would make each tank recognisable within seconds, as DOOM archetypes are.

### Gaps
- I found no primary designer source for the colour-coded tank genre. The evidence is fan wikis only.
- I found no primary source on fighting-game CPU "personality" presets beyond KI, for example Street Fighter AI tendencies.

## 6. What players perceive as "smart" or "fair"

### Takeaway
Bungie's playtests found that players judge intelligence largely by how tough the enemy is ("Smarter = Tougher, Tougher = Smarter"). Fairness requires no cheating, limited and fool-able perception, predictable reactions and readable tells. Academic work on human-likeness similarly finds that players weight perceived intelligence and fairness over playstyle fidelity.

### Cited Findings
- Halo playtest, same AI with different toughness. Weak enemies: 8% rated them "very intelligent", 72% "somewhat", 20% "not intelligent". Difficulty ratings were 12% too hard, 52% about right, 36% too easy. Tough enemies: 43% "very intelligent", 57% "somewhat", 0% "not". Difficulty ratings were 7% too hard, 92% about right, 0% too easy. The slide headline is "Smarter = Tougher, Tougher = Smarter". — [Butcher & Griesemer, GDC 2002](https://www.jmeiners.com/shamans/papers/ai/the_illusion_of_intelligence.pdf)
- Bungie's knowledge model choices were "No cheating", "real" perception (vision, hearing, touch), selective memory, persistent state, and "can be fooled". The player should feel "Impressed" (AI reacts with surprise, anger, awe), "Fooled" and able to "Thwart" it. — [same](https://www.jmeiners.com/shamans/papers/ai/the_illusion_of_intelligence.pdf)
- Alien: Isolation forbids the alien from cheating. It teleports only twice in a 12–18 hour campaign, both times for cutscenes. Players should feel powerless yet believe they are smarter than the alien. — [Game Developer](https://www.gamedeveloper.com/design/the-perfect-organism-the-ai-of-alien-isolation)
- DOOM weights enemy accuracy against player movement, so fast-moving players are missed more. This rewards the intended play style and feels fair. Demons won't shoot explosive barrels near the player. — [Game Developer](https://www.gamedeveloper.com/design/cyber-demons-the-ai-of-doom-2016-)
- Expert fighting-game AI with near-perfect blocking (Gill, Shao Kahn, Eyedol) is cited as frustrating and not human-like. — [Game Developer, KI Shadow](https://gamedeveloper.com/programming/the-killer-groove-the-shadow-ai-of-killer-instinct)
- A TU Delft thesis comparing HRL and behaviour-tree opponents in a strategy game found that players judge human-likeness more on perceived intelligence and fairness than on playstyle similarity. — [TU Delft repository](https://repository.tudelft.nl/file/File_6bc80828-6f3b-4aba-9ef5-d05685d0834b) (thesis; not peer-reviewed at journal level)
- "Navigates Like Me" (Microsoft Research) ran a navigation Turing test in which human judges compared video pairs of agents and humans, to study how people judge human-like game AI. — [arXiv 2303.02160](https://arxiv.org/pdf/2303.02160)
- Botta's TLOU principle: avoid obvious stupidity before adding smartness. — [Game Developer](https://gamedeveloper.com/design/endure-and-survive-the-ai-of-the-last-of-us)

### Inferences
- For Tank Tactics, "random-feeling" tanks are probably being judged as unintelligent partly because their actions aren't legible and partly because they make visible mistakes, such as driving into their own mine lines or reversing mid-dodge. Removing obvious stupidity (Botta) and adding commitment may raise perceived intelligence more than adding tactical sophistication would.
- Because toughness inflates perceived intelligence, A/B tests of personality frameworks should control for win rate. Otherwise the "smarter-feeling" framework may just be the stronger one.

### Gaps
- I found no controlled study isolating the effect of reaction-time delays or commitment on perceived intelligence in real-time combat. The 12–19-frame human reaction figure is from a developer write-up, not a perception study.
- The Halo playtest sample size is not stated on the slides.
