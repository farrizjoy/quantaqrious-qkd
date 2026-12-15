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

import numpy as np

# Standard theoretical security threshold for one-way BB84 (Shor-Preskill bound).
QBER_ABORT_THRESHOLD = 0.11

# Default study parameters: 0% to 15% noise in 1% steps, 2000 qubits, 50 runs each.
DEFAULT_NOISE_LEVELS = tuple(round(0.01 * i, 2) for i in range(16))
DEFAULT_N_QUBITS = 2000
DEFAULT_N_RUNS = 50
DEFAULT_SEED = 2026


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


if __name__ == "__main__":
    _, summary = run_qber_study()
    checks = verify_qber_study(summary)
    print_qber_summary(summary, checks)
