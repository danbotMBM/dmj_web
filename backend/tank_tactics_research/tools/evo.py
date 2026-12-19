"""Evolve Tank Tactics prompts.

python3 evo.py gen N        # make + build + evaluate generation N (20 candidates)
python3 evo.py report       # leaderboard so far
State: state.json (candidates), pool files for the arena.
"""
import json, random, subprocess, sys, os, time, concurrent.futures as cf
import importlib
import library
importlib.reload(library)
LIB = library.LIB

HERE = os.path.dirname(os.path.abspath(__file__))
STATE = os.path.join(HERE, "state.json")
API = "http://192.168.1.186:8902"
WORDS_LO, WORDS_HI = 880, 1000
PER_GEN = 20


def load():
    if os.path.exists(STATE):
        return json.load(open(STATE))
    return {"cands": {}}


def save(st):
    json.dump(st, open(STATE, "w"), indent=1)


def render(genome):
    out = []
    for gid, params in genome:
        theme, text, spec = LIB[gid]
        out.append(text.format(**params))
    return "\n\n".join(out)


def words(genome):
    return len(render(genome).split())


def rand_params(gid, rng):
    spec = LIB[gid][2]
    p = {}
    for k, (lo, hi, st) in spec.items():
        n = int(round((hi - lo) / st))
        v = lo + st * rng.randint(0, n)
        p[k] = int(v) if float(v).is_integer() else round(v, 1)
    return p


def fit(genome, rng):
    """Add or drop paragraphs until the text is WORDS_LO..WORDS_HI words."""
    genome = [g for g in genome if g[0] in LIB]
    ids = {g[0] for g in genome}
    tries = 0
    while words(genome) < WORDS_LO and tries < 200:
        tries += 1
        free = [k for k in LIB if k not in ids]
        if not free:
            break
        k = rng.choice(free)
        genome.insert(rng.randint(0, len(genome)), [k, rand_params(k, rng)])
        ids.add(k)
        if words(genome) > WORDS_HI:
            genome = [g for g in genome if g[0] != k]
            ids.discard(k)
    while words(genome) > WORDS_HI:
        i = rng.randrange(len(genome))
        ids.discard(genome[i][0])
        genome.pop(i)
    return genome


def random_genome(rng):
    return fit([], rng)


def mutate(genome, rng):
    g = [list(x) for x in genome]
    for _ in range(rng.randint(1, 3)):
        op = rng.random()
        if op < 0.35 and g:  # replace a paragraph
            i = rng.randrange(len(g))
            free = [k for k in LIB if k not in {x[0] for x in g}]
            if free:
                k = rng.choice(free)
                g[i] = [k, rand_params(k, rng)]
        elif op < 0.6 and len(g) > 1:  # move a paragraph
            i = rng.randrange(len(g))
            x = g.pop(i)
            g.insert(rng.randint(0, len(g)), x)
        elif op < 0.85 and g:  # tweak a number
            withp = [x for x in g if LIB[x[0]][2]]
            if withp:
                x = rng.choice(withp)
                x[1] = rand_params(x[0], rng)
        elif g:  # drop one (fit refills)
            g.pop(rng.randrange(len(g)))
    return fit(g, rng)


def crossover(a, b, rng):
    cut = rng.randint(1, max(1, len(a) - 1))
    child = [list(x) for x in a[:cut]]
    have = {x[0] for x in child}
    for x in b:
        if x[0] not in have:
            child.append(list(x))
            have.add(x[0])
    return fit(child, rng)


def options():
    return json.loads(subprocess.run(["curl", "-s", API + "/tank-tactics/options"], capture_output=True, text=True).stdout)


def build(c):
    body = json.dumps({"first": c["first"], "second": c["second"], "instructions": c["text"]})
    t = time.time()
    r = subprocess.run(["curl", "-s", "-m", "900", "-w", "\n%{http_code}", "-X", "POST",
                        "-H", "Content-Type: application/json", "-H", "X-Player-ID: EvoTest000000001", "--data-binary", "@-",
                        API + "/tank-tactics/build"], input=body, capture_output=True, text=True)
    txt, code = r.stdout.rsplit("\n", 1)
    try:
        d = json.loads(txt)
    except Exception:
        d = {"error": txt[:200]}
    return d, int(code), round(time.time() - t)


def make_gen(st, n, rng):
    cands = st["cands"]
    def fitness(c):
        e = c.get("elite_score")
        return c["score"] if e is None else 0.5 * c["score"] + 0.5 * e
    ranked = sorted([c for c in cands.values() if c.get("score") is not None], key=lambda c: -fitness(c))
    opts = options()
    out = []
    for k in range(PER_GEN):
        if n == 0 or len(ranked) < 4:
            g = random_genome(rng)
            origin = "random"
        else:
            top = ranked[:6]
            r = rng.random()
            if r < 0.5:
                a, b = rng.sample(top, 2)
                g = mutate(crossover(a["genome"], b["genome"], rng), rng) if rng.random() < 0.6 else crossover(a["genome"], b["genome"], rng)
                origin = f"cross {a['id']} x {b['id']}"
            elif r < 0.9:
                a = rng.choice(top)
                g = mutate(a["genome"], rng)
                origin = f"mutate {a['id']}"
            else:
                g = random_genome(rng)
                origin = "random"
        cid = f"g{n}_{k:02d}"
        out.append({"id": cid, "gen": n, "genome": g, "origin": origin, "text": render(g), "words": words(g),
                    "first": rng.choice(opts["first"]), "second": rng.choice(opts["second"])})
    return out


def run_gen(n):
    st = load()
    rng = random.Random(1000 + n)
    new = make_gen(st, n, rng)
    print(f"gen {n}: building {len(new)} ({min(c['words'] for c in new)}-{max(c['words'] for c in new)} words)", flush=True)

    def go(c):
        d, code, secs = build(c)
        c.update(build_id=d.get("id"), tags=d.get("tags"), http=code, secs=secs, error=d.get("error"))
        c["tactics"] = d.get("tactics")
        print(f"  {c['id']} {code} {secs}s {c['first']} {c['second']} tags={d.get('tags')} err={d.get('error')}", flush=True)
        return c

    with cf.ThreadPoolExecutor(4) as ex:
        built = list(ex.map(go, new))
    for c in built:
        st["cands"][c["id"]] = c
    save(st)
    evaluate(st, [c["id"] for c in built if c.get("tactics")])


def pool_entries(st):
    base = json.load(open(os.path.join(HERE, "base_pool.json")))
    ev = [{"id": c["id"], "name": f"{c['first']} {c['second']}", "tactics": c["tactics"]}
          for c in st["cands"].values() if c.get("tactics")]
    return base, ev


def evaluate(st, ids):
    base, ev = pool_entries(st)
    ranked = sorted([c for c in st["cands"].values() if c.get("score") is not None], key=lambda c: -c["score"])
    elites = [c["id"] for c in ranked[:8]]
    pool = base + ev
    pf = os.path.join(HERE, "pool_all.json")
    json.dump(pool, open(pf, "w"))
    opps = [e["id"] for e in base] + elites
    out = os.path.join(HERE, f"eval_{ids[0].split('_')[0]}.json")
    env = dict(os.environ, W="16")
    r = subprocess.run(["node", os.path.join(HERE, "arena.mjs"), pf, ",".join(ids), ",".join(opps), out],
                       capture_output=True, text=True, env=env)
    print(r.stdout.strip(), r.stderr.strip()[-300:] if r.returncode else "", flush=True)
    res = json.load(open(out))
    # score = points vs the fixed base pool only, so generations are comparable
    base_ids = {e["id"] for e in base}
    for cid in ids:
        vs = res["score"].get(cid, {}).get("vs", {})
        bp = sum(v[0] for k, v in vs.items() if k in base_ids)
        bn = sum(v[1] for k, v in vs.items() if k in base_ids)
        ep = sum(v[0] for k, v in vs.items() if k not in base_ids)
        en = sum(v[1] for k, v in vs.items() if k not in base_ids)
        c = st["cands"][cid]
        c["score"] = bp / bn if bn else 0
        c["elite_score"] = ep / en if en else None
    save(st)
    report(st)


def report(st=None):
    st = st or load()
    ranked = sorted([c for c in st["cands"].values() if c.get("score") is not None], key=lambda c: -c["score"])
    for c in ranked[:15]:
        es = "" if c.get("elite_score") is None else f" vs elites {100*c['elite_score']:.0f}%"
        print(f"{100*c['score']:5.1f}%  {c['id']:7} {c['first']} {c['second']:10} {c['words']}w  {c.get('tags')}{es}  ({c['origin']})")
    gens = {}
    for c in st["cands"].values():
        if c.get("score") is not None:
            gens.setdefault(c["gen"], []).append(c["score"])
    for g in sorted(gens):
        s = sorted(gens[g], reverse=True)
        print(f"gen {g}: best {100*s[0]:.1f}%  median {100*s[len(s)//2]:.1f}%  n={len(s)}")


if __name__ == "__main__":
    if sys.argv[1] == "gen":
        run_gen(int(sys.argv[2]))
    else:
        report()
