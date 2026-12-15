# Release notes

## Quantum-Learn-A-Thon final-round build

This version is an interactive **QKD software simulation** for learning and demonstration. It does not use quantum hardware.

### Included
- **01 BB84:** Alice and Bob basis selection, measurement, optional intercept-resend Eve, sifting and QBER/abort decision.
- **02 QBER study:** repeated runs, separate noise and Eve sweeps, theory comparisons and raw CSV export.
- **03 B92 and E91:** conclusive B92 outcomes and E91 CHSH Bell-test value.
- **04 QRNG:** seeded simulated bit generation, four statistical checks, source-angle bias and von Neumann extraction.
- **05 Factory secure commands:** trusted Body Shop and Paint Shop relays, link monitoring, route fallback and one-time-pad command encryption.
- **Method:** assumptions, limitations and fixed-seed validation checks.
- Supporting report, module guide, facilitator guide, architecture diagram and reproducibility outputs.

### Run locally
1. Clone or download the repository.
2. Open `index.html` directly in a modern browser. No build or package installation is needed.
3. If preferred, run `python3 -m http.server 8000` from the repository root and open `http://localhost:8000`.

### GitHub Pages
If Pages has been enabled for this repository, open the repository's **Settings → Pages** and use **Visit site** to get the published URL. The exact Pages URL is not recorded in the checked-in project files, so use the URL shown by GitHub rather than relying on an unverified address. Pages deployment may take several minutes after a push.

### Reproduce and test
```bash
node tests/test.js
python3 sim/qkd_sim.py --runs 50 --n 2000 --seed 2026 --out results
python3 sim/qiskit_check.py --qubits 2000 --width 20 --seed 2026 --out results
```

See [the technical report](report.md), [module guide](modules.md), [user and facilitator guide](guide.md) and [architecture](architecture.md).
