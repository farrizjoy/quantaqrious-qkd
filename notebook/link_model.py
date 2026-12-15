"""
Realistic decoy-state BB84 fibre-link key-rate and QBER model (0 to 100 km).

This analytical simulation computes secret key rate and QBER against fibre
distance using standard asymptotic decoy-state BB84 (GLLP / Lo-Ma-Chen 2005)
with single-mode fibre attenuation (0.20 dB/km at 1550 nm), 15% InGaAs/InP
detector efficiency, and detector dark counts. Saves results/links/link_model.json.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
LINK_OUT_PATH = REPO_ROOT / "results" / "links" / "link_model.json"

# Standard asymptotic decoy-state BB84 parameters (see "sources" in output JSON).
FIBER_LOSS_DB_PER_KM = 0.20          # ITU-T G.652 single-mode fibre at 1550 nm
DETECTOR_EFFICIENCY = 0.15           # 15% InGaAs/InP APD efficiency (within 10-20% range)
DARK_COUNT_PROB_PER_GATE = 1.7e-6    # Y_0: background/dark-count yield per pulse (2 detectors)
OPTICAL_ERROR_RATE = 0.015           # e_det: 1.5% baseline optical misalignment error
SIGNAL_MEAN_PHOTONS = 0.50           # mu: signal-state mean photon number per pulse
ERROR_CORRECTION_EFF = 1.16          # f_EC: practical Cascade/LDPC error-correction factor
SIFTING_FACTOR = 0.50                # q: symmetric BB84 sifting factor
PULSE_RATE_HZ = 1.0e8                # 100 MHz pulse clock for bps / kbps reporting


def binary_entropy(x: float) -> float:
    """Binary Shannon entropy h2(x) in bits, returning 0 for x <= 0 or x >= 1."""
    if x <= 0.0 or x >= 1.0:
        return 0.0
    return -x * math.log2(x) - (1.0 - x) * math.log2(1.0 - x)


def evaluate_decoy_bb84_at_distance(distance_km: float) -> dict:
    """
    Evaluate asymptotic decoy-state BB84 gain, QBER, and secret key rate at `distance_km`.

    Equations follow Ma et al. (2005) / Lo-Ma-Chen (2005):
      eta_ch = 10 ** (-alpha * L / 10)
      eta    = eta_ch * eta_det
      Q_mu   = Y_0 + 1 - exp(-eta * mu)
      E_mu   = (0.5 * Y_0 + e_det * (1 - exp(-eta * mu))) / Q_mu
      Y_1    = Y_0 + eta
      Q_1    = Y_1 * mu * exp(-mu)
      e_1    = (0.5 * Y_0 + e_det * eta) / Y_1
      R      = max(0, q * (Q_1 * (1 - h2(e_1)) - Q_mu * f_EC * h2(E_mu)))
    """
    loss_db = FIBER_LOSS_DB_PER_KM * distance_km
    eta_ch = 10.0 ** (-loss_db / 10.0)
    eta = eta_ch * DETECTOR_EFFICIENCY

    signal_detect = 1.0 - math.exp(-eta * SIGNAL_MEAN_PHOTONS)
    q_mu = DARK_COUNT_PROB_PER_GATE + signal_detect
    e_mu = (0.5 * DARK_COUNT_PROB_PER_GATE + OPTICAL_ERROR_RATE * signal_detect) / q_mu

    y_1 = DARK_COUNT_PROB_PER_GATE + eta
    q_1 = y_1 * SIGNAL_MEAN_PHOTONS * math.exp(-SIGNAL_MEAN_PHOTONS)
    e_1 = (0.5 * DARK_COUNT_PROB_PER_GATE + OPTICAL_ERROR_RATE * eta) / y_1

    r_raw = SIFTING_FACTOR * (
        q_1 * (1.0 - binary_entropy(e_1))
        - q_mu * ERROR_CORRECTION_EFF * binary_entropy(e_mu)
    )
    key_rate_per_pulse = max(0.0, r_raw)
    key_rate_bps = key_rate_per_pulse * PULSE_RATE_HZ

    return {
        "distance_km": float(distance_km),
        "channel_loss_db": round(loss_db, 4),
        "transmittance": float(f"{eta:.8g}"),
        "signal_gain_q_mu": float(f"{q_mu:.8g}"),
        "qber": round(e_mu, 6),
        "single_photon_qber_e1": round(e_1, 6),
        "key_rate_per_pulse": float(f"{key_rate_per_pulse:.8g}"),
        "key_rate_bps": round(key_rate_bps, 2),
        "key_rate_kbps": round(key_rate_bps / 1000.0, 4),
        "secure": bool(key_rate_per_pulse > 0.0),
    }


def compute_link_model(out_path: Path = LINK_OUT_PATH) -> dict:
    """Compute 0..100 km decoy-state BB84 points, factory-scale links, and write JSON."""
    distances_km = [float(5 * i) for i in range(21)]  # 0, 5, 10, ..., 100 km
    points = [evaluate_decoy_bb84_at_distance(d) for d in distances_km]

    factory_distances_km = [0.1, 0.2, 0.5, 1.0]
    factory_links = [evaluate_decoy_bb84_at_distance(d) for d in factory_distances_km]

    # Scan 1 km steps up to 250 km to locate exact maximum secure distance.
    max_secure_distance_km = 0
    for d in range(251):
        if evaluate_decoy_bb84_at_distance(float(d))["secure"]:
            max_secure_distance_km = d

    p0 = points[0]
    p50 = next(pt for pt in points if pt["distance_km"] == 50.0)
    p100 = next(pt for pt in points if pt["distance_km"] == 100.0)

    payload = {
        "simulation": True,
        "model": "BB84 asymptotic decoy-state (GLLP / Lo-Ma-Chen 2005)",
        "parameters": {
            "fiber_loss_db_per_km": FIBER_LOSS_DB_PER_KM,
            "detector_efficiency": DETECTOR_EFFICIENCY,
            "dark_count_prob_per_gate": DARK_COUNT_PROB_PER_GATE,
            "optical_error_rate": OPTICAL_ERROR_RATE,
            "signal_mean_photons_mu": SIGNAL_MEAN_PHOTONS,
            "error_correction_efficiency_f_ec": ERROR_CORRECTION_EFF,
            "sifting_factor_q": SIFTING_FACTOR,
            "pulse_rate_hz": PULSE_RATE_HZ,
        },
        "summary": {
            "max_secure_distance_km": max_secure_distance_km,
            "key_rate_at_0km_kbps": p0["key_rate_kbps"],
            "key_rate_at_50km_kbps": p50["key_rate_kbps"],
            "key_rate_at_100km_kbps": p100["key_rate_kbps"],
            "qber_at_0km": p0["qber"],
            "qber_at_50km": p50["qber"],
            "qber_at_100km": p100["qber"],
        },
        "points": points,
        "factory_links": factory_links,
        "sources": [
            {
                "parameter": "fiber_loss_db_per_km = 0.20 dB/km",
                "reference": "ITU-T Recommendation G.652, Characteristics of a single-mode optical fibre and cable (typical attenuation ~0.20 dB/km at 1550 nm C-band).",
            },
            {
                "parameter": "detector_efficiency = 0.15, dark_count_prob_per_gate = 1.7e-6, optical_error_rate = 0.015",
                "reference": "C. Gobby, Z. L. Yuan, and A. J. Shields, 'Quantum key distribution over 122 km of standard telecom fiber', Applied Physics Letters 84, 3762 (2004); and X. Ma, B. Qi, Y. Zhao, and H.-K. Lo, 'Practical decoy state for quantum key distribution', Physical Review A 72, 012326 (2005) (Table I InGaAs/InP APD telecom QKD benchmark parameters: 10-20% efficiency, Y_0 ~ 1.7e-6).",
            },
            {
                "parameter": "Asymptotic decoy-state BB84 secret key rate formula R = q * [Q_1*(1 - h2(e_1)) - Q_mu*f_EC*h2(E_mu)] with mu = 0.5, f_EC = 1.16",
                "reference": "H.-K. Lo, X. Ma, and K. Chen, 'Decoy State Quantum Key Distribution', Physical Review Letters 94, 230504 (2005); D. Gottesman, H.-K. Lo, N. Lutkenhaus, and J. Preskill, 'Security of quantum key distribution with imperfect devices' (GLLP), Quantum Information & Computation 4, 325 (2004).",
            },
            {
                "parameter": "11% QBER one-way BB84 security limit",
                "reference": "P. W. Shor and J. Preskill, 'Simple Proof of Security of the BB84 Quantum Key Distribution Protocol', Physical Review Letters 85, 441 (2000).",
            },
        ],
    }

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return payload


def main() -> None:
    data = compute_link_model()
    print(
        f"Decoy-state BB84 Fibre Link Model "
        f"(loss={FIBER_LOSS_DB_PER_KM} dB/km, eta_det={DETECTOR_EFFICIENCY*100:.0f}%, "
        f"Y0={DARK_COUNT_PROB_PER_GATE:.1e})"
    )
    print(f"Max secure distance (1 km step scan): {data['summary']['max_secure_distance_km']} km")
    print("-" * 78)
    print(f"{'Dist (km)':>10s} | {'Loss (dB)':>9s} | {'QBER':>8s} | {'Key Rate (kbps)':>16s} | {'Secure'}")
    print("-" * 78)
    for pt in data["points"]:
        print(
            f"{pt['distance_km']:10.0f} | {pt['channel_loss_db']:9.1f} | "
            f"{pt['qber']*100:7.2f}% | {pt['key_rate_kbps']:16.4f} | {pt['secure']}"
        )
    print("-" * 78)


if __name__ == "__main__":
    main()
