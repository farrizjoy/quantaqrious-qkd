"""Quantum City: trusted-relay placement on the real Chennai map (simulation).

Small QUBO (10 binary variables) solved two ways:
  * exact brute force over all 2^10 = 1024 states
  * hand-written QAOA (p = 2) on Qiskit AerSimulator (classical CPU), optimised with COBYLA

Data: results/osm/signals.json (OpenStreetMap traffic signals, metres from bbox centre,
equirectangular projection; y is taken as north-positive). No quantum speedup is claimed.

Problems: "relays" (10 qubits), "signals" (green-wave offsets, 10 qubits, binary encoding),
"routes" (fibre-route selection, 12 qubits, one-hot). Same brute force vs QAOA p=2 comparison.

Run: python3 sim/quantum_city.py
"""
import json, math, os, time
import numpy as np
from scipy.optimize import minimize
from qiskit import QuantumCircuit, transpile
from qiskit_aer import AerSimulator

SEED = 2026
N_SITES, N_DEMAND, K = 10, 30, 3
RADIUS_M = 2500.0
A, B = 2.0, 1.0          # A: "exactly K relays" penalty, B: coverage-overlap penalty
P_LAYERS, SHOTS, MAXITER = 2, 4096, 100

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "results", "quantum_city")


def load():
    sig = json.load(open(os.path.join(ROOT, "results/osm/signals.json")))["signals"]
    meta = json.load(open(os.path.join(ROOT, "results/osm/meta.json")))
    lat0, lon0 = meta["center_lat_lon"]
    xy = np.array([[s["x"], s["y"]] for s in sig], float)
    return xy, lat0, lon0


M_LAT = 110950.0                                      # same constants as js/city/city.js ll()
M_LON = 111320.0 * math.cos(math.radians(13.0625))     # (x east-positive, y north-positive, scene z = -y)


def to_latlon(x, y, lat0, lon0):
    lat = lat0 + y / M_LAT
    lon = lon0 + x / M_LON
    return round(lat, 6), round(lon, 6)


def farthest_point(xy, k, rng):
    idx = [int(rng.integers(len(xy)))]
    d = np.linalg.norm(xy - xy[idx[0]], axis=1)
    for _ in range(k - 1):
        j = int(np.argmax(d))
        idx.append(j)
        d = np.minimum(d, np.linalg.norm(xy - xy[j], axis=1))
    return idx


# ---------------------------------------------------------------------------------------------
# Generic QAOA for any cost table over n bits (used by "signals" and "routes").
# The diagonal cost Hamiltonian is built exactly from the cost table by a Walsh-Hadamard
# transform: C(x) = sum_S c_S prod_{i in S} z_i with z_i = 1 - 2 x_i. A term on k qubits is a
# CNOT ladder + one RZ. Mixer: RX on every qubit (standard X mixer).
# ---------------------------------------------------------------------------------------------
def all_bits(n):
    s = np.arange(2 ** n)
    return ((s[:, None] >> np.arange(n)) & 1).astype(np.int8)  # bit i = qubit i


def walsh_terms(costs, n, tol=1e-9):
    c = costs.astype(float).copy()
    h = 1
    while h < len(c):                                   # fast Walsh-Hadamard transform
        c = c.reshape(-1, 2, h)
        c = np.stack([c[:, 0] + c[:, 1], c[:, 0] - c[:, 1]], 1).reshape(-1)
        h *= 2
    c /= len(c)
    terms = [([i for i in range(n) if (S >> i) & 1], float(c[S])) for S in range(1, len(c)) if abs(c[S]) > tol]
    return terms


def qaoa_solve(costs, n, rng, valid=None, p_layers=P_LAYERS, n_starts=3, maxiter=MAXITER):
    """costs: array of length 2^n (state int s, bit i = x_i). Returns dict of results."""
    cmin, cmax = float(costs.min()), float(costs.max())
    opt = np.where(costs <= cmin + 1e-9)[0]
    terms = walsh_terms(costs, n)
    scale = max(abs(t[1]) for t in terms)
    terms = [(q, v / scale) for q, v in terms]

    def circuit(params, measure):
        g, b = params[:p_layers], params[p_layers:]
        qc = QuantumCircuit(n)
        qc.h(range(n))
        for l in range(p_layers):
            for q, v in terms:
                if len(q) == 1:
                    qc.rz(2 * g[l] * v, q[0])
                else:
                    for a in q[:-1]:
                        qc.cx(a, q[-1])
                    qc.rz(2 * g[l] * v, q[-1])
                    for a in reversed(q[:-1]):
                        qc.cx(a, q[-1])
            for i in range(n):
                qc.rx(2 * b[l], i)
        if measure:
            qc.measure_all()
        else:
            qc.save_statevector()
        return qc

    sim_sv = AerSimulator(method="statevector", seed_simulator=SEED)

    def probs(params):
        sv = np.asarray(sim_sv.run(circuit(params, False)).result().get_statevector())
        return np.abs(sv) ** 2

    def energy(params):
        return float(probs(params) @ costs)

    t0 = time.perf_counter()
    best = None
    starts = [np.array([0.4] * p_layers + [0.6] * p_layers)] + [
        rng.uniform([0] * p_layers + [0] * p_layers, [np.pi] * p_layers + [np.pi / 2] * p_layers)
        for _ in range(n_starts - 1)]
    for x0 in starts:
        r = minimize(energy, x0, method="COBYLA", options={"maxiter": maxiter, "rhobeg": 0.3})
        if best is None or r.fun < best.fun:
            best = r
    p_opt_sv = float(probs(best.x)[opt].sum())
    qc_m = circuit(best.x, True)
    sim = AerSimulator(seed_simulator=SEED)
    tq = transpile(qc_m, sim, seed_transpiler=SEED)
    counts = sim.run(tq, shots=SHOTS).result().get_counts()
    t_q = time.perf_counter() - t0
    sampled = {int(k.replace(" ", ""), 2): v for k, v in counts.items()}
    q_best = min(sampled, key=lambda s: costs[s])
    p_opt_shots = sum(sampled.get(int(s), 0) for s in opt) / SHOTS
    p_valid = (sum(v for s, v in sampled.items() if valid[s]) / SHOTS) if valid is not None else None
    res = {"p": p_layers, "best_state": int(q_best), "cost": float(costs[q_best]),
           "approx_ratio": round(float((cmax - costs[q_best]) / (cmax - cmin)), 4),
           "approx_ratio_expectation": round(float((cmax - best.fun) / (cmax - cmin)), 4),
           "prob_optimal": round(p_opt_shots, 4), "prob_optimal_statevector": round(p_opt_sv, 4),
           "prob_optimal_uniform_guess": round(len(opt) / 2 ** n, 4),
           "n_optimal_states": int(len(opt)),
           "found_optimal": bool(costs[q_best] <= cmin + 1e-9),
           "gamma": [round(float(v), 4) for v in best.x[:p_layers]],
           "beta": [round(float(v), 4) for v in best.x[p_layers:]],
           "optimizer": f"COBYLA, {len(starts)} starts, maxiter {maxiter}, statevector expectation",
           "cost_terms": len(terms), "max_term_order": max(len(q) for q, _ in terms),
           "time_s": round(t_q, 2), "shots": SHOTS, "depth": int(tq.depth())}
    if p_valid is not None:
        res["prob_valid"] = round(p_valid, 4)
    return res


def brute_force(cost_fn, n):
    """Explicit loop over all 2^n states (timed), plus vectorised table for QAOA."""
    t0 = time.perf_counter()
    bc, bs = float("inf"), -1
    table = np.empty(2 ** n)
    for s in range(2 ** n):
        c = cost_fn([(s >> i) & 1 for i in range(n)])
        table[s] = c
        if c < bc - 1e-12:
            bc, bs = c, s
    return bs, bc, table, (time.perf_counter() - t0) * 1000


def bitstr(s, n):
    return "".join(str((s >> i) & 1) for i in range(n))


def dijkstra(adj, src, banned_nodes=(), banned_edges=()):
    import heapq
    dist, prev = {src: 0.0}, {}
    pq = [(0.0, src)]
    while pq:
        d, u = heapq.heappop(pq)
        if d > dist.get(u, float("inf")):
            continue
        for v, w in adj[u]:
            if v in banned_nodes or (u, v) in banned_edges:
                continue
            nd = d + w
            if nd < dist.get(v, float("inf")) - 1e-12:
                dist[v], prev[v] = nd, u
                heapq.heappush(pq, (nd, v))
    return dist, prev


def path_to(prev, src, dst):
    if dst != src and dst not in prev:
        return None
    p = [dst]
    while p[-1] != src:
        p.append(prev[p[-1]])
    return p[::-1]


def path_len(adj_w, p):
    return sum(adj_w[(p[i], p[i + 1])] for i in range(len(p) - 1))


def yen_k_shortest(adj, adj_w, s, t, K):
    d, pr = dijkstra(adj, s)
    first = path_to(pr, s, t)
    if first is None:
        return []
    A, B = [first], []
    for k in range(1, K):
        last = A[-1]
        for i in range(len(last) - 1):
            spur, root = last[i], last[:i + 1]
            be = set()
            for p in A:
                if p[:i + 1] == root:
                    be.add((p[i], p[i + 1])); be.add((p[i + 1], p[i]))
            bn = set(root[:-1])
            dd, pp = dijkstra(adj, spur, bn, be)
            sp = path_to(pp, spur, t)
            if sp is None:
                continue
            cand = root[:-1] + sp
            if cand not in A and all(cand != c for _, c in B):
                B.append((path_len(adj_w, cand), cand))
        if not B:
            break
        B.sort(key=lambda z: z[0])
        A.append(B.pop(0)[1])
    return A


def problem_record(pid, title, plain, n, encoding, bf, q, order_note):
    bs, bc, table, t_bf = bf
    return {"id": pid, "title": title, "plain": plain, "n_qubits": n, "encoding": encoding,
            "classical": {"method": f"brute force {2 ** n} states", "best": bitstr(bs, n),
                          "cost": round(float(bc), 4), "time_ms": round(t_bf, 2)},
            "qaoa": {**{k: v for k, v in q.items() if k != "best_state"},
                     "best_bitstring": bitstr(q["best_state"], n), "cost": round(q["cost"], 4)},
            "approx_ratio_definition": f"(C_max - C) / (C_max - C_min) over all {2 ** n} states; 1 = optimal",
            "bitstring_order": order_note}


# ---------------------------------------------------------------------------------------------
# Problem 2: green-wave offsets along a real primary-road chain of signals
# ---------------------------------------------------------------------------------------------
CYCLE, SPEED, GREEN = 90.0, 30 / 3.6, 45.0
OFFSETS = [0.0, 22.5, 45.0, 67.5]
W_REV = 0.5          # weight of the reverse direction


def circ(d):
    d = d % CYCLE
    return min(d, CYCLE - d)


def find_chain(n_want=5):
    R = json.load(open(os.path.join(ROOT, "results/osm/roads.json")))["roads"]
    sig = np.array([[s["x"], s["y"]] for s in json.load(open(os.path.join(ROOT, "results/osm/signals.json")))["signals"]])
    key = lambda p: (round(p[0]), round(p[1]))
    adj, coord, segs = {}, {}, []
    for r in R:
        if r["k"] not in ("primary", "trunk"):
            continue
        for a, b in zip(r["p"][:-1], r["p"][1:]):
            ka, kb = key(a), key(b)
            if ka == kb:
                continue
            w = math.dist(a, b)
            coord[ka], coord[kb] = a, b
            adj.setdefault(ka, []).append((kb, w)); adj.setdefault(kb, []).append((ka, w))
            segs.append((a, b))
    nodes = list(coord)
    NP = np.array([coord[k] for k in nodes])
    # snap signals (within 30 m of a primary/trunk vertex); merge signals closer than 60 m
    snapped = []
    for i, s in enumerate(sig):
        d = np.linalg.norm(NP - s, axis=1); j = int(np.argmin(d))
        if d[j] <= 30 and all(math.dist(sig[i], sig[k]) > 60 for k, _ in snapped):
            snapped.append((i, nodes[j]))
    best = None
    for a in range(len(snapped)):
        dist, prev = dijkstra(adj, snapped[a][1])
        for b in range(len(snapped)):
            nb = snapped[b][1]
            if b == a or nb not in dist or not (1200 <= dist[nb] <= 3000):
                continue
            path = path_to(prev, snapped[a][1], nb)
            pts = np.array([coord[k] for k in path])
            straight = math.dist(pts[0], pts[-1]) / dist[nb]
            cum = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
            on = []
            for i, nd in snapped:
                dd = np.linalg.norm(pts - sig[i], axis=1); j = int(np.argmin(dd))
                if dd[j] <= 30:
                    on.append((cum[j], i))
            on.sort()
            gaps_ok = all(on[k + 1][0] - on[k][0] >= 150 for k in range(len(on) - 1))
            if len(on) >= n_want and gaps_ok and straight > 0.85:
                score = (len(on) == n_want, straight)
                if best is None or score > best[0]:
                    best = (score, on[:n_want], pts, cum)
    _, on, pts, cum = best
    along = [c for c, _ in on]
    return [(int(i), float(sig[i][0]), float(sig[i][1])) for _, i in on], along, pts


def signals_problem(lat0, lon0, rng):
    chain, along, pts = find_chain(5)
    m = len(chain)
    gaps = [along[k + 1] - along[k] for k in range(m - 1)]
    tt = [g / SPEED for g in gaps]
    n = 2 * m

    def offs(x):
        return [OFFSETS[x[2 * k] + 2 * x[2 * k + 1]] for k in range(m)]

    def mism(o):
        fw = [circ(o[k + 1] - o[k] - tt[k]) for k in range(m - 1)]     # downstream green starts when platoon arrives
        rv = [circ(o[k] - o[k + 1] - tt[k]) for k in range(m - 1)]
        return fw, rv

    def cost(x):
        fw, rv = mism(offs(x))
        return sum((f / 22.5) ** 2 for f in fw) + W_REV * sum((r / 22.5) ** 2 for r in rv)

    bf = brute_force(cost, n)
    q = qaoa_solve(bf[2], n, rng)

    def report(o, rule):
        fw, rv = mism(o)
        return {"offsets_s": o, "mismatch_s_forward": [round(v, 1) for v in fw],
                "mismatch_s_reverse": [round(v, 1) for v in rv],
                "total_mismatch_s": round(sum(fw) + sum(rv), 1),
                "stops_per_vehicle_forward": round(sum(min(v, GREEN) / GREEN for v in fw), 3),
                "stops_per_vehicle_reverse": round(sum(min(v, GREEN) / GREEN for v in rv), 3),
                "cost": round(cost([b for k in range(m) for b in
                                    ((OFFSETS.index(o[k]) & 1), (OFFSETS.index(o[k]) >> 1))]), 4),
                "rule": rule}

    qx = [(q["best_state"] >> i) & 1 for i in range(n)]
    sigs = []
    for (i, x, y), o in zip(chain, offs(qx)):
        la, lo = to_latlon(x, y, lat0, lon0)
        sigs.append({"signal_index": i, "x": round(x, 1), "y": round(y, 1), "lat": la, "lon": lo, "offset_s": o})
    rec = problem_record(
        "signals", "Green-wave signal offsets",
        f"Set the start-of-green offsets of {m} real traffic signals along one primary road in central Chennai "
        f"so a car at 30 km/h meets green at each one (90 s cycle, 45 s green).",
        n, f"2-bit binary per signal (no one-hot penalty needed): offset = [0, 22.5, 45, 67.5][x_2k + 2 x_2k+1]. "
           f"Cost = sum over consecutive pairs of (m_fwd/22.5)^2 + {W_REV}*(m_rev/22.5)^2, where m is the circular "
           f"mismatch (mod 90 s) between the offset difference and the travel time at 30 km/h. Only relative offsets "
           f"matter, so 4 global shifts of the same plan are equally optimal.",
        bf, q, "character 2k, 2k+1 = the two bits of signal k (low bit first)")
    rec.update({
        "chain": {"road": "OSM primary/trunk ways, path found by Dijkstra between two signals; signals within 30 m",
                  "gaps_m": [round(g, 1) for g in gaps], "travel_s": [round(t, 1) for t in tt],
                  "path": [[round(float(a), 1), round(float(b), 1)] for a, b in pts]},
        "assumptions": "Fixed 90 s cycle, 45 s green, 30 km/h, no queues or turning traffic; a platoon arriving "
                       "m seconds off its green has fraction m/45 stopped (uniform platoon over the green).",
        "before": report([0.0] * m, "all offsets 0 (uncoordinated)"),
        "after": report(offs(qx), "QAOA best sampled bitstring"),
        "classical_after": report(offs([(bf[0] >> i) & 1 for i in range(n)]), "brute-force optimum"),
        "apply": {"cycle_s": CYCLE, "green_s": GREEN, "speed_kmh": 30, "signals": sigs},
        "caveat": "QAOA's plan is a global time shift of the brute-force plan (same cost; only relative offsets "
                  "matter). Compare prob_optimal with prob_optimal_uniform_guess; no quantum speedup is claimed.",
    })
    return rec


# ---------------------------------------------------------------------------------------------
# Problem 3: fibre-route selection between relay sites with a link-capacity limit
# ---------------------------------------------------------------------------------------------
K_NN, K_PATHS, CAP = 3, 3, 2
LAM, PEN = 3.0, 20.0     # capacity penalty per path over the limit (km units), one-hot penalty


def routes_problem(S, relay_idx, lat0, lon0, rng):
    from itertools import combinations
    ns = len(S)
    D = np.linalg.norm(S[:, None] - S[None], axis=2) / 1000.0
    adj, adj_w = {i: [] for i in range(ns)}, {}
    for i in range(ns):
        for j in np.argsort(D[i])[1:K_NN + 1]:
            j = int(j)
            if (i, j) not in adj_w:
                adj_w[(i, j)] = adj_w[(j, i)] = float(D[i, j])
                adj[i].append((j, float(D[i, j]))); adj[j].append((i, float(D[i, j])))
    edges = sorted({tuple(sorted(e)) for e in adj_w})
    ends = list(relay_idx) + [i for i in range(ns) if i not in relay_idx]
    cand_ends = ends[:5]                              # 3 QAOA relays + 2 more candidate sites
    all_pairs = list(combinations(cand_ends, 2))

    def eset(p):
        return [tuple(sorted((p[i], p[i + 1]))) for i in range(len(p) - 1)]

    paths_of = {pr: yen_k_shortest(adj, adj_w, pr[0], pr[1], K_PATHS) for pr in all_pairs}
    usable = [pr for pr in all_pairs if len(paths_of[pr]) == K_PATHS]
    chosen_pairs = None
    for combo in combinations(usable, 4):             # first 4 pairs whose shortest paths overload an edge
        load = {}
        for pr in combo:
            for e in eset(paths_of[pr][0]):
                load[e] = load.get(e, 0) + 1
        if max(load.values()) > CAP:
            chosen_pairs = list(combo); break
    if chosen_pairs is None:
        chosen_pairs = usable[:4]
    P = len(chosen_pairs)
    var = [(pi, k) for pi in range(P) for k in range(K_PATHS)]
    n = len(var)
    plen = [[path_len(adj_w, paths_of[pr][k]) for k in range(K_PATHS)] for pr in chosen_pairs]
    pedges = [[eset(paths_of[pr][k]) for k in range(K_PATHS)] for pr in chosen_pairs]

    def evaluate(x):
        km, load = 0.0, {}
        for v, (pi, k) in enumerate(var):
            if x[v]:
                km += plen[pi][k]
                for e in pedges[pi][k]:
                    load[e] = load.get(e, 0) + 1
        over = sum(max(0, l - CAP) for l in load.values())
        oh = sum((sum(x[pi * K_PATHS:(pi + 1) * K_PATHS]) - 1) ** 2 for pi in range(P))
        return km, (max(load.values()) if load else 0), over, oh

    def cost(x):
        km, _, over, oh = evaluate(x)
        return km + LAM * over + PEN * oh

    bf = brute_force(cost, n)
    valid = np.array([all(sum(((s >> (pi * K_PATHS + k)) & 1) for k in range(K_PATHS)) == 1 for pi in range(P))
                      for s in range(2 ** n)])
    q = qaoa_solve(bf[2], n, rng, valid=valid)

    def report(x, rule):
        km, mx, over, oh = evaluate(x)
        pick = [[k for k in range(K_PATHS) if x[pi * K_PATHS + k]] for pi in range(P)]
        return {"total_km": round(km, 3), "max_edge_load": int(mx), "paths_over_capacity": int(over),
                "one_hot_ok": oh == 0, "path_choice": pick, "cost": round(cost(x), 4), "rule": rule}

    before_x = [1 if k == 0 else 0 for pi in range(P) for k in range(K_PATHS)]
    qx = [(q["best_state"] >> i) & 1 for i in range(n)]
    xy = lambda i: [round(float(S[i][0]), 1), round(float(S[i][1]), 1)]
    apply_pairs = []
    for pi, pr in enumerate(chosen_pairs):
        ks = [k for k in range(K_PATHS) if qx[pi * K_PATHS + k]]
        k = ks[0] if ks else 0
        p = paths_of[pr][k]
        apply_pairs.append({"from": int(pr[0]), "to": int(pr[1]), "path_sites": [int(v) for v in p],
                            "path": [xy(v) for v in p], "km": round(plen[pi][k], 3), "candidate": k,
                            "before_path": [xy(v) for v in paths_of[pr][0]], "before_km": round(plen[pi][0], 3),
                            "valid_choice": len(ks) == 1})
    rec = problem_record(
        "routes", "Fibre-route selection",
        f"Route {P} QKD key links between relay sites over a coarse fibre graph. Each link picks one of its "
        f"{K_PATHS} shortest paths; no fibre span may carry more than {CAP} links.",
        n, f"One-hot: x_(pair,k)=1 means pair uses its k-th shortest path ({P} pairs x {K_PATHS} = {n} qubits). "
           f"Cost = total km + {LAM}*sum_e max(0, load_e - {CAP}) + {PEN}*sum_pairs (sum_k x - 1)^2. The capacity "
           f"term is exact (not a quadratic surrogate): the cost Hamiltonian is taken from the full cost table by "
           f"a Walsh-Hadamard transform, so it has multi-qubit Z terms (CNOT ladders; see qaoa.max_term_order).",
        bf, q, "character 3*pair + k = path k of pair (pair order as in apply.pairs)")
    rec.update({
        "graph": {"nodes": [{"site": i, "x": xy(i)[0], "y": xy(i)[1],
                             **dict(zip(("lat", "lon"), to_latlon(S[i][0], S[i][1], lat0, lon0)))} for i in range(ns)],
                  "edges": [{"a": a, "b": b, "km": round(adj_w[(a, b)], 3)} for a, b in edges],
                  "rule": f"{K_NN}-nearest-neighbour graph over the 10 relay candidate sites, straight-line km"},
        "pair_selection": "first 4 pairs (among the 3 QAOA relays + next 2 candidate sites) whose shortest paths "
                          "overload a span, so the instance is not trivial",
        "candidates": [{"from": int(pr[0]), "to": int(pr[1]),
                        "paths": [{"sites": [int(v) for v in paths_of[pr][k]], "km": round(plen[pi][k], 3)}
                                  for k in range(K_PATHS)]} for pi, pr in enumerate(chosen_pairs)],
        "before": report(before_x, "every pair takes its shortest path"),
        "after": report(qx, "QAOA best sampled bitstring"),
        "classical_after": report([(bf[0] >> i) & 1 for i in range(n)], "brute-force optimum"),
        "apply": {"capacity": CAP, "pairs": apply_pairs},
        "caveat": "4096 shots over 4096 states: the best sample can be optimal partly by sampling alone. "
                  "Compare prob_optimal with prob_optimal_uniform_guess; no quantum speedup is claimed.",
    })
    return rec


def main():
    os.makedirs(OUT, exist_ok=True)
    rng = np.random.default_rng(SEED)
    xy, lat0, lon0 = load()
    site_idx = farthest_point(xy, N_SITES, rng)
    rest = [i for i in range(len(xy)) if i not in site_idx]
    dem_idx = list(rng.choice(rest, N_DEMAND, replace=False))
    S, D = xy[site_idx], xy[dem_idx]
    dist = np.linalg.norm(D[:, None, :] - S[None, :, :], axis=2)  # (30, 10) metres
    cov = dist <= RADIUS_M
    w = cov.sum(0) / N_DEMAND
    overlap = (cov[:, :, None] & cov[:, None, :]).sum(0) / N_DEMAND

    # QUBO: cost(x) = A (sum x - K)^2 - sum w_i x_i + B sum_{i<j} overlap_ij x_i x_j
    n = N_SITES
    Q = np.zeros((n, n)); lin = np.zeros(n); const = A * K * K
    for i in range(n):
        lin[i] = A * (1 - 2 * K) - w[i]          # A x_i^2 = A x_i ; -2AK x_i ; -w_i x_i
        for j in range(i + 1, n):
            Q[i, j] = 2 * A + B * overlap[i, j]

    states = np.arange(2 ** n)
    bits = ((states[:, None] >> np.arange(n)) & 1).astype(float)  # bit i = qubit i
    costs = const + bits @ lin + np.einsum("si,ij,sj->s", bits, Q, bits)

    # exact
    t0 = time.perf_counter()
    best_state = int(np.argmin(costs))
    t_bf = (time.perf_counter() - t0) * 1000
    # brute force by explicit loop as well (fair timing)
    t0 = time.perf_counter()
    bc, bs = 1e9, -1
    for s in range(2 ** n):
        x = [(s >> i) & 1 for i in range(n)]
        c = const + sum(lin[i] * x[i] for i in range(n)) + sum(
            Q[i, j] * x[i] * x[j] for i in range(n) for j in range(i + 1, n))
        if c < bc - 1e-12:
            bc, bs = c, s
    t_bf = (time.perf_counter() - t0) * 1000
    assert bs == best_state
    cmin, cmax = costs.min(), costs.max()

    def bstr(s):  # x_0 ... x_{n-1}
        return "".join(str((s >> i) & 1) for i in range(n))

    # Ising coefficients (x = (1 - z)/2), scaled so angles are O(1)
    scale = max(np.abs(lin).max(), np.abs(Q).max())
    h, J = np.zeros(n), np.zeros((n, n))
    for i in range(n):
        h[i] += -lin[i] / 2
        for j in range(i + 1, n):
            J[i, j] += Q[i, j] / 4
            h[i] += -Q[i, j] / 4
            h[j] += -Q[i, j] / 4
    h /= scale; J /= scale

    def circuit(params, measure):
        g, b = params[:P_LAYERS], params[P_LAYERS:]
        qc = QuantumCircuit(n)
        qc.h(range(n))
        for l in range(P_LAYERS):
            for i in range(n):
                for j in range(i + 1, n):
                    if J[i, j] != 0:
                        qc.rzz(2 * g[l] * J[i, j], i, j)
            for i in range(n):
                qc.rz(2 * g[l] * h[i], i)
            for i in range(n):
                qc.rx(2 * b[l], i)
        if measure:
            qc.measure_all()
        else:
            qc.save_statevector()
        return qc

    sim_sv = AerSimulator(method="statevector", seed_simulator=SEED)

    def probs(params):
        qc = circuit(params, False)
        sv = np.asarray(sim_sv.run(qc).result().get_statevector())
        return np.abs(sv) ** 2

    def energy(params):
        return float(probs(params) @ costs)

    t0 = time.perf_counter()
    best = None
    starts = [np.array([0.5, 1.0, 0.6, 0.3])] + [rng.uniform([0, 0, 0, 0], [2 * np.pi, 2 * np.pi, np.pi, np.pi])
                                                   for _ in range(3)]
    for x0 in starts:
        r = minimize(energy, x0, method="COBYLA", options={"maxiter": MAXITER, "rhobeg": 0.4})
        if best is None or r.fun < best.fun:
            best = r
    p_opt_sv = float(probs(best.x)[best_state])
    qc_m = circuit(best.x, True)
    sim = AerSimulator(seed_simulator=SEED)
    tq = transpile(qc_m, sim, seed_transpiler=SEED)
    counts = sim.run(tq, shots=SHOTS).result().get_counts()
    t_q = time.perf_counter() - t0
    # Qiskit keys: qubit 0 is the rightmost char -> int(key, 2) matches our bit-i-of-state convention
    sampled = {int(k.replace(" ", ""), 2): v for k, v in counts.items()}
    q_best = min(sampled, key=lambda s: costs[s])
    p_opt_shots = sampled.get(best_state, 0) / SHOTS
    approx = float((cmax - costs[q_best]) / (cmax - cmin))
    approx_mean = float((cmax - best.fun) / (cmax - cmin))
    depth = qc_m.decompose().depth()

    def metrics(chosen):
        dd = dist[:, chosen].min(1)
        return {"chosen": [int(c) for c in chosen],
                "coverage_pct": round(float((dd <= RADIUS_M).mean() * 100), 1),
                "mean_km": round(float(dd.mean() / 1000), 3)}

    before = metrics(list(range(K)))
    after_ch = [i for i in range(n) if (q_best >> i) & 1]
    after = metrics(after_ch)

    sites = []
    for k, (x, y) in enumerate(S):
        la, lo = to_latlon(x, y, lat0, lon0)
        sites.append({"lat": la, "lon": lo, "x": round(float(x), 1), "y": round(float(y), 1),
                      "w": round(float(w[k]), 4)})
    demand = [{**dict(zip(("lat", "lon"), to_latlon(x, y, lat0, lon0))), "x": round(float(x), 1),
               "y": round(float(y), 1)} for x, y in D]

    out = {
        "simulation": True,
        "simulator": "Qiskit Aer (classical CPU)",
        "note": "Small instances (10-12 qubits), exact answers known by brute force. No quantum speedup is claimed.",
        "seed": SEED,
        "problems": [{
            "id": "relays",
            "title": "Trusted-relay placement",
            "plain": "Pick 3 of 10 traffic-signal sites in central Chennai to host QKD trusted relays so that "
                     "as many of 30 other signal sites as possible are within 2.5 km of a relay.",
            "n_qubits": n,
            "encoding": f"x_i=1 puts a relay at site i. Minimise A*(sum x_i - K)^2 - sum_i w_i x_i + "
                        f"B*sum_{{i<j}} overlap_ij x_i x_j with K={K}, A={A}, B={B}. w_i = share of the 30 demand "
                        f"points within 2.5 km of site i; overlap_ij = share covered by both i and j. "
                        f"A=2 exceeds the largest single gain (w_i<=1) so the K=3 constraint holds.",
            "classical": {"method": "brute force 1024 states", "best": bstr(best_state),
                          "cost": round(float(cmin), 4), "time_ms": round(t_bf, 2)},
            "qaoa": {"p": P_LAYERS, "best_bitstring": bstr(q_best), "cost": round(float(costs[q_best]), 4),
                     "approx_ratio": round(approx, 4), "approx_ratio_expectation": round(approx_mean, 4),
                     "prob_optimal": round(p_opt_shots, 4), "prob_optimal_statevector": round(p_opt_sv, 4),
                     "found_optimal": bool(q_best == best_state),
                     "gamma": [round(float(v), 4) for v in best.x[:P_LAYERS]],
                     "beta": [round(float(v), 4) for v in best.x[P_LAYERS:]],
                     "optimizer": f"COBYLA, {len(starts)} starts, maxiter {MAXITER}, statevector expectation",
                     "time_s": round(t_q, 2), "shots": SHOTS, "depth": int(depth)},
            "approx_ratio_definition": "(C_max - C) / (C_max - C_min) over all 1024 states; 1 = optimal",
            "bitstring_order": "character i = x_i (site i)",
            "sites": sites,
            "demand": demand,
            "before": {**metrics(list(range(K))), "rule": "first 3 candidate sites"},
            "after": {**after, "rule": "QAOA best sampled bitstring"},
        }],
    }
    out["coordinates"] = ("x, y in metres from the bbox centre, x east-positive, y north-positive (same as "
                          "results/osm/signals.json; three.js scene uses x, z = -y). lat = lat0 + y/110950, "
                          "lon = lon0 + x/(111320 cos 13.0625), as in js/city/city.js ll().")
    out["problems"].append(signals_problem(lat0, lon0, rng))
    out["problems"].append(routes_problem(S, after_ch, lat0, lon0, rng))
    with open(os.path.join(OUT, "summary.json"), "w") as f:
        json.dump(out, f, indent=2)
    for p in out["problems"]:
        print(p["id"], json.dumps({k: p[k] for k in ("n_qubits", "classical", "qaoa", "before", "after")}, indent=1))


if __name__ == "__main__":
    main()
