# The 18 games

Each plan: the goal in one line, rules, what forces a finish, scaling, classes, the AI's actions and the
dials text can turn, the demo clips, and build notes with what the research contributed.

**December 2026: classes are gone.** Every toy in a game has the same stats (roughly the average of the old classes, without their special tricks); only the plan differs. The class lists below are kept as the history of each design. Castle Night's zombies take two arrows to make up for losing Runner, Sneak and Jumper.
"Dials" are always -3..3. Every game also accepts `target`, a `rival` / `ally` color and "when X do Y" orders.

Status: **BUILT** = playable on this branch.

---
## 1. Tiny Tanks (Wii Play tanks) — BUILT
**Goal:** last tank rolling wins.
- Top-down wooden-block arena. Shells bounce off walls once. Mines blow up after a delay or when someone comes near. Armor is 2-4 hits by class.
- **Finish:** the tape boundary closes in from 25 s. Outside it, armor wears away. The final circle closes completely.
- **Scale:** 16x11 tiles for 2 up to 26x18 for 10. Symmetric random block layouts, always connected.
- **Classes:** Scout (fast, thin), Bruiser (slow, thick), Sapper (3 mines, big blast), Marksman (fast shell, 2 bounces, slow reload).
- **Actions:** attack, keep range, take cover, flank, lay mine, run. **Dials:** aggression, caution, trigger, bank shots, mines.
- **Demo:** shoot; bounce a shell round a wall; lay a mine; the tape closes.
- **Suspense:** ricochets nobody aimed, one-armor duels in the last circle.
- **Notes:** the original's charm is distinct tank personalities and few shells in play (5 for the player). Shells out are capped at 3 for readability with 10 tanks. Separate from the Tank Tactics 1v1 engine, which is tuned for a different game. Reuses its ideas: 200 ms perception delay, aim error, traced bank shots.

## 2. Pocket Smash (platform fighter) — BUILT
**Goal:** knock the others off the stage. 3 lives each.
- Side view, one main platform and 2-4 floating ones. Light hit, charged hit, jump, double jump, shield, recover.
- **Finish:** at 60 s floating platforms drop away; at 80 s everyone's damage climbs by itself; hard end at 120 s by lives, then lowest damage.
- **Scale:** stage width and platform count grow. At 7+ players: 2 lives.
- **Classes:** Heavy (hits hard, hard to launch), Feather (3 jumps, light), Grappler (throws, ignores shields), Slugger (long reach, slow).
- **Actions:** rush, poke, charge a smash, shield, go up, edge-guard, recover, avoid. **Dials:** aggression, caution, patience, greed (chasing off the edge).
- **Demo:** hits raise damage; higher damage flies farther; recovering with a double jump; a KO.
- **Suspense:** the damage number is a visible fuse.
- **Notes:** launch speed = (base + growth x damage) x 200/(weight+100), the commonly published approximation. Keep it monotonic and exaggerated, not frame-accurate. Jumps use a precomputed graph between platforms. Damage numbers are huge, on the base each toy stands on.

## 3. Bumper Marbles (sumo) — BUILT
**Goal:** be the last marble on the table.
- Round platform, marbles with momentum. Dash to ram, brace to resist, hop to dodge. Off the edge is out.
- **Finish:** rings of the platform flash, then fall away, until nothing is left. A draw by stalling is impossible.
- **Scale:** radius grows with the square root of players. 3 short rounds for up to 4 players, 2 rounds for more. Placings add up.
- **Classes:** Steelie (heavy, slow), Glassie (balanced), Bouncy Ball (light, quick, springy, hops often).
- **Actions:** ram, flank, hold the middle, brace, dodge, stalk. **Dials:** aggression, caution, patience, trickiness.
- **Demo:** ram someone off; brace; hop over a ram; the outer ring falls.
- **Suspense:** teetering on the edge, double knock-outs.
- **Notes:** Mario Party's version uses a 60 s limit and its own tips warn that constant pushing sends you over too, so a missed ram must be punishable. Flanking = get between the target and the center, then push outward.

## 4. Capture the Flag (teams) — BUILT
**Goal:** bring their flag to your base more often than they bring yours.
- Peg people on a felt field with cardboard walls. Tags in enemy territory send you home. Carriers are slower.
- **Finish:** 120 s. In the last 30 s captures count double and returns take longer. Tie: walls fold down, next capture wins.
- **Scale:** 2v2 to 5v5, pegs fill. Field and wall count grow. At 4v4+: two flags a side.
- **Classes:** Runner (fast, one-touch pickup), Guard (wide tag reach near home), Trickster (decoy flag, short cloak), Blocker (bodies can't pass).
- **Actions:** steal, carry home, escort, defend flag, chase carrier, return flag, lurk at midfield, decoy. **Dials:** aggression, teamwork, caution, sneakiness.
- **Demo:** cross the line; grab; get tagged; carry home; return.
- **Suspense:** both flags out at once.
- **Notes:** attacker, roamer and defender are the standard bot split. Roles are *bids*, not fixed: each action's score drops when teammates already do it, so five "I attack" players still leave someone home. Uses tank pathfinding.

## 5. Snake — BUILT (as "Bead Snakes")
**Goal:** be the longest snake when time runs out. Crash and you shrink to crumbs.
- Grid of felt tiles, smooth-moving bead snakes. Heads into a body: out, body becomes food. Head-to-head: the longer survives.
- **Finish:** 90 s. Border tiles fold up every 12 s. Golden bead at the center in the last 20 s. Out early ranks by time, then length.
- **Scale:** 16x12 up to 30x20; speed constant.
- **Classes:** Viper (short bursts of speed, costs a bead), Python (starts long, turns slowly), Ghost (passes through one body once), Magnet (pulls nearby beads).
- **Actions:** eat, cut off, trap, coil, follow a wall, seek space. **Dials:** greed, aggression, caution, patience.
- **Demo:** eat; crash; cut off; crumbs.
- **Suspense:** being encircled while the border closes.
- **Notes:** from Battlesnake bots: flood fill for reachable space, treat tails as passable because they move, Voronoi area for control, and only enter a head-to-head when longer. Flood fill is a *mask* on actions, so even "be reckless" snakes don't turn into walls.

## 6. Light Bikes — BUILT (as "Ribbon Riders")
**Goal:** outlast everyone. Your ribbon is a wall.
- Toy motorbikes trailing colored plastic ribbon. Best of 3 rounds.
- **Finish:** ribbons never fade, so space always runs out. Speed rises every 10 s. Typical round 25-40 s.
- **Scale:** grid area about 120 cells per player. At 7+ players ribbons of eliminated bikes are removed to reopen the board.
- **Classes:** Racer (boost), Jumper (one ramp hop over a ribbon), Cutter (breaks one wall segment), Anchor (wide ribbon).
- **Actions:** claim space, cut off, box in, hug wall, escape, fill efficiently. **Dials:** aggression, caution, patience, risk.
- **Demo:** ribbon wall; cut off; jump; the last gap.
- **Suspense:** two bikes sealed in separate rooms, counting cells.
- **Notes:** the Google AI Challenge (Tron) write-up gives the recipe: maximize Voronoi territory difference, then, once separated, switch to space filling that hugs walls. One-step lookahead with Voronoi costs one pass over the board per option, cheap for 10 bikes at 10 decisions/s.

## 7. King of the Hill — BUILT
**Goal:** collect the most seconds wearing the crown.
- A stepped cake-like hill. Stand alone on top to score. Shove others down.
- **Finish:** 90 s. Seconds are worth x2 after 45 s, x3 after 70 s.
- **Scale:** top plate holds about a third of the players. The hill hops to a new pile every 20 s at 5+ players.
- **Classes:** Brute, Climber (fast uphill), Magnet (pulls people off), Springer (leap onto the top).
- **Actions:** climb, hold, shove, ambush the next hill, gang up on the king, rest. **Dials:** aggression, patience, greed, grudges.
- **Demo:** crown scores; contested pays nobody; shove down; the hill moves.
- **Suspense:** triple points with the leader on the way up.
- **Notes:** contested hills pausing the score is standard (Halo). A hill on a fixed schedule punishes late arrivals, so the next one is announced 5 s early. Reuses marble shoving with height added.

## 8. Tiny Poker — BUILT
**Goal:** have the most chips after the last hand.
- Two private tiles (1-12, three of each) and one shared tile. Bet, reveal, bet again. Three of a kind > pair > high tile.
- **Finish:** fixed number of hands, the ante rises every two hands, and in the last hand everyone is all in or folds.
- **Scale:** 6 hands for up to 5 players, 5 for more. Turns speed up with more players. 2 minutes or so.
- **Classes:** Lookout (glimpses one opponent tile per hand), Gambler (swaps a bad tile once per hand), Miser (half ante), Shark (steals a chip from each folder when winning).
- **Actions:** fold, call, raise, shove. **Dials:** bluffing, looseness, aggression, caution, suspicion.
- **Demo:** the ranks; bet; fold; bluff.
- **Suspense:** the audience sees every tile, like televised poker. Nobody can act on it, because instructions are already locked.
- **Notes:** modelled on Leduc hold'em (tiny deck, one shared card). In solved small poker the best play mixes bluffs and slow plays at random, so bluffing is a probability, never a fixed rule. Strength is exact enumeration against random hands, then shaded by how loosely each opponent has bet so far.

## 9. Stock Pit (group trading) — BUILT
**Goal:** be the richest when the bell rings.
- Three toy companies, 10 trading bells of about 10 s. Everyone secretly buys, holds or sells at the same time, then prices jump together.
- **Finish:** fixed bells, double-sized moves in the last three, forced sale at the end.
- **Scale:** each order's price impact is divided by player count; CPU "pigeon" traders add volume under 5 players.
- **Classes:** Insider (sees one headline early), Whale (more cash, moves the price more, against itself too), Scalper (no fee), Rumor Mill (plants one headline).
- **Actions:** buy the dip, ride the trend, dump, short, copy the leader, hold cash. **Dials:** risk, herding, patience, contrarian.
- **Demo:** buying raises the price; everyone selling crashes it; headline; bell.
- **Suspense:** who sells first.
- **Notes:** price change = noise + trend-following demand + pull toward a hidden fair value. That is the standard fundamentalist / chartist / noise model, where bubbles and crashes come out of the crowd rather than a script. Players are literally the crowd. Block-tower bars for prices, big and few.

## 10. Demolition Derby — BUILT
**Goal:** last car running. Hit sides and roofs; noses are armored.
- Pull-back toy cars in a tire ring with ramps.
- **Finish:** the ring of tires tightens from 40 s. A car that hasn't hit anyone for 12 s starts leaking health.
- **Scale:** ring radius by square root of players, 2 to 5 ramps.
- **Classes:** Muscle (fast, weak sides), Truck (heavy, slow turns), Buggy (jumps far off ramps), Hearse (reverse hits hurt more).
- **Actions:** T-bone, ramp pounce, reverse ram, escape, circle, protect sides. **Dials:** aggression, caution, showmanship (ramps), grudges.
- **Demo:** nose to side; nose to nose; landing on a roof; the idle leak.
- **Suspense:** airborne cars.
- **Notes:** damage = closing speed along the contact line x zone multiplier (front 0.3, rear 1, side 1.8, roof 2.5), attacker's own zone protects it. Comes from *Destruction Derby*, which used speed and angle. No source covered anti-camping; the leak is our answer. Doors, hoods and wheels pop off as health drops.

## 11. Tiny Kitchen (Overcooked, teams) — BUILT
**Goal:** serve more orders than the other kitchen.
- Two mirrored dollhouse kitchens. Fetch, chop, cook, plate, serve.
- **Finish:** 120 s. Orders are worth double in the last 30 s. Tie: first plate out wins.
- **Scale:** 1-5 chefs a side; stations and order rate grow. 2 players may be 1v1 with a helper peg each.
- **Classes:** Chopper, Cook (food doesn't burn near them), Runner, Dishwasher (plates stack); each is faster at one job, able at all.
- **Actions:** fetch, chop, cook, plate, serve, put out fire, throw food across, throw a tomato at the other kitchen. **Dials:** teamwork, speed vs care, specialization, mischief.
- **Demo:** the recipe chain; burning; the thrown tomato.
- **Suspense:** a fire while the last order is on the counter.
- **Notes:** research splits it into picking subtasks and not bumping into each other. "Too Many Cooks" infers what partners are doing; we can read it directly, so tasks are auctioned: each chef bids time-to-finish, adjusted by dials. Hallways are never one tile wide. Interaction between teams needs the tomato, otherwise it is two solo games.

## 12. Castle Night (zombies vs castle, two teams) — BUILT
The user's description: the castle team has bows and shoots at the approaching zombie team, who dodge arrows and find their way through the castle entrance. Defenders can also set off traps, for example with a lever.

**Goal:** zombies get inside the castle; defenders stop them. One round, no swapping sides (user's decision).
- A felt field with cover leads to a cardboard and wooden-block castle. Defenders stand on the wall; zombies cross the field, then pick a way through the entrance (main gate, side door, broken wall).
- **Roles are told before coaching.** Teams are drawn first, and the phone opens with the role in large type ("You're a ZOMBIE: get inside" or "You're an ARCHER: keep them out"). Classes, example plans, the list of actions and the AI compiler's prompt are all for that role only. The big screen lists who is on which side. Needs a per-role manifest, which no built game has yet.
- **One round** of about 90 s. A zombie that gets in scores and starts again from the far edge; one that is shot starts again after a short wait. Zombies win by reaching a break-in target scaled to the player count, archers by holding them under it. Tune the target in headless runs so each side wins about half the time at every player count.
- **Traps on levers:** falling portcullis, rolling log, trapdoor, sticky glue. A defender has to leave their shooting spot and walk to the lever; each trap then resets slowly. Zombies can see which traps are ready.
- **Finish:** fixed clock. Extra entrances break open as the round runs on, so defending gets harder.
- **Scale:** 1v1 to 5v5. Odd numbers and small games are evened out with plain felt zombies (no player color) on the attacking side. Field width and the number of levers grow with players.
- **Classes, zombies:** Runner (fast, one arrow), Brute (slow, takes three), Sneak (harder to spot), Jumper (hops low walls). **Archers:** Longbow (slow, far, strong), Quickbow (fast, weak), Trapper (levers reset faster), Guard (can shove zombies at the entrance). Starting point, to settle while building.
- **Actions:** zombie: rush the gate, dodge, use cover, take the side way, follow the pack, bait a trap. Defender: shoot nearest, shoot leader, lead the target, pull a lever, guard the entrance, change spot.
- **Dials:** bravery, patience, teamwork, trap use, dodging.
- **Demo:** arrows and dodges; a lever drops the gate; a zombie gets in. Both roles are shown to everyone.
- **Suspense:** the last 10 s count double and the gate stays broken.

## 13. Marble Run — BUILT
**Goal:** first marble to the cup.
- A wooden track with banks, gaps, forks and spinners. Marbles roll by themselves; steer a little, jump, bump.
- **Finish:** gravity. 60 s after the first finisher's midpoint the track tips steeper. Hard end at 100 s by distance.
- **Scale:** track width 3 to 6 marbles, same length.
- **Classes:** Steelie (fast downhill, bad jumps), Bouncy Ball, Glassie (grips banks), Ping-Pong (light, long jumps).
- **Actions:** fastest line, risky shortcut, jump, bump, block, draft. **Dials:** risk, aggression, patience (save the jump), blocking.
- **Demo:** jump the gap; take the fork; bump; fall and respawn.
- **Suspense:** a final jump over a gap that can reorder everyone.
- **Notes:** physics in track coordinates (distance along, sideways, height above) with gravity along the slope: no mesh collisions and no physics library, and stable. Rapier would be the pick if free tumbling were ever needed.

## 14. Derby Day (horse race) — BUILT
**Goal:** first past the post with whatever is left in the tank.
- Rocking horses on a felt oval. Whip for speed, costs stamina. Hurdles, mud, hay bales.
- **Finish:** two laps, about 70 s. The last stretch is wide, for overtaking.
- **Scale:** 2-10 lanes merging into a pack.
- **Classes:** Front-runner, Stalker (saves energy behind others), Closer (big final kick), Mudder (ignores mud).
- **Actions:** settle, whip, draft, overtake, block, jump early or late. **Dials:** early speed, patience, risk at hurdles, rivalry.
- **Demo:** whip and stamina; tucking in behind; hurdle clipped; the kick.
- **Suspense:** the stamina bar empties 20 m from the post.
- **Notes:** Umamusume's published mechanics give the structure: front-runners and closers, stamina as a pool, and a final kick worked out from what is left. The AI does the same sum, and dials skew its optimism.

## 15. Volcano Run — BUILT
**Goal:** climb highest before the lava or the meteors get you.
- Peg people run up a spiral cardboard volcano. Shadows mark meteor landings. Shoving allowed.
- **Finish:** lava rises, always faster. The summit has one flag. 75-100 s.
- **Scale:** path width and meteor rate grow; same height.
- **Classes:** Sprinter, Tank (survives one meteor), Climber (takes the steep shortcuts), Trickster (drops bananas).
- **Actions:** sprint, dodge, shortcut, shove, shelter, wait for the gap. **Dials:** risk, aggression, caution, focus on summit.
- **Demo:** shadow then meteor; lava; shortcut; summit.
- **Suspense:** lava at the heels of the last runner.
- **Notes:** shadows are the readable warning; hitboxes are kinder than they look. The warning time shrinks from 1.6 s to 0.8 s. The AI keeps a danger map by arrival time: a tile is dangerous only if I'd be there when it lands.

## 16. Wipeout — BUILT
**Goal:** finish the course first, or get the farthest.
- Foam course over a paddling pool. Eight obstacles, six per match: sweeper, big balls, punching walls, rolling log, sinking steps, door wall (some doors are fake), swinging hammers, springboard or plank.
- **Finish:** fall in and you start that obstacle again. The pool rises from behind at 70 s, or as soon as half the players are across, and reaches the finish 30 s later. Matches run about 35-65 s.
- **Scale:** the course widens with more players.
- **Classes:** Sprinter (fastest), Jumper (hops the sweeper and the log, rarely misses the springboard), Sturdy (knocks push it half as far), Lucky (bounces back out of the pool twice).
- **Actions:** go now, wait for the gap, take the safe side, take the fast side, shove, follow. **Dials:** patience, risk, aggression, confidence.
- **Demo:** the sweeper; the punch walls' safe side; fake doors; springboard or plank.
- **Suspense:** a queue before an obstacle; the pool chasing the last few.
- **Notes:** every obstacle is a function of time, so a toy asks "if I set off in w seconds, does anything hit me?" and picks the clearest start within 3 s (timing noise keeps it human). The balls, hammers and steps share one beat each, offset along the course, so a gap travels through at running pace: waiting for it pays. Toys only stop before an obstacle, except on the steps, where every stone is a place to stand. In tests both extremes of patience do a little worse than the middle, and following is weaker than going your own way.

## 17. Micro Strike (Counter-Strike, teams) — BUILT
**Goal:** win more rounds: plant the bomb and let it blow, or stop it. Four rounds, sides swap at half time; 2-2 goes to a fifth round.
- Top-down dollhouse floor plan with two sites, furniture for cover, foam darts, one life per round.
- **Finish:** 30 s rounds (the clock stops when the bomb is planted), 2.5 s to plant, 12 s fuse, 5 s to defuse. Nobody planting by 20 s: the attackers are shown to the defenders. Matches run about 70-90 s.
- **Scale:** 2v2 to 5v5 with pegs; the map grows a fifth at 4 a side.
- **Classes:** Rifler, Sniper (long sight, slow, slow to fire again), Entry (fast, quick trigger, short range), Support (one smoke and one flash a round).
- **Actions:** go A, go B, hold an angle, hunt, rotate, plant, defuse, cover, hide. Instructions cover both halves; on defense "go A" means guard A. **Dials:** aggression, patience, teamwork, stealth.
- **Demo:** plant; defuse; holding an angle wins the first look; smoke blocks sight.
- **Suspense:** one against one with the fuse burning (about once a match in tests).
- **Notes:** paths come from a coarse grid with walls grown by a body's width, flowing to each goal. Sight needs facing (a 126-degree cone, or very close), no wall and no smoke in the way; seen enemies go into the team's shared picture. Fights: a reaction delay (longer when moving or turning), then a dart whose chance falls with range and movement. Attackers pick a site by a vote weighted by their instructions; defenders split by preference. After a plant, attackers stand where they can see the bomb. Very stealthy toys do worst in tests: the long way round makes them late.

## 18. Tabletop Strikers (soccer, teams) — BUILT
**Goal:** score more than the other side. Tackling is encouraged.
- Figures on a felt pitch with boards, so the ball never goes out. Wooden CPU keepers on both sides.
- **Finish:** 90 s. Goals count double in the last 20 s. Tie: sudden death with goals that keep widening.
- **Scale:** 2v2 to 5v5, pegs fill. The pitch grows.
- **Classes:** Striker (hard shot), Winger (fast), Enforcer (big tackle), Playmaker (crisp passes, good control).
- **Actions:** chase, shoot, pass, dribble, tackle, get open, mark, defend goal. **Dials:** aggression, teamwork, attack vs defend, shooting range.
- **Demo:** pass; tackle; charged shot; double-goal time.
- **Suspense:** double goals at the end.
- **Notes:** Buckland's *Simple Soccer* contributed scored support spots, pass-safety checks and kick noise (perfect kicks look robotic). One nearest chaser per team prevents the beehive. Choosing "chase" gets less attractive when a teammate is closer, so five ball-hogs still spread out.

---
## Settled at the first review
- The party is called **Toy Party**. Individual game titles are still placeholders.
- Intent labels ("flank Blue") stay on the big screen.
- Castle Night is zombies against archers, with traps (see game 12).
- Second batch of four, chosen for variety since the user left the pick open: Castle Night (uneven teams), Marble Run (race), Light Bikes (arena), Stock Pit (no arena at all).

## Sources
[Game AI Pro: utility considerations](https://www.oreilly.com/library/view/game-ai-pro/9781351647748/xhtml/25_Chapter13.xhtml),
[context steering](https://gamedev.net/tutorials/programming/artificial-intelligence/smarter-steering-using-context-for-direction-r3149),
[Wii Tanks, StrategyWiki](https://strategywiki.org/wiki/Wii_Play/Tanks!),
[knockback, SmashWiki](https://www.ssbwiki.com/KB),
[Bumper Balls](https://mariowiki.com/Bumper_Balls),
[Tron AI post-mortem](https://www.a1k0n.net/2010/03/04/google-ai-postmortem.html),
[Battlesnake rules](https://docs.battlesnake.com/rules),
[UT CTF tactics](https://strategywiki.org/wiki/Unreal_Tournament_3/Capture_the_Flag),
[King of the Hill, Halopedia](https://www.halopedia.org/King_of_the_Hill),
[Kuhn poker](https://en.wikipedia.org/wiki/Kuhn_poker),
[agent-based market model](https://arxiv.org/pdf/0807.1888),
[Destruction Derby](https://destructionderby.fandom.com/wiki/Destruction_Derby?oldid=7926),
[Too Many Cooks](https://arxiv.org/pdf/2003.11778),
[three.js physics comparison](https://discourse.threejs.org/t/rapier-vs-cannon-performance/53475),
[Umamusume race mechanics](https://gametora.com/umamusume/race-mechanics),
[Fall Guys level design](https://gamespot.com/articles/fall-guys-heres-how-the-developers-make-its-levels/1100-6481433/),
[CS:GO bot behavior](https://developer.valvesoftware.com/wiki/Counter-Strike:_Global_Offensive/Bot_Behavior_Trees),
[Simple Soccer notes](https://cwa.mdx.ac.uk/cmt3325/lect8Approx/soccerAI.html),
[telegraphing](https://gamedeveloper.com/design/enemy-attacks-and-telegraphing),
[game color accessibility](https://gameaccessibilityguidelines.com/?p=91),
[structured output limits](https://platform.claude.com/docs/en/build-with-claude/structured-outputs/schema-rules).
Most were read as search extracts, not in full.

## December 2026 playtest changes
- Points: first place gets one point per toy in the game, then one fewer per place (5 toys: 5, 4, 3, 2, 1). Team games: winners share first, losers share the place after the last winner.
- Phones can write and lock their plan from the moment the game is picked, through the demo.
- Talk is at most 2 lines, compiled from the plan.
- Pocket Smash: one life; grabs and throws (a grab gets through a shield); no damage for hiding, but 15 seconds with no hit makes bombs fall until someone is hit.
- Bumper Marbles: no hop or brace; bumps get harder as a round goes on and the last ring never falls, so somebody always goes over; places are never shared. 5+ players get a table with a hole in the middle and three more on the way in.
- Derby Day: every horse has good and bad patches and a lane of its own, so the field spreads out and changes order; a bigger gallop.
- Volcano Run: ends as soon as one toy or none is still climbing; no peak model; shoves chase their target, ladders are spotted earlier, dodging is less automatic, caution hugs the wall.
- Marble Run: rolling physics. Gravity down the slope against drag, a sideways lean as the only control, and a jump. Playing safe takes off right at a gap's lip and hops spinners.
- King of the Hill: charged shoves (slower walk, harder and wider the longer the charge) that throw toys in an arc, off the table for 3 seconds; a well-timed jump makes a shove miss; bigger top.
- Micro Strike: best of three; one team attacks every round, so it is a two-sided game and phones say which side you are; sight cones stop at furniture and smoke.
- Tiny Tanks: slower tanks and shells, two hits (three with two or three tanks).
- Bead Snakes: no folding edge, no respawn; last snake moving wins, else the longest at the bell.
- Ribbon Riders: no closing edge, no boost.
