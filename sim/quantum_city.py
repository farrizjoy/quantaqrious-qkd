"""Quantum City: trusted-relay placement on the real Chennai map (simulation).

Small QUBO (10 binary variables) solved two ways:
  * exact brute force over all 2^10 = 1024 states
  * hand-written QAOA (p = 2) on Qiskit AerSimulator (classical CPU), optimised with COBYLA

Data: results/osm/signals.json (OpenStreetMap traffic signals, metres from bbox centre,
equirectangular projection; y is taken as north-positive). No quantum speedup is claimed.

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


def to_latlon(x, y, lat0, lon0):
    lat = lat0 + y / 111320.0
    lon = lon0 + x / (111320.0 * math.cos(math.radians(lat0)))
    return round(lat, 6), round(lon, 6)


def farthest_point(xy, k, rng):
    idx = [int(rng.integers(len(xy)))]
    d = np.linalg.norm(xy - xy[idx[0]], axis=1)
    for _ in range(k - 1):
        j = int(np.argmax(d))
        idx.append(j)
        d = np.minimum(d, np.linalg.norm(xy - xy[j], axis=1))
    return idx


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
        sites.append({"lat": la, "lon": lo, "w": round(float(w[k]), 4)})
    demand = [dict(zip(("lat", "lon"), to_latlon(x, y, lat0, lon0))) for x, y in D]

    out = {
        "simulation": True,
        "simulator": "Qiskit Aer (classical CPU)",
        "note": "Small instance (10 qubits). No quantum speedup is claimed.",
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
    with open(os.path.join(OUT, "summary.json"), "w") as f:
        json.dump(out, f, indent=2)
    p = out["problems"][0]
    print(json.dumps({k: p[k] for k in ("classical", "qaoa", "before", "after")}, indent=1))


if __name__ == "__main__":
    main()
