# QAOA Quantum Optimisation for QKD Relay Placement (`notebook/qaoa_relays.md`)

Simulation comparing **exact classical brute force** and **QAOA** (`p = 1` and `p = 2`, `COBYLA`, `qiskit-aer` `AerSimulator`) for placing `k = 3` trusted QKD relays across **10 real central Chennai major-road junctions** extracted from `results/osm/roads.json`.

> **Simulation & No-Speedup Disclaimer:** Every quantum circuit run here is executed on a classical simulator (`qiskit-aer` `AerSimulator`, `seed = 2026`), not physical quantum hardware. **No quantum speedup is claimed:** on 10 qubits (`1,024` states), classical brute force finds the exact global optimum in **0.351 ms**, whereas simulating QAOA in Aer takes **1.70 s (`p=1`)** to **2.37 s (`p=2`)**. This module demonstrates QUBO/Ising problem formulation and variational circuit behaviour on real urban topology.

## How to Rerun

From the repository root (uses `results/osm/roads.json` and `results/osm/meta.json` if present, or falls back to a synthetic 10-node graph):

```bash
python notebook/qaoa_relays.py
```

Outputs written to `results/quantum_opt/`:
- `results/quantum_opt/qaoa.json` — graph, QUBO matrix, Ising coefficients, brute-force optimum, QAOA `p=1` & `p=2` results, approximation ratios, circuit depths, qubit count, and runtimes.
- `results/quantum_opt/qaoa_circuit.svg` — optimised `p = 1` 10-qubit QAOA circuit diagram.

---

## Graph & QUBO Formulation

- **Graph:** 10 major-road intersections (`motorway` / `trunk` / `primary` / `secondary`, degree $\ge 3$) selected via farthest-point spacing across central Chennai (`bbox [13.025, 80.220, 13.100, 80.290]`), connected to their 3 nearest neighbours (`19` edges, `1.15×` duct-routing factor, network diameter `12.17 km`).
- **Objective:** Pick `k = 3` relay sites (`x_i in {0, 1}`) that cover every junction within `R_cov = 5.11 km` while minimising overlap and average fibre distance:
  $$\min_x \; -\sum_i |N_R(i)| x_i + 0.75 \sum_{i < j} |N_R(i) \cap N_R(j)| x_i x_j + 0.02 \sum_i \bar{d}_i x_i + A \left(\sum_i x_i - 3\right)^2$$
  where $A = 12.0$ penalises selecting $\ne 3$ relays.
- **Ising verification:** Verified `max |E_QUBO - E_Ising| < 1e-4` across all `1,024` states before running QAOA.

---

## Results (`results/quantum_opt/qaoa.json`, `seed = 2026`)

Energy bounds across all `1,024` bitstrings: $E_{\min} = -10.40459$, $E_{\max} = 405.165836$.
Approximation ratio is reported as $(E_{\max} - E) / (E_{\max} - E_{\min}) \in [0, 1]$.

| Solver | Qubits | Depth (Logical / Transpiled) | Best / Sampled Bitstring | Relays Chosen | Coverage | Max Link | Energy | Expected AR | Best Sampled AR | Optimal Hit Prob (4,096 shots) | Runtime |
|---|---:|---:|---|---|---:|---:|---:|---:|---:|---:|---:|
| **Brute Force (exact)** | — | — | `0011000010` | `J2_deg3, J3_deg3, J8_deg3` | 100% (10/10) | 3.987 km | `-10.40459` | 1.0000 | — | 100% | **0.351 ms** |
| **QAOA `p=1` (COBYLA, 371 fev)** | 10 | 21 / 55 (90 CX) | `0011000010` | `J2_deg3, J3_deg3, J8_deg3` | 100% (10/10) | 3.987 km | `-10.40459` | 0.8922 | 1.0000 | 0.293% | 1.700 s |
| **QAOA `p=2` (COBYLA, 360 fev)** | 10 | 40 / 108 (180 CX) | `0011000010` | `J2_deg3, J3_deg3, J8_deg3` | 100% (10/10) | 3.987 km | `-10.40459` | 0.9226 | 1.0000 | 0.147% | 2.369 s |

**Honest takeaways:**
1. Going from `p = 1` to `p = 2` improves the variational expectation approximation ratio from **0.8922** to **0.9226**, and pushes the most probable sampled bitstring (`0000101010`, probability `1.42%`) to **AR = 0.9929** (energy `-7.468754`).
2. Both `p = 1` and `p = 2` sample the exact brute-force global optimum (`0011000010`) within `4,096` shots, though at low per-shot probability (`0.29%` / `0.15%`) because the penalty term $A = 12$ spreads weight across multiple near-optimal `k = 3` combinations.
3. Classical brute force is **~4,800× faster** than simulating QAOA `p = 1` at `n = 10` (`0.351 ms` vs `1.70 s`).
