# BB84 & B92 QKD Simulation (`notebook/`)

Reproducible Python **simulation** of BB84 Quantum Key Distribution (with a B92 comparison) built with NumPy and Matplotlib (no Qiskit required).

> **Note:** This is a classical Monte Carlo **simulation**, not quantum hardware.

## How to Run

Requires Python 3 with `numpy` and `matplotlib`.

```bash
cd notebook
python qkd_sim.py
```

Running `python qkd_sim.py` executes the full QBER noise sweep, the sifted key length study, and the BB84 vs B92 comparison using fixed random seeds, prints verification tables to stdout, and writes:

- Raw & summary CSVs to `notebook/results/`
- Plots to `notebook/plots/qber_vs_noise.png` and `notebook/plots/sifted_length_vs_qubits.png`

## Parameters

| Parameter | Default | Meaning |
|---|---|---|
| `n_qubits` | `2000` | Single-photon qubits Alice sends per run |
| `n_runs` | `50` | Independent repeated runs per setting (used for mean and sample std) |
| `noise` | `0.00` to `0.15` (step `0.01`) | Channel bit-flip probability applied independently to received bits |
| `eve_fraction` | `0.0` (no Eve) and `1.0` (full Eve) | Fraction of qubits intercepted and resent by Eve (accepts any value in `[0, 1]`) |
| `qubit_counts` | `200, 500, 1000, 1500, 2000, 3000, 4000, 5000` | Total qubits swept for the sifted key length curve |
| `seed` | `2026` | Fixed root seed for `numpy.random.default_rng` (fully reproducible) |
| `QBER_ABORT_THRESHOLD` | `0.11` (11%) | Standard one-way BB84 security abort line |

## Assumptions

- **Ideal single photons:** Every pulse carries exactly one photon; no multi-photon pulses or photon-number-splitting attacks.
- **No photon loss or detector dark counts:** Every photon sent by Alice reaches Bob and registers a click.
- **Channel noise model:** Independent bit-flip (orthogonal-state flip) with probability $p$.
- **Attack model:** Intercept-resend eavesdropper (Eve) measures a fraction $f$ of qubits in a random Z/X basis and resends the collapsed state.
- **Simulation only:** All quantum measurement probabilities are sampled pseudorandomly in NumPy (`default_rng`), not executed on physical optical hardware.

## Results Summary

### 1. BB84 QBER vs Channel Noise (`2,000` qubits/run, `50` runs/setting, `seed=2026`)

Theory: with no Eve, $\text{QBER} = p$; with Eve fraction $f$, $e = f/4$ and $\text{QBER} = e(1 - p) + (1 - e)p$ (so full Eve gives $25\% + 0.5p$).

| Channel Noise ($p$) | No Eve QBER (mean ± std) | No Eve Theory | Full Eve QBER (mean ± std) | Full Eve Theory |
|---:|---:|---:|---:|---:|
| 0% | 0.00% ± 0.00% | 0.0% | 24.75% ± 1.26% | 25.0% |
| 3% | 2.95% ± 0.54% | 3.0% | 26.60% ± 1.38% | 26.5% |
| 5% | 5.06% ± 0.70% | 5.0% | 27.69% ± 1.38% | 27.5% |
| 10% | 9.81% ± 0.90% | 10.0% | 30.36% ± 1.34% | 30.0% |
| 11% | 10.94% ± 0.89% | 11.0% | 30.40% ± 1.48% | 30.5% |
| 15% | 15.08% ± 1.05% | 15.0% | 32.36% ± 1.60% | 32.5% |

- **Verification checks:** Full Eve at 0% noise = **24.75%** (~25%, PASS); No Eve max deviation from noise across all 16 levels = **0.19%** (PASS).
- Full 16-point summary: `results/bb84_qber_summary.csv` (raw 1,600 runs: `results/bb84_qber_raw.csv`).

### 2. BB84 vs B92 Comparison (`2,000` qubits/run, `50` runs/setting, `seed=2026`)

| Scenario | Protocol | Sifting Rate (mean ± std) | QBER (mean ± std) |
|---|---|---:|---:|
| Ideal (no Eve, 0% noise) | BB84 | 49.92% ± 1.03% | 0.00% ± 0.00% |
| Ideal (no Eve, 0% noise) | B92 | 25.12% ± 1.05% | 0.00% ± 0.00% |
| Noisy (no Eve, 5% noise) | BB84 | 50.06% ± 1.25% | 4.89% ± 0.73% |
| Noisy (no Eve, 5% noise) | B92 | 27.38% ± 1.02% | 9.03% ± 1.39% |
| Full Eve (100% Eve, 0% noise) | BB84 | 50.32% ± 1.00% | 24.92% ± 1.18% |
| Full Eve (100% Eve, 0% noise) | B92 | 37.63% ± 1.03% | 33.30% ± 1.69% |

B92 uses only two non-orthogonal states (`|0>` and `|+>`), which simplifies the transmitter at the cost of half the ideal sifting rate (25% vs 50%) and higher QBER sensitivity to noise and eavesdropping.

### 3. Plots

![BB84 QBER vs Channel Noise](plots/qber_vs_noise.png)

![BB84 Sifted Key Length vs Total Qubits](plots/sifted_length_vs_qubits.png)
