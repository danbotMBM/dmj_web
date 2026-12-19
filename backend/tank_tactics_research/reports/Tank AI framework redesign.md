# Give every tank a temperament, not a rulebook

The research points to one answer. Tank Tactics should stop compiling English into an ordered list of rules where the first match drives the whole tank. It should compile English into a **character sheet**: a few sharply set traits, a short list of committed **stances**, and a handful of player **habits**. Those then parameterise five engine-owned channels (reflex, movement, aim, fire, mines) that all run on every decision. The game AI sources agree that distinct enemies come from shared verbs plus a few exaggerated parameters plus hard gates on what a character never does (Halo, DOOM, The Last of Us). They also agree that "random-looking" AI is usually dithering, which the standard fixes of commitment bonuses, minimum hold times and priority-only interrupts prevent. The LLM sources agree that a small model compiles faithfully when it fills parameters of a fixed, expressive architecture from an unordered, closed vocabulary. It does much worse when it writes ordered conditional logic, which is the shape today's Tactics format has. Together these explain the owner's three complaints. Only one rule executes because the format has no channels. Tanks feel alike because every tank can do every action, and the ordering converges on the same few top rules. Behaviour feels random because first-match lists flip at 10 Hz as conditions cross their thresholds. No shipped game compiles player English into combat AI, so the framework below combines sourced parts in a new way. The report marks where it moves from evidence to inference, and it closes with a plan to test the framework against the current system in the existing headless arena before anything ships.

## Three complaints, one structural cause

The current Tactics model is an ordered list of up to 24 rules. The first rule that matches produces one `do` action (plus an optional `then`), and that action drives movement, aim and fire together. The game AI literature has a name and a critique for this pattern. Dave Mark and Kevin Dill describe priority-ordered selection as systems that "examine one choice at a time and ask 'should I do this one thing?'" in "a pre-specified order", which makes them "very susceptible to edge cases" ([Mark/Dill, GDC 2010](https://media.gdcvault.com/gdc10/slides/MarkDill_ImprovingAIUtilityTheory.pdf)). Merrill's critique of behaviour trees applies directly: when priority is "baked right into the tree", the same behaviour cannot hold different priorities in different contexts, and authors end up duplicating preconditions across rules ([Merrill, Game AI Pro ch10](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter10_Building_Utility_Decisions_into_Your_Existing_Behavior_Tree.pdf)). The evolution study saw exactly that. "Keep N shells in reserve" compiled into an "at most 1 shell in the air" condition on every shooting rule, which crippled the tank. Rule order turned out to be the strategy.

**Tanks feel similar** because the format gives every tank the whole verb set and lets ordering decide. Gambits, the model this format inherits, were built so players could manage helpers "without micromanaging the characters" ([Game Developer, FFXII gambits](https://gamedeveloper.com/design/why-i-final-fantasy-iv-i-was-key-to-i-ffxii-i-s-ai-driven-gambit-system)). They are a delegation tool, not a personality tool. The evolved winners all converged on dodge first, shoot whenever visible, hold about 7 tiles, hunt the last-seen position and charge as a fallback. Two lists that share their top five rules play the same, whatever the lower rules say. Halo did the opposite. Its races share one "innate combat cycle", and each race differs by a few hard rules: "Grunts flee easily; Elites seek cover if hurt; Jackals carry shields" ([Butcher & Griesemer, GDC 2002](https://www.jmeiners.com/shamans/papers/ai/the_illusion_of_intelligence.pdf)).

**Behaviour feels random** for a reason Damián Isla named in Halo 2. The AI must not look as if it acts "randomly" rather than "intentionally", and dithering must be avoided "at all costs" ([Isla, GDC 2005](https://gamedeveloper.com/programming/gdc-2005-proceeding-handling-complexity-in-the-i-halo-2-i-ai)). Graham's textbook example is a soldier whose "attack" and "run away" both score 0.5. It shoots, runs, then shoots again, and looks "frantic" ([Graham, Game AI Pro ch9](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter09_An_Introduction_to_Utility_Theory.pdf)). A first-match list deciding at 10 Hz, with conditions like "within 4 tiles" and "a shell will hit me within 0.8 s", flips the whole tank whenever a reading crosses a threshold. Nothing in the format holds a decision once it is made. That this explains most of the "random" feel is an inference. No telemetry yet measures switch rates in the current system, and the evaluation plan below adds that measurement.

**Only one rule executes** because the format has no notion of independent body parts. Robocode, the closest precedent among tank programming games, splits a robot into body, gun and radar. Each part has its own turn-rate limit, and non-blocking `set*` calls let one robot drive, aim and scan on the same tick ([RoboWiki: Robot Anatomy](https://robowiki.net/wiki/Robocode/Robot_Anatomy); [Robocode API](https://robocode.sourceforge.io/docs/robocode/robocode/AdvancedRobot.html)). Shipped shooters do the same. Killzone 3 bots run an HTN planner over a separate "skill planner" that coordinates "looking, aiming, walking, crouching" through a virtual controller identical to the player's ([Straatman et al., Game AI Pro ch29](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter29_Hierarchical_AI_for_Multiplayer_Bots_in_Killzone_3.pdf)). One networked FPS handled aiming and shooting in layers "independent of the BT" ([Jakatdar, Game AI Pro 3 ch10](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter10_A_Reactive_AI_Architecture_for_Networked_First-Person_Shooter_Games.pdf)).

## Shipped games make enemies distinct with few traits, hard gates and visible commitment

### Distinctness comes from two or three exaggerated axes and a list of things a character never does

Across Halo, DOOM and The Last of Us the recipe is the same: a shared behaviour set, a few per-archetype parameters, hard gates on what an archetype may do, and a breaking-point state. Halo 2 had roughly 50 behaviours shared by most characters. Character files "define only significant variations from [the] parent". A white Elite differs from a red one only in its fight and vitality blocks ([Isla, GDC 2005](https://gamedeveloper.com/programming/gdc-2005-proceeding-handling-complexity-in-the-i-halo-2-i-ai)). **Halo 2 "styles" were allow and deny lists**: "a behavior cannot be considered unless it is explicitly allowed by the order's style". Defensive styles forbid charge and search, and aggressive styles forbid self-preservation. Designers picked from a library of approved styles "because a bad style can disable behavior entirely" ([Isla](https://gamedeveloper.com/programming/gdc-2005-proceeding-handling-complexity-in-the-i-halo-2-i-ai)). Every Halo race also has a breaking point ("Flee in Terror, Berserk, Retreat, Defensive State") ([Butcher & Griesemer](https://www.jmeiners.com/shamans/papers/ai/the_illusion_of_intelligence.pdf)). DOOM (2016) has 16 archetypes, each with a signature movement verb (keep distance, charge to ram, lunge), made "immediately distinct and consistent" with exaggerated animation ([Game Developer, AI of DOOM](https://www.gamedeveloper.com/design/cyber-demons-the-ai-of-doom-2016-)). The Last of Us Infected differ mainly in senses and speed, and each type has one signature tactic ([Game Developer, AI of The Last of Us](https://gamedeveloper.com/design/endure-and-survive-the-ai-of-the-last-of-us)).

Small changes in curves go a long way. In Guild Wars 2: Heart of Thorns, inverting a single health curve turns a cautious charger into a reckless one. Designers there mixed over 100 predefined consideration patterns into new creatures "in a mere handful of minutes" ([Lewis, Game AI Pro 3 ch13](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter13_Choosing_Effective_Utility-Based_Considerations.pdf)). Codemasters' F1 games fed driver personality into movement data by "writing wider skirts for drivers that were more cautious" ([Fray, Game AI Pro 2 ch18](http://www.gameaipro.com/GameAIPro2/GameAIPro2_Chapter18_Context_Steering_Behavior-Driven_Steering_at_the_Macro_Scale.pdf)). The tank genre follows the same pattern. In Wii Play Tanks-style games, each enemy colour changes one or two axes: mobility, fire rate, shell speed, ricochet count, mine-laying, or aiming method. Only one type uses predictive aim through two ricochets ([StrategyWiki, fan-compiled](https://strategywiki.org/wiki/Wii_Play/Tanks!)). That last source is a fan wiki, so treat it as genre convention, not designer intent.

The caveat matters as much as the recipe. A trait that does not change visible behaviour is wasted. The racing-AI chapter says personality "is only really worthwhile if the actions of the AI driver are distinguishable in the game" ([Game AI Pro ch38](https://www.gameaipro.com/GameAIPro/GameAIPro_Chapter38_An_Architecture_Overview_for_AI_in_Racing_Games.pdf)). Naughty Dog cut the Clickers' echolocation because playtesters could not understand how a blind creature "saw" them ([Game Developer](https://gamedeveloper.com/design/endure-and-survive-the-ai-of-the-last-of-us)).

### Readability is the first design goal, and a silent tank has to telegraph with its body

Bungie listed "Intelligible" first among Halo's AI goals and explicitly discarded "hidden states". In their place they used "Language, Posture, Gesture, Focus of Attention", and they named "Subtlety" as a thing to avoid ([Butcher & Griesemer](https://www.jmeiners.com/shamans/papers/ai/the_illusion_of_intelligence.pdf)). F.E.A.R. went further: "if the AI did not say it, it did not happen" ([Orkin, Game AI Pro 2 ch2](https://www.oreilly.com/library/view/game-ai-pro/9781482254792/K23980_C002.xhtml)). Orkin admits F.E.A.R. "did not have any complex squad behaviors at all". Its flanking emerged from simple orders meeting level geometry, and voiced dialogue made the coordination look intentional ([Orkin, GDC 2006](https://www.gamedevs.org/uploads/three-states-plan-ai-of-fear.pdf)). DOOM's demons visibly face the player through head, chest and hip IK ("focus tracking") and stand in exposed spots near cover so they stay readable ([Game Developer](https://www.gamedeveloper.com/design/cyber-demons-the-ai-of-doom-2016-)). Alien: Isolation searches in a deliberately sub-optimal order to suggest doubt ([Game Developer, AI of Alien: Isolation](https://www.gamedeveloper.com/design/the-perfect-organism-the-ai-of-alien-isolation)).

A tank has no voice, so (inference) its "barks" have to be its turret direction, its movement commitment and short wind-ups before a signature action. The cheapest signal is a turret that keeps tracking its chosen target instead of snapping between solutions. A debug view, and possibly a spectator label, can carry the stance name the way F.E.A.R. carried dialogue.

### Commitment is the cure for "random", and patience can itself be a trait

Every source on oscillation gives the same few remedies. Lewis lists a "commitment bonus" to the last-chosen decision, per-decision weights, and runtime and cooldown considerations. His standard runtime curve `y = 1 − x^6` stops an agent from evading forever, and his cooldown curve `y = x^5` holds a used action near zero until it recovers ([Lewis](http://www.gameaipro.com/GameAIPro3/GameAIPro3_Chapter13_Choosing_Effective_Utility-Based_Considerations.pdf)). Mark and Dill include an "inertia consideration [that] adds utility to current choice — so we don't change without a good reason" ([Mark/Dill](https://media.gdcvault.com/gdc10/slides/MarkDill_ImprovingAIUtilityTheory.pdf)). Halo 2 gave the previous tick's winner a bonus. In prioritised lists only higher-priority siblings could interrupt. "Stimulus behaviours" were inserted for one to two seconds without bypassing priority ([Isla](https://gamedeveloper.com/programming/gdc-2005-proceeding-handling-complexity-in-the-i-halo-2-i-ai)). DOOM does not let a demon start a new attack until the current one completes ([Game Developer](https://www.gamedeveloper.com/design/cyber-demons-the-ai-of-doom-2016-)). Killzone 3 re-runs its planner at a fixed rate but replaces the plan only if the new one uses a branch "farther up the list" ([Straatman et al.](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter29_Hierarchical_AI_for_Multiplayer_Bots_in_Killzone_3.pdf)). At the pacing level, Left 4 Dead's director holds "Sustain Peak" for 3 to 5 seconds, waits for "a natural break in the action", then relaxes for 30 to 45 seconds ([Booth, Valve 2009](https://cdn.fastly.steamstatic.com/apps/valve/2009/ai_systems_of_l4d_mike_booth.pdf)).

Halo also split decisions by timescale. Design owned a "3 minute scope" of racial personality and strategic purpose, and code owned a "30 second scope" plus "instant reactions" ([Butcher & Griesemer](https://www.jmeiners.com/shamans/papers/ai/the_illusion_of_intelligence.pdf)). Côté argues that reactivity and deliberation are separate mechanisms, and that merging them is a common pitfall ([Côté, Game AI Pro ch11](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter11_Reactivity_and_Deliberation_in_Decision-Making_Systems.pdf)). Today's rule list merges them: "dodge" and "hold 7 tiles" compete in the same list. No published study measures how commitment length affects perceived intelligence. The evidence is developer testimony, consistent across studios.

### Randomness should choose among good options, never between good and stupid

Bungie's slide on unpredictability reads "Discarded: Randomness". Variety came instead from reacting to an unpredictable player, with "analog" variation in position and timing, while the reactions themselves stayed predictable enough that players could fool the AI ([Butcher & Griesemer](https://www.jmeiners.com/shamans/papers/ai/the_illusion_of_intelligence.pdf)). Kevin Dill's dual-utility reasoning makes this concrete. Drop options with zero weight, keep only the highest rank present, drop options much worse than the best, and only then roll weighted-random among what remains. That leaves "plausible (not stupid) options". Pure weighted random "can easily make your AI look stupid" ([Dill, Game AI Pro 2 ch3](http://www.gameaipro.com/GameAIPro2/GameAIPro2_Chapter03_Dual-Utility_Reasoning.pdf)). Racing AI turns randomness into a named trait ("mistakes") rather than global noise ([Game AI Pro ch38](https://www.gameaipro.com/GameAIPro/GameAIPro_Chapter38_An_Architecture_Overview_for_AI_in_Racing_Games.pdf)).

### Players judge "smart" by toughness, so evaluation has to control for win rate

Halo's playtest compared the same AI at two toughness levels. Weak enemies were rated "very intelligent" by 8% of players. Tough enemies were rated "very intelligent" by 43%, and none were rated "not intelligent". The slide headline was "Smarter = Tougher, Tougher = Smarter" ([Butcher & Griesemer](https://www.jmeiners.com/shamans/papers/ai/the_illusion_of_intelligence.pdf)). A TU Delft thesis likewise found that players judge human-likeness more on perceived intelligence and fairness than on playstyle similarity ([TU Delft](https://repository.tudelft.nl/file/File_6bc80828-6f3b-4aba-9ef5-d05685d0834b)). Naughty Dog's principle was "make our characters not stupid before making them smart" ([Game Developer](https://gamedeveloper.com/design/endure-and-survive-the-ai-of-the-last-of-us)). For Tank Tactics, any playtest comparing frameworks has to match win rates. Otherwise the stronger framework will simply be called the smarter one.

## Player-authored AI works when the LLM fills parameters, not control flow

### Programming games give each body part its own channel and bound program size, not wall time

Robocode is the clearest precedent for a tank. Body, gun and radar resolve on every tick in a fixed order, with gun, radar, heading, then movement ([RoboWiki: Game Physics](https://robowiki.net/wiki/Robocode/Game_Physics)). Robocode also shows where variety comes from. A continuous trade-off in firepower (damage 4·p, bullet speed 20 − 3p, gun heat 1 + p/5) produced documented strategy families such as head-on targeting and wave surfing ([RoboWiki](https://robowiki.net/wiki/Robocode/Game_Physics)). Gladiabots keeps "one action at a time" but makes it tolerable. Its actions are high-level and last up to 10 turns, and it draws a line from each bot to the target of its current action, with a debug window for AI state ([Gladiabots wiki](https://wiki.gladiabots.com/index.php?title=Bot_programming)). Carnage Heart's chip-grid flowcharts were praised as possibly "the most innovative, sophisticated, and complicated strategy game ever released for a console system" and dismissed as a "Game you Need a Ph.D. to Play" ([Wikipedia](https://en.wikipedia.org/wiki/Carnage_Heart)). Tank Tactics already has the fix for Carnage Heart's problem: the LLM replaces the hard editor. That frees the DSL to be richer than a visual editor allows, provided the debug view keeps it legible.

On fairness, Battlecode counts bytecodes exactly and halts a robot that crosses the limit, resuming it next turn ([Battlecode guide](https://battlecode.org/assets/files/battlecode-guide-xsquare.pdf)). Screeps uses wall-clock CPU in milliseconds with a bucket ([Screeps docs](https://docs.screeps.com/cpu-limit.html)). Its move to an `isolated-vm` sandbox ran into V8 infinite loops "which cannot be stopped" ([Screeps changelog](https://screeps.com/forum/post/9700)). Gladiabots bounds programs by node count instead ([Gladiabots wiki: Advanced](https://wiki.gladiabots.com/index.php?title=Advanced)). A deterministic replay game must use Battlecode-style abstract counts or a static size cap, never wall time. An engine-interpreted JSON spec also avoids sandboxing entirely. Players' attachment to ordering is the counterweight. Dragon Age: Inquisition's simplified tactics drew complaints compared with Origins, where players could "pick which abilities/spells they use in what order" ([Co-optimus, opinion](https://www.co-optimus.com/blog/article-poster/2874/5-things-dragon-age-inquisition-did-so-wrong.html)). A redesign should keep explicit, player-visible priorities somewhere, even while adding concurrency.

### Ordered nested rules are the hardest shape for an LLM to emit, and unordered components the easiest

The closest analogue to Tank Tactics is the Exeter "Real-Time World Crafting" study. Players type free text, an LLM emits a constrained JSON DSL, and an ECS runs it. The authors compared an unordered set of composable components (spells) with ordered, nested conditional rules (materials). The **component DSL was about 100% syntactically valid**, while the **ordered-rule DSL dropped to about 76 to 82% for the weakest model and prompt pairs**. The authors concluded that components were "more forgiving for LLMs than strictly ordered logic" ([Drake & Dong, arXiv 2510.16952](https://arxiv.org/html/2510.16952v1)). Asking the model to map user phrases to DSL components before emitting JSON improved alignment. Unusable scripts degrade to a harmless "fizzle" rather than a crash ([same](https://arxiv.org/html/2510.16952v1)). Today's Tactics (ordered rules plus a recursive expression language) is the harder of the two shapes.

The best evidence also favours parameter-filling over logic-writing. **Language to Rewards had an LLM set reward parameters for a fixed MPC controller and reached 90% task success, against 50% for a Code-as-Policies-style primitive-skill baseline** on 17 robot tasks ([Yu et al., arXiv 2306.08647](https://arxiv.org/abs/2306.08647)). Generated logic does compete, but only with a simulation feedback loop. Eureka beat expert human rewards on 83% of 29 environments through evolutionary sampling and training ([Ma et al., arXiv 2310.12931](https://arxiv.org/abs/2310.12931)). PORTAL generates behaviour-tree DSLs with breadth-first sampling and metric feedback ([arXiv 2503.13356](https://arxiv.org/html/2503.13356v1)). A one-call Haiku compile has no such loop, which puts Tank Tactics on the Language to Rewards side. Those figures come from robotics, not game NPCs, and no head-to-head study for games exists.

Constrained decoding removes syntax errors but not semantic ones. SynCode reached zero JSON syntax errors on 100 prompts and cut code syntax errors by 96%, and its authors caution that this does not make programs correct ([arXiv 2403.01632](https://arxiv.org/abs/2403.01632)). Tight format constraints can also hurt reasoning unless the model reasons freely first ([Tam et al., EMNLP 2024](https://aclanthology.org/2024.emnlp-industry.91)). Claude's structured outputs fit this: the model "can think freely and still produce structured output", and required properties are emitted first in schema order, so a leading "reading" field forces extraction before parameters ([Anthropic docs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs)). The schema rules set hard design constraints. **Recursive schemas and numeric minimum and maximum are unsupported**, and a request may have at most 24 optional parameters in total ([Anthropic schema rules](https://platform.claude.com/docs/en/build-with-claude/structured-outputs/schema-rules)). Today's recursive expression language therefore cannot be schema-enforced. A flat spec with enums and all-required fields can, with numeric ranges clamped server-side.

### Show the player a deterministic rendering of what was compiled

Microsoft's "What It Wants Me To Say" study translated generated code back into systematic, predictable English ("grounded abstraction matching"). In a 24-person study, this improved users' understanding of what the system could do and how to phrase requests ([Liu et al., CHI 2023](https://arxiv.org/abs/2304.06597)). Round-trip correctness (describe the output, regenerate, compare) tracks real quality without labels ([Allamanis et al., ICML 2024](https://arxiv.org/abs/2402.08699)). LLM judges help as a filter but agree only weakly with humans: ρ = .37 and .34 against six raters in the Exeter study ([arXiv 2510.16952](https://arxiv.org/html/2510.16952v1)). Players never see their compiled program today. The research says the fix is a deterministic, template-rendered summary, not another LLM paraphrase.

### Mode collapse is real, and the bigger fix is architectural

Aligned models drift toward typical outputs. Verbalized Sampling raised creative diversity 1.6 to 2.1x by prompting for several candidates with stated probabilities ([Zhang et al., ICML 2026](https://arxiv.org/abs/2510.01171)). For a compiler, the architecture matters more (inference). If the format lets every paragraph collapse to the same five top rules, no prompt can restore diversity. The format should express parameters as deviations from a neutral baseline, require a quoted source phrase for every non-neutral value, and require a "signature" field that must move parameters strongly. Diversity can then be measured offline in the spirit of QDAIF's quality-diversity coverage ([Bradley et al., ICLR 2024](https://arxiv.org/abs/2310.13032)). On cost, Haiku 4.5 caches prefixes of at least 4,096 tokens at a tenth of the input price. Changing the output schema invalidates the prompt cache, so the schema should be versioned deliberately ([Anthropic prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)). I found **no commercial game that compiles player English into persistent combat AI**, so Tank Tactics is in largely unexplored design space.

## The proposed framework: temperament, stances and five concurrent channels

The design below is inference: a synthesis of the sourced parts above. The table at the end of this section says which parts rest on shipped precedent and which are new.

### Architecture: a slow layer that means something, a fast layer that does everything at once

Each tank runs two layers on the existing 10 Hz decision clock, under the existing engine limits (200 ms perception delay, ±4° aim error, 64-angle bank-shot search, per-decision budget).

The **intent layer** chooses one **stance** from an engine-owned library of about eight: *press*, *kite*, *hold_cover*, *ambush*, *hunt*, *trap*, *retreat* and *all_in*. It uses Dill's dual utility. Each stance the player's spec includes has an integer rank and a weight computed from at most three considerations. Each consideration is a game reading passed through a preset response curve, with the readings multiplied together and 0 acting as a veto, as in IAUS. The incumbent stance gets a commitment multiplier, and it cannot be replaced during its minimum hold time except by a higher-rank stance. The stance is what the tank *means*. It does not drive the controls. It sets which emitters, aim preferences and fire thresholds the channels below use, much as F.E.A.R. goals select from an action set ([Orkin](https://www.gamedevs.org/uploads/three-states-plan-ai-of-fear.pdf)).

The **channel layer** runs five channels on every decision. Each writes to its own part of the tank's controls:

| Channel | Mechanism (precedent) | Writes | Reads from the stance and traits |
|---|---|---|---|
| Reflex | Danger stamping and a fire veto (Halo 2 stimulus impulses; Côté's reactivity) | Danger values into the movement ring; veto on firing while a shell will land inside the 0.17 s root | Risk tolerance sets skirt widths and the dodge horizon |
| Movement | Context steering over a 16-slot ring of interest and danger, merged per slot by max, blended with the previous map ([Fray](http://www.gameaipro.com/GameAIPro2/GameAIPro2_Chapter18_Context_Steering_Behavior-Driven_Steering_at_the_Macro_Scale.pdf)); destination picked by a generate, filter, weight query ([Jack, TPS](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter26_Tactical_Position_Selection.pdf)) | Heading and speed | Stance emitters (range ring, flank arc, cover cell, last-seen point), movement style, preferred range |
| Aim | Utility over candidate solutions: direct, lead, 1-bounce bank, 2-bounce bank, shoot a mine | Turret target, with a tracking bonus for the current solution | Shot-style appetites, target persistence |
| Fire | Gate: hit probability against a threshold, a soft shells-in-flight penalty curve, root-safety | Fire or hold | Fire discipline, ammo reserve |
| Mines | Two-option utility: place here or at a chokepoint; detonate when the enemy is in the blast and self-risk is low | Place and detonate | Mine style, stance (trap raises it) |

This is how Robocode, Killzone 3 and the Transformers HTN game (which used separate planners for upper and lower body, synced through world-state flags ([Humphreys, Game AI Pro ch12](http://www.gameaipro.com/GameAIPro/GameAIPro_Chapter12_Exploring_HTN_Planners_through_Example.pdf))) separate body parts. It directly removes "one rule at a time". A tank can retreat from a rusher while bank-shooting it and arming a mine, where today a "mine here, back off" rule silences the gun for that decision. The fire root couples two channels: firing stops the tank for about 0.17 s. Rather than letting fire take over movement, the reflex channel vetoes firing when a predicted impact falls inside the root window. The rule is explicit and visible in the debug view.

The existing 23 skill actions do not disappear. Their geometry (bank-shot search, cover finding, peek points, dodge vectors) becomes the emitters and aim candidates the channels score. The evolution study found that much of a tank's strength comes from those built-ins, so the redesign keeps them and changes only how they are combined.

### Traits and player intent: a character sheet with sources

Personality is a vector of about ten **traits**. Each is a deviation from a neutral baseline on a −3 to +3 scale (or an enum), and each cites the phrases that set it. Silence means neutral. The design rule, taken from the racing and Clicker lessons, is that **every trait must have a visible effect**:

| Trait | Changes | What a viewer sees |
|---|---|---|
| aggression | Weight of *press* and *all_in*; inner edge of the range ring | Closes distance, holds less ground |
| preferred_range | Radius of the range-ring interest emitter (tiles) | Stand-off distance |
| patience | Commitment multiplier and minimum hold (about 0.6 s at −3 to 3 s at +3) | How often its stance label changes |
| risk_tolerance | Danger skirt width; dodge horizon | Dodges early and wide, or late and tight |
| fire_discipline | Hit-probability threshold to fire | Constant spray, or a few deliberate shots |
| ammo_reserve | Steepness of the soft penalty on the 4th and 5th shell in flight | Pauses its volley when shells are already out |
| shot_style | Appetites for direct, lead and bank solutions | Signature bounces, or straight lines |
| mine_style | none, trap (chokepoints), wall (behind itself), bomb (thrown at the enemy, then detonated) | Where mines appear |
| movement_style | orbit, charge, anchor, wall_hug, weave | Shape of its path |
| erraticness | Width of the top band in dual-utility selection; timing jitter | Steady or unpredictable, on purpose |

On top of traits, the spec carries a **style mask** in Halo's sense: `forbid` and `prefer` lists over stances and verbs. A "never charge" tank cannot enter *press* or *all_in* except through its breaking point. It also carries a **signature**: one verb the tank favours and visibly winds up before using, in the spirit of DOOM's archetype verbs. A **breaking point** names one condition (for example, behind on rounds in the final round, or the enemy inside 3 tiles for 2 s) and the stance it forces, which echoes Halo's berserk and flee states. Finally, up to six **habits** give players their ordering back. A habit is a trigger (one reading, comparator and value) plus a response that claims *one* channel for 1 to 2 s at a stated priority. Habits work like Halo 2 stimulus impulses: they can win their channel, but they never silence the others.

### Commitment and hysteresis

Commitment works at three levels. At the stance level, the incumbent's score is multiplied by 1 + 0.08 × (patience + 3), so roughly ×1.0 to ×1.5. During its minimum hold, only a higher-rank stance or the breaking point can preempt it, as in Killzone 3's rule that the replacement must sit "farther up the list". Used stances such as *retreat* and *all_in* also get a cooldown curve of the `y = x^5` shape. At the channel level, the movement ring is blended with last decision's ring, which is Fray's "global hysteresis that requires no support from the behaviors". The aim channel gives its current solution a tracking bonus so the turret does not flick between near-equal shots. At the selection level, any seeded randomness acts only inside Dill's top band. These numbers are starting points, not sourced values. The general shape is sourced: an incumbent bonus plus a minimum commit. The coefficients will come from tuning in the arena.

Patience as a trait turns a weakness into character (inference). An impatient tank still switches more often, but it switches on purpose, and a viewer reads that as twitchiness, not noise.

### Readability, telegraphing and the debug view

In-game, the tank telegraphs through its turret (tracking with the persistence trait), its committed movement, and a short settle of about 0.1 s before its signature verb. That settle is a deliberate cost and applies equally to every tank. Whether it ships, and at what length, should be decided by playtest. The stance label can optionally float over the tank as a spectator "bark".

The `?debug` view the owner already started maps onto the architecture one-to-one, building on Gladiabots' target lines and AI-state window and Screeps' owner-only RoomVisual ([screepers/RoomVisual](https://github.com/screepers/RoomVisual)). On the field it would draw the following:

- The 16-slot ring as rays: interest length on the outside, danger filling inward, and the chosen heading drawn heavier.
- The destination chosen by the position query.
- Each aim candidate as a faint path, with its bounces and score; the chosen one drawn solid.
- The fire gate as text under the tank, for example "hit 0.41 / need 0.35, shells 2/5, root safe".
- Mine intent as a ghost marker where a mine would go.

The side panel would show:

- The trait card, with each value linked to the player's quoted phrase.
- Every stance in the spec with its live score, the incumbent bonus and the hold timer.
- Each channel's winner and runner-up with their scores.
- A log of habit firings.
- A timeline strip of stances across the round.

That strip is the single most useful view for the owner's complaint, because dithering shows up as confetti and commitment shows up as blocks.

### The JSON spec the LLM fills

The schema is flat, fixed-arity and enum-heavy, with every field required and neutral defaults, so it fits Claude's structured-output rules. The `reading` array comes first so the model extracts intent before it sets parameters. Every parameter object carries `atoms`, the ids of the readings that justify it. Numeric ranges are clamped by the server, because the schema cannot express them.

```json
{
  "spec_version": "tt-temperament-1",
  "reading": [
    {"id": "a1", "quote": "<exact phrase from the player's text>",
     "intent": "<one-line paraphrase>", "strength": "soft|strong|absolute"}
  ],
  "signature": {"verb": "bank_shot|lead_shot|place_mine|...", "atoms": ["a1"]},
  "traits": {
    "aggression":      {"value": 0, "atoms": []},
    "preferred_range": {"value": 7, "atoms": []},
    "patience":        {"value": 0, "atoms": []},
    "risk_tolerance":  {"value": 0, "atoms": []},
    "fire_discipline": {"value": 0, "atoms": []},
    "ammo_reserve":    {"value": 0, "atoms": []},
    "shot_style":      {"direct": 0, "lead": 0, "bank": 0, "atoms": []},
    "mine_style":      {"value": "none|trap|wall|bomb", "atoms": []},
    "movement_style":  {"value": "orbit|charge|anchor|wall_hug|weave", "atoms": []},
    "erraticness":     {"value": 0, "atoms": []}
  },
  "style": {"forbid": ["press"], "prefer": ["hold_cover"], "atoms": []},
  "stances": [
    {"kind": "press|kite|hold_cover|ambush|hunt|trap|retreat",
     "rank": 1, "weight": 1.0,
     "when": [{"reading": "enemy_distance_tiles", "curve": "rising|falling|peak|step",
               "lo": 4, "hi": 10}],
     "label": "<3-5 words shown in debug>", "atoms": []}
  ],
  "habits": [
    {"trigger": {"reading": "enemy_distance_tiles", "op": "lt", "value": 4},
     "channel": "movement|aim|fire|mines",
     "response": "retreat_from_enemy|place_mine_here|bank_shot|...",
     "duration_s": 1.5, "priority": 2, "atoms": []}
  ],
  "breaking_point": {"trigger": "final_round_behind|enemy_close_for|low_time",
                     "param": 0, "becomes": "all_in|retreat|ambush", "atoms": []}
}
```

The arrays are capped at 6 stances, 3 considerations per stance, 6 habits and 24 reading atoms. The curve set is a small preset palette, following Lewis's advice that "the vast majority of the response curves... are chosen from a small palette of preset curves". The recursive expression language goes away. Its useful readings become the enum for `reading`. A strength of `absolute` is the only way to create a hard constraint, such as a style-mask forbid or a habit at top priority. Everything else becomes a soft bias. That single rule fixes the "keep shells in reserve became a hard cap" failure from the evolution study.

### Compile pipeline: preserve intent and show it back

The pipeline runs in seven steps:

1. **Cached prefix.** The schema documentation, a glossary of what every reading and trait does in game terms, and four to eight contrasting example specs sit in a cached system prefix of at least 4,096 tokens. Examples are chosen by target archetype, following Synchromesh's idea of selecting examples by target-program similarity ([Poesia et al.](https://arxiv.org/abs/2201.11227)).
2. **One Haiku call.** Haiku reasons freely, then emits the structured spec.
3. **Server validation.** The server clamps ranges and fills defaults. It lints for orphan atoms (readings no parameter cites), unsourced non-neutral values, hard constraints without an `absolute` atom, and degenerate specs (no stance that ever fires, or a fire threshold above any reachable hit probability).
4. **Repair.** Lint flags feed the existing single repair round.
5. **Scenario probe.** The executor runs about ten frozen micro-situations, for example "enemy rushing from 3 tiles", "no line of sight, bank line available", "four shells out", "final round, behind". This produces a "what my tank does when..." table.
6. **Render back to the player.** A template-rendered English summary is shown with every sentence linked to its quote. Orphan atoms appear as "phrases your tank could not use". The tags call can be replaced by tags derived from traits and the signature, which drops a model call (inference).
7. **Optional measured style.** A few headless matches against reference bots produce a "measured style" card: average range, shots per round, bank share and stance switches per second.

Step 7 adds latency, and whether it is worth it is open.

### Determinism and budget bounds

All variation draws on a per-tank RNG stream derived from the match seed and consumed in a fixed order: stances, then channels, then candidates in index order. Randomness touches only selection inside the dual-utility top band, timing jitter of a few ticks, and flank-side choice, scaled by erraticness. Response curves can be evaluated from small quantised lookup tables rather than `Math.pow`. Whether this is needed depends on how much the current sim already relies on cross-runtime float agreement. The budget follows Gladiabots' static cap rather than a runtime cutoff. The schema caps bound the worst-case work per decision at compile time: at most 18 stance considerations, 16 ring slots times at most 8 emitters, a fixed set of aim candidates on top of the existing 64-angle search, a constant-cost fire gate, and two mine options. If an engine-side counter is ever exceeded anyway, the tank deterministically holds last decision's commands, in the spirit of Battlecode's halt and resume.

### Which parts are sourced and which are new

| Design element | Precedent | Status |
|---|---|---|
| Shared verbs, few traits, allow and deny gates, breaking point | Halo 1 and 2, DOOM, The Last of Us | Shipped precedent |
| Dual-utility stance selection with incumbent bonus and minimum hold | Dill; Lewis; Isla; Killzone 3 | Shipped precedent |
| Context-steering movement with danger masking | F1 2011 (Fray) | Shipped precedent, applied to a new genre |
| Separate move, aim and fire channels | Robocode, Killzone 3, Jakatdar FPS, Transformers HTN | Shipped precedent |
| LLM fills parameters of a fixed architecture | Language to Rewards (robotics) | Research precedent, not in games |
| Unordered components over ordered rules for LLM targets | Exeter LLM-ECS study | Research precedent |
| Source-quoted atoms, deviation-from-neutral traits, orphan-atom lint | Grounded abstraction matching, round-trip correctness | New combination (inference) |
| Patience and erraticness as traits | Racing "mistakes" trait | Inference |
| Specific coefficients (×1.0 to 1.5, 0.6 to 3 s, 16 slots, 0.1 s settle) | None | Starting guesses, to be tuned |

## Worked example: a patient bank-shot sniper

Suppose a player writes this (abridged here; real entries run up to about 1,000 words):

> "I'm a patient sniper. I like to sit far back behind cover and bounce shells off the walls instead of showing myself. Keep a few shells in reserve so I can defend myself if they rush me. If they get close, drop a mine and get away. Never charge in. If it's the last round and I'm losing, stop being careful and go for it."

**Reading.** Haiku first extracts these atoms:

| id | Quote | Intent | Strength |
|---|---|---|---|
| a1 | "patient sniper" | Long range, slow to change plans, deliberate shots | strong |
| a2 | "sit far back behind cover" | Prefers cover, large range | strong |
| a3 | "bounce shells off the walls instead of showing myself" | Bank shots over direct exposure | strong |
| a4 | "keep a few shells in reserve" | Avoid emptying the magazine | soft |
| a5 | "if they get close, drop a mine and get away" | Close-range escape habit | strong |
| a6 | "never charge in" | Forbid pressing | absolute |
| a7 | "last round and I'm losing, ... go for it" | Breaking point to all-in | strong |

**Spec (excerpt).** Traits: preferred_range +10 tiles (a1, a2), patience +2 (a1), fire_discipline +1 (a1), ammo_reserve +1 (a4), shot_style bank +3, lead 0, direct −1 (a3), aggression −2 (a1, a2, a6), mine_style "wall" (a5), movement_style "anchor" (a2). Signature: `bank_shot` (a3). Style: forbid `press` (a6, absolute); prefer `hold_cover` and `ambush`. Stances: *hold_cover* (rank 1, weight from a `peak` curve on enemy distance between 7 and 13 tiles, label "Sniping from cover"), *kite* (rank 1, `falling` curve on enemy distance, label "Backing off to range"), *hunt* (rank 1, rising with seconds since the enemy was last seen, label "Looking for an angle"). Habit: if enemy distance < 4 tiles, mines channel `place_mine_here` at priority 2, and movement channel `retreat_from_enemy` for 1.5 s. Breaking point: `final_round_behind` becomes `all_in`, the only route into a forbidden stance.

The key translation is a4. In the current system it became a hard "at most 1 shell in the air" condition. Here it is a soft ammo_reserve of +1: a penalty curve that leaves shells 1 to 3 untouched and makes the 4th and 5th need a higher hit probability. The tank still fires freely, and simply rarely empties itself. If the player had written "never have more than two shells out", the strength would be `absolute` and the cap would be hard, and the summary would say so.

**Shown back to the player** (rendered from templates):

> "Your tank is a long-range anchor. It holds about 10 tiles back behind cover ('sit far back behind cover') and prefers bouncing shots off walls to direct fire ('bounce shells off the walls'). It is slow to change plans ('patient sniper'). It fires freely but usually keeps one or two shells back ('keep a few shells in reserve'). If you come within 4 tiles it drops a mine and backs away for a second and a half ('drop a mine and get away'). It never charges ('never charge in') unless it is losing in the final round, when it goes all in ('go for it')."

**At runtime**, two moments show the channels working together:

| Moment | Stance (hold) | Movement | Aim | Fire | Mines |
|---|---|---|---|---|---|
| t = 12.3 s, enemy at 11 tiles, no line of sight | *hold_cover* (1.4 of 2.4 s) | Anchored on a cover cell, ring blended with the last decision | 1-bounce bank solution, score 0.62 (direct 0.0) | hit 0.41 against need 0.35, shells 2/5, root safe: **fire** | Idle |
| t = 15.0 s, enemy rushes to 3.5 tiles | Habit preempts movement; stance switches to *kite* (rank tie, hold expired) | Retreat emitter plus danger skirt around the enemy's shells | Keeps tracking: direct solution now 0.71 | 3/5 shells: the 4th needs 0.5 hit probability, has 0.6: **fire** | **Place mine** behind itself |

Under the current model, the moment at t = 15.0 s would match a rule like "they rush me within 7 tiles, mine here, back off". That rule's one action would drive movement, aim and fire together, so the tank would retreat without shooting. In the new framework it retreats, mines and shoots in the same decision. The debug timeline would show one long *hold_cover* block, a *kite* block, and a habit marker at the moment of the switch.

## Risks, open questions and a three-stage prototype

### What could go wrong

The biggest risk is that **distinctness and strength pull against each other**. The evolution study converged on one dominant style because that style wins. A framework that makes a patient sniper truly patient also makes it beatable by tanks that exploit patience. That may be acceptable, since the top of the table was already rock-paper-scissors, but players who only want to win will drift back to the optimum. A related open question is whether to make trade-offs mechanical, as Robocode's firepower formula did, or to accept that styles are only as distinct as the meta allows. Changing engine rules is outside this framework.

**Utility tuning is hard.** Bungie moved away from float desire scores in Halo 2 because tuning them became "almost impossible" with 20 or more options ([Isla](https://www.gamedeveloper.com/programming/gdc-2005-proceeding-handling-complexity-in-the-i-halo-2-i-ai)). The mitigations here are structural: at most six stances, at most three considerations each, preset curves, ranks for hard priorities, and separate small decisions per channel instead of one flat list. Whether this is small enough is unknown until it is tuned. Multiplying several 0 to 1 considerations also shrinks scores. The IAUS compensation factor that corrects for this could not be verified from a primary source, so the three-consideration cap is the safer guard.

**The LLM may still default to typical values.** The deviation-from-neutral scale, required quotes and signature field are plausible fixes, but no study measures them on game DSLs. Diversity has to be measured, not assumed.

**Commitment trades away reactivity.** A tank that holds its stance for 3 s is easier to exploit. The reflex channel and habits are exempt from stance commitment, which should keep dodging sharp, but the arena will show whether patient tanks become free kills.

**Schema and model limits.** The spec has to stay within structured-output grammar size, and changing the schema invalidates prompt caching. The worked example compiles to about 60 fields. That is plausible, but it is untested against the "Schema is too complex" limit.

**Migration and the debug view.** Every stored build needs recompiling from its stored English, and leaderboards will shift. The debug view becomes richer, which is good for the owner and could overwhelm players if exposed unfiltered.

### How to prototype and evaluate it

The headless arena (about 325x real time on 16 threads, with deterministic fingerprints) makes a staged, measurable comparison cheap. The plan has three stages.

**Stage 1: executor only.** Implement the two-layer executor behind a sim version flag, keeping the current engine limits. Hand-author specs for the eight house presets and Clever Wolf. Confirm the determinism fingerprint holds across runs, then run the existing round robin. This stage answers whether the architecture can express the current champions at comparable strength, and whether dithering drops.

**Stage 2: compiler.** Build the compiler and recompile the 100 evolved paragraph sets in `all-100-evolved.json`, plus the presets and the live player builds rebuilt locally, so that *the same English* runs through both frameworks. Measure strength, distinctness, stability, faithfulness, top-table variety and cost, as defined in the table below.

**Stage 3: evolution and playtest.** Rerun the evolution loop under the new framework to see whether the top still converges on one style. Then run a small blind human playtest that compares the two frameworks with win rates matched, because "tougher" reads as "smarter".

The metrics:

| Question | Metric | Target |
|---|---|---|
| Is it as strong? | Round-robin score, 3 seeds, both seats, all maps | Comparable top-end scores; presets keep their character |
| Are tanks more distinct? | Behaviour fingerprint per tank (mean range, shots per round, bank share, mines per round, time in line of sight, path speed); pairwise distance distribution | Wider spread than the current system for the same English |
| Is it less random? | Stance or action switches per second; mean commitment duration; heading reversals per second | Large drop in switch rate without more shell deaths |
| Is it faithful? | Per-atom scenario probe pass rate; orphan-atom rate; blind rating of "does it do what the text says" | Fewer orphan atoms; reserve-shell phrasing no longer cripples |
| Is the top varied? | Distinct style clusters among the top 10 after evolution | More than one cluster at the top |
| Is it affordable? | Tokens, latency and repair rate per build | Within today's roughly $0.004 and 33 s per build |

## Conclusion

The research reframes the owner's three complaints as a single design error: Tank Tactics borrowed a delegation tool (gambits) and asked it to express personality. Shipped games make enemies feel distinct and deliberate through few sharp traits, hard gates, signature verbs and visible commitment, never through longer rule lists. The LLM evidence happens to favour the same shape. An unordered, parameterised, closed-vocabulary spec is both what designers use to make memorable enemies and what small models compile most reliably. That alignment is the strongest argument for a full redesign over patching the rule list. Adding concurrency to first-match rules would fix one complaint and leave the other two.

The open question that matters most is not technical. A framework that faithfully compiles a patient sniper will produce tanks that lose to the convergent optimum more often than they do today. The owner has to decide whether Tank Tactics rewards expressing a character or finding the meta, and the arena metrics above should be read with that choice in mind. The source-quoted reading and the debug timeline serve both goals: players can see that their words became behaviour, and the owner can see, block by block, whether a tank is acting with intent.
