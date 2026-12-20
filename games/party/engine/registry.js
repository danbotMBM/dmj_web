// Every playable game. Adding one: write games/<id>.js and games/<id>.view.js, then list it here.
import * as sumo from "../games/sumo.js";
import * as tanks from "../games/tanks.js";
import * as soccer from "../games/soccer.js";
import * as poker from "../games/poker.js";
import * as castle from "../games/castle.js";
import * as bikes from "../games/bikes.js";
import * as marbles from "../games/marbles.js";
import * as stocks from "../games/stocks.js";
import * as hill from "../games/hill.js";
import * as snake from "../games/snake.js";
import * as horses from "../games/horses.js";
import * as volcano from "../games/volcano.js";
import * as smash from "../games/smash.js";
import * as cars from "../games/cars.js";
import * as flag from "../games/flag.js";
import * as kitchen from "../games/kitchen.js";
import * as wipeout from "../games/wipeout.js";
import * as strike from "../games/strike.js";

export const GAMES = { sumo, tanks, soccer, poker, castle, bikes, marbles, stocks, hill, snake, horses, volcano, smash, cars, flag, kitchen, wipeout, strike };
export const suits = (n) => Object.keys(GAMES).filter((id) => n >= GAMES[id].manifest.min && n <= GAMES[id].manifest.max);
