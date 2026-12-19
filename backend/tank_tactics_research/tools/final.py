"""Final round robin: top-N evolved + base pool, several seeds; writes final.json and prints a table."""
import json, subprocess, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
N = int(sys.argv[1]) if len(sys.argv) > 1 else 12
SEEDS = sys.argv[2] if len(sys.argv) > 2 else "3"
st = json.load(open(os.path.join(HERE, "state.json")))
base = json.load(open(os.path.join(HERE, "base_pool.json")))
fit = lambda c: c["score"] if c.get("elite_score") is None else 0.5 * c["score"] + 0.5 * c["elite_score"]
ranked = sorted([c for c in st["cands"].values() if c.get("score") is not None], key=lambda c: -fit(c))[:N]
pool = base + [{"id": c["id"], "name": f"{c['first']} {c['second']}", "tactics": c["tactics"]} for c in ranked]
pf = os.path.join(HERE, "pool_final.json"); json.dump(pool, open(pf, "w"))
out = os.path.join(HERE, "final.json")
r = subprocess.run(["node", os.path.join(HERE, "arena.mjs"), pf, "all", "all", out, SEEDS], capture_output=True, text=True, env=dict(os.environ, W="16"))
print(r.stdout.strip())
res = json.load(open(out))
names = {e["id"]: e["name"] for e in pool}
rows = sorted(res["score"].items(), key=lambda kv: -kv[1]["pts"] / kv[1]["n"])
for k, v in rows:
    base_ids = [e["id"] for e in base]
    worst = min(((o, x[0] / x[1]) for o, x in v["vs"].items()), key=lambda t: t[1])
    print(f"{100*v['pts']/v['n']:5.1f}%  {k:16} {names[k]:20} worst vs {names[worst[0]]} {100*worst[1]:.0f}%")
draws = sum(1 for r in res["results"] if r["result"] == "draw")
print("draws", draws, "of", len(res["results"]))
