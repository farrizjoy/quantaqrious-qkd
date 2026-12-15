"""
Reproducible BB84 Quantum Key Distribution (QKD) simulation using NumPy.

This script simulates ideal single-photon QKD (no hardware, no photon loss):
- Alice generates random secret bits and encodes each bit in a random basis
  (0 = Z / rectilinear '+', 1 = X / diagonal 'x').
- Optional eavesdropper Eve performs an intercept-resend attack on a chosen
  fraction of the qubits (from 0.0 to 1.0).
- Optional channel noise flips each measured bit with a chosen probability.
- Bob chooses random bases to measure the arriving qubits.
- Alice and Bob sift their keys by keeping only the positions where their
  bases matched, then measure the Quantum Bit Error Rate (QBER).
"""

from __future__ import annotations

import csv
import math
from pathlib import Path

import matplotlib
import numpy as np

# Use a non-interactive backend so plots save cleanly without opening a GUI window.
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

# Standard theoretical security threshold for one-way BB84 (Shor-Preskill bound).
QBER_ABORT_THRESHOLD = 0.11

# Standard E91 angles (in radians) for Alice and Bob, plus Bell / Tsirelson bounds.
DEG = np.pi / 180.0
E91_ALICE_ANGLES = np.array([0.0, 22.5, 45.0]) * DEG
E91_BOB_ANGLES = np.array([22.5, 45.0, 67.5]) * DEG
BELL_CLASSICAL_LIMIT = 2.0
TSIRELSON_BOUND = float(2.0 * np.sqrt(2.0))

# Default study parameters: 0% to 15% noise in 1% steps, 2000 qubits, 50 runs each.
DEFAULT_NOISE_LEVELS = tuple(round(0.01 * i, 2) for i in range(16))
DEFAULT_EVE_FRACTIONS = tuple(round(0.1 * i, 1) for i in range(11))
DEFAULT_QUBIT_COUNTS = (200, 500, 1000, 1500, 2000, 3000, 4000, 5000)
DEFAULT_N_QUBITS = 2000
DEFAULT_N_RUNS = 50
DEFAULT_SEED = 2026

# Site palette from CLAUDE.md for consistent visual style across team deliverables.
COLOR_HONEST = "#1f45d6"  # Cobalt (honest channel / no Eve)
COLOR_EVE = "#d9401e"     # Vermilion (intercept-resend Eve)
COLOR_TEXT = "#111318"    # Primary ink
COLOR_MUTED = "#5b6170"   # Secondary ink / threshold line
COLOR_GRID = "#e3e6ee"    # Hairline grid


def bb84_theoretical_qber(eve_fraction: float, noise: float) -> float:
    """
    Theoretical expected QBER for BB84 with intercept-resend Eve and bit-flip noise.

    - Without noise, Eve causes an error on 1/4 of intercepted sifted bits (e = f / 4).
    - Adding independent bit-flip noise p combines as: Q = e * (1 - p) + (1 - e) * p.
    """
    eve_error = eve_fraction / 4.0
    return eve_error * (1.0 - noise) + (1.0 - eve_error) * noise


def _make_rng(seed: int | np.random.Generator | None) -> np.random.Generator:
    """Return a NumPy random number generator from an integer seed or existing RNG."""
    if isinstance(seed, np.random.Generator):
        return seed
    return np.random.default_rng(seed)


def simulate_bb84(
    n_qubits: int = 2000,
    eve_fraction: float = 0.0,
    noise: float = 0.0,
    seed: int | np.random.Generator | None = None,
) -> dict:
    """
    Run one round of the BB84 QKD protocol.

    Parameters
    ----------
    n_qubits : int
        Number of single-photon qubits Alice sends to Bob.
    eve_fraction : float
        Fraction of qubits intercepted and resent by Eve, between 0.0 and 1.0.
    noise : float
        Channel bit-flip probability applied to Bob's received bits, between 0.0 and 1.0.
    seed : int, numpy.random.Generator, or None
        Fixed random seed (or generator) for reproducible results.

    Returns
    -------
    dict
        Summary metrics and the sifted bit arrays for Alice and Bob.
    """
    if n_qubits <= 0:
        raise ValueError("n_qubits must be a positive integer.")
    if not (0.0 <= eve_fraction <= 1.0):
        raise ValueError("eve_fraction must be between 0.0 and 1.0.")
    if not (0.0 <= noise <= 1.0):
        raise ValueError("noise must be between 0.0 and 1.0.")

    rng = _make_rng(seed)

    # 1. Alice picks random secret bits (0 or 1) and random bases (0 = Z, 1 = X).
    alice_bits = rng.integers(0, 2, size=n_qubits, dtype=np.int8)
    alice_bases = rng.integers(0, 2, size=n_qubits, dtype=np.int8)

    # Track the bit value and basis of the qubit actually traveling toward Bob.
    sent_bits = alice_bits.copy()
    sent_bases = alice_bases.copy()

    # 2. Intercept-resend attack by Eve on a chosen fraction of qubits.
    if eve_fraction > 0.0:
        eve_intercepts = rng.random(n_qubits) < eve_fraction
        eve_bases = rng.integers(0, 2, size=n_qubits, dtype=np.int8)

        # If Eve guesses Alice's basis, she reads Alice's exact bit.
        # If Eve guesses the wrong basis, quantum measurement gives a 50/50 random bit.
        eve_matches_alice = eve_bases == alice_bases
        eve_random_bits = rng.integers(0, 2, size=n_qubits, dtype=np.int8)
        eve_bits = np.where(eve_matches_alice, alice_bits, eve_random_bits)

        # Eve prepares and resends a fresh qubit matching what she measured.
        sent_bits = np.where(eve_intercepts, eve_bits, sent_bits)
        sent_bases = np.where(eve_intercepts, eve_bases, sent_bases)

    # 3. Bob picks random measurement bases (0 = Z, 1 = X) and measures each qubit.
    bob_bases = rng.integers(0, 2, size=n_qubits, dtype=np.int8)
    bob_matches_sent = bob_bases == sent_bases
    bob_random_bits = rng.integers(0, 2, size=n_qubits, dtype=np.int8)
    bob_bits = np.where(bob_matches_sent, sent_bits, bob_random_bits)

    # 4. Channel noise flips each measured bit independently with probability `noise`.
    if noise > 0.0:
        flips = rng.random(n_qubits) < noise
        bob_bits = np.bitwise_xor(bob_bits, flips.astype(np.int8))

    # 5. Sifting: Alice and Bob publicly compare bases and keep only matching positions.
    sift_mask = alice_bases == bob_bases
    alice_sifted = alice_bits[sift_mask]
    bob_sifted = bob_bits[sift_mask]

    sifted_length = int(alice_sifted.size)
    sifting_rate = sifted_length / n_qubits

    # 6. QBER: fraction of sifted bits where Alice and Bob disagree.
    if sifted_length > 0:
        n_errors = int(np.sum(alice_sifted != bob_sifted))
        qber = n_errors / sifted_length
    else:
        n_errors = 0
        qber = float("nan")

    return {
        "n_qubits": n_qubits,
        "eve_fraction": eve_fraction,
        "noise": noise,
        "sifted_length": sifted_length,
        "sifting_rate": sifted_length / n_qubits,
        "n_errors": n_errors,
        "qber": qber,
        "aborted": bool(qber > QBER_ABORT_THRESHOLD) if sifted_length > 0 else True,
        "alice_sifted": alice_sifted,
        "bob_sifted": bob_sifted,
    }


def simulate_b92(
    n_qubits: int = 2000,
    eve_fraction: float = 0.0,
    noise: float = 0.0,
    seed: int | np.random.Generator | None = None,
) -> dict:
    """
    Run one round of the B92 QKD protocol (two non-orthogonal states) for comparison.

    How B92 differs from BB84:
    - Alice uses only two states instead of four: bit 0 -> |0> (Z basis, 0 deg)
      and bit 1 -> |+> (X basis, 45 deg).
    - Bob still measures in a random basis (Z or X), but only keeps "conclusive"
      detections where he gets the orthogonal outcome (|1> in Z means Alice must
      have sent |+> = bit 1; |-> in X means Alice must have sent |0> = bit 0).
    - Because half of the wrong-basis measurements are inconclusive too, B92 has
      an ideal sifting rate of 25% (half of BB84's 50%).
    """
    if n_qubits <= 0:
        raise ValueError("n_qubits must be a positive integer.")
    if not (0.0 <= eve_fraction <= 1.0):
        raise ValueError("eve_fraction must be between 0.0 and 1.0.")
    if not (0.0 <= noise <= 1.0):
        raise ValueError("noise must be between 0.0 and 1.0.")

    rng = _make_rng(seed)

    # 1. Alice encodes bit 0 as |0> (basis 0, state 0) and bit 1 as |+> (basis 1, state 0).
    alice_bits = rng.integers(0, 2, size=n_qubits, dtype=np.int8)
    sent_bases = alice_bits.copy()
    sent_states = np.zeros(n_qubits, dtype=np.int8)

    # 2. Optional intercept-resend Eve measures in a random Z/X basis and resends.
    if eve_fraction > 0.0:
        eve_intercepts = rng.random(n_qubits) < eve_fraction
        eve_bases = rng.integers(0, 2, size=n_qubits, dtype=np.int8)
        eve_random = rng.integers(0, 2, size=n_qubits, dtype=np.int8)
        eve_states = np.where(eve_bases == sent_bases, sent_states, eve_random)

        sent_bases = np.where(eve_intercepts, eve_bases, sent_bases)
        sent_states = np.where(eve_intercepts, eve_states, sent_states)

    # 3. Optional channel noise flips a photon to its orthogonal state with prob `noise`.
    if noise > 0.0:
        flips = rng.random(n_qubits) < noise
        sent_states = np.bitwise_xor(sent_states, flips.astype(np.int8))

    # 4. Bob measures in a random Z (0) or X (1) basis.
    bob_bases = rng.integers(0, 2, size=n_qubits, dtype=np.int8)
    bob_random = rng.integers(0, 2, size=n_qubits, dtype=np.int8)
    bob_outcomes = np.where(bob_bases == sent_bases, sent_states, bob_random)

    # 5. Sifting: keep only conclusive outcomes (outcome == 1).
    #    In Z basis (0), outcome 1 (|1>) rules out |0> -> inferred bit 1.
    #    In X basis (1), outcome 1 (|->) rules out |+> -> inferred bit 0.
    conclusive_mask = bob_outcomes == 1
    alice_sifted = alice_bits[conclusive_mask]
    bob_sifted = (1 - bob_bases[conclusive_mask]).astype(np.int8)

    sifted_length = int(alice_sifted.size)
    sifting_rate = sifted_length / n_qubits
    if sifted_length > 0:
        n_errors = int(np.sum(alice_sifted != bob_sifted))
        qber = n_errors / sifted_length
    else:
        n_errors = 0
        qber = float("nan")

    return {
        "n_qubits": n_qubits,
        "eve_fraction": eve_fraction,
        "noise": noise,
        "sifted_length": sifted_length,
        "sifting_rate": sifting_rate,
        "n_errors": n_errors,
        "qber": qber,
        "alice_sifted": alice_sifted,
        "bob_sifted": bob_sifted,
    }


def _born_measure(
    rng: np.random.Generator, photon_angle: np.ndarray, analyzer_angle: np.ndarray
) -> np.ndarray:
    """Measure linearly polarized photons using Malus's law: P(0) = cos^2(phi - theta)."""
    p_zero = np.cos(photon_angle - analyzer_angle) ** 2
    return (rng.random(photon_angle.shape) >= p_zero).astype(np.int8)


def simulate_e91(
    n_pairs: int = 2000,
    eve_fraction: float = 0.0,
    seed: int | np.random.Generator | None = None,
) -> dict:
    """
    Run one round of the E91 entanglement-based QKD protocol.

    - A source sends entangled |Phi+> pairs to Alice and Bob.
    - Alice picks randomly from {0 deg, 22.5 deg, 45 deg}.
    - Bob picks randomly from {22.5 deg, 45 deg, 67.5 deg}.
    - Matching angles (22.5 deg and 45 deg, 2/9 of pairs) form the raw key.
    - Non-matching CHSH pairs estimate the Bell parameter S:
        S = E(0, 22.5) - E(0, 67.5) + E(45, 22.5) + E(45, 67.5).
      Honest entangled pairs give S ~ 2*sqrt(2) (~2.83); if Eve intercepts and
      measures each pair, entanglement collapses and S drops to <= 2 (~1.41).
    """
    if n_pairs <= 0:
        raise ValueError("n_pairs must be a positive integer.")
    if not (0.0 <= eve_fraction <= 1.0):
        raise ValueError("eve_fraction must be between 0.0 and 1.0.")

    rng = _make_rng(seed)

    # 1. Alice and Bob independently pick one of their 3 measurement angles.
    alice_idx = rng.integers(0, 3, size=n_pairs)
    bob_idx = rng.integers(0, 3, size=n_pairs)
    alice_angles = E91_ALICE_ANGLES[alice_idx]
    bob_angles = E91_BOB_ANGLES[bob_idx]

    # 2. Honest |Phi+> pair: Alice gets a 50/50 bit; Bob's photon collapses to match.
    alice_out = rng.integers(0, 2, size=n_pairs, dtype=np.int8)
    bob_out = _born_measure(rng, alice_angles + alice_out * (90.0 * DEG), bob_angles)

    # 3. Optional Eve measures a fraction of pairs in a random BB84 basis (0 or 45 deg),
    #    breaking entanglement and sending a separable product state to Alice and Bob.
    if eve_fraction > 0.0:
        eve_intercepts = rng.random(n_pairs) < eve_fraction
        eve_angle = (
            rng.integers(0, 2, size=n_pairs) * (45.0 * DEG)
            + rng.integers(0, 2, size=n_pairs) * (90.0 * DEG)
        )
        alice_eve = _born_measure(rng, eve_angle, alice_angles)
        bob_eve = _born_measure(rng, eve_angle, bob_angles)
        alice_out = np.where(eve_intercepts, alice_eve, alice_out)
        bob_out = np.where(eve_intercepts, bob_eve, bob_out)

    # 4. Compute CHSH correlation E(a_i, b_j) = <(+1 if equal else -1)>.
    product = np.where(alice_out == bob_out, 1.0, -1.0)

    def corr(ai: int, bi: int) -> float:
        mask = (alice_idx == ai) & (bob_idx == bi)
        return float(np.mean(product[mask])) if np.any(mask) else 0.0

    chsh_s = corr(0, 0) - corr(0, 2) + corr(2, 0) + corr(2, 2)

    # 5. Matching angles (22.5 deg and 45 deg) produce the sifted key bits.
    key_mask = np.isclose(alice_angles, bob_angles)
    key_length = int(np.sum(key_mask))
    key_rate = key_length / n_pairs
    n_errors = int(np.sum(alice_out[key_mask] != bob_out[key_mask])) if key_length > 0 else 0
    qber = n_errors / key_length if key_length > 0 else float("nan")

    return {
        "n_pairs": n_pairs,
        "eve_fraction": eve_fraction,
        "chsh_s": chsh_s,
        "bell_violated": bool(chsh_s > BELL_CLASSICAL_LIMIT),
        "key_length": key_length,
        "key_rate": key_rate,
        "n_errors": n_errors,
        "qber": qber,
    }


def run_e91_study(
    n_pairs: int = DEFAULT_N_QUBITS,
    n_runs: int = DEFAULT_N_RUNS,
    seed: int = DEFAULT_SEED,
) -> tuple[list[dict], list[dict]]:
    """Run E91 over 50 runs each with No Eve (f=0) and Full Eve (f=1)."""
    raw_rows: list[dict] = []
    summary_rows: list[dict] = []
    ddof = 1 if n_runs > 1 else 0

    for idx, (label, eve_f, s_theory) in enumerate(
        [
            ("No Eve (entangled pairs)", 0.0, TSIRELSON_BOUND),
            ("Full Eve (measured pairs)", 1.0, TSIRELSON_BOUND * 0.5),
        ]
    ):
        rng = np.random.default_rng([seed, 400, idx])
        s_vals = np.empty(n_runs, dtype=np.float64)
        key_rates = np.empty(n_runs, dtype=np.float64)
        qbers = np.empty(n_runs, dtype=np.float64)
        violations = np.empty(n_runs, dtype=np.int8)

        for run_idx in range(n_runs):
            res = simulate_e91(n_pairs=n_pairs, eve_fraction=eve_f, seed=rng)
            s_vals[run_idx] = res["chsh_s"]
            key_rates[run_idx] = res["key_rate"]
            qbers[run_idx] = res["qber"]
            violations[run_idx] = int(res["bell_violated"])
            raw_rows.append(
                {
                    "run": run_idx + 1,
                    "scenario": label,
                    "eve_fraction": eve_f,
                    "n_pairs": n_pairs,
                    "chsh_s": round(res["chsh_s"], 6),
                    "bell_violated": int(res["bell_violated"]),
                    "key_length": res["key_length"],
                    "key_rate": round(res["key_rate"], 6),
                    "qber": round(res["qber"], 6),
                }
            )

        summary_rows.append(
            {
                "scenario": label,
                "eve_fraction": eve_f,
                "n_pairs": n_pairs,
                "n_runs": n_runs,
                "chsh_s_mean": float(np.mean(s_vals)),
                "chsh_s_std": float(np.std(s_vals, ddof=ddof)),
                "chsh_s_theory": float(s_theory),
                "bell_violation_rate": float(np.mean(violations)),
                "key_rate_mean": float(np.mean(key_rates)),
                "key_rate_std": float(np.std(key_rates, ddof=ddof)),
                "qber_mean": float(np.mean(qbers)),
                "qber_std": float(np.std(qbers, ddof=ddof)),
            }
        )

    return raw_rows, summary_rows


def print_e91_summary(summary_rows: list[dict]) -> None:
    """Print the E91 CHSH and key-rate summary table."""
    print(
        f"\nE91 Bell-Test Simulation "
        f"(n_pairs={summary_rows[0]['n_pairs']}, n_runs={summary_rows[0]['n_runs']} per setting)"
    )
    print("-" * 88)
    print(
        f"{'Scenario':28s} | {'CHSH S (mean +/- std)':>22s} | "
        f"{'Theory':>6s} | {'Key Rate':>12s} | {'QBER':>8s}"
    )
    print("-" * 88)
    for r in summary_rows:
        s_str = f"{r['chsh_s_mean']:5.3f} +/- {r['chsh_s_std']:5.3f}"
        kr_str = f"{r['key_rate_mean']*100:5.2f}%"
        q_str = f"{r['qber_mean']*100:5.2f}%"
        print(
            f"{r['scenario']:28s} | {s_str:>22s} | "
            f"{r['chsh_s_theory']:6.2f} | {kr_str:>12s} | {q_str:>8s}"
        )
    print("-" * 88)


def plot_e91_chsh(raw_rows: list[dict], summary_rows: list[dict], output_path: Path) -> None:
    """
    Save a PNG plot comparing E91 CHSH S values over 50 runs for No Eve vs Full Eve,
    showing the classical Bell limit (S = 2) and quantum Tsirelson bound (S = 2*sqrt(2)).
    """
    output_path.parent.mkdir(parents=True, exist_ok=True)
    n_pairs = summary_rows[0]["n_pairs"]
    n_runs = summary_rows[0]["n_runs"]

    no_eve_s = [r["chsh_s"] for r in raw_rows if r["eve_fraction"] == 0.0]
    full_eve_s = [r["chsh_s"] for r in raw_rows if r["eve_fraction"] == 1.0]
    s0 = next(r for r in summary_rows if r["eve_fraction"] == 0.0)
    s1 = next(r for r in summary_rows if r["eve_fraction"] == 1.0)

    jitter_rng = np.random.default_rng(7)
    x0 = np.zeros(len(no_eve_s)) + jitter_rng.uniform(-0.14, 0.14, size=len(no_eve_s))
    x1 = np.ones(len(full_eve_s)) + jitter_rng.uniform(-0.14, 0.14, size=len(full_eve_s))

    fig, ax = plt.subplots(figsize=(8.2, 5.2), dpi=200)
    fig.patch.set_facecolor("#ffffff")
    _style_axes(ax)

    # Individual run dots (50 runs per scenario).
    ax.scatter(x0, no_eve_s, color=COLOR_HONEST, alpha=0.28, s=26, zorder=2)
    ax.scatter(x1, full_eve_s, color=COLOR_EVE, alpha=0.28, s=26, zorder=2)

    # Mean +/- 1 std markers on top.
    ax.errorbar(
        [0],
        [s0["chsh_s_mean"]],
        yerr=[s0["chsh_s_std"]],
        color=COLOR_HONEST,
        marker="o",
        markersize=8,
        linewidth=2.2,
        capsize=6,
        zorder=4,
        label=f"No Eve: S = {s0['chsh_s_mean']:.2f} +/- {s0['chsh_s_std']:.2f} (key rate {s0['key_rate_mean']*100:.1f}%)",
    )
    ax.errorbar(
        [1],
        [s1["chsh_s_mean"]],
        yerr=[s1["chsh_s_std"]],
        color=COLOR_EVE,
        marker="s",
        markersize=8,
        linewidth=2.2,
        capsize=6,
        zorder=4,
        label=f"Full Eve: S = {s1['chsh_s_mean']:.2f} +/- {s1['chsh_s_std']:.2f} (key rate {s1['key_rate_mean']*100:.1f}%)",
    )

    # Reference lines: Classical Bell limit (S = 2) and Quantum Tsirelson bound (2*sqrt(2)).
    ax.axhline(
        BELL_CLASSICAL_LIMIT,
        color=COLOR_MUTED,
        linestyle="--",
        linewidth=1.6,
        label="Classical Bell limit (S = 2.00)",
    )
    ax.axhline(
        TSIRELSON_BOUND,
        color=COLOR_HONEST,
        linestyle=":",
        linewidth=1.4,
        alpha=0.75,
        label=f"Quantum Tsirelson bound (2*sqrt(2) = {TSIRELSON_BOUND:.2f})",
    )
    ax.text(
        0.5,
        BELL_CLASSICAL_LIMIT + 0.06,
        "Bell inequality violated (S > 2) -> secure entanglement",
        color=COLOR_MUTED,
        fontsize=9.0,
        ha="center",
    )

    ax.set_xticks([0, 1])
    ax.set_xticklabels(["No Eve\n(Entangled |Phi+> pairs)", "Full Eve\n(Intercept-resend on pairs)"], fontsize=10.5)
    ax.set_xlim(-0.5, 1.5)
    ax.set_ylim(0.8, 3.25)
    ax.set_ylabel("CHSH Bell parameter S", color=COLOR_TEXT, fontsize=11)
    ax.set_title(
        f"E91 Simulation: CHSH Parameter S Over {n_runs} Runs ({n_pairs:,} pairs/run)",
        color=COLOR_TEXT,
        fontsize=12.0,
        fontweight="bold",
        pad=12,
    )
    ax.legend(loc="lower left", frameon=True, facecolor="#ffffff", edgecolor=COLOR_GRID, fontsize=9.0)

    fig.tight_layout()
    fig.savefig(output_path, dpi=200)
    plt.close(fig)


def _chi2_survival(chi2_stat: float, df: int) -> float:
    """
    Right-tail p-value P(Chi2_df >= chi2_stat) using the regularized upper
    incomplete gamma function Q(df / 2, chi2_stat / 2), with no scipy dependency.
    """
    if chi2_stat <= 0.0:
        return 1.0
    a = df / 2.0
    x = chi2_stat / 2.0
    log_prefactor = a * math.log(x) - x - math.lgamma(a)

    # Series expansion for lower gamma P(a, x) when x < a + 1, else Lentz continued fraction for Q(a, x).
    if x < a + 1.0:
        term = 1.0 / a
        total = term
        n = 1
        while abs(term) > 1e-14 * abs(total) and n < 1000:
            term *= x / (a + n)
            total += term
            n += 1
        p_lower = total * math.exp(log_prefactor)
        return max(0.0, min(1.0, 1.0 - p_lower))

    tiny = 1e-30
    b = x + 1.0 - a
    c = 1.0 / tiny
    d = 1.0 / b
    h = d
    for i in range(1, 1000):
        an = -i * (i - a)
        b += 2.0
        d = an * d + b
        if abs(d) < tiny:
            d = tiny
        c = b + an / c
        if abs(c) < tiny:
            c = tiny
        d = 1.0 / d
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < 1e-14:
            break
    return max(0.0, min(1.0, math.exp(log_prefactor) * h))


def simulate_qrng(
    n_bits: int = 100_000,
    seed: int | np.random.Generator | None = DEFAULT_SEED,
) -> np.ndarray:
    """
    Simulate a Quantum Random Number Generator (QRNG) by preparing |+> (45 deg)
    photons and measuring them in the Z basis (0 deg).

    By the Born rule, P(0) = cos^2(45 deg) = 0.5 and P(1) = sin^2(45 deg) = 0.5.
    (Note: simulated via NumPy PRNG, not physical quantum hardware.)
    """
    if n_bits <= 0:
        raise ValueError("n_bits must be a positive integer.")
    rng = _make_rng(seed)
    plus_angles = np.full(n_bits, 45.0 * DEG)
    z_basis = np.zeros(n_bits)
    return _born_measure(rng, plus_angles, z_basis)


def run_qrng_tests(
    n_bits: int = 100_000,
    seed: int = DEFAULT_SEED,
    alpha: float = 0.01,
) -> tuple[np.ndarray, list[dict]]:
    """
    Generate `n_bits` simulated QRNG bits and run four standard randomness tests:
    1. Frequency (monobit) test
    2. Runs test
    3. Chi-square test on non-overlapping 4-bit blocks (16 bins, df = 15)
    4. Autocorrelation test at lag 1
    """
    bits = simulate_qrng(n_bits=n_bits, seed=np.random.default_rng([seed, 500]))
    n = int(bits.size)

    # 1. Frequency (monobit) test (NIST SP 800-22 s2.1).
    ones = int(np.sum(bits))
    pi = ones / n
    s_n = 2 * ones - n
    z_mono = abs(s_n) / math.sqrt(n)
    p_mono = math.erfc(z_mono / math.sqrt(2.0))

    # 2. Runs test (NIST SP 800-22 s2.3).
    n_runs = int(1 + np.sum(bits[1:] != bits[:-1]))
    expected_runs = 2.0 * n * pi * (1.0 - pi)
    denom_runs = 2.0 * math.sqrt(2.0 * n) * pi * (1.0 - pi)
    p_runs = math.erfc(abs(n_runs - expected_runs) / denom_runs) if denom_runs > 0 else 0.0
    z_runs = abs(n_runs - expected_runs) / (2.0 * math.sqrt(n) * pi * (1.0 - pi)) if denom_runs > 0 else 0.0

    # 3. Chi-square test on non-overlapping 4-bit blocks (nibbles 0..15).
    n_blocks = n // 4
    blocks = bits[: n_blocks * 4].reshape(n_blocks, 4)
    nibbles = blocks[:, 0] * 8 + blocks[:, 1] * 4 + blocks[:, 2] * 2 + blocks[:, 3]
    counts = np.bincount(nibbles, minlength=16)
    expected_count = n_blocks / 16.0
    chi2_stat = float(np.sum(((counts - expected_count) ** 2) / expected_count))
    p_chi2 = _chi2_survival(chi2_stat, df=15)

    # 4. Autocorrelation at lag 1.
    pm = (2 * bits.astype(np.int8)) - 1
    lag1_sum = int(np.sum(pm[:-1] * pm[1:]))
    r1 = lag1_sum / (n - 1)
    z_auto = abs(lag1_sum) / math.sqrt(n - 1)
    p_auto = math.erfc(z_auto / math.sqrt(2.0))

    rows = [
        {
            "test": "Frequency (monobit)",
            "n_bits": n,
            "statistic_name": "z",
            "statistic": round(z_mono, 6),
            "detail": f"ones={ones} ({pi*100:.3f}%)",
            "p_value": round(p_mono, 6),
            "alpha": alpha,
            "passed": int(p_mono >= alpha),
        },
        {
            "test": "Runs test",
            "n_bits": n,
            "statistic_name": "z",
            "statistic": round(z_runs, 6),
            "detail": f"runs={n_runs} (exp={expected_runs:.1f})",
            "p_value": round(p_runs, 6),
            "alpha": alpha,
            "passed": int(p_runs >= alpha),
        },
        {
            "test": "Chi-square (4-bit blocks)",
            "n_bits": n,
            "statistic_name": "chi2 (df=15)",
            "statistic": round(chi2_stat, 6),
            "detail": f"blocks={n_blocks} (exp={expected_count:.1f}/bin)",
            "p_value": round(p_chi2, 6),
            "alpha": alpha,
            "passed": int(p_chi2 >= alpha),
        },
        {
            "test": "Autocorrelation (lag 1)",
            "n_bits": n,
            "statistic_name": "r1",
            "statistic": round(r1, 6),
            "detail": f"r1={r1:+.5f}, z={z_auto:.3f}",
            "p_value": round(p_auto, 6),
            "alpha": alpha,
            "passed": int(p_auto >= alpha),
        },
    ]
    return bits, rows


def print_qrng_tests(rows: list[dict]) -> None:
    """Print the 4-test QRNG statistical summary table."""
    print(f"\nSimulated QRNG Statistical Tests (|+> measured in Z, n_bits={rows[0]['n_bits']:,})")
    print("-" * 88)
    print(f"{'Test':26s} | {'Statistic':>14s} | {'p-value':>9s} | {'Result':>6s} | Detail")
    print("-" * 88)
    for r in rows:
        status = "PASS" if r["passed"] else "FAIL"
        print(
            f"{r['test']:26s} | {r['statistic']:14.5f} | "
            f"{r['p_value']:9.4f} | {status:>6s} | {r['detail']}"
        )
    print("-" * 88)


def _text_to_bits(text: str) -> np.ndarray:
    """Convert an ASCII/UTF-8 string into an array of 0/1 bits."""
    raw_bytes = np.frombuffer(text.encode("utf-8"), dtype=np.uint8)
    return np.unpackbits(raw_bytes).astype(np.int8)


def _bits_to_text(bits: np.ndarray) -> str:
    """Convert an array of 0/1 bits (multiple of 8) back into a UTF-8 string."""
    packed = np.packbits(bits.astype(np.uint8))
    return bytes(packed.tolist()).decode("utf-8", errors="replace")


def simulate_trusted_node_network(
    command: str = "LINE-A: TORQUE=42Nm; START ASSEMBLY",
    n_qubits_per_link: int = 2000,
    link_noise: float = 0.02,
    eve_on_body_shop: bool = True,
    seed: int = DEFAULT_SEED,
) -> dict:
    """
    Simulate a factory trusted-node QKD network with two 2-hop relay routes:
      - Primary route: Control Room -> Body Shop relay -> Final Assembly
      - Backup route:  Control Room -> Paint Shop relay -> Final Assembly

    On each link we run BB84 and check whether QBER <= 11%. If a link passes,
    small channel errors (~2%) are reconciled (ideal error correction) so both
    ends hold a matching key. At the relay, the node XOR-forwards the key:
      mask = k1 XOR k2  (sent publicly)
      Final Assembly recovers k1 = mask XOR k2 = (k1 XOR k2) XOR k2.
    Control Room then encrypts `command` with k1 (one-time pad).

    TRUSTED-RELAY ASSUMPTION (plain language):
    Because the relay holds both k1 and k2 in plaintext to compute k1 XOR k2,
    the relay room itself must be physically trusted and secure. Quantum physics
    protects the optical fibres between rooms against eavesdroppers like Eve,
    not a compromised relay node.
    """
    msg_bits = _text_to_bits(command)
    key_len = int(msg_bits.size)

    # Define the 4 fibre links in the factory digital twin.
    link_specs = [
        ("Primary (Body Shop)", "Control Room -> Body Shop", 1.0 if eve_on_body_shop else 0.0),
        ("Primary (Body Shop)", "Body Shop -> Final Assembly", 0.0),
        ("Backup (Paint Shop)", "Control Room -> Paint Shop", 0.0),
        ("Backup (Paint Shop)", "Paint Shop -> Final Assembly", 0.0),
    ]

    link_results: list[dict] = []
    route_keys: dict[str, list[np.ndarray | None]] = {
        "Primary (Body Shop)": [],
        "Backup (Paint Shop)": [],
    }
    route_ok: dict[str, bool] = {
        "Primary (Body Shop)": True,
        "Backup (Paint Shop)": True,
    }

    for idx, (route_name, link_name, eve_f) in enumerate(link_specs):
        link_rng = np.random.default_rng([seed, 600, int(eve_on_body_shop), idx])
        res = simulate_bb84(
            n_qubits=n_qubits_per_link,
            eve_fraction=eve_f,
            noise=link_noise,
            seed=link_rng,
        )
        aborted = res["aborted"] or (res["sifted_length"] < key_len)
        status = "ABORTED (QBER > 11%)" if aborted else "OK"

        if aborted:
            route_ok[route_name] = False
            route_keys[route_name].append(None)
        else:
            # Ideal error reconciliation on links that passed the 11% QBER check:
            # both link endpoints now share the clean key slice of length `key_len`.
            route_keys[route_name].append(res["alice_sifted"][:key_len].copy())

        link_results.append(
            {
                "scenario": "Eve taps Body Shop fibre" if eve_on_body_shop else "Normal (no Eve)",
                "route": route_name,
                "link": link_name,
                "eve_fraction": eve_f,
                "noise": link_noise,
                "n_qubits": n_qubits_per_link,
                "sifted_length": res["sifted_length"],
                "qber": round(res["qber"], 6),
                "aborted": int(aborted),
                "status": status,
            }
        )

    # Choose the primary route if both hops are safe; otherwise re-route via Paint Shop.
    selected_route = None
    if route_ok["Primary (Body Shop)"]:
        selected_route = "Primary (Body Shop)"
    elif route_ok["Backup (Paint Shop)"]:
        selected_route = "Backup (Paint Shop)"

    rerouted = bool(not route_ok["Primary (Body Shop)"] and selected_route == "Backup (Paint Shop)")

    if selected_route is not None:
        k1, k2 = route_keys[selected_route]
        assert k1 is not None and k2 is not None
        # Trusted relay broadcasts mask = k1 XOR k2 publicly; Final Assembly recovers k1.
        xor_mask = np.bitwise_xor(k1, k2)
        recovered_k1 = np.bitwise_xor(xor_mask, k2)
        # Control Room encrypts the command with one-time pad k1; Final Assembly decrypts.
        ciphertext = np.bitwise_xor(msg_bits, k1)
        decrypted_bits = np.bitwise_xor(ciphertext, recovered_k1)
        decrypted_command = _bits_to_text(decrypted_bits)
        delivered_exact = bool(decrypted_command == command and np.array_equal(k1, recovered_k1))
    else:
        decrypted_command = ""
        delivered_exact = False

    for row in link_results:
        row["selected_route"] = selected_route or "NONE"
        row["rerouted"] = int(rerouted)
        row["message_delivered"] = int(delivered_exact)

    return {
        "scenario": "Eve taps Body Shop fibre" if eve_on_body_shop else "Normal (no Eve)",
        "command": command,
        "key_bits_used": key_len,
        "links": link_results,
        "selected_route": selected_route,
        "rerouted": rerouted,
        "decrypted_command": decrypted_command,
        "delivered_exact": delivered_exact,
        "trusted_relay_assumption": (
            "The relay node (Body Shop or Paint Shop) holds both hop keys k1 and k2 "
            "in plaintext to compute k1 XOR k2, so the relay itself must be physically "
            "trusted; QKD protects the optical fibres between nodes against eavesdropping."
        ),
    }


def print_trusted_node_report(normal_res: dict, attack_res: dict) -> None:
    """Print the factory trusted-node network link QBERs, rerouting, and assumption."""
    print("\nTrusted-Node Factory Network Simulation (2% link noise, 2,000 qubits/link)")
    print("-" * 92)
    print(f"{'Scenario':25s} | {'Link':30s} | {'QBER':>7s} | {'Status'}")
    print("-" * 92)
    for res in (normal_res, attack_res):
        for link in res["links"]:
            print(
                f"{link['scenario']:25s} | {link['link']:30s} | "
                f"{link['qber']*100:6.2f}% | {link['status']}"
            )
        print(
            f"  -> Route selected: {res['selected_route']} | "
            f"Rerouted: {'YES' if res['rerouted'] else 'NO'} | "
            f"Command decrypted exactly: {'YES' if res['delivered_exact'] else 'NO'} "
            f"(\"{res['decrypted_command']}\")"
        )
        print("-" * 92)
    print(f"Trusted-relay assumption: {attack_res['trusted_relay_assumption']}")


def plot_trusted_node_qber(attack_res: dict, output_path: Path) -> None:
    """
    Save a horizontal bar chart showing QBER on each factory fibre link when Eve
    taps the Body Shop link (>11% -> aborted) vs the safe Paint Shop reroute (<11%).
    """
    output_path.parent.mkdir(parents=True, exist_ok=True)
    links = attack_res["links"]
    labels = [r["link"] for r in links]
    qbers = [r["qber"] * 100 for r in links]
    colors = [COLOR_EVE if r["aborted"] else COLOR_HONEST for r in links]

    fig, ax = plt.subplots(figsize=(8.6, 4.4), dpi=200)
    fig.patch.set_facecolor("#ffffff")
    _style_axes(ax)

    y_pos = np.arange(len(labels))
    bars = ax.barh(y_pos, qbers, color=colors, height=0.55)
    ax.axvline(
        QBER_ABORT_THRESHOLD * 100,
        color=COLOR_MUTED,
        linestyle="--",
        linewidth=1.6,
        label="11% QBER abort threshold",
    )

    for bar, r in zip(bars, links):
        tag = "ABORT (Eve detected)" if r["aborted"] else "OK"
        ax.text(
            bar.get_width() + 0.6,
            bar.get_y() + bar.get_height() / 2.0,
            f"{r['qber']*100:.2f}% — {tag}",
            va="center",
            color=COLOR_EVE if r["aborted"] else COLOR_TEXT,
            fontsize=9.5,
            fontweight="bold" if r["aborted"] else "normal",
        )

    ax.set_yticks(y_pos)
    ax.set_yticklabels(labels, fontsize=10)
    ax.invert_yaxis()
    ax.set_xlim(0, 46)
    ax.set_xlabel("Link QBER (%)", color=COLOR_TEXT, fontsize=11)
    ax.set_title(
        "Trusted-Node Factory Simulation: Eve Tap Triggers Paint Shop Reroute",
        color=COLOR_TEXT,
        fontsize=11.5,
        fontweight="bold",
        pad=12,
    )
    ax.legend(loc="lower right", frameon=True, facecolor="#ffffff", edgecolor=COLOR_GRID, fontsize=9.5)

    fig.tight_layout()
    fig.savefig(output_path, dpi=200)
    plt.close(fig)


def simulate_bb84_qiskit(
    n_qubits: int = 200,
    eve_fraction: float = 0.0,
    seed: int = DEFAULT_SEED,
) -> dict:
    """
    Simulate BB84 using actual 1-qubit Qiskit circuits on AerSimulator
    (with mid-circuit measurement when Eve intercepts and resends).

    Used to cross-check our pure-NumPy BB84 simulation against a gate-level
    quantum circuit simulator (still a classical simulation, not real hardware).
    """
    from qiskit import QuantumCircuit
    from qiskit_aer import AerSimulator

    rng = np.random.default_rng(seed)
    alice_bits = rng.integers(0, 2, size=n_qubits, dtype=np.int8)
    alice_bases = rng.integers(0, 2, size=n_qubits, dtype=np.int8)
    bob_bases = rng.integers(0, 2, size=n_qubits, dtype=np.int8)
    eve_intercepts = rng.random(n_qubits) < eve_fraction if eve_fraction > 0.0 else np.zeros(n_qubits, dtype=bool)
    eve_bases = rng.integers(0, 2, size=n_qubits, dtype=np.int8)

    circuits = []
    for i in range(n_qubits):
        # 1 qubit, 2 classical bits: c[0] for Eve's mid-circuit collapse, c[1] for Bob.
        qc = QuantumCircuit(1, 2)

        # 1. Alice prepares her bit in Z (0) or X (1) basis.
        if alice_bits[i] == 1:
            qc.x(0)
        if alice_bases[i] == 1:
            qc.h(0)

        # 2. Optional Eve measures in her chosen basis and resends the collapsed state.
        if eve_intercepts[i]:
            if eve_bases[i] == 1:
                qc.h(0)
            qc.measure(0, 0)
            if eve_bases[i] == 1:
                qc.h(0)

        # 3. Bob rotates into his measurement basis and reads classical bit c[1].
        if bob_bases[i] == 1:
            qc.h(0)
        qc.measure(0, 1)
        circuits.append(qc)

    backend = AerSimulator(seed_simulator=seed)
    job = backend.run(circuits, shots=1)
    result = job.result()

    # Qiskit bitstrings are big-endian ("c[1]c[0]"), so index 0 is Bob's measurement c[1].
    bob_bits = np.empty(n_qubits, dtype=np.int8)
    for i in range(n_qubits):
        bitstring = next(iter(result.get_counts(i).keys()))
        bob_bits[i] = int(bitstring[0])

    sift_mask = alice_bases == bob_bases
    alice_sifted = alice_bits[sift_mask]
    bob_sifted = bob_bits[sift_mask]
    sifted_length = int(alice_sifted.size)
    n_errors = int(np.sum(alice_sifted != bob_sifted)) if sifted_length > 0 else 0
    qber = n_errors / sifted_length if sifted_length > 0 else float("nan")

    return {
        "n_qubits": n_qubits,
        "eve_fraction": eve_fraction,
        "sifted_length": sifted_length,
        "sifting_rate": sifted_length / n_qubits,
        "n_errors": n_errors,
        "qber": qber,
        "aborted": bool(qber > QBER_ABORT_THRESHOLD) if sifted_length > 0 else True,
    }


def run_qiskit_crosscheck(
    n_qubits: int = 200,
    seed: int = DEFAULT_SEED,
) -> list[dict]:
    """
    Compare Qiskit AerSimulator circuit BB84 against NumPy BB84 for `n_qubits`
    both without Eve (f=0.0) and with full Eve (f=1.0).
    """
    rows: list[dict] = []
    for idx, (label, eve_f) in enumerate(
        [
            ("No Eve (f = 0.0, 0% noise)", 0.0),
            ("Full Eve (f = 1.0, 0% noise)", 1.0),
        ]
    ):
        run_seed = seed + 700 + idx
        qk = simulate_bb84_qiskit(n_qubits=n_qubits, eve_fraction=eve_f, seed=run_seed)
        np_res = simulate_bb84(n_qubits=n_qubits, eve_fraction=eve_f, noise=0.0, seed=run_seed)
        theory = bb84_theoretical_qber(eve_f, 0.0)

        rows.append(
            {
                "scenario": label,
                "n_qubits": n_qubits,
                "eve_fraction": eve_f,
                "qiskit_sifted": qk["sifted_length"],
                "qiskit_qber": round(qk["qber"], 6),
                "numpy_sifted": np_res["sifted_length"],
                "numpy_qber": round(np_res["qber"], 6),
                "theory_qber": theory,
                "qber_diff_abs": round(abs(qk["qber"] - np_res["qber"]), 6),
            }
        )
    return rows


def print_qiskit_crosscheck(rows: list[dict]) -> None:
    """Print the Qiskit Aer vs NumPy BB84 cross-check table."""
    print(f"\nQiskit Aer vs NumPy BB84 Cross-Check (n_qubits={rows[0]['n_qubits']} per run)")
    print("-" * 88)
    print(
        f"{'Scenario':30s} | {'Qiskit QBER':>12s} | {'NumPy QBER':>11s} | "
        f"{'Theory':>7s} | {'Sifted (Qk/Np)':>14s}"
    )
    print("-" * 88)
    for r in rows:
        print(
            f"{r['scenario']:30s} | {r['qiskit_qber']*100:11.2f}% | "
            f"{r['numpy_qber']*100:10.2f}% | {r['theory_qber']*100:6.1f}% | "
            f"{r['qiskit_sifted']:>6d} / {r['numpy_sifted']:<5d}"
        )
    print("-" * 88)


def run_bb84_vs_b92_comparison(
    n_qubits: int = DEFAULT_N_QUBITS,
    n_runs: int = DEFAULT_N_RUNS,
    seed: int = DEFAULT_SEED,
) -> list[dict]:
    """Compare BB84 and B92 sifting rates and QBER across three standard scenarios."""
    scenarios = [
        ("Ideal (no Eve, 0% noise)", 0.0, 0.0),
        ("Noisy (no Eve, 5% noise)", 0.0, 0.05),
        ("Full Eve (100% Eve, 0% noise)", 1.0, 0.0),
    ]
    rows: list[dict] = []
    ddof = 1 if n_runs > 1 else 0

    for sc_idx, (label, eve_f, p_noise) in enumerate(scenarios):
        for proto_idx, (proto_name, fn) in enumerate(
            [("BB84", simulate_bb84), ("B92", simulate_b92)]
        ):
            rng = np.random.default_rng([seed, 200, sc_idx, proto_idx])
            sift_rates = np.empty(n_runs, dtype=np.float64)
            qbers = np.empty(n_runs, dtype=np.float64)
            sifted_lens = np.empty(n_runs, dtype=np.int64)

            for i in range(n_runs):
                res = fn(n_qubits=n_qubits, eve_fraction=eve_f, noise=p_noise, seed=rng)
                sift_rates[i] = res["sifting_rate"]
                qbers[i] = res["qber"]
                sifted_lens[i] = res["sifted_length"]

            rows.append(
                {
                    "scenario": label,
                    "protocol": proto_name,
                    "eve_fraction": eve_f,
                    "noise": p_noise,
                    "n_qubits": n_qubits,
                    "n_runs": n_runs,
                    "sifting_rate_mean": float(np.mean(sift_rates)),
                    "sifting_rate_std": float(np.std(sift_rates, ddof=ddof)),
                    "sifted_length_mean": float(np.mean(sifted_lens)),
                    "qber_mean": float(np.mean(qbers)),
                    "qber_std": float(np.std(qbers, ddof=ddof)),
                }
            )

    return rows


def print_bb84_vs_b92(rows: list[dict]) -> None:
    """Print a compact comparison table of BB84 vs B92 sifting rate and QBER."""
    print(
        f"\nBB84 vs B92 Comparison "
        f"(n_qubits={rows[0]['n_qubits']}, n_runs={rows[0]['n_runs']} per setting)"
    )
    print("-" * 82)
    print(
        f"{'Scenario':30s} | {'Protocol':>8s} | "
        f"{'Sifting Rate (mean +/- std)':>27s} | {'QBER (mean +/- std)':>19s}"
    )
    print("-" * 82)
    for r in rows:
        sift_str = f"{r['sifting_rate_mean']*100:5.2f}% +/- {r['sifting_rate_std']*100:4.2f}%"
        qber_str = f"{r['qber_mean']*100:5.2f}% +/- {r['qber_std']*100:4.2f}%"
        print(f"{r['scenario']:30s} | {r['protocol']:>8s} | {sift_str:>27s} | {qber_str:>19s}")
    print("-" * 82)


def run_qber_study(
    noise_levels: tuple[float, ...] | list[float] = DEFAULT_NOISE_LEVELS,
    eve_fractions: tuple[float, ...] | list[float] = (0.0, 1.0),
    n_qubits: int = DEFAULT_N_QUBITS,
    n_runs: int = DEFAULT_N_RUNS,
    seed: int = DEFAULT_SEED,
) -> tuple[list[dict], list[dict]]:
    """
    Sweep channel noise with and without Eve across repeated BB84 runs.

    Each (eve_fraction, noise) pair gets its own reproducible random stream
    derived from `seed`, so results are identical across machines and runs.

    Returns
    -------
    raw_rows : list[dict]
        One record per individual simulation run.
    summary_rows : list[dict]
        Mean, sample standard deviation, and theoretical QBER per setting.
    """
    raw_rows: list[dict] = []
    summary_rows: list[dict] = []

    for eve_idx, eve_fraction in enumerate(eve_fractions):
        for noise_idx, noise in enumerate(noise_levels):
            # Derive an independent deterministic generator for this setting.
            setting_rng = np.random.default_rng([seed, eve_idx, noise_idx])

            qbers = np.empty(n_runs, dtype=np.float64)
            sifted_lengths = np.empty(n_runs, dtype=np.int64)
            aborts = np.empty(n_runs, dtype=np.int8)

            for run_idx in range(n_runs):
                res = simulate_bb84(
                    n_qubits=n_qubits,
                    eve_fraction=float(eve_fraction),
                    noise=float(noise),
                    seed=setting_rng,
                )
                qbers[run_idx] = res["qber"]
                sifted_lengths[run_idx] = res["sifted_length"]
                aborts[run_idx] = int(res["aborted"])

                raw_rows.append(
                    {
                        "run": run_idx + 1,
                        "eve_fraction": float(eve_fraction),
                        "noise": float(noise),
                        "n_qubits": n_qubits,
                        "sifted_length": res["sifted_length"],
                        "sifting_rate": round(res["sifting_rate"], 6),
                        "n_errors": res["n_errors"],
                        "qber": round(res["qber"], 6),
                        "aborted": int(res["aborted"]),
                    }
                )

            ddof = 1 if n_runs > 1 else 0
            summary_rows.append(
                {
                    "eve_fraction": float(eve_fraction),
                    "noise": float(noise),
                    "n_qubits": n_qubits,
                    "n_runs": n_runs,
                    "qber_mean": float(np.mean(qbers)),
                    "qber_std": float(np.std(qbers, ddof=ddof)),
                    "qber_theory": bb84_theoretical_qber(float(eve_fraction), float(noise)),
                    "sifted_mean": float(np.mean(sifted_lengths)),
                    "sifted_std": float(np.std(sifted_lengths, ddof=ddof)),
                    "abort_rate": float(np.mean(aborts)),
                }
            )

    return raw_rows, summary_rows


def run_eve_sweep(
    eve_fractions: tuple[float, ...] | list[float] = DEFAULT_EVE_FRACTIONS,
    n_qubits: int = DEFAULT_N_QUBITS,
    n_runs: int = DEFAULT_N_RUNS,
    seed: int = DEFAULT_SEED,
) -> tuple[list[dict], list[dict]]:
    """
    Sweep Eve's intercept fraction f from 0.0 to 1.0 with zero channel noise.

    For each qubit Eve intercepts, she guesses the wrong basis 50% of the time,
    which flips Bob's matching-basis outcome 50% of the time -> QBER = f / 4.
    """
    raw_rows: list[dict] = []
    summary_rows: list[dict] = []
    ddof = 1 if n_runs > 1 else 0

    for idx, eve_fraction in enumerate(eve_fractions):
        setting_rng = np.random.default_rng([seed, 300, idx])
        qbers = np.empty(n_runs, dtype=np.float64)
        sifted_lengths = np.empty(n_runs, dtype=np.int64)
        aborts = np.empty(n_runs, dtype=np.int8)

        for run_idx in range(n_runs):
            res = simulate_bb84(
                n_qubits=n_qubits,
                eve_fraction=float(eve_fraction),
                noise=0.0,
                seed=setting_rng,
            )
            qbers[run_idx] = res["qber"]
            sifted_lengths[run_idx] = res["sifted_length"]
            aborts[run_idx] = int(res["aborted"])
            raw_rows.append(
                {
                    "run": run_idx + 1,
                    "eve_fraction": float(eve_fraction),
                    "noise": 0.0,
                    "n_qubits": n_qubits,
                    "sifted_length": res["sifted_length"],
                    "n_errors": res["n_errors"],
                    "qber": round(res["qber"], 6),
                    "aborted": int(res["aborted"]),
                }
            )

        summary_rows.append(
            {
                "eve_fraction": float(eve_fraction),
                "noise": 0.0,
                "n_qubits": n_qubits,
                "n_runs": n_runs,
                "qber_mean": float(np.mean(qbers)),
                "qber_std": float(np.std(qbers, ddof=ddof)),
                "qber_theory": bb84_theoretical_qber(float(eve_fraction), 0.0),
                "sifted_mean": float(np.mean(sifted_lengths)),
                "abort_rate": float(np.mean(aborts)),
            }
        )

    return raw_rows, summary_rows


def print_eve_sweep(summary_rows: list[dict]) -> None:
    """Print the BB84 QBER vs Eve intercept fraction summary table."""
    print(
        f"\nBB84 Eve Intercept Sweep (noise=0%, "
        f"n_qubits={summary_rows[0]['n_qubits']}, n_runs={summary_rows[0]['n_runs']} per setting)"
    )
    print("-" * 74)
    print(
        f"{'Eve frac (f)':>12s} | {'QBER (mean +/- std)':>22s} | "
        f"{'Theory (f/4)':>13s} | {'Abort Rate':>10s}"
    )
    print("-" * 74)
    for r in summary_rows:
        q_str = f"{r['qber_mean']*100:5.2f}% +/- {r['qber_std']*100:4.2f}%"
        print(
            f"{r['eve_fraction']:12.1f} | {q_str:>22s} | "
            f"{r['qber_theory']*100:12.1f}% | {r['abort_rate']*100:9.0f}%"
        )
    print("-" * 74)


def plot_qber_vs_eve_fraction(summary_rows: list[dict], output_path: Path) -> None:
    """
    Save a PNG plot of BB84 QBER vs Eve's intercept fraction (0 to 1, no noise),
    showing linear rise from 0% to 25% against theory (f/4) and the 11% abort line.
    """
    output_path.parent.mkdir(parents=True, exist_ok=True)
    rows = sorted(summary_rows, key=lambda r: r["eve_fraction"])
    n_qubits = rows[0]["n_qubits"]
    n_runs = rows[0]["n_runs"]

    x_vals = [r["eve_fraction"] * 100 for r in rows]
    y_mean = [r["qber_mean"] * 100 for r in rows]
    y_std = [r["qber_std"] * 100 for r in rows]
    y_theory = [r["qber_theory"] * 100 for r in rows]

    fig, ax = plt.subplots(figsize=(8.5, 5.2), dpi=200)
    fig.patch.set_facecolor("#ffffff")
    _style_axes(ax)

    ax.plot(
        x_vals,
        y_theory,
        color=COLOR_TEXT,
        linestyle=":",
        linewidth=1.5,
        label="Theoretical line (QBER = f / 4)",
    )
    ax.errorbar(
        x_vals,
        y_mean,
        yerr=y_std,
        color=COLOR_EVE,
        marker="s",
        markersize=5.5,
        linewidth=2.0,
        capsize=3.5,
        elinewidth=1.2,
        label="Simulated BB84 (0% noise, mean +/- 1 std)",
    )
    ax.axhline(
        QBER_ABORT_THRESHOLD * 100,
        color=COLOR_MUTED,
        linestyle="--",
        linewidth=1.5,
        label="11% QBER abort threshold (f > 44%)",
    )
    ax.text(
        2.0,
        QBER_ABORT_THRESHOLD * 100 + 0.7,
        "Abort key if QBER > 11% (Eve intercepts > 44%)",
        color=COLOR_MUTED,
        fontsize=9.5,
    )

    ax.set_title(
        f"BB84 Simulation: QBER vs Eve Intercept Fraction ({n_qubits:,} qubits/run, {n_runs} runs/point)",
        color=COLOR_TEXT,
        fontsize=12.0,
        fontweight="bold",
        pad=12,
    )
    ax.set_xlabel("Fraction of qubits intercepted by Eve (%)", color=COLOR_TEXT, fontsize=11)
    ax.set_ylabel("Quantum Bit Error Rate, QBER (%)", color=COLOR_TEXT, fontsize=11)
    ax.set_xlim(-3.0, 103.0)
    ax.set_ylim(-1.0, 29.0)
    ax.legend(loc="upper left", frameon=True, facecolor="#ffffff", edgecolor=COLOR_GRID, fontsize=9.5)

    fig.tight_layout()
    fig.savefig(output_path, dpi=200)
    plt.close(fig)


def run_sifted_length_study(
    qubit_counts: tuple[int, ...] | list[int] = DEFAULT_QUBIT_COUNTS,
    n_runs: int = DEFAULT_N_RUNS,
    seed: int = DEFAULT_SEED,
) -> tuple[list[dict], list[dict]]:
    """
    Sweep the total number of qubits sent and record the BB84 sifted key length.

    Because Alice and Bob pick Z or X independently at random, their bases match
    half the time on average, so the sifted key length scales as N / 2.
    """
    raw_rows: list[dict] = []
    summary_rows: list[dict] = []

    for count_idx, n_qubits in enumerate(qubit_counts):
        setting_rng = np.random.default_rng([seed, 99, count_idx])
        sifted_lengths = np.empty(n_runs, dtype=np.int64)

        for run_idx in range(n_runs):
            res = simulate_bb84(
                n_qubits=int(n_qubits),
                eve_fraction=0.0,
                noise=0.0,
                seed=setting_rng,
            )
            sifted_lengths[run_idx] = res["sifted_length"]
            raw_rows.append(
                {
                    "run": run_idx + 1,
                    "n_qubits": int(n_qubits),
                    "sifted_length": res["sifted_length"],
                    "sifting_rate": round(res["sifting_rate"], 6),
                }
            )

        ddof = 1 if n_runs > 1 else 0
        summary_rows.append(
            {
                "n_qubits": int(n_qubits),
                "n_runs": n_runs,
                "sifted_mean": float(np.mean(sifted_lengths)),
                "sifted_std": float(np.std(sifted_lengths, ddof=ddof)),
                "expected_sifted": 0.5 * float(n_qubits),
            }
        )

    return raw_rows, summary_rows


def save_csv(rows: list[dict], path: Path) -> None:
    """Write a list of dictionaries to a CSV file, creating parent folders if needed."""
    path.parent.mkdir(parents=True, exist_ok=True)
    if not rows:
        return
    fieldnames = list(rows[0].keys())
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)


def _style_axes(ax: plt.Axes) -> None:
    """Apply clean white-ground styling matching the team's visual palette."""
    ax.set_facecolor("#ffffff")
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.spines["left"].set_color(COLOR_GRID)
    ax.spines["bottom"].set_color(COLOR_GRID)
    ax.tick_params(colors=COLOR_TEXT, labelsize=10)
    ax.grid(True, color=COLOR_GRID, linewidth=0.8, linestyle="-")
    ax.set_axisbelow(True)


def plot_qber_vs_noise(summary_rows: list[dict], output_path: Path) -> None:
    """
    Save a PNG plot of BB84 QBER vs channel noise for No Eve and Full Eve,
    including +/-1 std error bars and the 11% security abort line.
    """
    output_path.parent.mkdir(parents=True, exist_ok=True)

    no_eve = sorted(
        (r for r in summary_rows if r["eve_fraction"] == 0.0),
        key=lambda r: r["noise"],
    )
    full_eve = sorted(
        (r for r in summary_rows if r["eve_fraction"] == 1.0),
        key=lambda r: r["noise"],
    )

    n_qubits = summary_rows[0]["n_qubits"]
    n_runs = summary_rows[0]["n_runs"]

    fig, ax = plt.subplots(figsize=(8.5, 5.2), dpi=200)
    fig.patch.set_facecolor("#ffffff")
    _style_axes(ax)

    # Plot No Eve (honest channel) with +/- 1 std error bars.
    ax.errorbar(
        [r["noise"] * 100 for r in no_eve],
        [r["qber_mean"] * 100 for r in no_eve],
        yerr=[r["qber_std"] * 100 for r in no_eve],
        color=COLOR_HONEST,
        marker="o",
        markersize=5,
        linewidth=2.0,
        capsize=3,
        elinewidth=1.1,
        label="No Eve (f = 0.0, mean +/- 1 std)",
    )

    # Plot Full Eve (100% intercept-resend) with +/- 1 std error bars.
    ax.errorbar(
        [r["noise"] * 100 for r in full_eve],
        [r["qber_mean"] * 100 for r in full_eve],
        yerr=[r["qber_std"] * 100 for r in full_eve],
        color=COLOR_EVE,
        marker="s",
        markersize=5,
        linewidth=2.0,
        capsize=3,
        elinewidth=1.1,
        label="Full Eve (f = 1.0, mean +/- 1 std)",
    )

    # Plot the 11% abort threshold line.
    ax.axhline(
        QBER_ABORT_THRESHOLD * 100,
        color=COLOR_MUTED,
        linestyle="--",
        linewidth=1.5,
        label="11% QBER abort threshold",
    )
    ax.text(
        0.3,
        QBER_ABORT_THRESHOLD * 100 + 0.8,
        "Abort key if QBER > 11%",
        color=COLOR_MUTED,
        fontsize=9.5,
        fontweight="normal",
    )

    ax.set_title(
        f"BB84 Simulation: QBER vs Channel Noise ({n_qubits:,} qubits/run, {n_runs} runs/point)",
        color=COLOR_TEXT,
        fontsize=12.5,
        fontweight="bold",
        pad=12,
    )
    ax.set_xlabel("Channel bit-flip noise (%)", color=COLOR_TEXT, fontsize=11)
    ax.set_ylabel("Quantum Bit Error Rate, QBER (%)", color=COLOR_TEXT, fontsize=11)
    ax.set_xlim(-0.5, 15.5)
    ax.set_ylim(-1.0, 37.0)
    ax.legend(
        loc="upper left",
        bbox_to_anchor=(0.01, 0.62),
        frameon=True,
        facecolor="#ffffff",
        edgecolor=COLOR_GRID,
        fontsize=9.5,
    )

    fig.tight_layout()
    fig.savefig(output_path, dpi=200)
    plt.close(fig)


def plot_sifted_length_vs_qubits(summary_rows: list[dict], output_path: Path) -> None:
    """
    Save a PNG plot of BB84 sifted key length vs total qubits sent,
    with +/-1 std error bars and the ideal 50% (N / 2) line.
    """
    output_path.parent.mkdir(parents=True, exist_ok=True)
    rows = sorted(summary_rows, key=lambda r: r["n_qubits"])
    n_runs = rows[0]["n_runs"]

    x_vals = [r["n_qubits"] for r in rows]
    y_mean = [r["sifted_mean"] for r in rows]
    y_std = [r["sifted_std"] for r in rows]
    y_theory = [r["expected_sifted"] for r in rows]

    fig, ax = plt.subplots(figsize=(8.5, 5.2), dpi=200)
    fig.patch.set_facecolor("#ffffff")
    _style_axes(ax)

    ax.plot(
        x_vals,
        y_theory,
        color=COLOR_MUTED,
        linestyle="--",
        linewidth=1.5,
        label="Expected sifted length (50% = N / 2)",
    )
    ax.errorbar(
        x_vals,
        y_mean,
        yerr=y_std,
        color=COLOR_HONEST,
        marker="o",
        markersize=5.5,
        linewidth=2.0,
        capsize=3.5,
        elinewidth=1.2,
        label="Simulated BB84 (mean +/- 1 std)",
    )

    ax.set_title(
        f"BB84 Simulation: Sifted Key Length vs Total Qubits ({n_runs} runs/point)",
        color=COLOR_TEXT,
        fontsize=12.5,
        fontweight="bold",
        pad=12,
    )
    ax.set_xlabel("Total qubits sent by Alice (N)", color=COLOR_TEXT, fontsize=11)
    ax.set_ylabel("Sifted key length (bits)", color=COLOR_TEXT, fontsize=11)
    ax.legend(loc="upper left", frameon=True, facecolor="#ffffff", edgecolor=COLOR_GRID, fontsize=9.5)

    fig.tight_layout()
    fig.savefig(output_path, dpi=200)
    plt.close(fig)


def verify_qber_study(summary_rows: list[dict], tolerance: float = 0.01) -> dict:
    """
    Verify two key physics sanity checks from the QBER study:
    1. Full Eve (eve_fraction = 1.0) at 0% noise gives ~25% QBER.
    2. No Eve (eve_fraction = 0.0) gives QBER close to the channel noise level.
    """
    full_eve_zero_noise = [
        row for row in summary_rows if row["eve_fraction"] == 1.0 and row["noise"] == 0.0
    ]
    no_eve_rows = [row for row in summary_rows if row["eve_fraction"] == 0.0]

    full_eve_qber = full_eve_zero_noise[0]["qber_mean"] if full_eve_zero_noise else float("nan")
    full_eve_ok = bool(full_eve_zero_noise and abs(full_eve_qber - 0.25) <= tolerance)

    no_eve_max_diff = max(
        (abs(row["qber_mean"] - row["noise"]) for row in no_eve_rows),
        default=float("nan"),
    )
    no_eve_ok = bool(no_eve_rows and no_eve_max_diff <= tolerance)

    all_theory_max_diff = max(
        (abs(row["qber_mean"] - row["qber_theory"]) for row in summary_rows),
        default=float("nan"),
    )
    all_theory_ok = bool(summary_rows and all_theory_max_diff <= tolerance)

    return {
        "full_eve_qber_at_zero_noise": full_eve_qber,
        "full_eve_ok": full_eve_ok,
        "no_eve_max_diff_from_noise": no_eve_max_diff,
        "no_eve_ok": no_eve_ok,
        "all_theory_max_diff": all_theory_max_diff,
        "all_theory_ok": all_theory_ok,
    }


def print_qber_summary(summary_rows: list[dict], checks: dict) -> None:
    """Print a clean plain-text table of the QBER noise sweep and verification checks."""
    print(
        f"\nBB84 QBER Study Summary "
        f"(n_qubits={summary_rows[0]['n_qubits']}, n_runs={summary_rows[0]['n_runs']} per setting)"
    )
    print("-" * 82)
    print(
        f"{'Noise':>6s} | {'No Eve QBER (mean +/- std)':>27s} | "
        f"{'Full Eve QBER (mean +/- std)':>28s} | {'Theory (0 / 1)':>14s}"
    )
    print("-" * 82)

    by_key = {(row["eve_fraction"], row["noise"]): row for row in summary_rows}
    noise_levels = sorted({row["noise"] for row in summary_rows})

    for p in noise_levels:
        r0 = by_key.get((0.0, p))
        r1 = by_key.get((1.0, p))
        s0 = f"{r0['qber_mean']*100:5.2f}% +/- {r0['qber_std']*100:4.2f}%" if r0 else "n/a"
        s1 = f"{r1['qber_mean']*100:5.2f}% +/- {r1['qber_std']*100:4.2f}%" if r1 else "n/a"
        t0 = f"{r0['qber_theory']*100:4.1f}%" if r0 else "-"
        t1 = f"{r1['qber_theory']*100:4.1f}%" if r1 else "-"
        print(f"{p*100:5.0f}% | {s0:>27s} | {s1:>28s} | {t0:>5s} / {t1:>5s}")

    print("-" * 82)
    print(
        f"Check 1 (Full Eve at 0% noise ~ 25%):  "
        f"{checks['full_eve_qber_at_zero_noise']*100:.2f}% "
        f"[{'PASS' if checks['full_eve_ok'] else 'FAIL'}]"
    )
    print(
        f"Check 2 (No Eve ~ noise level):        "
        f"max |QBER - noise| = {checks['no_eve_max_diff_from_noise']*100:.2f}% "
        f"[{'PASS' if checks['no_eve_ok'] else 'FAIL'}]"
    )
    print(
        f"Check 3 (All settings ~ theory):       "
        f"max |QBER - theory| = {checks['all_theory_max_diff']*100:.2f}% "
        f"[{'PASS' if checks['all_theory_ok'] else 'FAIL'}]"
    )


def main() -> None:
    """Run all studies, print verification tables, and save CSVs and PNG plots."""
    base_dir = Path(__file__).resolve().parent
    results_dir = base_dir / "results"
    plots_dir = base_dir / "plots"

    # 1. BB84 QBER noise sweep (0% to 15%, no Eve vs full Eve, 2000 qubits x 50 runs).
    qber_raw, qber_summary = run_qber_study()
    checks = verify_qber_study(qber_summary)
    print_qber_summary(qber_summary, checks)

    save_csv(qber_raw, results_dir / "bb84_qber_raw.csv")
    save_csv(qber_summary, results_dir / "bb84_qber_summary.csv")
    plot_qber_vs_noise(qber_summary, plots_dir / "qber_vs_noise.png")

    # 2. BB84 sifted key length vs total qubits sent.
    sift_raw, sift_summary = run_sifted_length_study()
    save_csv(sift_raw, results_dir / "bb84_sifted_length_raw.csv")
    save_csv(sift_summary, results_dir / "bb84_sifted_length_summary.csv")
    plot_sifted_length_vs_qubits(sift_summary, plots_dir / "sifted_length_vs_qubits.png")

    # 3. BB84 vs B92 protocol comparison.
    b92_comparison = run_bb84_vs_b92_comparison()
    print_bb84_vs_b92(b92_comparison)
    save_csv(b92_comparison, results_dir / "bb84_vs_b92_comparison.csv")

    # 4. BB84 Eve intercept fraction sweep (0.0 to 1.0, no channel noise).
    eve_raw, eve_summary = run_eve_sweep()
    print_eve_sweep(eve_summary)
    save_csv(eve_raw, results_dir / "bb84_eve_sweep_raw.csv")
    save_csv(eve_summary, results_dir / "bb84_eve_sweep_summary.csv")
    plot_qber_vs_eve_fraction(eve_summary, plots_dir / "qber_vs_eve_fraction.png")

    # 5. E91 entanglement-based CHSH Bell test study (50 runs, No Eve vs Full Eve).
    e91_raw, e91_summary = run_e91_study()
    print_e91_summary(e91_summary)
    save_csv(e91_raw, results_dir / "e91_raw.csv")
    save_csv(e91_summary, results_dir / "e91_summary.csv")
    plot_e91_chsh(e91_raw, e91_summary, plots_dir / "e91_chsh.png")

    # 6. Simulated QRNG (100,000 bits) with 4 statistical randomness tests.
    _, qrng_rows = run_qrng_tests()
    print_qrng_tests(qrng_rows)
    save_csv(qrng_rows, results_dir / "qrng_tests.csv")

    # 7. Trusted-node factory network (XOR key forwarding + automatic reroute on Eve).
    tn_normal = simulate_trusted_node_network(eve_on_body_shop=False)
    tn_attack = simulate_trusted_node_network(eve_on_body_shop=True)
    print_trusted_node_report(tn_normal, tn_attack)
    save_csv(tn_normal["links"] + tn_attack["links"], results_dir / "trusted_node_network.csv")
    plot_trusted_node_qber(tn_attack, plots_dir / "trusted_node_qber.png")

    # 8. Optional Qiskit AerSimulator circuit cross-check (200 qubits, No Eve vs Full Eve).
    try:
        qiskit_rows = run_qiskit_crosscheck(n_qubits=200)
        print_qiskit_crosscheck(qiskit_rows)
        save_csv(qiskit_rows, results_dir / "qiskit_crosscheck.csv")
    except ImportError:
        print("\nQiskit / qiskit-aer not installed; skipping circuit cross-check.")

    print(f"\nSaved raw and summary CSVs to: {results_dir}")
    print(f"Saved PNG plots to:            {plots_dir}")


if __name__ == "__main__":
    main()
