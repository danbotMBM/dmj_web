# Evolving Tank Tactics AIs (Dec 2026, sim 0.3.0)

100 AIs, each built from 880–1,000 words of English by Claude Haiku 5.5 through the real builder (local backend), evolved over 5 generations of 20 and tested in a headless arena.
Total API cost: **$0.44** (100 builds, $0.0044 each on average, $0.009 at most, 33 s each). All 100 built successfully.

> **Archive.** This study ran on the old rule-list engine, which was removed on 2026-12-19 in favour of the temperament engine (see `reports/`). The compiled rule lists, the arena and evolution scripts and the old-vs-new comparison tools were deleted with it; they are in git history before that date.

## Files

- `clever-wolf.instructions.txt`: the English the overall winner was built from (946 words).
- `reports/`, `research_notes/`: the AI framework redesign research and the old-vs-new engine results.

## Result

Final round robin: 32 tanks (the 14 best evolved, the 8 house presets and the 10 player-built tanks from the live database), every pair on all 3 maps, both seats, 3 seeds (8,928 battles):

| Rank | Tank | Score | Notes |
|---|---|---|---|
| 1 | **Clever Wolf** (gen 2) | **70.0%** | best overall |
| 2 | Shadow Comet (gen 2) | 68.7% | beats Clever Wolf head to head 72–28 |
| 3 | Silent Lantern (gen 3) | 67.9% | |
| 4 | Swift Pebble (gen 3) | 67.6% | best against other evolved tanks |
| 5 | Wild Raven (gen 0) | 65.7% | |
| 6 | Hollow Comet (gen 4) | 65.4% | |
| 7 | Rusher (house) | 64.7% | old champion |
| 8 | Sniper (house) | 63.4% | |
| 15 | Sneaky Gargoyle (best player-built) | 55.4% | |

Score = win 1, draw ½, over every battle. Six evolved tanks finished above Rusher. Nothing is unbeatable: the top of the table is rock-paper-scissors (Clever Wolf beats Hollow Comet 72%, loses to Shadow Comet 28% and Rusher 39%).

## Why Clever Wolf wins

Its compiled rules, in priority order (the first rule that matches runs):

1. A shell will hit me within 0.8 s → dodge.
2. They're near my mine and I can detonate it safely → detonate.
3. I can see them within 4 tiles → shoot straight, back off.
4. I can see them and they're barely moving → shoot **straight** (not leading), hold 7 tiles.
5. I can see them beyond 10 tiles → leading shot, charge.
6. I can see them → leading shot, hold 7 tiles.
7. They rush me within 7 tiles → mine here, back off.
8. They're beyond 10 tiles → mine in the gap, flank left.
9. A bank shot reaches them → bank shot, hold 7 tiles.
10. They're hiding → peek.
11. Not seen for 1.5 s → drive to where they were last seen.
12. In a corner → drive to the centre.
13. Otherwise → charge.

Measured over 108 battles (517 rounds) against the 18 existing tanks:

- **It punishes standing still.** Rule 4 (a straight shot at a stationary target) fires more than any other rule. Leading shots miss a tank that isn't moving; this rule doesn't. It went 12–0 or 11–1 against every passive tank (Turtle, Ambush, Mine Trapper, Mood Reader, Grudge Keeper, and six of the player tanks).
- **Volume from a safe range.** It holds a 4/7/10-tile band and fires every time it can see you, with no cap on shells: about 42 shots per round, at an average distance of 9.7 tiles. At that range it has time to see shells coming, so it doesn't need to keep shells in reserve.
- **Bank shots instead of waiting.** Rule 9 is its second most used rule: when there's no direct line, it bounces shells off walls while holding range.
- **It never lets a round stall.** It hunts the last-seen position after 1.5 s, and charges as its fallback. Rounds last 17 s on average, and only 12 of 517 rounds were draws.
- **Dodge before everything.** Dodging is rule 1 and the third most used. Since firing roots a tank for 0.17 s, dodging before shooting matters.

Its weak spot is fast, close fighters. It went 4–8 against Rusher, Baiter and Cosmic Kraken, which get inside its 4-tile band where it backs off while firing. It also died 45 times to mine blasts (its own or the enemy's; the game doesn't record whose).

## What the evolution taught (all 100 builds)

- **Shell caps lose.** Paragraphs like "use at most two shells for attacking" or "keep three in reserve" were the worst performers. The compiler turns them into "at most 1 shot in the air" conditions on every shooting rule, and the tank barely fires.
- **Kiting only works with unlimited fire.** In generation 0, kiters lost because they also capped their shots. Range control plus constant fire (generation 2) produced the top two tanks.
- **"Don't sit in corners" was a surprise winner.** Haiku compiled it into a "near the edge → drive to the centre" rule, and both generation-1 leaders had it.
- **Things that hurt:** strafing, hiding in cover between shots, "never back off", keeping a big shell reserve.
- **Plateau:** generation 2 reached about 80% against the base pool; generations 3 and 4 produced better all-rounders (Swift Pebble), not higher peaks. Single-seed scores are noisy (±4 points), which is why the final ranking used 3 seeds.

## How it was run

- `arena.mjs pool.json candidates|all opponents|all out.json [seeds]` plays every pair on all 3 maps, both seats, across worker threads (`W` env sets the count). It ran at about 325× real time on 16 threads.
- `evo.py gen N` builds 20 candidates through the local builder (`http://192.168.1.186:8902`, test player `EvoTest000000001`), then scores them against the base pool and the current top 8.
  - Each candidate is an ordered list of paragraphs from `library.py`, with tunable numbers, padded to 880–1,000 words.
  - Generation 0 is random. Later generations cross over and mutate the top 6.
  - New paragraphs were added between generations from what the matches showed; losing ones were retired after generation 3.
- `final.py N seeds` runs the final round robin; `analyze.mjs` produces the per-tank breakdown.
- `base_pool.json` (presets plus the live player tanks) isn't saved here because it holds other players' builds. Rebuild it from the live `tt_builds` table if needed.
- The game's AI was also sped up about 2.7× (commit 217f0d4: typed-array path-search heap, no per-call arrays in line tests, cached hidden cells). Results are bit-identical: `fingerprint.mjs` gives the same hash over all 192 preset matches before and after.
