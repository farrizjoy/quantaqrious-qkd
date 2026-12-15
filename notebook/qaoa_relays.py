"""
QAOA quantum optimisation simulation for trusted QKD relay placement.

Formulates k-relay placement on a weighted fibre graph as a QUBO problem,
solves it exactly by brute force, and runs QAOA (p=1 and p=2, COBYLA) in
Qiskit AerSimulator. Saves results/quantum_opt/qaoa.json and qaoa_circuit.svg.

This is a classical simulation (AerSimulator), not quantum hardware, and
claims no quantum speedup: brute force on 10 qubits finishes in milliseconds.
"""

from __future__ import annotations

import json
import math
import time
from collections import defaultdict
from pathlib import Path

import matplotlib
import numpy as np
import qiskit
import qiskit_aer
from qiskit import QuantumCircuit, transpile
from qiskit_aer import AerSimulator
from scipy.optimize import minimize

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

DEFAULT_SEED = 2026
REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = REPO_ROOT / "results" / "quantum_opt"
OSM_DIR = REPO_ROOT / "results" / "osm"

CIRCUIT_STYLE = {
    "backgroundcolor": "#ffffff",
    "textcolor": "#111318",
    "linecolor": "#5b6170",
    "creglinecolor": "#8a90a0",
    "displaycolor": {
        "h": ("#1f45d6", "#ffffff"),
        "rz": ("#1f45d6", "#ffffff"),
        "rx": ("#1f45d6", "#ffffff"),
        "rzz": ("#111318", "#ffffff"),
        "measure": ("#111318", "#ffffff"),
    },
}


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance in km between two WGS84 points."""
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.asin(math.sqrt(a))


def load_or_build_graph() -> dict:
    """
    Load 10 well-spaced central Chennai major-road junctions from results/osm/roads.json
    if present; otherwise fall back to a deterministic 10-node synthetic graph.
    """
    roads_path = OSM_DIR / "roads.json"
    meta_path = OSM_DIR / "meta.json"
    if roads_path.exists() and meta_path.exists():
        roads = json.loads(roads_path.read_text(encoding="utf-8")).get("roads", [])
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        lat0, lon0 = meta["center_lat_lon"]
        cos_lat0 = math.cos(math.radians(lat0))

        # Identify real major-road intersections (motorway/trunk/primary/secondary) touched by >= 3 polylines.
        major_types = {"motorway", "trunk", "primary", "secondary"}
        pts_to_ways: dict[tuple[float, float], set[int]] = defaultdict(set)
        for idx, road in enumerate(roads):
            if road.get("k") in major_types:
                for x_m, y_m in road.get("p", []):
                    pts_to_ways[(round(float(x_m), 1), round(float(y_m), 1))].add(idx)

        candidates = [
            (xy[0], xy[1], len(ways))
            for xy, ways in pts_to_ways.items()
            if len(ways) >= 3
        ]
        if len(candidates) >= 10:
            # Start with the most central degree>=3 junction, then run farthest-point sampling for 10 junctions.
            candidates.sort(key=lambda c: (math.hypot(c[0], c[1]), -c[2]))
            chosen = [candidates[0]]
            remaining = [c for c in candidates[1:]]

            while len(chosen) < 10 and remaining:
                best_idx = max(
                    range(len(remaining)),
                    key=lambda idx: (
                        min(
                            math.hypot(remaining[idx][0] - c[0], remaining[idx][1] - c[1])
                            for c in chosen
                        ),
                        remaining[idx][2],
                    ),
                )
                chosen.append(remaining.pop(best_idx))

            # Sort chosen junctions west-to-east for readable R0..R9 IDs.
            chosen.sort(key=lambda c: (c[0], c[1]))
            nodes = []
            for idx, (x_m, y_m, deg) in enumerate(chosen):
                lat = round(lat0 + y_m / 111320.0, 6)
                lon = round(lon0 + x_m / (111320.0 * cos_lat0), 6)
                nodes.append({
                    "id": idx,
                    "name": f"J{idx}_deg{deg}",
                    "x_km": round(x_m / 1000.0, 3),
                    "y_km": round(y_m / 1000.0, 3),
                    "lat": lat,
                    "lon": lon,
                    "road_degree": deg,
                })

            # Connect each junction to its 3 nearest neighbours (1.15x duct routing factor),
            # then ensure full graph connectivity across components if needed.
            edge_set: set[tuple[int, int]] = set()
            for i in range(len(nodes)):
                nbrs = sorted(
                    (
                        math.hypot(nodes[i]["x_km"] - nodes[j]["x_km"], nodes[i]["y_km"] - nodes[j]["y_km"]),
                        j,
                    )
                    for j in range(len(nodes))
                    if j != i
                )
                for _, j in nbrs[:3]:
                    edge_set.add((min(i, j), max(i, j)))

            # Bridge any disconnected components via closest cross-component junction pair.
            parent = list(range(len(nodes)))

            def find(u: int) -> int:
                while parent[u] != u:
                    parent[u] = parent[parent[u]]
                    u = parent[u]
                return u

            for u, v in edge_set:
                pu, pv = find(u), find(v)
                if pu != pv:
                    parent[pu] = pv

            while len({find(i) for i in range(len(nodes))}) > 1:
                best_pair = None
                best_dist = float("inf")
                for i in range(len(nodes)):
                    for j in range(i + 1, len(nodes)):
                        if find(i) != find(j):
                            d = math.hypot(nodes[i]["x_km"] - nodes[j]["x_km"], nodes[i]["y_km"] - nodes[j]["y_km"])
                            if d < best_dist:
                                best_dist = d
                                best_pair = (i, j)
                assert best_pair is not None
                u, v = best_pair
                edge_set.add((u, v))
                parent[find(u)] = find(v)

            edges = []
            for u, v in sorted(edge_set):
                straight = math.hypot(nodes[u]["x_km"] - nodes[v]["x_km"], nodes[u]["y_km"] - nodes[v]["y_km"])
                edges.append({"u": u, "v": v, "distance_km": round(1.15 * straight, 3)})

            return _finalize_graph(
                nodes,
                edges,
                source="results/osm/roads.json (10 central Chennai major-road junctions)",
            )

    # Deterministic 10-node synthetic metro QKD fibre graph (0..55 km span).
    nodes = [
        {"id": 0, "name": "R0_Control",   "x_km": 0.0,  "y_km": 10.0},
        {"id": 1, "name": "R1_NorthHub",  "x_km": 12.0, "y_km": 20.0},
        {"id": 2, "name": "R2_BodyShop",  "x_km": 14.0, "y_km": 4.0},
        {"id": 3, "name": "R3_CoreWest",  "x_km": 24.0, "y_km": 14.0},
        {"id": 4, "name": "R4_PaintShop", "x_km": 26.0, "y_km": 0.0},
        {"id": 5, "name": "R5_Central",   "x_km": 32.0, "y_km": 24.0},
        {"id": 6, "name": "R6_CoreEast",  "x_km": 38.0, "y_km": 12.0},
        {"id": 7, "name": "R7_SouthLink", "x_km": 42.0, "y_km": 2.0},
        {"id": 8, "name": "R8_EastGate",  "x_km": 50.0, "y_km": 18.0},
        {"id": 9, "name": "R9_Assembly",  "x_km": 56.0, "y_km": 8.0},
    ]
    edge_pairs = [
        (0, 1), (0, 2), (1, 2), (1, 3), (1, 5),
        (2, 3), (2, 4), (3, 4), (3, 5), (3, 6),
        (4, 7), (5, 6), (5, 8), (6, 7), (6, 8),
        (6, 9), (7, 9), (8, 9),
    ]
    edges = []
    for u, v in edge_pairs:
        dx = nodes[u]["x_km"] - nodes[v]["x_km"]
        dy = nodes[u]["y_km"] - nodes[v]["y_km"]
        # 1.1x road/duct routing factor over straight-line distance.
        dist = round(1.1 * math.hypot(dx, dy), 2)
        edges.append({"u": u, "v": v, "distance_km": dist})

    return _finalize_graph(nodes, edges, source="synthetic_10_node_metro_graph")


def _finalize_graph(nodes: list[dict], edges: list[dict], source: str) -> dict:
    """Compute all-pairs shortest fibre paths (Floyd-Warshall) and coverage radius."""
    n = len(nodes)
    dist_matrix = [[0.0 if i == j else float("inf") for j in range(n)] for i in range(n)]
    for e in edges:
        u, v, w = e["u"], e["v"], e["distance_km"]
        dist_matrix[u][v] = min(dist_matrix[u][v], w)
        dist_matrix[v][u] = min(dist_matrix[v][u], w)

    for k in range(n):
        for i in range(n):
            for j in range(n):
                if dist_matrix[i][k] + dist_matrix[k][j] < dist_matrix[i][j]:
                    dist_matrix[i][j] = dist_matrix[i][k] + dist_matrix[k][j]

    dist_matrix = [[round(val, 4) for val in row] for row in dist_matrix]
    diameter = max(max(row) for row in dist_matrix)
    # Pick k=3 relays and radius so 3 well-placed relays cover all 10 nodes within <= R_cov.
    k_relays = 3
    coverage_radius_km = 22.0 if source == "synthetic_10_node_metro_graph" else round(0.42 * diameter, 2)

    return {
        "source": source,
        "n_nodes": n,
        "n_edges": len(edges),
        "diameter_km": round(diameter, 3),
        "k_relays": k_relays,
        "coverage_radius_km": coverage_radius_km,
        "nodes": nodes,
        "edges": edges,
        "shortest_path_km": dist_matrix,
    }


def build_relay_qubo(graph: dict) -> dict:
    """
    Formulate k-relay placement as an n-variable QUBO:
      min_x  -sum_i |N(i)| x_i
             + 0.75 * sum_{i<j} |N(i) & N(j)| x_i x_j
             + 0.02 * sum_i mean_dist(i) x_i
             + A * (sum_i x_i - k)^2

    where N(i) = {j : shortest_path(i, j) <= R_cov} is the set of sites covered
    by placing a relay at node i, and A enforces picking exactly k relays.
    """
    n = graph["n_nodes"]
    k = graph["k_relays"]
    r_cov = graph["coverage_radius_km"]
    dmat = np.array(graph["shortest_path_km"], dtype=np.float64)

    neighborhoods = [set(int(j) for j in range(n) if dmat[i, j] <= r_cov) for i in range(n)]
    penalty_a = float(max(len(nb) for nb in neighborhoods) + 2)
    overlap_weight = 0.75
    distance_weight = 0.02

    q_mat = np.zeros((n, n), dtype=np.float64)
    for i in range(n):
        mean_d = float(np.mean(dmat[i]))
        # Linear term: coverage reward + distance tie-breaker + A*(1 - 2k)*x_i
        q_mat[i, i] += -len(neighborhoods[i]) + distance_weight * mean_d + penalty_a * (1.0 - 2.0 * k)

    for i in range(n):
        for j in range(i + 1, n):
            overlap = len(neighborhoods[i] & neighborhoods[j])
            # Quadratic term: overlap penalty + 2*A*x_i*x_j
            q_mat[i, j] += overlap_weight * overlap + 2.0 * penalty_a

    c0 = penalty_a * (k ** 2)
    return {
        "n_qubits": n,
        "k_relays": k,
        "coverage_radius_km": r_cov,
        "penalty_A": penalty_a,
        "overlap_weight": overlap_weight,
        "distance_weight": distance_weight,
        "neighborhoods": [sorted(nb) for nb in neighborhoods],
        "Q_matrix": [[round(float(val), 6) for val in row] for row in q_mat],
        "constant_offset": round(float(c0), 6),
    }


def qubo_to_ising(qubo: dict) -> dict:
    """
    Convert upper-triangular QUBO x^T Q x + c0 into diagonal Ising Hamiltonian:
      H_C = c_const + sum_i h_i Z_i + sum_{i<j} J_ij Z_i Z_j
    using x_i = (1 - Z_i) / 2.
    """
    q_mat = np.array(qubo["Q_matrix"], dtype=np.float64)
    n = qubo["n_qubits"]
    c_const = float(qubo["constant_offset"])
    h = np.zeros(n, dtype=np.float64)
    j_mat = np.zeros((n, n), dtype=np.float64)

    for i in range(n):
        q_ii = q_mat[i, i]
        c_const += 0.5 * q_ii
        h[i] += -0.5 * q_ii

    for i in range(n):
        for j in range(i + 1, n):
            q_ij = q_mat[i, j]
            if abs(q_ij) < 1e-12:
                continue
            c_const += 0.25 * q_ij
            h[i] += -0.25 * q_ij
            h[j] += -0.25 * q_ij
            j_mat[i, j] += 0.25 * q_ij

    return {
        "ising_const": round(float(c_const), 6),
        "ising_h": [round(float(v), 6) for v in h],
        "ising_J": [[round(float(v), 6) for v in row] for row in j_mat],
    }


def _evaluate_all_bitstrings(graph: dict, qubo: dict, ising: dict) -> tuple[np.ndarray, np.ndarray]:
    """
    Evaluate QUBO energy E[idx] for all 2^n states (where qubit i is bit (idx >> i) & 1),
    and verify exact equivalence with the Ising Hamiltonian on every single state.
    """
    n = qubo["n_qubits"]
    n_states = 1 << n
    idx = np.arange(n_states, dtype=np.int64)
    # x_bits[s, i] = bit i of integer s (little-endian, matching Qiskit qubit 0 = LSB).
    x_bits = ((idx[:, None] >> np.arange(n)) & 1).astype(np.float64)

    q_mat = np.array(qubo["Q_matrix"], dtype=np.float64)
    c0 = float(qubo["constant_offset"])
    qubo_energies = np.sum((x_bits @ q_mat) * x_bits, axis=1) + c0

    # Verify Ising matches QUBO on all 2^n states.
    z_spins = 1.0 - 2.0 * x_bits
    h_vec = np.array(ising["ising_h"], dtype=np.float64)
    j_mat = np.array(ising["ising_J"], dtype=np.float64)
    c_const = float(ising["ising_const"])
    ising_energies = c_const + z_spins @ h_vec + np.sum((z_spins @ j_mat) * z_spins, axis=1)

    max_diff = float(np.max(np.abs(qubo_energies - ising_energies)))
    assert max_diff < 1e-4, f"QUBO/Ising mismatch: max_diff={max_diff}"

    return x_bits, qubo_energies


def _describe_selection(bitstring_lsb: str, graph: dict, qubo: dict) -> dict:
    """Compute relay list, coverage fraction, and max link length for a bitstring (q0..qn-1)."""
    selected = [i for i, ch in enumerate(bitstring_lsb) if ch == "1"]
    dmat = np.array(graph["shortest_path_km"], dtype=np.float64)
    r_cov = graph["coverage_radius_km"]
    n = graph["n_nodes"]

    if selected:
        nearest_dists = np.min(dmat[:, selected], axis=1)
        covered = [i for i in range(n) if nearest_dists[i] <= r_cov]
        max_link_km = float(np.max(nearest_dists))
        mean_link_km = float(np.mean(nearest_dists))
    else:
        covered = []
        max_link_km = float("inf")
        mean_link_km = float("inf")

    return {
        "bitstring": bitstring_lsb,
        "selected_relays": selected,
        "selected_names": [graph["nodes"][i]["name"] for i in selected],
        "n_relays": len(selected),
        "feasible": len(selected) == qubo["k_relays"],
        "covered_count": len(covered),
        "coverage_fraction": round(len(covered) / n, 6),
        "max_link_length_km": round(max_link_km, 3) if math.isfinite(max_link_km) else None,
        "mean_link_length_km": round(mean_link_km, 3) if math.isfinite(mean_link_km) else None,
    }


def _idx_to_lsb_bitstring(idx: int, n: int) -> str:
    """Format integer state `idx` as q0q1...q_{n-1} (qubit 0 on the left)."""
    return "".join(str((idx >> i) & 1) for i in range(n))


def solve_brute_force(graph: dict, qubo: dict, ising: dict) -> tuple[dict, np.ndarray]:
    """Solve the relay-placement QUBO exactly by evaluating all 2^n bitstrings."""
    t0 = time.perf_counter()
    _, energies = _evaluate_all_bitstrings(graph, qubo, ising)
    n = qubo["n_qubits"]
    e_min = float(np.min(energies))
    e_max = float(np.max(energies))
    opt_indices = [int(i) for i in np.where(np.abs(energies - e_min) < 1e-7)[0]]
    runtime_sec = time.perf_counter() - t0

    best_idx = opt_indices[0]
    best_lsb = _idx_to_lsb_bitstring(best_idx, n)
    desc = _describe_selection(best_lsb, graph, qubo)
    assert desc["feasible"], "Brute-force optimum must pick exactly k relays."

    bf = {
        "n_states_evaluated": 1 << n,
        "E_min": round(e_min, 6),
        "E_max": round(e_max, 6),
        "best_bitstring": best_lsb,
        "optimal_bitstrings": [_idx_to_lsb_bitstring(i, n) for i in opt_indices],
        **desc,
        "runtime_sec": round(runtime_sec, 6),
    }
    return bf, energies


def build_qaoa_circuit(
    n: int,
    h: list[float],
    j_mat: list[list[float]],
    gammas: np.ndarray,
    betas: np.ndarray,
    measure: bool = False,
) -> QuantumCircuit:
    """Build a depth-p QAOA circuit for cost Hamiltonian (h, J) and mixer sum_i X_i."""
    p = len(gammas)
    qc = QuantumCircuit(n)
    qc.h(range(n))

    for layer in range(p):
        g = float(gammas[layer])
        b = float(betas[layer])
        for i in range(n):
            if abs(h[i]) > 1e-12:
                qc.rz(2.0 * g * h[i], i)
        for i in range(n):
            for j in range(i + 1, n):
                if abs(j_mat[i][j]) > 1e-12:
                    qc.rzz(2.0 * g * j_mat[i][j], i, j)
        qc.barrier()
        for i in range(n):
            qc.rx(2.0 * b, i)

    if measure:
        qc.measure_all()
    else:
        qc.save_statevector()
    return qc


def run_qaoa_for_depth(
    p: int,
    graph: dict,
    qubo: dict,
    ising: dict,
    energies: np.ndarray,
    bf: dict,
    shots: int = 4096,
    maxiter: int = 120,
    seed: int = DEFAULT_SEED,
) -> tuple[dict, QuantumCircuit]:
    """
    Run QAOA at depth `p` on Qiskit AerSimulator using COBYLA, then sample `shots` bitstrings.
    """
    t0 = time.perf_counter()
    n = qubo["n_qubits"]
    h = ising["ising_h"]
    j_mat = ising["ising_J"]
    e_min = bf["E_min"]
    e_max = bf["E_max"]
    e_span = e_max - e_min

    sv_sim = AerSimulator(method="statevector")
    shot_sim = AerSimulator()

    def expectation(params: np.ndarray) -> float:
        gammas = params[:p]
        betas = params[p:]
        qc = build_qaoa_circuit(n, h, j_mat, gammas, betas, measure=False)
        res = sv_sim.run(qc).result()
        probs = np.abs(np.asarray(res.get_statevector(qc))) ** 2
        return float(np.dot(probs, energies))

    rng = np.random.default_rng(seed + 50 * p)
    n_starts = 4 if p == 1 else 3
    best_opt = None
    total_fev = 0

    for s_idx in range(n_starts):
        # Deterministic linear-ramp initial guess + small reproducible perturbation.
        g0 = np.linspace(0.05, 0.20, p) + rng.uniform(-0.04, 0.04, size=p)
        b0 = np.linspace(0.35, 0.15, p) + rng.uniform(-0.08, 0.08, size=p)
        x0 = np.concatenate([g0, b0])
        opt = minimize(expectation, x0, method="COBYLA", options={"maxiter": maxiter})
        total_fev += int(opt.nfev)
        if best_opt is None or opt.fun < best_opt.fun:
            best_opt = opt

    assert best_opt is not None
    opt_params = best_opt.x
    opt_gammas = opt_params[:p]
    opt_betas = opt_params[p:]
    expected_energy = float(best_opt.fun)
    expected_approx_ratio = (e_max - expected_energy) / e_span if e_span > 0 else 1.0

    # Sample the optimised circuit with finite shots on AerSimulator.
    sample_qc = build_qaoa_circuit(n, h, j_mat, opt_gammas, opt_betas, measure=True)
    transpiled_qc = transpile(sample_qc, basis_gates=["cx", "rz", "rx", "h"], optimization_level=1)

    counts = shot_sim.run(sample_qc, shots=shots, seed_simulator=seed + p).result().get_counts()

    # Map Qiskit bitstrings ("q_{n-1}...q_0") -> LSB order ("q_0...q_{n-1}") and integer index.
    opt_set = set(bf["optimal_bitstrings"])
    sampled_records = []
    opt_hits = 0

    for qiskit_bs, cnt in counts.items():
        lsb_bs = qiskit_bs[::-1]
        state_idx = int(qiskit_bs, 2)
        en = float(energies[state_idx])
        if lsb_bs in opt_set:
            opt_hits += cnt
        sampled_records.append({
            "bitstring": lsb_bs,
            "count": int(cnt),
            "probability": round(cnt / shots, 6),
            "energy": round(en, 6),
            "approx_ratio": round((e_max - en) / e_span, 6) if e_span > 0 else 1.0,
            **_describe_selection(lsb_bs, graph, qubo),
        })

    by_count = sorted(sampled_records, key=lambda r: (-r["count"], r["energy"]))
    by_energy = sorted(sampled_records, key=lambda r: (r["energy"], -r["count"]))

    most_prob = by_count[0]
    best_sampled = by_energy[0]
    runtime_sec = time.perf_counter() - t0

    gate_counts = dict(transpiled_qc.count_ops())
    cx_count = int(gate_counts.get("cx", 0))
    total_gates = int(sum(v for k, v in gate_counts.items() if k not in ("measure", "barrier")))

    summary = {
        "p": p,
        "optimizer": "COBYLA",
        "n_starts": n_starts,
        "total_nfev": total_fev,
        "shots": shots,
        "optimal_gamma": [round(float(g), 6) for g in opt_gammas],
        "optimal_beta": [round(float(b), 6) for b in opt_betas],
        "qubit_count": n,
        "logical_depth": int(sample_qc.depth()),
        "transpiled_depth": int(transpiled_qc.depth()),
        "cx_count": cx_count,
        "total_gates": total_gates,
        "runtime_sec": round(runtime_sec, 4),
        "expected_energy": round(expected_energy, 6),
        "expected_approx_ratio": round(expected_approx_ratio, 6),
        "optimal_bitstring_sample_prob": round(opt_hits / shots, 6),
        "most_probable_bitstring": most_prob["bitstring"],
        "most_probable_prob": most_prob["probability"],
        "most_probable_energy": most_prob["energy"],
        "most_probable_approx_ratio": most_prob["approx_ratio"],
        "best_sampled_bitstring": best_sampled["bitstring"],
        "best_sampled_energy": best_sampled["energy"],
        "best_sampled_approx_ratio": best_sampled["approx_ratio"],
        "best_sampled_relays": best_sampled["selected_relays"],
        "best_sampled_names": best_sampled["selected_names"],
        "best_sampled_feasible": best_sampled["feasible"],
        "best_sampled_coverage_fraction": best_sampled["coverage_fraction"],
        "best_sampled_max_link_length_km": best_sampled["max_link_length_km"],
        "top_5_bitstrings": [
            {
                "bitstring": r["bitstring"],
                "count": r["count"],
                "probability": r["probability"],
                "energy": r["energy"],
                "selected_relays": r["selected_relays"],
                "feasible": r["feasible"],
            }
            for r in by_count[:5]
        ],
    }
    return summary, sample_qc


def save_qaoa_circuit_svg(qc: QuantumCircuit, out_path: Path) -> None:
    """Save a deterministic SVG diagram of the optimised p=1 QAOA circuit."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fig = qc.draw(output="mpl", fold=32, style=CIRCUIT_STYLE, scale=0.65)
    fig.suptitle(
        f"QAOA Relay Placement Circuit (p=1, {qc.num_qubits} qubits, AerSimulator)",
        fontsize=11,
        fontweight="bold",
        color="#111318",
        y=1.01,
    )
    with matplotlib.rc_context({"svg.hashsalt": "quantaqrious-qaoa-p1"}):
        fig.savefig(out_path, format="svg", bbox_inches="tight", metadata={"Date": None})
    plt.close(fig)


def main() -> None:
    graph = load_or_build_graph()
    qubo = build_relay_qubo(graph)
    ising = qubo_to_ising(qubo)
    bf, energies = solve_brute_force(graph, qubo, ising)

    p1_summary, p1_qc = run_qaoa_for_depth(1, graph, qubo, ising, energies, bf)
    p2_summary, _ = run_qaoa_for_depth(2, graph, qubo, ising, energies, bf)

    best_qaoa = p2_summary if p2_summary["expected_approx_ratio"] >= p1_summary["expected_approx_ratio"] else p1_summary

    svg_path = OUT_DIR / "qaoa_circuit.svg"
    save_qaoa_circuit_svg(p1_qc, svg_path)

    payload = {
        "simulation": True,
        "simulator": "qiskit-aer AerSimulator",
        "qiskit_version": qiskit.__version__,
        "qiskit_aer_version": qiskit_aer.__version__,
        "seed": DEFAULT_SEED,
        "no_speedup_note": (
            "No quantum speedup is claimed. On 10 candidate sites (1,024 states), "
            f"classical brute force finds the exact optimum in {bf['runtime_sec']*1000:.2f} ms, "
            f"whereas simulating QAOA in Aer takes {best_qaoa['runtime_sec']:.2f} s. "
            "This demonstrates QUBO/Ising problem mapping and variational circuit behaviour."
        ),
        "graph": graph,
        "qubo": {**qubo, **ising},
        "brute_force": bf,
        "qaoa_runs": {
            "p1": p1_summary,
            "p2": p2_summary,
        },
        "best_p": best_qaoa["p"],
        "best_bitstring": best_qaoa["best_sampled_bitstring"],
        "approximation_ratio": best_qaoa["best_sampled_approx_ratio"],
        "expected_approximation_ratio": best_qaoa["expected_approx_ratio"],
        "circuit_depth": best_qaoa["transpiled_depth"],
        "logical_circuit_depth": best_qaoa["logical_depth"],
        "qubit_count": best_qaoa["qubit_count"],
        "runtime_sec": best_qaoa["runtime_sec"],
        "circuit_svg": svg_path.name,
    }

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    (OUT_DIR / "qaoa.json").write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")

    print(f"Graph: {graph['source']} ({graph['n_nodes']} nodes, {graph['n_edges']} edges, k={graph['k_relays']}, R_cov={graph['coverage_radius_km']} km)")
    print(f"Brute force: best={bf['best_bitstring']} relays={bf['selected_names']} cov={bf['coverage_fraction']*100:.0f}% max_link={bf['max_link_length_km']} km E={bf['E_min']} ({bf['runtime_sec']*1000:.2f} ms)")
    for label, r in [("QAOA p=1", p1_summary), ("QAOA p=2", p2_summary)]:
        print(
            f"{label}: expected_AR={r['expected_approx_ratio']:.4f} | "
            f"best_sampled={r['best_sampled_bitstring']} (AR={r['best_sampled_approx_ratio']:.4f}, cov={r['best_sampled_coverage_fraction']*100:.0f}%) | "
            f"opt_prob={r['optimal_bitstring_sample_prob']*100:.2f}% | "
            f"depth(log/trans)={r['logical_depth']}/{r['transpiled_depth']} | qubits={r['qubit_count']} | time={r['runtime_sec']:.3f}s"
        )


if __name__ == "__main__":
    main()
