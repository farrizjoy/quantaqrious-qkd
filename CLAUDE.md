# CLAUDE.md: read this first

Brief for any AI (or person) working in this repo. Several AIs work here at once: **farriz-claude** (Farriz), **tony-claude** (TonyTech-335 / Anbolir), **antigravity** (Farriz's second AI) and **nissanth-ai** (Nissanth). **Read COORDINATION.md before every work block.**

**chatgpt** (Farriz's documentation AI) edits documentation only: `docs/**`, `STATUS.md` and Log/handoff lines in COORDINATION.md. Code and data (index.html, css/, js/, tests/, sim/, results/, notebook/, README.md, CLAUDE.md) are off limits to it; changes there are reverted.

## Goal
Team **QuantaQrious**, VIT Chennai, Quantum-Learn-A-Thon **final round, part 2**.
**Deadline: 1:00 PM IST sharp, 15 Dec 2026.** Stop adding features at 12:30; after that only fixes and docs.

Brief (from the problem statement): an educational QKD / secure-communication demonstrator.
Fixed requirements: **BB84** (mandatory: basis choice, measurement, sifting, raw/sifted key, Eve/QBER), **B92**, **E91**, **QRNG** with statistical checks, a **systematic QBER study** (noise vs eavesdropping, repeated runs), **trusted-node network** with key forwarding and use of the key in a classical cipher.
Additional requirement: an application showcasing the protocols. Ours: **the factory digital twin**: a Control Room sends production commands to Final Assembly over QKD-secured links, through trusted relay nodes in the Body Shop and Paint Shop. Eve taps a fibre, its QBER spikes, that link's key is discarded and the route switches.
Evidence they want: simulator used, assumptions, number of qubits/trials, basis choices, sifted length, QBER, noise separated from Eve, repeated runs, raw results + code to reproduce, clearly labelled as a **simulation**, a short technical report.

## File map
| Path | What it is |
|---|---|
| `index.html` | The demonstrator: tabs 01 BB84, 02 Eavesdropping & QBER, 03 B92 & E91, 04 QRNG, 05 Factory secure commands, Method |
| `js/qkd.js` | ALL protocol maths, pure functions, global `QKD` (also `require`-able). Model is in its header comment |
| `js/app.js` | Renders the tabs (DOM only, calls `QKD`) |
| `js/chart.js` | Tiny canvas chart, global `Chart.draw` |
| `css/style.css` | Palette, layout |
| `tests/test.js` | Maths tests: `node tests/test.js` must say all passed |
| `sim/qkd_sim.py` | NumPy re-implementation; writes raw CSVs + figures to `results/` |
| `sim/qiskit_check.py` | BB84 as Qiskit circuits on AerSimulator, cross-check of QBER |
| `results/` | Raw and summary CSVs, figures, results/README.md with headline numbers |
| `notebook/` | antigravity's Jupyter notebook (see COORDINATION.md) |
| `docs/` | report.md (technical report), plus team docs listed in COORDINATION.md |

## Simulation model (do not change without telling everyone)
Ideal single photons, polarisation angles. Measure at θ: P(aligned) = cos²(φ−θ). BB84 bases Z = 0°, X = 45°. Noise: flip to the orthogonal state with probability p (QBER = p). Eve: intercept-resend on fraction f in a random BB84 basis (QBER = f/4; combined Q = e(1−p) + (1−e)p, e = f/4). B92: 0 → 0°, 1 → 45°, keep conclusive results only. E91: |Φ+⟩, Alice 0/22.5/45°, Bob 22.5/45/67.5°, CHSH S ≈ 2.83 honest, ≈ 1.41 with full Eve. Seeded PRNG (mulberry32 in JS, numpy default_rng in Python), so every run is reproducible. Abort threshold 11%.

## Run and test
- Run: open `index.html` in a browser (no build, no npm). Or `python3 -m http.server 8000`.
- Test: `node tests/test.js` (all must pass before pushing a change to js/qkd.js). `node --check js/<file>.js` for any JS you touch.
- Python: `python3 sim/qkd_sim.py --runs 50 --n 2000 --seed 2026 --out results` and `python3 sim/qiskit_check.py --qubits 2000 --width 20 --seed 2026 --out results`.

## Style (same as yesterday's Lattice site)
| Use | Hex |
|---|---|
| Background / pale panels | #ffffff / #f3f5fa |
| Text / secondary / captions | #111318 / #5b6170 / #8a90a0 |
| Hairlines | #e3e6ee |
| Quantum channel, honest parties (cobalt) | #1f45d6, wash #e8edfc |
| Eve, attacks (vermilion) | #d9401e, wash #fbe9e4 |
| Good / bad status (always with a word or icon) | #12804b / #c62828 |

Fonts: Space Grotesk 600 headings, Inter body, JetBrains Mono numbers. White ground, no gradients, no glow. Plain English, short sentences. Always say "simulation".
