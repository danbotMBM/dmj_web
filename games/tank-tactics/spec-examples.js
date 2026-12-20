// Tank Tactics: worked examples the compiler shows the model, each a
// player's English and the spec it should become. They are not opponents:
// every tank in the game is one a player built.
export const EXAMPLE_SPECS = [
  {
    name: "Rusher",
    text: "Charge straight at them and never hide or back off. Lead my shots since they'll be moving, and if one of their mines is in the way, shoot it. Once I'm right on top of them go all in.",
    spec: {"spec_version":"tt-temperament-1","traits":{"aggression":3,"preferred_range":3,"patience":0,"risk_tolerance":1,"fire_discipline":-2,"ammo_reserve":-2,"erraticness":0,"shot_style":{"direct":1,"lead":2,"bank":-1,"block":-2},"mine_style":"none","movement_style":"charge"},"signature":"lead_shot","style":{"forbid":["hold_cover","ambush","retreat"],"prefer":["press"]},"stances":[{"kind":"press","rank":1,"weight":1,"when":[],"label":"Closing in"},{"kind":"all_in","rank":2,"weight":1,"when":[{"reading":"enemy_distance","curve":"below","lo":4,"hi":4}],"label":"Point blank"}],"habits":[{"trigger":{"reading":"can_shoot_their_mine","op":"gt","value":0},"channel":"aim","response":"shoot_their_mine","duration_s":0.5,"priority":2,"label":"clear their mine"}],"breaking_point":null},
  },
  {
    name: "Mine Trapper",
    text: "I want to be a mine trapper. Early on, lay mines in the gap between us, then hang back at medium range and shoot. If they rush me, drop a mine in their path. If they get within 5 tiles, back off. Never charge.",
    spec: {"spec_version":"tt-temperament-1","traits":{"aggression":-2,"preferred_range":7,"patience":1,"risk_tolerance":0,"fire_discipline":0,"ammo_reserve":0,"erraticness":-1,"shot_style":{"direct":1,"lead":0,"bank":-1,"block":0},"mine_style":"trap","movement_style":"anchor"},"signature":"mines","style":{"forbid":["press","all_in"],"prefer":["trap"]},"stances":[{"kind":"trap","rank":1,"weight":1.2,"when":[{"reading":"mines_left","curve":"step","lo":1,"hi":1},{"reading":"enemy_distance","curve":"rising","lo":6,"hi":9}],"label":"Mining the gap"},{"kind":"kite","rank":1,"weight":1,"when":[],"label":"Holding back"},{"kind":"retreat","rank":2,"weight":1,"when":[{"reading":"enemy_distance","curve":"below","lo":5,"hi":5}],"label":"Too close: back off"}],"habits":[{"trigger":{"reading":"enemy_approach","op":"gt","value":1.2},"channel":"mines","response":"place_mine","duration_s":0.3,"priority":2,"label":"mine the rusher"}],"breaking_point":null},
  },
  {
    name: "Mood Reader",
    text: "Switch between aggressive and defensive modes depending on the perceived aggression of the enemy. When shooting only use 2 bullets offensively and use the other 3 as defense. Also when retreating lay a mine.",
    spec: {"spec_version":"tt-temperament-1","traits":{"aggression":0,"preferred_range":7,"patience":1,"risk_tolerance":0,"fire_discipline":0,"ammo_reserve":2,"erraticness":0,"shot_style":{"direct":0,"lead":1,"bank":1,"block":2},"mine_style":"wall","movement_style":"orbit"},"signature":"block_bullet","style":{"forbid":[],"prefer":[]},"stances":[{"kind":"press","rank":1,"weight":1,"when":[{"reading":"enemy_shells_out","curve":"below","lo":2,"hi":2},{"reading":"enemy_approach","curve":"below","lo":0.8,"hi":0.8}],"label":"They're passive: attack"},{"kind":"kite","rank":1,"weight":1.1,"when":[{"reading":"enemy_approach","curve":"step","lo":1.2,"hi":1.2}],"label":"They're rushing: defend"},{"kind":"hold_cover","rank":1,"weight":1.1,"when":[{"reading":"enemy_shells_out","curve":"step","lo":3,"hi":3}],"label":"They're shooting: defend"}],"habits":[],"breaking_point":null},
  },
  {
    name: "Grudge Keeper",
    text: "Keep a running score of how aggressive they are. When they're angry (firing a lot or driving at me) keep my distance and drop mines when they get close. When they're calm, hunt them from where I last saw them.",
    spec: {"spec_version":"tt-temperament-1","traits":{"aggression":0,"preferred_range":8,"patience":2,"risk_tolerance":0,"fire_discipline":0,"ammo_reserve":0,"erraticness":-1,"shot_style":{"direct":0,"lead":2,"bank":1,"block":1},"mine_style":"wall","movement_style":"orbit"},"signature":"mines","style":{"forbid":[],"prefer":[]},"stances":[{"kind":"kite","rank":1,"weight":1.2,"when":[{"reading":"enemy_shells_out","curve":"step","lo":2,"hi":2}],"label":"They're angry: keep away"},{"kind":"kite","rank":1,"weight":1.2,"when":[{"reading":"enemy_approach","curve":"step","lo":1.2,"hi":1.2}],"label":"They're coming: keep away"},{"kind":"hunt","rank":2,"weight":1,"when":[{"reading":"seen_ago","curve":"step","lo":1.5,"hi":1.5}],"label":"Hunting them down"},{"kind":"press","rank":1,"weight":1,"when":[],"label":"Calm: go after them"}],"habits":[],"breaking_point":null},
  },
];
