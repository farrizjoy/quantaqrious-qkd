# QuantaQrious QKD: an educational quantum key distribution demonstrator

Team **QuantaQrious**, VIT Chennai. Quantum-Learn-A-Thon final round.

An interactive **simulation** of BB84 (with intercept-resend Eve and channel noise), a repeated-run QBER study, B92, E91 with a CHSH Bell test, a QRNG with statistical checks, and a trusted-node network in which QKD keys one-time-pad encrypt commands in a smart factory.

**Live site:** https://farrizjoy.github.io/quantaqrious-qkd/ (GitHub Pages from `main`, root). Everything is a **simulation**.

## Run it
Open `index.html` in a browser, no install and no build. For the 3D twin and the "checked three ways" section, serve the folder: `python3 -m http.server 8000`, then visit http://localhost:8000.

| Page | What it is |
|---|---|
| `index.html` | The main page: a long scrolling story with 9 live animated demos (polariser, sifting, Eve, QBER meter, noise vs Eve study, E91/CHSH, B92, QRNG, trusted relay), a 3D hero and results checked three ways (JS live, NumPy, Qiskit Aer) |
| `twin/` | Live 3D factory digital twin. Real BB84 batches on every fibre, Eve on any link (QBER spikes, link aborts, route switches), commands one-time-pad encrypted through trusted relays. Scales from the plant to 64 halls (30,000 instanced objects) with a measured fps / draw calls / triangles readout and a naive-vs-optimised toggle |
| `lab.html` | Classic tabbed lab with every control and step-by-step tables (01 BB84, 02 Eve & QBER, 03 B92 & E91, 04 QRNG, 05 Factory, Method with 15 reference checks) |

## Module checklist (problem statement)
| Requirement | Where |
|---|---|
| BB84: basis choice, measurement, sifting, raw/sifted key, QBER | index.html §1–4, lab.html tab 01, twin/ |
| Eavesdropping (intercept-resend) vs no-Eve baseline | index.html §3–4, lab.html tab 02, results/bb84_qber_vs_eve.csv |
| Systematic QBER study: noise vs Eve, repeated runs | index.html §5, lab.html tab 02, `sim/qkd_sim.py` (50 runs × 2,000 qubits), results/ |
| B92 and E91 (CHSH) | index.html §6, lab.html tab 03, results/b92_summary.csv, e91_summary.csv, results/qiskit/e91.json |
| QRNG with statistical tests | index.html §7, lab.html tab 04, results/qrng_tests.csv, results/qiskit/qrng.json |
| Trusted-node network, key forwarding, key used in a cipher (OTP) | index.html §8, lab.html tab 05, twin/, `sim/factory_study.js` → results/factory_*.csv |
| Application: smart-factory digital twin | twin/ |
| Qiskit simulation | `sim/qiskit_check.py`, results/qiskit/ (Aer: BB84 circuits, E91, QRNG, noise sweep), notebook/ |
| Per-module objective, prerequisites, outcome, observation questions, facilitator notes | docs/modules.md, docs/guide.md, docs/user-guide.md, lab.html Method |
| Technical report | docs/report.md |

## Who did what
- **Farriz**: direction, application choice, reviews and demo. His AI helpers: farriz-claude (site, protocol maths, tests, NumPy sim, 3D twin and its extras), antigravity (Jupyter notebook, Qiskit Aer runs, link model), chatgpt (documentation).
- **Tony** (TonyTech-335 / Anbolir) with tony-claude: 3D station models and campus assets, user guide, flow diagram, browser testing.
- **Nissanth** (with nissanth-ai): team member.

## Reproduce the numbers
```
node tests/test.js
python3 sim/qkd_sim.py --runs 50 --n 2000 --seed 2026 --out results
python3 sim/qiskit_check.py --qubits 2000 --width 20 --seed 2026 --out results
node sim/factory_study.js
```
Results, raw CSVs and figures are in `results/`. The technical report is `docs/report.md`.

## Layout
`js/qkd.js` protocol maths (pure, tested) · `js/story/` main page demos · `js/app.js` lab UI · `twin/` 3D twin (`scene.js`, `main.js`, `physics.js`, `stations.js`, `extras/`) · `js/chart.js` charts · `sim/` Python and Qiskit · `results/` raw data · `tests/` · `docs/` · `notebook/`.

Simulation only: ideal single photons, seeded pseudo-randomness. See CLAUDE.md and COORDINATION.md for the team's working rules.
