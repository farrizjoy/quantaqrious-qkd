# QuantaQrious QKD: an educational quantum key distribution demonstrator

Team **QuantaQrious**, VIT Chennai. Quantum-Learn-A-Thon final round.

An interactive **simulation** of BB84 (with intercept-resend Eve and channel noise), a repeated-run QBER study, B92, E91 with a CHSH Bell test, a QRNG with statistical checks, and a trusted-node network in which QKD keys one-time-pad encrypt commands in a smart factory.

## Run it
Open `index.html` in any browser. No install, no build. (Or `python3 -m http.server 8000` and visit http://localhost:8000.)

| Tab | What you see |
|---|---|
| 01 BB84 | Step through Alice → channel/Eve → Bob → basis comparison → sifting → QBER check → key, one photon per row |
| 02 Eavesdropping & QBER | QBER vs noise and vs Eve fraction over many runs, with theory lines, the 11% threshold and CSV export |
| 03 B92 & E91 | Both protocols with Eve and noise; CHSH S gauge; comparison table with BB84 |
| 04 QRNG | Random bits from measuring \|+⟩, four statistical tests, bias and von Neumann extraction |
| 05 Factory secure commands | Control Room → trusted relays → Final Assembly; click a fibre to add Eve and watch the route switch |
| Method | Model, assumptions, what is not modelled, facilitator steps |

## Reproduce the numbers
```
node tests/test.js
python3 sim/qkd_sim.py --runs 50 --n 2000 --seed 2026 --out results
python3 sim/qiskit_check.py --qubits 2000 --width 20 --seed 2026 --out results
```
Results, raw CSVs and figures are in `results/`. The technical report is `docs/report.md`.

## Layout
`js/qkd.js` protocol maths (pure, tested) · `js/app.js` UI · `js/chart.js` charts · `sim/` Python and Qiskit · `results/` raw data · `tests/` · `docs/` · `notebook/`.

Simulation only: ideal single photons, seeded pseudo-randomness. See CLAUDE.md and COORDINATION.md for the team's working rules.
