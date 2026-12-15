#!/usr/bin/env python3
"""qkd_sim.py - reproducible Monte Carlo study of BB84, B92, E91 and a QRNG.

Same physical model as js/qkd.js (the web demonstrator):
  * A qubit is a linearly polarised photon at angle phi:
    |phi> = cos(phi)|H> + sin(phi)|V>.
  * Measuring at angle theta gives outcome 0 with probability cos^2(phi - theta)
    (Born rule / Malus's law), else outcome 1; the state collapses to
    theta + outcome*90deg.
  * BB84 bases: Z = 0deg, X = 45deg. Bit b in basis B -> angle B + b*90deg.
  * Eve (intercept-resend) acts on a fraction f of qubits: she measures in a
    random BB84 basis and resends what she saw.
  * Channel noise: after Eve, each photon is flipped to the orthogonal state
    (+90deg) with probability p.
  * B92: bit 0 -> 0deg, bit 1 -> 45deg. Bob measures in Z or X at random; only
    outcome 1 is conclusive (Z,1 -> bit 1; X,1 -> bit 0).
  * E91: pairs in |Phi+>, E(a,b) = cos 2(a-b). Alice measures at 0, 22.5, 45deg,
    Bob at 22.5, 45, 67.5deg. CHSH S = E(0,22.5) - E(0,67.5) + E(45,22.5)
    + E(45,67.5). Key from matching angles (22.5, 45). Eve measures the pair in a
    random BB84 basis and resends a product state. Noise flips Bob's outcome.

NumPy only for the simulation (vectorised over runs x qubits). Seeds come from
numpy.random.default_rng with a fixed root seed, so every number is reproducible.

Usage: python3 sim/qkd_sim.py [--runs 50] [--n 2000] [--seed 2026] [--out results]
"""
import argparse
import csv
import math
import os
import platform
import sys
import time

import numpy as np

DEG = np.pi / 180.0
Z, X = 0.0, 45.0 * DEG
E91_A = np.array([0.0, 22.5, 45.0]) * DEG
E91_B = np.array([22.5, 45.0, 67.5]) * DEG
TSIRELSON = 2 * math.sqrt(2)


# ---------------------------------------------------------------- model
def measure(rng, phi, theta):
    """Vectorised Born-rule measurement. Returns (outcome, post-measurement angle)."""
    p0 = np.cos(phi - theta) ** 2
    out = (rng.random(np.shape(phi)) >= p0).astype(np.int8)
    return out, theta + out * (90 * DEG)


def rng_for(root_seed, *tags):
    """Independent, reproducible stream per (protocol, setting)."""
    return np.random.default_rng([root_seed, *tags])


def bb84(rng, runs, n, f, p):
    shape = (runs, n)
    a_bit = rng.integers(0, 2, shape, dtype=np.int8)
    a_basis = rng.integers(0, 2, shape, dtype=np.int8)
    b_basis = rng.integers(0, 2, shape, dtype=np.int8)
    phi = a_basis * X + a_bit * (90 * DEG)
    if f > 0:
        eve = rng.random(shape) < f
        e_basis = rng.integers(0, 2, shape, dtype=np.int8) * X
        _, e_phi = measure(rng, phi, e_basis)
        phi = np.where(eve, e_phi, phi)
    if p > 0:
        phi = phi + (rng.random(shape) < p) * (90 * DEG)
    b_bit, _ = measure(rng, phi, b_basis * X)
    match = a_basis == b_basis
    sifted = match.sum(axis=1)
    errors = (match & (a_bit != b_bit)).sum(axis=1)
    return sifted, errors


def bb84_theory(f, p):
    e = f / 4.0
    return e * (1 - p) + (1 - e) * p


def b92(rng, runs, n, f, p):
    shape = (runs, n)
    a_bit = rng.integers(0, 2, shape, dtype=np.int8)
    phi = a_bit * X  # bit 0 -> 0deg, bit 1 -> 45deg
    if f > 0:
        eve = rng.random(shape) < f
        e_basis = rng.integers(0, 2, shape, dtype=np.int8) * X
        _, e_phi = measure(rng, phi, e_basis)
        phi = np.where(eve, e_phi, phi)
    if p > 0:
        phi = phi + (rng.random(shape) < p) * (90 * DEG)
    b_basis = rng.integers(0, 2, shape, dtype=np.int8)
    out, _ = measure(rng, phi, b_basis * X)
    conclusive = out == 1
    b_bit = 1 - b_basis  # Z,1 -> 1 ; X,1 -> 0
    sifted = conclusive.sum(axis=1)
    errors = (conclusive & (a_bit != b_bit)).sum(axis=1)
    return sifted, errors


def b92_theory(f, p):
    """Exact expected (sift efficiency, QBER) by enumerating the model."""
    concl = err = 0.0
    for a_bit, phi0 in ((0, Z), (1, X)):
        states = [(1 - f, phi0)]  # (probability, angle) after Eve
        for eb in (Z, X):
            c2 = math.cos(phi0 - eb) ** 2
            states += [(f * 0.5 * c2, eb), (f * 0.5 * (1 - c2), eb + 90 * DEG)]
        for w, phi in states:
            for wn, ph in ((1 - p, phi), (p, phi + 90 * DEG)):
                for bb, bit_if_concl in ((Z, 1), (X, 0)):
                    pc = 0.5 * 0.5 * w * wn * math.sin(ph - bb) ** 2
                    concl += pc
                    if bit_if_concl != a_bit:
                        err += pc
    return concl, (err / concl if concl else 0.0)


def e91(rng, runs, n, f, p):
    """Returns sifted, errors, S per run."""
    shape = (runs, n)
    ai = rng.integers(0, 3, shape)
    bi = rng.integers(0, 3, shape)
    a, b = E91_A[ai], E91_B[bi]
    # honest pair: Alice 50/50, Bob's photon collapses to Alice's result
    oa = rng.integers(0, 2, shape, dtype=np.int8)
    ob, _ = measure(rng, a + oa * (90 * DEG), b)
    if f > 0:
        eve = rng.random(shape) < f
        e_phi = rng.integers(0, 2, shape) * X + rng.integers(0, 2, shape) * (90 * DEG)
        oa_e, _ = measure(rng, e_phi, a)
        ob_e, _ = measure(rng, e_phi, b)
        oa = np.where(eve, oa_e, oa)
        ob = np.where(eve, ob_e, ob)
    if p > 0:
        ob = ob ^ (rng.random(shape) < p).astype(np.int8)
    prod = np.where(oa == ob, 1, -1)
    cell = ai * 3 + bi
    run_idx = np.repeat(np.arange(runs), n).reshape(shape)
    flat = (run_idx * 9 + cell).ravel()
    cnt = np.bincount(flat, minlength=runs * 9).reshape(runs, 9)
    tot = np.bincount(flat, weights=prod.ravel(), minlength=runs * 9).reshape(runs, 9)
    E = np.divide(tot, cnt, out=np.zeros_like(tot), where=cnt > 0)
    e = lambda i, j: E[:, i * 3 + j]
    S = e(0, 0) - e(0, 2) + e(2, 0) + e(2, 2)
    key = np.isclose(a, b)
    sifted = key.sum(axis=1)
    errors = (key & (oa != ob)).sum(axis=1)
    return sifted, errors, S


def e91_theory_S(f, p):
    return TSIRELSON * (1 - f / 2) * (1 - 2 * p)


# ---------------------------------------------------------------- QRNG + tests
def qrng(rng, n, angle_deg):
    out, _ = measure(rng, np.full(n, angle_deg * DEG), Z)
    return out


def von_neumann(bits):
    m = len(bits) // 2 * 2
    a, b = bits[0:m:2], bits[1:m:2]
    return a[a != b]


def _lgamma(x):
    return math.lgamma(x)


def igamc(a, x):
    """Regularised upper incomplete gamma Q(a,x) (series / continued fraction)."""
    try:
        from scipy.special import gammaincc  # noqa: F401
        return float(gammaincc(a, x))
    except ImportError:
        pass
    if x <= 0:
        return 1.0
    if x < a + 1:
        s = d = 1.0 / a
        ap = a
        for _ in range(1000):
            ap += 1
            d *= x / ap
            s += d
            if abs(d) < abs(s) * 1e-15:
                break
        return 1.0 - s * math.exp(-x + a * math.log(x) - _lgamma(a))
    b = x + 1 - a
    c = 1e300
    d = 1 / b
    h = d
    for i in range(1, 1000):
        an = -i * (i - a)
        b += 2
        d = an * d + b
        d = d if abs(d) > 1e-300 else 1e-300
        c = b + an / c
        c = c if abs(c) > 1e-300 else 1e-300
        d = 1 / d
        delta = d * c
        h *= delta
        if abs(delta - 1) < 1e-15:
            break
    return math.exp(-x + a * math.log(x) - _lgamma(a)) * h


def randomness_tests(bits):
    """Same four tests as js/qkd.js randomnessTests (NIST SP 800-22 style)."""
    bits = np.asarray(bits, dtype=np.int64)
    n = len(bits)
    ones = int(bits.sum())
    pi = ones / n
    s_obs = abs(2 * ones - n) / math.sqrt(n)
    p_mono = math.erfc(s_obs / math.sqrt(2))
    runs = 1 + int((bits[1:] != bits[:-1]).sum())
    tau = 2 / math.sqrt(n)
    p_runs = 0.0 if abs(pi - 0.5) >= tau else math.erfc(
        abs(runs - 2 * n * pi * (1 - pi)) / (2 * math.sqrt(2 * n) * pi * (1 - pi)))
    m = n // 4
    blk = bits[:4 * m].reshape(m, 4) @ np.array([8, 4, 2, 1])
    freq = np.bincount(blk, minlength=16)
    exp = m / 16
    chi = float(((freq - exp) ** 2 / exp).sum())
    p_chi = igamc(7.5, chi / 2)
    same = int((bits[1:] == bits[:-1]).sum())
    corr = (2 * same - (n - 1)) / (n - 1)
    p_corr = math.erfc(abs(corr) * math.sqrt(n - 1) / math.sqrt(2))
    return n, pi, [("monobit", s_obs, p_mono), ("runs", runs, p_runs),
                   ("chi_square_4bit_15dof", chi, p_chi), ("lag1_autocorrelation", corr, p_corr)]


# ---------------------------------------------------------------- helpers
def ms(x):
    x = np.asarray(x, dtype=float)
    return float(x.mean()), float(x.std(ddof=1)) if len(x) > 1 else 0.0


def write_csv(path, header, rows, comment=None):
    with open(path, "w", newline="") as fh:
        if comment:
            for line in comment.splitlines():
                fh.write("# " + line + "\n")
        w = csv.writer(fh)
        w.writerow(header)
        for r in rows:
            w.writerow([f"{v:.6g}" if isinstance(v, float) else v for v in r])


def grid(lo, hi, step):
    return [round(v, 4) for v in np.arange(lo, hi + step / 2, step)]


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--runs", type=int, default=50)
    ap.add_argument("--n", type=int, default=2000)
    ap.add_argument("--seed", type=int, default=2026)
    ap.add_argument("--out", default="results")
    ap.add_argument("--qrng-n", type=int, default=100000)
    args = ap.parse_args()
    t0 = time.time()
    out = args.out
    os.makedirs(os.path.join(out, "figures"), exist_ok=True)
    R, N, SEED = args.runs, args.n, args.seed
    meta = (f"generated by sim/qkd_sim.py --runs {R} --n {N} --seed {SEED}; "
            f"python {platform.python_version()}, numpy {np.__version__}")

    # ---- BB84 sweeps
    raw_hdr = ["eve_fraction", "noise", "run", "qubits", "sifted", "errors", "qber", "theory_qber"]
    summary = {}  # (f,p) -> (mean,std,theory,mean_sift)

    def sweep(settings, tag):
        rows = []
        for k, (f, p) in enumerate(settings):
            sifted, errors = bb84(rng_for(SEED, 84, tag, k), R, N, f, p)
            q = errors / np.maximum(sifted, 1)
            th = bb84_theory(f, p)
            for r in range(R):
                rows.append([f, p, r, N, int(sifted[r]), int(errors[r]), float(q[r]), th])
            m, s = ms(q)
            summary.setdefault((f, p), (m, s, th, float(np.mean(sifted / N))))
        return rows

    noises = grid(0, 0.15, 0.01)
    eves = grid(0, 1, 0.1)
    rows_noise = sweep([(f, p) for f in (0.0, 0.5, 1.0) for p in noises], 1)
    rows_eve = sweep([(f, p) for p in (0.0, 0.03) for f in eves], 2)
    write_csv(os.path.join(out, "bb84_qber_vs_noise.csv"), raw_hdr, rows_noise, meta)
    write_csv(os.path.join(out, "bb84_qber_vs_eve.csv"), raw_hdr, rows_eve, meta)
    srows = [[f, p, R, N, v[3], v[0], v[1], v[2], v[0] - v[2]]
             for (f, p), v in sorted(summary.items())]
    write_csv(os.path.join(out, "bb84_summary.csv"),
              ["eve_fraction", "noise", "runs", "qubits", "sift_efficiency", "qber_mean", "qber_std",
               "theory_qber", "mean_minus_theory"], srows, meta)

    # ---- B92 and E91 summaries
    settings = [(f, p) for f in (0.0, 0.5, 1.0) for p in (0.0, 0.02, 0.05)]
    b92_rows, e91_rows = [], []
    for k, (f, p) in enumerate(settings):
        sifted, errors = b92(rng_for(SEED, 92, k), R, N, f, p)
        eff, q = sifted / N, errors / np.maximum(sifted, 1)
        th_eff, th_q = b92_theory(f, p)
        b92_rows.append([f, p, R, N, *ms(eff), th_eff, *ms(q), th_q])
        sifted, errors, S = e91(rng_for(SEED, 91, k), R, N, f, p)
        eff, q = sifted / N, errors / np.maximum(sifted, 1)
        e91_rows.append([f, p, R, N, *ms(eff), 2 / 9, *ms(q), bb84_theory(f, p),
                         *ms(S), e91_theory_S(f, p)])
    write_csv(os.path.join(out, "b92_summary.csv"),
              ["eve_fraction", "noise", "runs", "qubits", "sift_eff_mean", "sift_eff_std", "sift_eff_theory",
               "qber_mean", "qber_std", "qber_theory"], b92_rows, meta)
    write_csv(os.path.join(out, "e91_summary.csv"),
              ["eve_fraction", "noise", "runs", "pairs", "sift_eff_mean", "sift_eff_std", "sift_eff_theory",
               "qber_mean", "qber_std", "qber_theory", "S_mean", "S_std", "S_theory"], e91_rows, meta)

    # E91 S vs Eve fraction (for the figure)
    e91_eve_rows = []
    for k, f in enumerate(eves):
        _, _, S = e91(rng_for(SEED, 911, k), R, N, f, 0.0)
        e91_eve_rows.append([f, 0.0, R, N, *ms(S), e91_theory_S(f, 0.0)])
    write_csv(os.path.join(out, "e91_s_vs_eve.csv"),
              ["eve_fraction", "noise", "runs", "pairs", "S_mean", "S_std", "S_theory"], e91_eve_rows, meta)

    # ---- QRNG tests
    q_rows = []
    for k, ang in enumerate((45, 44, 42, 40)):
        raw = qrng(rng_for(SEED, 7, k), args.qrng_n, ang)
        for stage, bits in (("raw", raw), ("von_neumann", von_neumann(raw))):
            n, frac, tests = randomness_tests(bits)
            for name, stat, pv in tests:
                q_rows.append([ang, stage, n, frac, name, float(stat), pv, "PASS" if pv >= 0.01 else "FAIL"])
    write_csv(os.path.join(out, "qrng_tests.csv"),
              ["source_angle_deg", "stage", "bits", "fraction_ones", "test", "statistic", "p_value", "result"],
              q_rows, meta + f"; qrng n={args.qrng_n}; pass if p >= 0.01")

    # ---- figures
    figs = make_figures(out, summary, noises, eves, e91_eve_rows, R, N, SEED)

    # ---- README + stdout
    elapsed = time.time() - t0
    write_readme(out, args, summary, b92_rows, e91_rows, q_rows, figs, elapsed)
    print(f"QKD simulation  runs={R}  n={N}  seed={SEED}  numpy {np.__version__}  ({elapsed:.1f}s)")
    for f, p in [(0, 0), (0, 0.03), (0, 0.05), (0.5, 0), (1, 0), (1, 0.05)]:
        m, s, th, _ = summary[(float(f), float(p))]
        print(f"  BB84 eve={f:<3} noise={p:<4}  QBER {m*100:6.2f} +/- {s*100:4.2f} %   theory {th*100:6.2f} %")
    for r in b92_rows:
        if r[1] in (0.0, 0.05):
            print(f"  B92  eve={r[0]:<3} noise={r[1]:<4}  sift {r[4]*100:5.2f}%  QBER {r[7]*100:6.2f} +/- {r[8]*100:4.2f} %   theory {r[9]*100:6.2f} %")
    for r in e91_rows:
        if r[1] in (0.0, 0.05):
            print(f"  E91  eve={r[0]:<3} noise={r[1]:<4}  QBER {r[7]*100:6.2f} %  S {r[10]:.3f} +/- {r[11]:.3f}   theory {r[12]:.3f}")
    for r in q_rows:
        if r[4] == "monobit":
            fails = sum(1 for x in q_rows if x[0] == r[0] and x[1] == r[1] and x[7] == "FAIL")
            print(f"  QRNG {r[0]}deg {r[1]:<11} bits={r[2]:<6} ones={r[3]:.4f}  tests failed {fails}/4")
    print(f"  wrote {out}/ (figures: {'yes' if figs else 'skipped, matplotlib missing'})")


def make_figures(out, summary, noises, eves, e91_eve_rows, R, N, SEED):
    try:
        import matplotlib
        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
    except ImportError:
        return []
    # categorical slots 1-3 of the reference palette; text/grid in neutral inks
    C = ["#257de0", "#f47230", "#00b894"]
    INK, INK2, GRID = "#191919", "#666666", "#e5e5e5"
    plt.rcParams.update({"font.size": 10, "axes.edgecolor": INK2, "axes.labelcolor": INK,
                         "xtick.color": INK2, "ytick.color": INK2, "axes.spines.top": False,
                         "axes.spines.right": False, "axes.grid": True, "grid.color": GRID,
                         "grid.linewidth": 0.8, "lines.linewidth": 2})
    note = f"Simulated: {R} runs x {N} qubits per point, seed {SEED}. Error bars = 1 std across runs."
    paths = []

    # 1. QBER vs noise
    fig, ax = plt.subplots(figsize=(7, 4.4))
    xs = np.array(noises)
    for c, f in zip(C, (0.0, 0.5, 1.0)):
        m = np.array([summary[(f, p)][0] for p in noises]) * 100
        s = np.array([summary[(f, p)][1] for p in noises]) * 100
        th = np.array([bb84_theory(f, p) for p in noises]) * 100
        ax.plot(xs * 100, th, ls="--", lw=1.2, color=c, alpha=0.8)
        ax.errorbar(xs * 100, m, yerr=s, fmt="o-", ms=4, capsize=2, color=c, label=f"Eve on {int(f*100)}% of qubits")
    ax.axhline(11, color=INK2, lw=1.2, ls=":")
    ax.text(3, 11.4, "11% abort threshold", ha="left", color=INK2, fontsize=9)
    ax.plot([], [], ls="--", lw=1.2, color=INK2, label="Theory  e(1-p)+(1-e)p, e=f/4")
    ax.set_xlabel("Channel bit-flip noise p (%)")
    ax.set_ylabel("Measured QBER (%)")
    ax.set_title("BB84: QBER vs channel noise", loc="left", color=INK)
    ax.legend(frameon=False, fontsize=9, loc="upper left", ncol=2)
    ax.set_ylim(0, 45)
    fig.text(0.01, 0.01, note, fontsize=7.5, color=INK2)
    fig.tight_layout(rect=(0, 0.03, 1, 1))
    paths.append(os.path.join(out, "figures", "bb84_qber_vs_noise.png"))
    fig.savefig(paths[-1], dpi=160)
    plt.close(fig)

    # 2. QBER vs Eve fraction
    fig, ax = plt.subplots(figsize=(7, 4.4))
    xf = np.array(eves)
    for c, p in zip(C, (0.0, 0.03)):
        m = np.array([summary[(f, p)][0] for f in eves]) * 100
        s = np.array([summary[(f, p)][1] for f in eves]) * 100
        ax.plot(xf * 100, [bb84_theory(f, p) * 100 for f in eves], ls="--", lw=1.2, color=c, alpha=0.8)
        ax.errorbar(xf * 100, m, yerr=s, fmt="o-", ms=4, capsize=2, color=c, label=f"Noise p = {int(p*100)}%")
    ax.axhline(11, color=INK2, lw=1.2, ls=":")
    ax.text(1, 11.4, "11% abort threshold", color=INK2, fontsize=9)
    ax.plot([], [], ls="--", lw=1.2, color=INK2, label="Theory")
    ax.set_xlabel("Fraction of qubits intercepted by Eve (%)")
    ax.set_ylabel("Measured QBER (%)")
    ax.set_title("BB84: QBER vs intercept-resend fraction", loc="left", color=INK)
    ax.legend(frameon=False, fontsize=9, loc="lower right")
    ax.set_ylim(bottom=0)
    fig.text(0.01, 0.01, note, fontsize=7.5, color=INK2)
    fig.tight_layout(rect=(0, 0.03, 1, 1))
    paths.append(os.path.join(out, "figures", "bb84_qber_vs_eve.png"))
    fig.savefig(paths[-1], dpi=160)
    plt.close(fig)

    # 3. E91 S vs Eve fraction
    fig, ax = plt.subplots(figsize=(7, 4.4))
    f = np.array([r[0] for r in e91_eve_rows]) * 100
    m = np.array([r[4] for r in e91_eve_rows])
    s = np.array([r[5] for r in e91_eve_rows])
    ax.plot(f, [r[6] for r in e91_eve_rows], ls="--", lw=1.2, color=C[0], alpha=0.8, label="Theory  2√2(1 - f/2)")
    ax.errorbar(f, m, yerr=s, fmt="o-", ms=4, capsize=2, color=C[0], label="Simulated S (noise 0)")
    ax.axhline(TSIRELSON, color=INK2, lw=1.2, ls=":")
    ax.text(100, TSIRELSON + 0.05, "Tsirelson bound 2√2 ≈ 2.828", ha="right", color=INK2, fontsize=9)
    ax.axhline(2, color=INK, lw=1.2, ls="-.")
    ax.text(0, 1.95, "Classical (local hidden variable) limit S = 2", ha="left", va="top", color=INK, fontsize=9)
    ax.set_xlabel("Fraction of pairs intercepted by Eve (%)")
    ax.set_ylabel("CHSH value S")
    ax.set_title("E91: Bell violation destroyed by eavesdropping", loc="left", color=INK)
    ax.set_ylim(1, 3.1)
    ax.legend(frameon=False, fontsize=9, loc="lower left")
    fig.text(0.01, 0.01, note.replace("qubits", "pairs"), fontsize=7.5, color=INK2)
    fig.tight_layout(rect=(0, 0.03, 1, 1))
    paths.append(os.path.join(out, "figures", "e91_chsh_vs_eve.png"))
    fig.savefig(paths[-1], dpi=160)
    plt.close(fig)
    return paths


def write_readme(out, args, summary, b92_rows, e91_rows, q_rows, figs, elapsed):
    pc = lambda m, s: f"{m*100:.2f} ± {s*100:.2f} %"
    L = ["# Simulation results", "",
         "Generated by `sim/qkd_sim.py`. Do not edit by hand; re-run the command below.", "",
         "```", f"python3 sim/qkd_sim.py --runs {args.runs} --n {args.n} --seed {args.seed} --out {args.out}", "```", "",
         f"- Root seed: {args.seed} (numpy.random.default_rng, one stream per protocol and setting)",
         f"- Runs per setting: {args.runs}; qubits (or pairs) per run: {args.n}; QRNG bits: {args.qrng_n}",
         f"- Python {platform.python_version()}, NumPy {np.__version__}, platform {platform.system()} {platform.machine()}",
         f"- Runtime: {elapsed:.1f} s", "",
         "Values are mean ± sample standard deviation across runs. Model identical to `js/qkd.js`.", "",
         "## BB84", "", "| Eve fraction | Noise p | QBER (sim) | QBER (theory) |", "|---|---|---|---|"]
    for f, p in [(0, 0), (0, 0.03), (0, 0.05), (0, 0.10), (0.5, 0), (0.5, 0.03), (1, 0), (1, 0.03), (1, 0.05)]:
        m, s, th, _ = summary[(float(f), float(p))]
        L.append(f"| {f} | {p} | {pc(m, s)} | {th*100:.2f} % |")
    L += ["", f"Sift efficiency ≈ {summary[(0.0, 0.0)][3]*100:.1f} % (theory 50 %).", "",
          "## B92", "", "| Eve | Noise | Sift efficiency | QBER (sim) | QBER (theory) |", "|---|---|---|---|---|"]
    for r in b92_rows:
        L.append(f"| {r[0]} | {r[1]} | {pc(r[4], r[5])} (th {r[6]*100:.2f} %) | {pc(r[7], r[8])} | {r[9]*100:.2f} % |")
    L += ["", "## E91", "", "| Eve | Noise | Sift efficiency | QBER (sim) | CHSH S (sim) | S (theory) |",
          "|---|---|---|---|---|---|"]
    for r in e91_rows:
        L.append(f"| {r[0]} | {r[1]} | {pc(r[4], r[5])} | {pc(r[7], r[8])} | {r[10]:.3f} ± {r[11]:.3f} | {r[12]:.3f} |")
    L += ["", "S > 2 violates the CHSH inequality (entanglement intact); 2√2 ≈ 2.828 is the quantum maximum.", "",
          f"## QRNG randomness tests (n = {args.qrng_n} raw bits, pass if p ≥ 0.01)", "",
          "| Source angle | Stage | Bits | Fraction of ones | Monobit p | Runs p | Chi-square p | Lag-1 p |",
          "|---|---|---|---|---|---|---|---|"]
    groups = {}
    for r in q_rows:
        groups.setdefault((r[0], r[1]), []).append(r)
    for (ang, stage), rs in groups.items():
        ps = " | ".join(f"{x[6]:.3g}{'' if x[7] == 'PASS' else ' (fail)'}" for x in rs)
        L.append(f"| {ang}° | {stage} | {rs[0][2]} | {rs[0][3]:.4f} | {ps} |")
    L += ["", "## Files", "",
          "- `bb84_qber_vs_noise.csv`, `bb84_qber_vs_eve.csv`: one row per run",
          "- `bb84_summary.csv`, `b92_summary.csv`, `e91_summary.csv`, `e91_s_vs_eve.csv`: mean, std, theory per setting",
          "- `qrng_tests.csv`: test statistics and p-values"]
    L += [f"- `figures/{os.path.basename(p)}`" for p in figs] or ["- figures skipped (matplotlib not installed)"]
    qk = os.path.join(out, "README.md")
    # keep a Qiskit section written by sim/qiskit_check.py, if present
    tail = ""
    if os.path.exists(qk):
        txt = open(qk).read()
        i = txt.find("\n## Qiskit cross-check")
        if i >= 0:
            tail = txt[i:]
    with open(qk, "w") as fh:
        fh.write("\n".join(L) + "\n" + tail)


if __name__ == "__main__":
    sys.exit(main())
