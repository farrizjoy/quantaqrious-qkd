"""
Precompute Qiskit Aer quantum circuit simulations for the QuantaQrious QKD site.

Everything here is a classical gate-level simulation (qiskit-aer AerSimulator),
never physical quantum hardware. All outputs are written to results/qiskit/.
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import matplotlib
import numpy as np
import qiskit
import qiskit_aer
from qiskit import ClassicalRegister, QuantumCircuit, QuantumRegister, transpile
from qiskit_aer import AerSimulator
from qiskit_aer.noise import NoiseModel, depolarizing_error

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

NOTEBOOK_DIR = Path(__file__).resolve().parent
if str(NOTEBOOK_DIR) not in sys.path:
    sys.path.insert(0, str(NOTEBOOK_DIR))

from qkd_sim import _chi2_survival  # noqa: E402

DEFAULT_SEED = 2026
QBER_ABORT_THRESHOLD = 0.11
E91_ALICE_DEG = [0.0, 22.5, 45.0]
E91_BOB_DEG = [22.5, 45.0, 67.5]
NOISE_SWEEP_PROBS = [round(0.01 * i, 2) for i in range(16)]

REPO_ROOT = Path(__file__).resolve().parent.parent
QISKIT_OUT_DIR = REPO_ROOT / "results" / "qiskit"

# Site palette from CLAUDE.md
CIRCUIT_STYLE = {
    "backgroundcolor": "#ffffff",
    "textcolor": "#111318",
    "linecolor": "#5b6170",
    "creglinecolor": "#8a90a0",
    "displaycolor": {
        "x": ("#1f45d6", "#ffffff"),
        "h": ("#1f45d6", "#ffffff"),
        "id": ("#f3f5fa", "#111318"),
        "measure": ("#111318", "#ffffff"),
    },
}


def _write_json(data: dict, path: Path) -> None:
    """Write formatted JSON to `path`, creating parent folders if needed."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


def generate_bb84_svgs(out_dir: Path = QISKIT_OUT_DIR) -> dict[str, str]:
    """
    Generate SVG circuit diagrams for all 4 BB84 states (Z and X bases, bits 0 and 1),
    including Alice's preparation, channel barrier, and Bob's matching-basis measurement.
    """
    out_dir.mkdir(parents=True, exist_ok=True)

    specs = [
        ("z0", "bb84_z0.svg", "BB84 State |0>  (Z basis, bit 0)", 0, 0),
        ("z1", "bb84_z1.svg", "BB84 State |1>  (Z basis, bit 1)", 0, 1),
        ("x0", "bb84_x0.svg", "BB84 State |+>  (X basis, bit 0)", 1, 0),
        ("x1", "bb84_x1.svg", "BB84 State |->  (X basis, bit 1)", 1, 1),
    ]

    svg_map: dict[str, str] = {}
    for key, filename, title, basis, bit in specs:
        q = QuantumRegister(1, "q")
        c = ClassicalRegister(1, "c")
        qc = QuantumCircuit(q, c)

        # Alice prepares bit in Z (0) or X (1) basis.
        if bit == 0 and basis == 0:
            qc.id(0)
        if bit == 1:
            qc.x(0)
        if basis == 1:
            qc.h(0)

        qc.barrier()

        # Bob measures in the matching basis.
        if basis == 1:
            qc.h(0)
        qc.measure(0, 0)

        fig = qc.draw(output="mpl", style=CIRCUIT_STYLE, scale=1.1)
        fig.suptitle(title, fontsize=11, fontweight="bold", color="#111318", y=1.02)
        out_path = out_dir / filename
        # Fix svg.hashsalt so matplotlib generates deterministic SVG element IDs across runs.
        with matplotlib.rc_context({"svg.hashsalt": f"quantaqrious-{key}"}):
            fig.savefig(out_path, format="svg", bbox_inches="tight", metadata={"Date": None})
        plt.close(fig)
        svg_map[key] = filename

    return svg_map


def _build_bb84_batch(
    a_bit: np.ndarray,
    a_basis: np.ndarray,
    b_basis: np.ndarray,
    eve_on: np.ndarray,
    e_basis: np.ndarray,
) -> QuantumCircuit:
    """Build one width-W BB84 circuit with optional mid-circuit Eve measurement."""
    w = len(a_bit)
    q = QuantumRegister(w, "q")
    cb = ClassicalRegister(w, "b")
    ce = ClassicalRegister(w, "e")
    qc = QuantumCircuit(q, cb, ce)

    for i in range(w):
        if a_bit[i]:
            qc.x(i)
        if a_basis[i]:
            qc.h(i)
    qc.barrier()

    for i in range(w):
        if eve_on[i]:
            if e_basis[i]:
                qc.h(i)
            qc.measure(i, ce[i])
            if e_basis[i]:
                qc.h(i)
    qc.barrier()

    for i in range(w):
        qc.id(i)
    qc.barrier()

    for i in range(w):
        if b_basis[i]:
            qc.h(i)
        qc.measure(i, cb[i])

    return qc


def _simulate_bb84_aer(
    sim: AerSimulator,
    rng: np.random.Generator,
    eve_fraction: float,
    n_qubits: int,
    width: int,
    sim_seed: int,
    noise_model=None,
) -> dict:
    """Execute `n_qubits` of BB84 on AerSimulator (packed into width-qubit circuits)."""
    n_circ = n_qubits // width
    total_qubits = n_circ * width

    a_bit = rng.integers(0, 2, (n_circ, width), dtype=np.int8)
    a_basis = rng.integers(0, 2, (n_circ, width), dtype=np.int8)
    b_basis = rng.integers(0, 2, (n_circ, width), dtype=np.int8)
    eve_on = rng.random((n_circ, width)) < eve_fraction
    e_basis = rng.integers(0, 2, (n_circ, width), dtype=np.int8)

    circs = [
        _build_bb84_batch(a_bit[c], a_basis[c], b_basis[c], eve_on[c], e_basis[c])
        for c in range(n_circ)
    ]
    circs = transpile(circs, sim, optimization_level=0)
    res = sim.run(
        circs, shots=1, memory=True, noise_model=noise_model, seed_simulator=sim_seed
    ).result()

    b_bit = np.zeros((n_circ, width), dtype=np.int8)
    for c in range(n_circ):
        # Registers are ordered last-added-first ("e b"), qubit 0 is rightmost.
        mem_parts = res.get_memory(c)[0].split()
        b_str = mem_parts[-1]
        b_bit[c] = [int(ch) for ch in b_str[::-1]]

    match = a_basis == b_basis
    sifted_bits = int(match.sum())
    errors = int((match & (a_bit != b_bit)).sum())
    qber = errors / sifted_bits if sifted_bits > 0 else 0.0
    std_err = math.sqrt(qber * (1.0 - qber) / sifted_bits) if sifted_bits > 0 else 0.0

    return {
        "n_qubits": total_qubits,
        "eve_fraction": float(eve_fraction),
        "sifted_bits": sifted_bits,
        "sifting_rate": round(sifted_bits / total_qubits, 6),
        "errors": errors,
        "qber": round(qber, 6),
        "qber_std_err": round(std_err, 6),
        "theory_qber": round(eve_fraction / 4.0, 6),
        "aborted": bool(qber > QBER_ABORT_THRESHOLD),
    }


def run_qiskit_bb84(
    n_qubits: int = 2000,
    width: int = 20,
    seed: int = DEFAULT_SEED,
    out_dir: Path = QISKIT_OUT_DIR,
) -> dict:
    """Run 2,000-qubit BB84 on AerSimulator for No Eve and Full Eve and save bb84.json."""
    svg_map = generate_bb84_svgs(out_dir)
    sim = AerSimulator(method="stabilizer")

    no_eve = _simulate_bb84_aer(
        sim=sim,
        rng=np.random.default_rng([seed, 100, 0]),
        eve_fraction=0.0,
        n_qubits=n_qubits,
        width=width,
        sim_seed=seed,
    )
    full_eve = _simulate_bb84_aer(
        sim=sim,
        rng=np.random.default_rng([seed, 100, 1]),
        eve_fraction=1.0,
        n_qubits=n_qubits,
        width=width,
        sim_seed=seed + 1,
    )

    assert no_eve["qber"] == 0.0, f"Expected 0% QBER without Eve, got {no_eve['qber']}"
    assert 0.21 <= full_eve["qber"] <= 0.29, f"Expected ~25% QBER with Eve, got {full_eve['qber']}"

    payload = {
        "simulation": True,
        "simulator": "qiskit-aer AerSimulator (stabilizer)",
        "qiskit_version": qiskit.__version__,
        "qiskit_aer_version": qiskit_aer.__version__,
        "seed": seed,
        "n_qubits": n_qubits,
        "abort_threshold": QBER_ABORT_THRESHOLD,
        "circuit_svgs": svg_map,
        "runs": {
            "no_eve": no_eve,
            "full_eve": full_eve,
        },
    }
    _write_json(payload, out_dir / "bb84.json")
    return payload


def _build_e91_circuit(a_deg: float, b_deg: float, eve_basis: int | None) -> QuantumCircuit:
    """
    Build a 2-qubit E91 |Phi+> Bell-pair circuit measured at polarization angles a_deg, b_deg.

    A rotation Ry(-2 * theta) maps linear polarization angle theta onto the Z axis
    of the Bloch sphere so outcome probabilities follow Malus's law cos^2(phi - theta).
    When `eve_basis` is 0 (Z) or 1 (X), Eve performs a mid-circuit measurement on qubit 0
    to collapse entanglement before Alice and Bob measure.
    """
    q = QuantumRegister(2, "q")
    cb = ClassicalRegister(2, "ab")
    if eve_basis is None:
        qc = QuantumCircuit(q, cb)
    else:
        ce = ClassicalRegister(1, "eve")
        qc = QuantumCircuit(q, cb, ce)

    # Entangled Bell pair |Phi+> = (|00> + |11>) / sqrt(2).
    qc.h(0)
    qc.cx(0, 1)

    if eve_basis is not None:
        if eve_basis == 1:
            qc.h(0)
        qc.measure(0, ce[0])
        if eve_basis == 1:
            qc.h(0)

    qc.ry(-2.0 * math.radians(a_deg), 0)
    qc.ry(-2.0 * math.radians(b_deg), 1)
    qc.measure(0, cb[0])
    qc.measure(1, cb[1])
    return qc


def _eval_e91_counts(counts_grid: dict[tuple[int, int], dict[str, int]]) -> dict:
    """Compute CHSH correlators, S, key rate, and key QBER from (ai, bi) count dicts."""
    correlators: dict[str, float] = {}
    total_pairs = 0
    key_bits = 0
    key_errors = 0

    for ai, a_deg in enumerate(E91_ALICE_DEG):
        for bi, b_deg in enumerate(E91_BOB_DEG):
            counts = counts_grid[(ai, bi)]
            shots = sum(counts.values())
            total_pairs += shots

            # Register cb is the last characters of each bitstring; Qiskit orders cb[1]cb[0].
            same = 0
            diff = 0
            for bitstr, count in counts.items():
                cb_bits = bitstr.split()[0] if " " in bitstr else bitstr
                # If eve register exists, it is first in Qiskit memory ("eve ab").
                if " " in bitstr:
                    cb_bits = bitstr.split()[-1]
                b_out = cb_bits[0]
                a_out = cb_bits[1]
                if a_out == b_out:
                    same += count
                else:
                    diff += count

            correlators[f"E_{a_deg:g}_{b_deg:g}"] = (same - diff) / shots if shots else 0.0
            if math.isclose(a_deg, b_deg):
                key_bits += shots
                key_errors += diff

    chsh_s = (
        correlators["E_0_22.5"]
        - correlators["E_0_67.5"]
        + correlators["E_45_22.5"]
        + correlators["E_45_67.5"]
    )
    key_qber = key_errors / key_bits if key_bits else 0.0

    return {
        "total_pairs": total_pairs,
        "chsh_s": round(chsh_s, 6),
        "bell_violated": bool(chsh_s > 2.0),
        "correlators": {
            "E_0_22.5": round(correlators["E_0_22.5"], 6),
            "E_0_67.5": round(correlators["E_0_67.5"], 6),
            "E_45_22.5": round(correlators["E_45_22.5"], 6),
            "E_45_67.5": round(correlators["E_45_67.5"], 6),
        },
        "key_bits": key_bits,
        "key_rate": round(key_bits / total_pairs, 6),
        "key_errors": key_errors,
        "key_qber": round(key_qber, 6),
    }


def run_qiskit_e91(
    shots_per_pair: int = 400,
    seed: int = DEFAULT_SEED,
    out_dir: Path = QISKIT_OUT_DIR,
) -> dict:
    """Run E91 Bell-pair circuits on AerSimulator with No Eve and Full Eve and save e91.json."""
    sim = AerSimulator()

    # 1. No Eve: 9 angle combinations x shots_per_pair shots.
    honest_circs = []
    honest_keys = []
    for ai, a_deg in enumerate(E91_ALICE_DEG):
        for bi, b_deg in enumerate(E91_BOB_DEG):
            honest_circs.append(_build_e91_circuit(a_deg, b_deg, eve_basis=None))
            honest_keys.append((ai, bi))

    honest_res = sim.run(
        transpile(honest_circs, sim, optimization_level=0),
        shots=shots_per_pair,
        seed_simulator=seed + 10,
    ).result()
    honest_counts = {
        key: honest_res.get_counts(idx) for idx, key in enumerate(honest_keys)
    }
    no_eve_metrics = _eval_e91_counts(honest_counts)
    no_eve_metrics["chsh_s_theory"] = round(2.0 * math.sqrt(2.0), 6)

    # 2. Full Eve: 18 circuits (9 angle pairs x 2 random BB84 Eve bases), half shots each.
    eve_shots = shots_per_pair // 2
    eve_circs = []
    eve_keys = []
    for ai, a_deg in enumerate(E91_ALICE_DEG):
        for bi, b_deg in enumerate(E91_BOB_DEG):
            for eb in (0, 1):
                eve_circs.append(_build_e91_circuit(a_deg, b_deg, eve_basis=eb))
                eve_keys.append((ai, bi))

    eve_res = sim.run(
        transpile(eve_circs, sim, optimization_level=0),
        shots=eve_shots,
        seed_simulator=seed + 11,
    ).result()
    eve_counts: dict[tuple[int, int], dict[str, int]] = {(ai, bi): {} for ai in range(3) for bi in range(3)}
    for idx, key in enumerate(eve_keys):
        for bitstr, cnt in eve_res.get_counts(idx).items():
            eve_counts[key][bitstr] = eve_counts[key].get(bitstr, 0) + cnt
    full_eve_metrics = _eval_e91_counts(eve_counts)
    full_eve_metrics["chsh_s_theory"] = round(math.sqrt(2.0), 6)

    assert 2.65 <= no_eve_metrics["chsh_s"] <= 3.00, f"Unexpected honest CHSH S={no_eve_metrics['chsh_s']}"
    assert full_eve_metrics["chsh_s"] <= 2.0, f"Expected Eve CHSH S <= 2, got {full_eve_metrics['chsh_s']}"

    payload = {
        "simulation": True,
        "simulator": "qiskit-aer AerSimulator",
        "qiskit_version": qiskit.__version__,
        "qiskit_aer_version": qiskit_aer.__version__,
        "seed": seed,
        "angles_deg": {
            "alice": E91_ALICE_DEG,
            "bob": E91_BOB_DEG,
        },
        "bell_classical_limit": 2.0,
        "tsirelson_bound": round(2.0 * math.sqrt(2.0), 6),
        "runs": {
            "no_eve": no_eve_metrics,
            "full_eve": full_eve_metrics,
        },
    }
    _write_json(payload, out_dir / "e91.json")
    return payload


def run_qiskit_qrng(
    n_bits: int = 10_000,
    seed: int = DEFAULT_SEED,
    alpha: float = 0.01,
    out_dir: Path = QISKIT_OUT_DIR,
) -> dict:
    """
    Generate `n_bits` bits from Hadamard + Z-measurement on AerSimulator
    and run monobit, runs, 4-bit block chi-square, and lag-1 autocorrelation tests.
    """
    sim = AerSimulator()
    qc = QuantumCircuit(1, 1)
    qc.h(0)
    qc.measure(0, 0)

    res = sim.run(
        transpile(qc, sim, optimization_level=0),
        shots=n_bits,
        memory=True,
        seed_simulator=seed + 20,
    ).result()
    bits = np.array([int(b) for b in res.get_memory(0)], dtype=np.int8)
    n = int(bits.size)

    # 1. Frequency (monobit) test.
    ones = int(np.sum(bits))
    zeros = n - ones
    pi = ones / n
    z_mono = abs(2 * ones - n) / math.sqrt(n)
    p_mono = math.erfc(z_mono / math.sqrt(2.0))

    # 2. Runs test.
    n_runs = int(1 + np.sum(bits[1:] != bits[:-1]))
    exp_runs = 2.0 * n * pi * (1.0 - pi)
    denom_runs = 2.0 * math.sqrt(2.0 * n) * pi * (1.0 - pi)
    p_runs = math.erfc(abs(n_runs - exp_runs) / denom_runs) if denom_runs > 0 else 0.0
    z_runs = abs(n_runs - exp_runs) / (2.0 * math.sqrt(n) * pi * (1.0 - pi)) if denom_runs > 0 else 0.0

    # 3. Chi-square test on non-overlapping 4-bit blocks (df = 15).
    n_blocks = n // 4
    blocks = bits[: n_blocks * 4].reshape(n_blocks, 4)
    nibbles = blocks[:, 0] * 8 + blocks[:, 1] * 4 + blocks[:, 2] * 2 + blocks[:, 3]
    counts = np.bincount(nibbles, minlength=16)
    exp_count = n_blocks / 16.0
    chi2_stat = float(np.sum(((counts - exp_count) ** 2) / exp_count))
    p_chi2 = _chi2_survival(chi2_stat, df=15)

    # 4. Autocorrelation at lag 1.
    pm = (2 * bits.astype(np.int8)) - 1
    lag1_sum = int(np.sum(pm[:-1] * pm[1:]))
    r1 = lag1_sum / (n - 1)
    z_auto = abs(lag1_sum) / math.sqrt(n - 1)
    p_auto = math.erfc(z_auto / math.sqrt(2.0))

    tests = [
        {
            "test": "Frequency (monobit)",
            "statistic_name": "z",
            "statistic": round(z_mono, 6),
            "p_value": round(p_mono, 6),
            "alpha": alpha,
            "passed": bool(p_mono >= alpha),
            "detail": f"ones={ones} ({pi*100:.2f}%)",
        },
        {
            "test": "Runs test",
            "statistic_name": "z",
            "statistic": round(z_runs, 6),
            "p_value": round(p_runs, 6),
            "alpha": alpha,
            "passed": bool(p_runs >= alpha),
            "detail": f"runs={n_runs} (exp={exp_runs:.1f})",
        },
        {
            "test": "Chi-square (4-bit blocks)",
            "statistic_name": "chi2_df15",
            "statistic": round(chi2_stat, 6),
            "p_value": round(p_chi2, 6),
            "alpha": alpha,
            "passed": bool(p_chi2 >= alpha),
            "detail": f"blocks={n_blocks} (exp={exp_count:.2f}/bin)",
        },
        {
            "test": "Autocorrelation (lag 1)",
            "statistic_name": "r1",
            "statistic": round(r1, 6),
            "p_value": round(p_auto, 6),
            "alpha": alpha,
            "passed": bool(p_auto >= alpha),
            "detail": f"r1={r1:+.5f}, z={z_auto:.3f}",
        },
    ]

    payload = {
        "simulation": True,
        "simulator": "qiskit-aer AerSimulator",
        "circuit": "QuantumCircuit(1, 1): H -> measure",
        "qiskit_version": qiskit.__version__,
        "qiskit_aer_version": qiskit_aer.__version__,
        "seed": seed + 20,
        "n_bits": n,
        "ones": ones,
        "zeros": zeros,
        "ones_fraction": round(pi, 6),
        "all_passed": all(t["passed"] for t in tests),
        "tests": tests,
        "nibble_counts": {f"{i:04b}": int(counts[i]) for i in range(16)},
    }
    _write_json(payload, out_dir / "qrng.json")
    return payload


def run_qiskit_noise_sweep(
    probs: list[float] = NOISE_SWEEP_PROBS,
    n_qubits: int = 2000,
    width: int = 20,
    seed: int = DEFAULT_SEED,
    out_dir: Path = QISKIT_OUT_DIR,
) -> dict:
    """
    Sweep Qiskit Aer single-qubit depolarising error probability p from 0.00 to 0.15
    with no Eve, recording sifted bits and QBER per point in noise_sweep.json.

    In Qiskit Aer, depolarizing_error(p, 1) replaces the state with I/2 with
    probability p, so each Z/X eigenstate flips with probability p / 2 (theory_qber = p / 2).
    """
    sim = AerSimulator(method="stabilizer")
    points: list[dict] = []

    for idx, p_depol in enumerate(probs):
        noise_model = None
        if p_depol > 0.0:
            noise_model = NoiseModel(basis_gates=["id", "x", "h", "measure"])
            noise_model.add_all_qubit_quantum_error(depolarizing_error(p_depol, 1), ["id"])

        res = _simulate_bb84_aer(
            sim=sim,
            rng=np.random.default_rng([seed, 300, idx]),
            eve_fraction=0.0,
            n_qubits=n_qubits,
            width=width,
            sim_seed=seed + 100 + idx,
            noise_model=noise_model,
        )
        theory_qber = round(p_depol / 2.0, 6)
        assert abs(res["qber"] - theory_qber) < 0.025, (
            f"Depolarising point p={p_depol}: QBER={res['qber']} too far from {theory_qber}"
        )

        points.append(
            {
                "depolarizing_prob": float(p_depol),
                "n_qubits": res["n_qubits"],
                "sifted_bits": res["sifted_bits"],
                "errors": res["errors"],
                "qber": res["qber"],
                "qber_std_err": res["qber_std_err"],
                "theory_qber": theory_qber,
                "aborted": res["aborted"],
            }
        )

    payload = {
        "simulation": True,
        "simulator": "qiskit-aer AerSimulator (stabilizer)",
        "noise_channel": "qiskit_aer.noise.depolarizing_error(p, 1) on channel id gate",
        "model_note": (
            "1-qubit depolarizing_error(p) maps rho -> (1-p)*rho + p*(I/2), "
            "so Z and X basis states flip with theoretical QBER = p / 2 "
            "(crossing the 11% abort line at p_depol = 0.22)."
        ),
        "qiskit_version": qiskit.__version__,
        "qiskit_aer_version": qiskit_aer.__version__,
        "seed": seed,
        "n_qubits_per_point": n_qubits,
        "abort_threshold": QBER_ABORT_THRESHOLD,
        "points": points,
    }
    _write_json(payload, out_dir / "noise_sweep.json")
    return payload


def main() -> None:
    bb84_res = run_qiskit_bb84()
    e91_res = run_qiskit_e91()
    qrng_res = run_qiskit_qrng()
    sweep_res = run_qiskit_noise_sweep()

    print(
        f"BB84 No Eve:   sifted={bb84_res['runs']['no_eve']['sifted_bits']}, "
        f"QBER={bb84_res['runs']['no_eve']['qber']*100:.2f}%\n"
        f"BB84 Full Eve: sifted={bb84_res['runs']['full_eve']['sifted_bits']}, "
        f"QBER={bb84_res['runs']['full_eve']['qber']*100:.2f}%\n"
        f"E91 No Eve:    S={e91_res['runs']['no_eve']['chsh_s']:.3f}, "
        f"key_rate={e91_res['runs']['no_eve']['key_rate']*100:.2f}%\n"
        f"E91 Full Eve:  S={e91_res['runs']['full_eve']['chsh_s']:.3f}, "
        f"key_qber={e91_res['runs']['full_eve']['key_qber']*100:.2f}%\n"
        f"QRNG ({qrng_res['n_bits']} bits): ones={qrng_res['ones']} ({qrng_res['ones_fraction']*100:.2f}%), "
        f"all_passed={qrng_res['all_passed']}\n"
        f"Depolarising sweep (16 points, 0..15%):"
    )
    for pt in sweep_res["points"]:
        print(
            f"  p_depol={pt['depolarizing_prob']*100:4.0f}% -> "
            f"QBER={pt['qber']*100:5.2f}% (theory {pt['theory_qber']*100:4.1f}%, "
            f"sifted={pt['sifted_bits']})"
        )


if __name__ == "__main__":
    main()
