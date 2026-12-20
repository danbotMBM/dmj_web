// Tank Tactics: worked examples the compiler shows the model, each a
// player's English and the spec it should become. The specs are the house
// tanks' own (specs.js), so the examples always match what the game runs.
import { SPECS } from "./specs.js";

const SOURCES = {
  rusher: "Charge straight at them and never hide or back off. Lead my shots since they'll be moving, and if one of their mines is in the way, shoot it. Once I'm right on top of them go all in.",
  trapper: "I want to be a mine trapper. Early on, lay mines in the gap between us, then hang back at medium range and shoot. If they rush me, drop a mine in their path. If they get within 5 tiles, back off. Never charge.",
  mood_reader: "Switch between aggressive and defensive modes depending on the perceived aggression of the enemy. When shooting only use 2 bullets offensively and use the other 3 as defense. Also when retreating lay a mine.",
  grudge: "Keep a running score of how aggressive they are. When they're angry (firing a lot or driving at me) keep my distance and drop mines when they get close. When they're calm, hunt them from where I last saw them.",
};

export const EXAMPLE_SPECS = Object.entries(SOURCES).map(([k, text]) => {
  const { spec_version, name, ...rest } = SPECS[k];
  return { text, spec: { spec_version, ...rest } };
});
