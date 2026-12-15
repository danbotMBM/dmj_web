// Re-runs a recorded match from its seed + the human's input log, exactly as
// the server-side verifier will. The AI side is re-simulated, not replayed.
import { createMatch, step, startRound, SIM_VERSION } from "./sim.js";
import { TacticsAI } from "./ai.js";

self.onmessage = (ev) => {
  const { mapId, seed, tactics, inputs, simVersion } = ev.data;
  const t0 = performance.now();
  if (simVersion !== SIM_VERSION) {
    self.postMessage({ ok: false, reason: `sim version ${simVersion} != ${SIM_VERSION}` });
    return;
  }
  const s = createMatch(mapId, seed);
  const ai = new TacticsAI(tactics, 1, seed);
  let i = 0;
  while (!s.over && i < inputs.length) {
    const [mx, my, aim, fire, mine] = inputs[i++];
    step(s, [{ mx, my, aim, fire: !!fire, mine: !!mine }, ai.input(s)]);
    if (s.roundOver && !s.over) startRound(s);
  }
  self.postMessage({
    ok: true, over: s.over, matchResult: s.matchResult, results: s.results,
    ticks: i, ms: Math.round(performance.now() - t0),
  });
};
