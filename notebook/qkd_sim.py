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
        "sifting_rate": sifting_rate,
        "n_errors": n_errors,
        "qber": qber,
        "aborted": bool(qber > QBER_ABORT_THRESHOLD) if sifted_length > 0 else True,
        "alice_sifted": alice_sifted,
        "bob_sifted": bob_sifted,
    }


if __name__ == "__main__":
    print("BB84 Single-Run Sanity Check (n_qubits=2000, seed=42)")
    print("-" * 64)
    for label, eve_f, p_noise in [
        ("Ideal channel (no Eve, 0% noise)", 0.0, 0.0),
        ("Noisy channel (no Eve, 5% noise)", 0.0, 0.05),
        ("Partial Eve (50% Eve, 0% noise)", 0.5, 0.0),
        ("Full Eve (100% Eve, 0% noise)", 1.0, 0.0),
    ]:
        res = simulate_bb84(n_qubits=2000, eve_fraction=eve_f, noise=p_noise, seed=42)
        status = "ABORT" if res["aborted"] else "OK"
        print(
            f"{label:36s} | sifted={res['sifted_length']:4d} "
            f"({res['sifting_rate']*100:5.1f}%) | QBER={res['qber']*100:5.2f}% [{status}]"
        )
