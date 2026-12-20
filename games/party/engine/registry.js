// Every playable game. Adding one: write games/<id>.js and games/<id>.view.js, then list it here.
import * as sumo from "../games/sumo.js";
import * as tanks from "../games/tanks.js";
import * as soccer from "../games/soccer.js";
import * as poker from "../games/poker.js";

export const GAMES = { sumo, tanks, soccer, poker };
export const suits = (n) => Object.keys(GAMES).filter((id) => n >= GAMES[id].manifest.min && n <= GAMES[id].manifest.max);
