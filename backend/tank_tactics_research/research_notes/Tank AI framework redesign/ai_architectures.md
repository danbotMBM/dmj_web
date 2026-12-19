# Game AI decision architectures for combat agents (for the Tank Tactics AI redesign)

Scope: real-time combat agents. Concentrates on (a) running several behaviours at once, (b) stability and no dithering, (c) making agents distinct and deliberate-looking, and (d) whether an LLM could author the architecture as declarative JSON. Most findings come from the full text of primary-source Game AI Pro chapters, the GDC 2006 Orkin paper and the GDC 2010 Mark/Dill slides, downloaded and read in full this session.

Context for the reader: Tank Tactics today uses a fixed-priority rule list in which the first match drives move, aim and fire together, decided at 10 Hz. Several sources below describe this exact pattern and its failure modes. See the "Everything is Relative" slide (Mark/Dill) and Merrill's "static priority" critique.

---

## 1. Utility AI, IAUS and dual utility: mechanics, and how they avoid oscillation

### Takeaway
Utility AI scores every option every think cycle from normalized inputs passed through response curves, instead of taking the first true rule. Dave Mark's IAUS (shipped in Guild Wars 2: Heart of Thorns) multiplies 0..1 consideration scores per "decision score evaluator". Kevin Dill's dual utility adds an integer **rank** (category or priority) above a float **weight**. Oscillation is handled explicitly: a commitment or inertia bonus for the current choice, cooldown and runtime considerations, and stalling re-decision until an action finishes. Personality comes from different curves and consideration sets on the same building blocks.

### Cited Findings
**Core mechanics (IAUS as shipped in GW2: Heart of Thorns, per Mike Lewis)**
- HoT's AI "is modeled on the Infinite Axis Utility System (Mark 2013)". A guiding principle was that it "should be data driven as much as possible" — [Lewis, GAIP3 ch13](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter13_Choosing_Effective_Utility-Based_Considerations.pdf)
- Each possible action maps to a **decision score evaluator (DSE)**. Each think cycle, every DSE is scored and "the best-scoring option determines the action the AI takes for that think cycle" — [Lewis](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter13_Choosing_Effective_Utility-Based_Considerations.pdf)
- A consideration is a raw input normalized to [0,1] using "bookends" (e.g. 0 m = min, 100 m = max, clamped), then remapped through a response curve. The consideration scores **are multiplied together** to give the DSE score — [Lewis](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter13_Choosing_Effective_Utility-Based_Considerations.pdf)
- Any consideration scoring 0 vetoes the whole decision. Evaluation early-outs, so cheap switches go first and expensive checks such as LOS raycasts go last — [Lewis](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter13_Choosing_Effective_Utility-Based_Considerations.pdf)
- Concrete curves from HoT. Danger-influence filter for "Evade Dangerous Areas": `y = 1 − (x − 1)^4`. Standard **runtime** curve: `y = 1 − x^6`, which drops the decision to 0 after a short run so the agent does not "constantly evade and become impossible to hit". Standard **cooldown** curve: `y = x^5`, which stays near 0 until the end of the cooldown and then spikes back — [Lewis](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter13_Choosing_Effective_Utility-Based_Considerations.pdf)
- "Evade Dangerous Areas" uses six considerations: two binary switches (not mid-action, not rooted), the influence-map danger score, runtime, cooldown, and own health. Low health raises its score, which "lends a bit of flavor and personality". Agents with high health will "withstand some pain in order to... land a blow" — [Lewis](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter13_Choosing_Effective_Utility-Based_Considerations.pdf)
- Character variety comes from reuse. Over 100 predefined consideration patterns let designers "mix and match ready-made behaviors and preference patterns into new creatures in a mere handful of minutes". Inverting one health curve turns a cautious charger into a reckless or suicidal one — [Lewis](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter13_Choosing_Effective_Utility-Based_Considerations.pdf)
- Authoring advice: "the vast majority of the response curves used in the game are chosen from a small palette of preset curves". Arbitrary curves are "intimidating and possibly even unintuitive" and should be hidden behind an "advanced mode". Prefer monotonic curves. Use an inverted-U on distance for "keep at arm's length" — [Lewis](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter13_Choosing_Effective_Utility-Based_Considerations.pdf)
- Considerations fall into three kinds: mandatory (switches), distinguishing (game-rule or status inputs), and balance/"feel" (runtime, cooldown, curves). The last kind is "the trickiest to get right" — [Lewis](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter13_Choosing_Effective_Utility-Based_Considerations.pdf)
- Sequencing emerges from cooldowns: give each later step a slightly lower weight, and each chosen step goes on cooldown, so the next-best step is next in sequence — [Lewis](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter13_Choosing_Effective_Utility-Based_Considerations.pdf)
- The GDC 2015 talk "Building a Better Centaur: AI at Massive Scale" (Lewis and Mark, ArenaNet) presents "a modular, utility-based AI system and a powerful influence map engine" that lets designers build distinct behaviour packages "in minutes rather than hours" — [GDC Vault](https://www.gdcvault.com/play/1021848/Building-a-Better-Centaur-AI)
- A 2013 AI Summit write-up questioned the "infinite" axis count, noting that the interaction of more than two axes cannot be visualized — [cloderic.com](https://www.cloderic.com/content/2013-04-24-ai-summit-2013-takeaway)

**Anti-oscillation, stated explicitly**
- Lewis: when similar scores "oscillate or ping-pong", there are three remedies. (1) A **"commitment bonus" (small score boost factor) to the last-chosen decision**. (2) Per-decision **weights** so totals can reach e.g. 3 or 4 rather than 1. (3) "Judicious use of runtime and cooldown considerations". He also says always selecting the absolute best is "highly recommended" — [Lewis](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter13_Choosing_Effective_Utility-Based_Considerations.pdf)
- Graham's example: an FPS soldier scores "attack" and "run away" both at 0.5 and appears "frantic", shooting, running, then shooting again. Fixes: add weight to the action currently engaged in; a cooldown during which staying in the action is weighted extremely high and then reverts or decays gradually; or "stall making another decision" for a time or until the current action finishes — [Graham, GAIP1 ch9](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter09_An_Introduction_to_Utility_Theory.pdf)
- Graham's curve basics: linear `U = x/m`, quadratic `U = (x/m)^k`, plus rotated or inverted variants. "Coming up with the proper function is really more art than science" — [Graham](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter09_An_Introduction_to_Utility_Theory.pdf)

**Mark & Dill GDC 2010, "Improving AI Decision Modeling Through Utility Theory"**
- Critique of BT/FSM-style selection: such systems "examine one choice at a time and ask 'should I do this one thing?'" in "a pre-specified order", which makes them "very susceptible to edge cases". The fallback when nothing matches "may not be appropriate" — [Mark/Dill slides](https://media.gdcvault.com/gdc10/slides/MarkDill_ImprovingAIUtilityTheory.pdf)
- Architecture: a reasoner holds choices, each choice holds considerations, and considerations produce appraisals. An `IConsideration` has `Load(DataNode)` (XML/data parameterization) and `Evaluate(Context) -> Appraisal` — [Mark/Dill](https://media.gdcvault.com/gdc10/slides/MarkDill_ImprovingAIUtilityTheory.pdf)
- Appraisal variants. (1) Base score plus a boolean veto, where total = sum of base scores. (2) "Appraisal with a multiplier": sum the base scores, then multiply by each final multiplier, with 0 acting as a veto. This is "Kevin's preferred approach". (3) "Multi-utility": add a Priority, take the max priority across considerations, and consider only choices at max priority — [Mark/Dill](https://media.gdcvault.com/gdc10/slides/MarkDill_ImprovingAIUtilityTheory.pdf)
- Weapon-selection example: a "Tuning consideration" (constant), "Range" (add or veto), **"Inertia consideration adds utility to current choice — so we don't change without a good reason"**, "Random noise consideration... so we don't always pick the same thing", plus Ammo and Indoors vetoes — [Mark/Dill](https://media.gdcvault.com/gdc10/slides/MarkDill_ImprovingAIUtilityTheory.pdf)
- Composite utility example: `Cover = (0.2 + Reload + (Heal × 1.5)) × (Threat × 1.3)` — [Mark/Dill](https://media.gdcvault.com/gdc10/slides/MarkDill_ImprovingAIUtilityTheory.pdf)
- Data split: compute shared inputs once ("Blackboard architecture") for reuse across decisions and agents, and update "every n frames" or on triggers — [Mark/Dill](https://media.gdcvault.com/gdc10/slides/MarkDill_ImprovingAIUtilityTheory.pdf)

**Dual-utility reasoning (Kevin Dill)**
- Two scores per option: **rank** (absolute utility; picks the category) and **weight** (relative utility within the category). Algorithm: (1) drop options with weight ≤ 0; (2) keep only the highest rank present; (3) optionally drop options whose weight is below a configurable percentage of the best weight; (4) choose by weight-based random, `P_O = U_O / ΣU_i` — [Dill, GAIP2 ch3](http://www.gameaipro.com/GameAIPro2/GameAIPro2_Chapter03_Dual-Utility_Reasoning.pdf)
- Rationale: pure absolute utility "can become predictable", while pure weighted random "can easily make your AI look stupid". Dual utility gives "plausible (not stupid) options" with variation — [Dill](http://www.gameaipro.com/GameAIPro2/GameAIPro2_Chapter03_Dual-Utility_Reasoning.pdf)
- Zoo Tycoon 2: needs-driven options had rank 0. Context-locked behaviours (a koala in a tree) had rank ~5 so it "didn't pick some other behavior and pop out of the tree". Scripted show behaviours had ranks 98–102, sequenced by a simple FSM. Death had rank 1,000,000 — [Dill](http://www.gameaipro.com/GameAIPro2/GameAIPro2_Chapter03_Dual-Utility_Reasoning.pdf)
- Dragon Age: Inquisition used a designer-facing points convention in place of normalization. Basic actions = 10. Offensive = 20–40, with "20 points of urgency dynamic range". Support = 25–45. Scores are produced by "evaluation trees" whose scoring nodes add points — [Hanlon & Watts, GAIP3 ch31](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter31_Behavior_Decision_System_Dragon_Age_Inquisition’s_Utility_Scoring_Architecture.pdf)

### Inferences
- The current Tank Tactics rule list amounts to dual utility in which every rule has a unique rank and weight is ignored. Moving to utility scoring within ranks is a natural migration path: keep "rank" for hard overrides such as dodging an incoming shell.
- The "random" feel the owner reports is consistent with Graham's dithering description. At 10 Hz with near-equal triggers, first-match lists flip as conditions cross thresholds. A commitment bonus (e.g. ×1.1–1.25 on the incumbent) plus a minimum commit time is the standard fix across all four sources.
- Weighted-random selection works against "deliberate-looking". Sources recommend absolute-best selection (Lewis) or Dill's top-band pruning. For a deterministic 60 Hz sim, any randomness should come from a seeded RNG.
- Distinctness: the strongest lever documented is the same DSE library with different response curves and weights per character (Lewis: inverted health curve = reckless).

### Gaps
- Dave Mark's IAUS **compensation factor** formula (the correction for multiplying many sub-1 considerations) could not be verified from a primary source this session. The 2015 GDC slides were not reachable and the Lewis chapter does not state it. Treat any specific formula (commonly circulated as `modFactor = 1 − 1/n; makeUp = (1 − s)·modFactor; s' = s + makeUp·s`) as **unverified**.
- The original Mark 2013 IAUS talk ("Architecture Tricks: Managing Behaviors in Time, Space, and Depth", [GDC Vault](https://www.gdcvault.com/play/1018040/Architecture-Tricks-Managing-Behaviors-in)) was not read. Details of its "momentum" mechanism are therefore unconfirmed beyond Lewis's "commitment bonus".

---

## 2. Behavior trees: strengths, limits, parallels, and BT plus utility hybrids

### Takeaway
BTs give hierarchical, readable structure and are the industry default, but priority is static (baked into tree order), and reactivity requires monitoring conditions, parallels or explicit interrupts. Parallel nodes exist to run several children "at the same time" logically, but they mainly serve as monitors and introduce termination and abort complexity. The common fix for static priority is a **utility selector** composite.

### Cited Findings
- Parallel node: "all child behaviors are run at the same time" logically, updated sequentially in one frame, with success and failure policies of RequireOne or RequireAll. Failure takes priority over success. When a parallel ends early, all running children must be aborted. Parallels "tend to uncover a wide variety of little issues, like how to cleanly shutdown... and how to handle interrupting behaviors" — [Champandard & Dunstan, GAIP1 ch6](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter06_The_Behavior_Tree_Starter_Kit.pdf)
- Conditions have a "Check" mode (once) and a "Monitoring" mode (keep running while true, fail when false), which serves as the reactivity mechanism — [Champandard & Dunstan](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter06_The_Behavior_Tree_Starter_Kit.pdf)
- Static priority limit: "In a standard behavior tree, priority is static. It is baked right into the tree... in practice it can be frustratingly limiting". The same behaviour may need different priorities in different contexts. Workarounds duplicate preconditions, e.g. Seek Medic requiring "no ability to shoot" — [Merrill, GAIP1 ch10](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter10_Building_Utility_Decisions_into_Your_Existing_Behavior_Tree.pdf)
- **Utility selector**: a composite that queries each child subtree for a utility value, then takes the highest, does bucketed weighted random, or picks at random above a threshold. Utility propagates up through composites (max of children). The cost is that a utility selector "must expand all nodes in its child sub-trees". Mitigations include interval-limited recalculation and "utility decorators" that scale or curve a child's utility — [Merrill](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter10_Building_Utility_Decisions_into_Your_Existing_Behavior_Tree.pdf)
- FPS BT in practice: to make soldiers always react to damage, the team "found ourselves duplicating the same parallel condition for most of our actions". They added **interrupts**, events that "invalidate the current action and initiate a full reevaluation of the tree". The architecture also stored "active parallel nodes" per agent for continuous validity checks — [Jakatdar, GAIP3 ch10](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter10_A_Reactive_AI_Architecture_for_Networked_First-Person_Shooter_Games.pdf)
- The same FPS architecture handled **aiming and shooting in animation layers "independent of the BT"**, so the BT chose behaviour while aim and fire ran in their own channel — [Jakatdar](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter10_A_Reactive_AI_Architecture_for_Networked_First-Person_Shooter_Games.pdf)
- Pitfalls: "adding too many kinds of classes", "building a complete programming language into your behavior tree before you need it", and forcing all communication through the blackboard. Recommendation: "It's Tasks, All the Way Down" — [Francis, GAIP3 ch9](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter09_Overcoming_Pitfalls_in_Behavior_Tree_Design.pdf)
- Halo 2 (the BT/DAG ancestor): about 50 behaviours in a DAG. Parents choose among children via prioritized-list (most common), sequential, probabilistic and one-off schemes. Bungie **moved away from float desire scores** because tuning floats becomes "almost impossible" with 20+ options, and used binary relevancy plus priority order. **Impulses** let a condition override priority without moving the behaviour. Stimulus impulses persist "one or two seconds". The earlier float scheme gave "the previous tick's winner" a bonus to avoid dithering — [Isla, GDC 2005 / Game Developer](https://www.gamedeveloper.com/programming/gdc-2005-proceeding-handling-complexity-in-the-i-halo-2-i-ai)
- Halo 2 character distinctness: per-character behaviours inserted at preprocessing (grunts get many retreat impulses, marines extra coordination). **Styles** are allow/deny lists of behaviours (defensive blocks charge; aggressive blocks self-preservation). Character files inherit parameter blocks from a parent, so variants override only what differs — [Isla](https://www.gamedeveloper.com/programming/gdc-2005-proceeding-handling-complexity-in-the-i-halo-2-i-ai)

### Inferences
- Halo 2 is a useful counterpoint: with about 20 or more options, hand-tuned floats became hard to manage, so Bungie preferred structure. The likely sweet spot for LLM authoring is a small number of options per decision point, each scored by a handful of preset-curve considerations (Lewis's preset palette), rather than one flat list of 30 scored behaviours.
- Halo's "styles" (allow/deny behaviour masks) and inherited character files map cleanly onto "personality = base archetype + overrides" in JSON.
- In practice BT parallels serve monitoring rather than independent concurrent control. Real concurrency (aim and fire while moving) was handled outside the BT in the Jakatdar FPS.

### Gaps
- No primary source found on a BT whose parallel node drives separate movement and turret channels in a vehicle game.

---

## 3. GOAP (F.E.A.R.) and HTN (Killzone 3, Transformers): is planning worth it for a fast 1v1?

### Takeaway
F.E.A.R.'s GOAP decoupled goals from actions (same goals, different action sets, giving different characters) and made squads look smart mostly through emergence plus **voiced dialogue that explained intent**. HTN (Killzone 3, Transformers: Fall of Cybertron) gives more designer control through ordered method branches, and replans at a fixed rate. Both mainly solve multi-step sequencing and authoring complexity. For a 1v1 tank duel whose actions are mostly continuous (move, aim, fire), the planning search adds little. The ideas worth borrowing are goal/action decoupling, separate planners per body part, and explicitly broadcasting intent.

### Cited Findings
- F.E.A.R. FSM has three states (Goto, Animate, UseSmartObject). "All A.I. ever do is move around and play animations" — [Orkin, GDC 2006](https://www.gamedevs.org/uploads/three-states-plan-ai-of-fear.pdf)
- Motivation: "It's not that any particular behavior in F.E.A.R. could not be implemented with existing techniques... it is the complexity of the combination and interaction of all of the behaviors that becomes unmanageable." FSMs are procedural, planning is declarative — [Orkin](https://www.gamedevs.org/uploads/three-states-plan-ai-of-fear.pdf)
- Goals "compete for activation, and the A.I. uses the planner to try to satisfy the highest priority goal". The same Goal Set (Patrol, KillEnemy) produces a soldier who shoots, an assassin who cloaks and lunges, and a rat that cannot attack and "falls back to the lower priority Patrol goal", because the **Action Sets** differ — [Orkin](https://www.gamedevs.org/uploads/three-states-plan-ai-of-fear.pdf)
- Three stated benefits: decoupling goals from actions, layering simple behaviours into complex ones, and dynamic problem solving. Changes from STRIPS: cost per action with A* search over actions (e.g. OrderPizza 2.0 vs BakePie 8.0), no add/delete lists, and procedural preconditions and effects — [Orkin](https://www.gamedevs.org/uploads/three-states-plan-ai-of-fear.pdf)
- Squad smarts were largely emergent: "we actually did not have any complex squad behaviors at all in F.E.A.R." Flanking and pincer moves emerged from simple "move to valid cover nearer the threat" orders interacting with level geometry. **Dialogue cues the player that coordination is intentional**: "There is no point in spending time and effort implementing squad behaviors if in the end the coordination of the A.I. is not apparent to the player" — [Orkin](https://www.gamedevs.org/uploads/three-states-plan-ai-of-fear.pdf)
- Killzone 3 bots: a commander, squad and individual hierarchy. The individual loop runs perception and "daemons" into a world database, then the HTN planner, task execution, a lower-level **skill planner** "coordinating... looking, aiming, walking, crouching", and finally a **virtual controller** shared with players — [Straatman et al., GAIP1 ch29](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter29_Hierarchical_AI_for_Multiplayer_Bots_in_Killzone_3.pdf)
- KZ3 HTN details: SHOP-style domain compiled to C++. Methods have ordered branches, each with a precondition and a decomposition, and the planner backtracks. HTN was chosen for "good control over what plans can be generated and a clear definition of priorities between plans". The agent **reruns the planner at a fixed rate** and replaces the plan only if the new one uses branches "farther up the list". "Continuation conditions" branches with a single `continue` task keep the current plan. Example: abort a heal to flee a grenade — [Straatman et al.](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter29_Hierarchical_AI_for_Multiplayer_Bots_in_Killzone_3.pdf)
- KZ3 tactical positioning: candidate waypoints near the bot are scored on properties such as cover from threats, distance to threats or friends, line of fire, and travel distance. "The properties that are used and how they influence the score can be specified differently for different behaviors". Position queries can be used inside HTN preconditions — [Straatman et al.](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter29_Hierarchical_AI_for_Multiplayer_Bots_in_Killzone_3.pdf)
- HTN on Transformers: Fall of Cybertron used a total-order forward-decomposition planner. Higher-priority plans are handled through method order. On **simultaneous behaviours**: merging operators "hurts maintainability". Instead, "build a separate HTN domain to handle different components of your NPC", e.g. a lower-body navigation planner and an upper-body guard planner, synchronised through shared world-state flags (`Navigating = true`) — [Humphreys, GAIP1 ch12](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter12_Exploring_HTN_Planners_through_Example.pdf)
- Orkin himself pointed to HTN as better suited to parallel actions for squads — [Orkin](https://www.gamedevs.org/uploads/three-states-plan-ai-of-fear.pdf)

### Inferences
- The F.E.A.R. lesson most relevant to "tanks feel random" is legibility, not planning. Agents were perceived as smart because they announced intent. A debug or intention overlay (already planned by the owner) does the same job, and the in-game equivalent could be tank "barks" or visible intent markers.
- Goal/action decoupling maps well to LLM authoring: the player's English describes goals and priorities, and the engine owns a fixed action vocabulary.
- KZ3's "replan at fixed rate, switch only if a strictly higher-priority branch applies" works as a built-in hysteresis rule that is easy to explain.
- Full planning search is probably not worth it for a 1v1 at 10 Hz. Multi-step tactics such as "lay a mine then bait the enemy over it" could be handled by short authored sequences (HTN-like methods) rather than search.

### Gaps
- No primary source this session on Horizon Zero Dawn's HTN use. The Killzone 2 single-player HTN talk was also not read.
- Orkin's paper gives no CPU or plan-length figures in the sections read.

---

## 4. Subsumption, steering behaviours, context steering: merging many desires into one movement

### Takeaway
Classic steering behaviours (Reynolds) return one vector each, combined by weighted sum or priority. Fray documents why this fails when individual agents are closely watched: vectors cancel, weights only move the equilibrium, and priority makes movement "single minded". **Context steering** has each behaviour write interest and danger over a ring of direction slots. A behaviour-agnostic resolver then masks danger and picks the most interesting direction. This lets many movement desires stay active at once without coupling, and gives global hysteresis by blending the previous frame's map.

### Cited Findings
- Steering-behaviour failure: chase plus avoid, averaged, gives "very close to 0" velocity. Weighting "only succeeded in moving the problem". Prioritization makes movement "very single minded, and not very expressive". Adding obstacle awareness to chase "increases coupling". In F1 2010 the avoid behaviour grew into "an old-school sequence of if/else blocks... a maintenance nightmare" — [Fray, GAIP2 ch18](http://www.gameaipro.com/GameAIPro2/GameAIPro2_Chapter18_Context_Steering_Behavior-Driven_Steering_at_the_Macro_Scale.pdf)
- Diagnosis: merging decisions lacks context. Priority and weights are "louder shouting rather than more nuanced debate". Avoidance "can only communicate in the language of desired velocity, not undesired velocity" — [Fray](http://www.gameaipro.com/GameAIPro2/GameAIPro2_Chapter18_Context_Steering_Behavior-Driven_Steering_at_the_Macro_Scale.pdf)
- Data structure: a context map is an array of scalar slots, each a heading. Each behaviour writes an **interest map** and a **danger map**, with falloff around targets or obstacles. Maps from different behaviours are merged **by per-slot max**, not sum ("we're not going to avoid a particular obstacle any more just because there's another obstacle behind it") — [Fray](http://www.gameaipro.com/GameAIPro2/GameAIPro2_Chapter18_Context_Steering_Behavior-Driven_Steering_at_the_Macro_Scale.pdf)
- Resolution: find the lowest danger value, mask out slots above it, zero masked interest, pick the max-interest slot, and set speed proportional to interest. Sub-slot interpolation from interest gradients gives continuous headings with few slots. The F1 variant walks outward from the current slot while danger decreases, masks unreachable slots, and brakes if danger along the path exceeds a threshold — [Fray](http://www.gameaipro.com/GameAIPro2/GameAIPro2_Chapter18_Context_Steering_Behavior-Driven_Steering_at_the_Macro_Scale.pdf)
- Stability: blur maps to remove spikes. To fix chase target flip-flopping, "take the last update's context map and blend it with the current one... a kind of global hysteresis that requires no support from the behaviors at all" — [Fray](http://www.gameaipro.com/GameAIPro2/GameAIPro2_Chapter18_Context_Steering_Behavior-Driven_Steering_at_the_Macro_Scale.pdf)
- Personality through data: F1 wrote danger "skirts" around other cars, and "the driver personality fed into this, writing wider skirts for drivers that were more cautious" — [Fray](http://www.gameaipro.com/GameAIPro2/GameAIPro2_Chapter18_Context_Steering_Behavior-Driven_Steering_at_the_Macro_Scale.pdf)
- Results: replacing steering behaviours in F1 2011 "shrunk [the codebase] by 4000 lines, yet the AI were better at avoiding collisions, overtaking". Cost is linear in slot count. Behaviours are "small and stateless" — [Fray](http://www.gameaipro.com/GameAIPro2/GameAIPro2_Chapter18_Context_Steering_Behavior-Driven_Steering_at_the_Macro_Scale.pdf)
- Reynolds' original framing splits motion into action selection, steering and locomotion layers, and combines behaviours by blending or prioritization — [Reynolds GDC 1999](https://www.red3d.com/cwr/papers/1999/gdc99steer.pdf) (paper not re-read this session; summarized from Fray's references and general knowledge, so verify before quoting)

### Inferences
- Context steering fits tank movement very well. Behaviours such as "dodge incoming shell trajectory" (danger), "avoid mines" (danger), "keep preferred range" (interest ring), "flank toward enemy's rear" (interest) and "seek cover" (interest) all run every tick. The decision reflects every desire, not one rule. This directly addresses "only one rule runs at a time".
- Danger masking guarantees hard constraints (never drive into a mine or a shell path) without a top-priority rule overriding all movement intent.
- Personality becomes weights and skirt widths per behaviour, which is easy JSON for an LLM: `{"behavior":"keep_range","ideal":300,"strength":0.8}`.
- The interest and danger rings render well in a debug overlay (rays around the tank).

### Gaps
- Brooks' subsumption paper (1986) was not fetched. Its "higher layers suppress or inhibit lower layers" arbitration is a known concept but is unsourced here.

---

## 5. Influence maps and tactical position evaluation

### Takeaway
Shooter AI commonly decides **where** to be by generating candidate points, filtering them by hard conditions, then scoring the rest with weighted criteria (CryEngine TPS, Killzone position picking, Brink). Influence maps (Dave Mark/ArenaNet) supply spatial inputs such as threat, proximity and conflict. These feed both position scoring and utility considerations.

### Cited Findings
- CryEngine TPS (Crysis 2) pipeline: **Generation** (collect or generate points within a radius), then **Conditions** (filter), then **Weights** (score), then choose the highest-scoring valid point. It is also usable for "targets to shoot at or spawn locations". Queries are written in a Lua-table language with option lists that fall back in order — [Jack, GAIP1 ch26](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter26_Tactical_Position_Selection.pdf)
- Example TPS query for reacting to a grenade. Option 1: `Generation={hidespots_from_target_around_puppet=15}, Conditions={min_distance_from_puppet=5, canReachBefore_the_target=true}, Weights={softCover=-10, distance_from_puppet=-1.0}`. Option 2 (fallback): `Generation={grid_around_puppet=10}, Conditions={min_distance_from_puppet=5, max_directness_from_target=0.1}, Weights={visible_from_target=-10, distance_from_puppet=-1.0}` — [Jack](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter26_Tactical_Position_Selection.pdf)
- "Agent movement is arguably the most visible aspect of AI in any game, and this is particularly true of shooters... it also visibly communicates his role and status in that combat... an agent's movement helps define his personality" — [Jack](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter26_Tactical_Position_Selection.pdf)
- Brink generated cover points dynamically in concentric rings, emulated in TPS as `Generation={circles_around_puppet=10}, Conditions={visible_from_target=false}` — [Jack](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter26_Tactical_Position_Selection.pdf)
- Killzone 3 position picking scores nearby waypoints on cover, distance from threats or friends, line of fire and travel distance, with per-behaviour property sets — [Straatman et al.](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter29_Hierarchical_AI_for_Multiplayer_Bots_in_Killzone_3.pdf)
- Modular tactical influence maps (ArenaNet): each agent stamps a normalized precomputed **template** into a base grid. **Location/proximity maps** show where an agent can get to quickly, using a linear falloff tied to max speed × refresh time. **Threat maps** show what an agent can hit, as a disc for melee or a ring for ranged. Overlapping agents add. Ally minus enemy produces a front-line topography. Uses include keeping tanks between enemies and casters, measuring threat on an agent, finding safe evade spots, and spacing out allies. The useful questions are often "where is this **not**" ("Where can they not hit?") — [Mark, GAIP2 ch30](http://www.gameaipro.com/GameAIPro2/GameAIPro2_Chapter30_Modular_Tactical_Influence_Maps.pdf)
- In HoT, influence-map queries feed utility considerations directly (danger for Evade, ally count near target for Charge) — [Lewis](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter13_Choosing_Effective_Utility-Based_Considerations.pdf)

### Inferences
- For Tank Tactics, a TPS-style query fits naturally as the movement-goal channel. Candidate points could be a ring or grid around the tank plus cover cells. Filters: not on a mine, reachable. Weights: has LOS to enemy (or not), bounce-shot lines available, distance to preferred range, enemy shell danger. The TPS query format is already near-JSON and is a strong template for LLM output.
- Influence or "danger" maps of predicted shell paths (bounces included) would feed both context-steering danger and utility considerations.

### Gaps
- Mike Lewis's "infinite-resolution influence mapping" chapter was identified ([GAIP2 ch29](http://www.gameaipro.com/GameAIPro2/GameAIPro2_Chapter29_Escaping_the_Grid_Infinite-Resolution_Influence_Mapping.pdf)) but not read. The Division's position system was not researched.

---

## 6. Multi-channel / concurrent designs (separate locomotion, aim, fire)

### Takeaway
Shipped shooters routinely separate "what am I doing" from low-level aim, look and fire. Killzone 3 uses a skill planner under the HTN plus a virtual controller. Jakatdar's FPS used aim and shoot layers independent of the BT. Transformers used separate HTN domains for upper and lower body, synced through world-state flags. Context steering (movement) and utility (action and skill choice) are separate systems in Lewis's HoT as well, where tactical movement DSEs and skill DSEs are distinct.

### Cited Findings
- KZ3: executing a task "updates the lower level skill planner that takes care of coordinating lower granularity actions such as looking, aiming, walking, crouching". Skills drive a **virtual controller** identical to the player's, which "ensures that the bots' capabilities are identical to those of the player" — [Straatman et al.](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter29_Hierarchical_AI_for_Multiplayer_Bots_in_Killzone_3.pdf)
- Jakatdar FPS: aiming and shooting are animation layers "independent of the BT" — [Jakatdar](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter10_A_Reactive_AI_Architecture_for_Networked_First-Person_Shooter_Games.pdf)
- Transformers HTN: separate domains and planners for lower body (navigation) and upper body (guard), synced via shared world state (`Navigating`) — [Humphreys](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter12_Exploring_HTN_Planners_through_Example.pdf)
- HoT separates "Tactical Movement" DSEs from "Skill Selection" DSEs. Skill DSEs can omit the "immobilized" switch so that, for example, backstab works while rooted — [Lewis](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter13_Choosing_Effective_Utility-Based_Considerations.pdf)
- Mark/Dill: one reasoner per decision type (e.g. a weapon-selection reasoner), with shared inputs on a blackboard — [Mark/Dill](https://media.gdcvault.com/gdc10/slides/MarkDill_ImprovingAIUtilityTheory.pdf)
- Côté argues that agents need two mechanisms, **reactivity** (respond to stimuli within a very short time) and **deliberation** (weigh many elements to decide next action), and that conflating them into one conceptual model is a common pitfall — [Côté, GAIP1 ch11](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter11_Reactivity_and_Deliberation_in_Decision-Making_Systems.pdf)

### Inferences
- Proposed channel split for a tank: (1) **Posture/intent** (dual-utility rank plus weight, low rate, committed: e.g. "pressure", "bait", "retreat to cover", "set mine trap"). (2) **Movement** (context steering whose interest and danger behaviours are parameterized by the current intent). (3) **Turret aim** (utility over candidate aim solutions: direct shot, 1-bounce or 2-bounce bank shots, predictive lead, area denial), running every tick. (4) **Fire / mine trigger** (a gate with considerations such as hit probability, shells in flight vs the max of 5, self-bounce risk, cooldown). Each channel always runs, so a tank can retreat while bank-shooting, which a first-match rule list cannot express.
- A shared blackboard of computed facts (predicted shell paths, LOS, bounce solutions) keeps the channels cheap and consistent at 10 Hz.

### Gaps
- Quake III bot (van Waveren 2001 thesis): could not retrieve readable text. The thesis has a "layered architecture" chapter and fuzzy-logic weapon and item selection ([thesis PDF](https://www.cs.rochester.edu/u/brown/242/docs/QuakeIII.pdf); [Sanglard review](https://fabiensanglard.net/quake3/a.i.php)), but its aim and fight separation is **unverified**. Halo's firing logic as a separate layer is also unconfirmed: Isla's paper mentions a `weapon-firing` character parameter block but no distinct firing layer ([Isla](https://www.gamedeveloper.com/programming/gdc-2005-proceeding-handling-complexity-in-the-i-halo-2-i-ai)). Unreal "bot brain" layering was not researched.

---

## 7. Which architectures map naturally to a declarative JSON spec an LLM could write?

### Takeaway
The most data-native, shipped formats are utility DSEs (lists of consideration plus preset curve plus bookends), TPS-style position queries (generation, conditions, weights), Halo-style style masks with inherited character files, and DAI-style fixed score bands. All are flat, compositional and bounded. BTs and HTN domains are also data, but they encode control flow and ordering, where small errors change behaviour drastically. Context-steering behaviours reduce to parameterized interest and danger emitters.

### Cited Findings
- IAUS/HoT: "the setup of the response curve (as well as the choice of input that is fed into it) is entirely data driven, there is no engineering burden for modifying the preferences of an AI character". Uses a "small palette of preset curves" — [Lewis](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter13_Choosing_Effective_Utility-Based_Considerations.pdf)
- Considerations are parameterized via XML DataNodes that "may be tool-generated (not hand-generated)" — [Mark/Dill](https://media.gdcvault.com/gdc10/slides/MarkDill_ImprovingAIUtilityTheory.pdf)
- DAI recommends "a designer-facing scoring convention" (fixed point bands per action class) over automatic normalization — [Hanlon & Watts](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter31_Behavior_Decision_System_Dragon_Age_Inquisition’s_Utility_Scoring_Architecture.pdf)
- TPS queries are declarative tables with ordered fallback options — [Jack](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter26_Tactical_Position_Selection.pdf)
- Halo 2: designers chose from a library of approved styles rather than editing per encounter, "because a bad style can disable behavior entirely". Character files inherit — [Isla](https://www.gamedeveloper.com/programming/gdc-2005-proceeding-handling-complexity-in-the-i-halo-2-i-ai)
- KZ3's HTN domain is a SHOP-like Lisp syntax compiled to C++ — [Straatman et al.](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter29_Hierarchical_AI_for_Multiplayer_Bots_in_Killzone_3.pdf)
- Francis warns against "building a complete programming language into your behavior tree before you need it" — [Francis](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter09_Overcoming_Pitfalls_in_Behavior_Tree_Design.pdf)

### Inferences
- An LLM should author **parameters over an engine-owned vocabulary**, not control flow. Candidate JSON shape (illustrative):
  - `intents[]`: `{id, rank, weight, considerations:[{input:"enemy_distance", bookends:[0,600], curve:"inverse_quadratic"}], commit_s, cooldown_s}`
  - `movement` per intent: `{interest:[{emitter:"preferred_range", ideal:350, strength:0.7}, {emitter:"flank_rear", strength:0.4}], danger:[{emitter:"shell_paths", skirt:40}, {emitter:"mines", skirt:30}]}`
  - `aim`: weighted preferences over shot types (`direct`, `bank1`, `bank2`, `lead`) plus considerations
  - `fire`: gate considerations (`hit_prob >= x`, `shells_in_flight < n`, `self_risk < y`)
  - `personality` base archetype plus overrides (Halo inheritance)
- Validation is straightforward: enum inputs, a preset curve palette, numeric ranges. That removes most LLM failure modes. Weighted scores also degrade gracefully: a slightly-off weight is a small behavioural change, whereas a mis-ordered BT branch or first-match rule can flip behaviour entirely.
- The "multiply considerations" rule is LLM-friendly (any veto is a 0), but many considerations shrink scores. Keep considerations per intent to about 3–6, as in Lewis's six-consideration DSEs, or apply a compensation factor (formula unverified, see section 1 gaps).

### Gaps
- No published study found on LLMs authoring game-AI specs. This section's conclusions are inference from the authoring experience reported for human designers.
