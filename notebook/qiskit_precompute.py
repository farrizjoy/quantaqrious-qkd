"""
Precompute Qiskit Aer quantum circuit simulations for the QuantaQrious QKD site.

Everything here is a classical gate-level simulation (qiskit-aer AerSimulator),
never physical quantum hardware. All outputs are written to results/qiskit/.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import matplotlib
import numpy as np
import qiskit
import qiskit_aer
from qiskit import ClassicalRegister, QuantumCircuit, QuantumRegister, transpile
from qiskit_aer import AerSimulator

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

DEFAULT_SEED = 2026
QBER_ABORT_THRESHOLD = 0.11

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


def main() -> None:
    bb84_res = run_qiskit_bb84()
    print(
        f"BB84 SVGs saved: {list(bb84_res['circuit_svgs'].values())}\n"
        f"BB84 No Eve:   sifted={bb84_res['runs']['no_eve']['sifted_bits']}, "
        f"QBER={bb84_res['runs']['no_eve']['qber']*100:.2f}%\n"
        f"BB84 Full Eve: sifted={bb84_res['runs']['full_eve']['sifted_bits']}, "
        f"QBER={bb84_res['runs']['full_eve']['qber']*100:.2f}%"
    )


if __name__ == "__main__":
    main()
