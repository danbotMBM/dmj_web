# Toy Party: the shared plan

Working title. A party game where 2-10 people in one room each coach a toy. Phones are
private notebooks, the big screen is the show. The per-game plans are in [GAMES.md](GAMES.md).

## Decisions from the user
- Instructions are written **only before each game**. No changes once it starts.
- **Tournament, group votes**: phones vote between 3 random games, points add up, podium at the end.
  *December 2026:* the party has no set length. It goes on game after game until the host ends it (podium) or resets it. The host is the first person who joined, with controls on their phone and in Settings on the big screen. The next game comes from the full list, picked by the host (default), a vote of the people (CPUs never vote) or each person in turn. No classes: every toy is equal and only the plan differs. The steps below describe the first version.
- **Same room, one big screen.** The host browser runs the only simulation.
- Plan all 18, build the shared kit, build 3-4 varied games, then the user reviews.

## A session
1. **Lobby.** QR + room code. Each phone picks a name, a color (unique) and a hat (free choice).
   The host picks 3, 5 or 7 games. The host can add CPU toys.
2. **Vote**, 15 s. 3 games that suit the player count, excluding the last one played. Ties are random.
3. **Demo**, about 15 s. Short clips of the real simulation with one caption each: the goal, then
   each thing a toy can do. They are live, so they can never drift from the actual rules.
4. **Strategy**, 75 s. Phone shows classes, one-line rules, tappable idea chips and a text box.
   The screen shows who is locked in, never what they wrote. Ends early when everyone is in.
5. **Play**, 1-3 min. Roster down the side: color, hat, status and what each toy is doing right now.
6. **Results.** Places, points, running table. Points come from placement only: first gets one point per toy in the game and each place one fewer (5 toys: 5, 4, 3, 2, 1). In team games the winners share first and the losers share the place after the last winner. Finished games are saved without names; `/games/party/stats/` (login) shows classes, plans and win rates.
7. **Podium.**

Points: 10 for first down to 1 for last, spaced evenly for any player count. Team games:
8 each for a win, 5 for a draw, 3 for a loss, +2 for the best player on each side.

## How instructions change behavior
The player's text never replaces the AI. Every toy runs the same competent AI and the text bends it.

- A game lists **actions** (shove, hold the middle, ...). Each has a base score function written by us,
  from what the toy perceives. With no instructions, the highest score wins and the toy plays well.
- The text compiles to a small **spec**:
  - `dials`: numbers from -3 to 3 (aggression, caution, ...). Each multiplies the actions it relates to.
  - `target`: who to go for (nearest, leader, weakest, strongest) and an optional named `rival` / `ally` color.
  - `orders`: up to 5 "when READING is above/below X, do ACTION", with a strength.
  - `opening`: an action favored for the first seconds.
- **Safety reflexes** (not rolling off the edge, dodging a shell) run underneath and cannot be
  switched off, only loosened by the caution dial.
- Commitment: the current action gets a small bonus so toys don't flicker between plans.

This is utility AI: scored options with curves and weights, which suits soft preferences better than
a behavior tree, where an unusual instruction means editing the tree. Movement uses context steering:
score every heading for interest, mask the dangerous ones, take the best. That is how "chase Blue" and
"stay off the edge" combine without special cases.

### Compiling
- `POST /party/compile` on the Go backend, Claude Haiku 5.5, structured outputs, one schema per game
  built from the game's own manifest, so the model cannot invent an action that doesn't exist.
- The numeric ranges are clamped in our validator, because structured outputs don't support
  minimum/maximum.
- Only the page that owns a live room (room key) may call it, with per-room and daily caps.
- **Offline fallback**: a keyword reader in the browser gives a usable spec in no time. It is used if
  the API fails or takes over 12 s. A party never stalls on the network.
- Player text is treated as data. Colors are the only way to refer to people, so "gang up on Red" works.

## Scaling 2-10
Arena area grows about linearly with players, so the space per toy, and the time to first contact,
stay constant. Cameras frame the living players, so the view tightens as a game gets tense.
Team games are always even: wooden CPU pegs fill empty places.

## Forcing a finish
Every game uses at least one of: shrinking area, rising stakes, hard clock with a tiebreak that
cannot itself tie. No game may depend on players choosing to fight.

## Reading the screen
- 10 colors whose names are plain words (red, orange, yellow, green, cyan, blue, purple, pink, white, black).
  Ten colors cannot all be colorblind-safe, so hats and name tags carry identity too.
- Toys are big (a hat is at least 2% of screen height), events are announced in words, and the camera never spins.
- No emoji or glyph icons anywhere.

## Look
A craft table. Everything is made of one of: gloss plastic, painted wood, felt, cardboard, cork,
marble glass, paper. No textures from files; materials and small canvas textures are generated.
Chunky rounded shapes, warm key light, soft shadows.

## Code
```
games/party/
  engine/   rng, vec, brain (spec + utility AI), reader (offline text -> spec), registry   no DOM, runs in node
  games/    <id>.js = manifest + deterministic 60 Hz simulation; <id>.view.js = three.js view
  kit/      palette, hats, materials, toys (every body and prop), stage (camera, lights, effects), sound
  kit.njk   viewer page for all shared assets
  main.js   host flow     pad.html / pad.js  phone     net.js  relay client
  test/     headless tournaments
```
Simulations are custom circle/box physics on a fixed step with a seeded RNG: no physics library.
None of the 18 needs general rigid bodies, the rules are easier to tune, and games can be
replayed and tested headlessly by the thousand. Flips and tumbling (derby, meteors) are faked in the view.
The existing motion relay carries phone traffic; its cap goes from 8 to 12 phones.

## Build order
1. Kit and engine. 2. **Bumper Marbles**, **Tiny Tanks**, **Tabletop Strikers**, **Tiny Poker**:
a brawl, a shooter with walls, a team game and a game without movement. Together they exercise every
shared system. 3. Review. 4. The rest, cheapest reuse first:
   - Reuse the marble arena: King of the Hill, Demolition Derby, Pocket Smash
   - Grid games: Snake, Light Bikes
   - Track games: Marble Run, Derby Day, Wipeout, Volcano Run
   - Reuse tank walls and pathfinding: Capture the Flag, Micro Strike, Castle Night
   - New systems: Tiny Kitchen, Stock Pit
