# QuantaQrious QKD demonstrator: technical report

Team QuantaQrious, VIT Chennai. Quantum-Learn-A-Thon final round, part 2, 15 December 2026.

**Nature of the work: software simulation.** No hardware or optical setup was used. Every result below comes from code in this repository and can be reproduced with the commands in section 7.

## 1. Problem and scope

Build an educational quantum key distribution (QKD) demonstrator that makes the protocol flow observable (Alice prepares → channel / Eve → Bob measures → basis comparison → sifting → QBER check → key use) and covers BB84 (mandatory), B92, E91, a QRNG with statistical checks, a systematic QBER study, and a trusted-node network that feeds the key into a classical cipher.

**Our application:** the factory digital twin from the earlier round. A Control Room sends production commands (for example "set welder robot R7 to 80%") to Final Assembly. There is no direct fibre, so keys are relayed through trusted nodes in the Body Shop and Paint Shop buildings. Each command is one-time-pad encrypted with a QKD key. If Eve taps a fibre, that link's QBER rises above 11%, its key is discarded and the route switches to the other relay.

**In scope:** protocol logic, intercept-resend eavesdropping, bit-flip channel noise, post-processing (QBER estimation, error correction, privacy amplification), key forwarding at relays, one-time pad.
**Out of scope:** photon loss and distance, detector imperfections, multi-photon / photon-number-splitting attacks, finite-key security proofs, real optical hardware.

## 2. Tools and platform

| Component | Tool | Version |
|---|---|---|
| Interactive demonstrator | Plain JavaScript in the browser (`index.html`, `js/qkd.js`) | any modern browser, no build |
| Reproducible study | Python + NumPy (`sim/qkd_sim.py`) | Python 3.13.18, NumPy 2.5.3 |
| Circuit-level cross-check | Qiskit + Qiskit Aer, AerSimulator stabilizer method (`sim/qiskit_check.py`) | qiskit 2.6.3, qiskit-aer 0.18.4 |
| Maths tests | Node.js (`tests/test.js`, 27 tests) | Node 22 |

## 3. Model and assumptions

- **Qubits:** ideal single photons with linear polarisation. Measuring a photon at angle φ with a polariser at θ gives the aligned outcome with probability cos²(φ − θ).
- **BB84:** bases rectilinear (0°/90°) and diagonal (45°/135°), chosen uniformly by Alice and Bob.
- **Channel noise:** each photon flips to the orthogonal polarisation with probability p, so an honest channel gives QBER = p. (In Qiskit this is a Pauli-Y error.)
- **Eve:** intercept-resend on a fraction f of photons, measuring in a random BB84 basis and resending what she saw. Theory: QBER = e(1 − p) + (1 − e)p with e = f/4.
- **B92:** bit 0 → 0°, bit 1 → 45°. Bob keeps only conclusive results (an outcome orthogonal to one of Alice's states).
- **E91:** pairs in |Φ+⟩. Alice measures at 0°, 22.5° or 45°; Bob at 22.5°, 45° or 67.5°. Equal angles give the key; CHSH S = E(0°,22.5°) − E(0°,67.5°) + E(45°,22.5°) + E(45°,67.5°). Eve measures the pair in a random BB84 basis and resends a product state.
- **QRNG:** a photon at angle θ measured in the H/V basis (θ = 45° is |+⟩, a fair coin). Other angles model a misaligned source.
- **Post-processing:** 25% of the sifted key is revealed to estimate QBER; abort above 11%. Error correction is Cascade-style block parity with binary search over shuffled passes, ended by a 32-parity public check. Privacy amplification is Toeplitz hashing to n(1 − h(Q)) − leaked − 10 bits. The public channel is assumed authenticated.
- **Trusted nodes:** relays are physically secure and honest and learn the key they forward. Each relay announces k(in) ⊕ k(out); the receiver XORs it with its own link key to recover the sender's key.
- **Randomness:** seeded generators (mulberry32 in JS, `numpy.random.default_rng` in Python), so each run is reproducible from its seed.

## 4. Parameters

| Study | Qubits or pairs per run | Runs per setting | Settings |
|---|---|---|---|
| BB84 QBER vs noise | 2,000 | 50 | f ∈ {0, 0.5, 1}, p = 0–15% in 1% steps |
| BB84 QBER vs Eve | 2,000 | 50 | f = 0–1 in 0.1 steps, p ∈ {0, 3%} |
| B92, E91 | 2,000 | 50 | f ∈ {0, 0.5, 1}, p ∈ {0, 2%, 5%} |
| QRNG | 100,000 bits | 1 per angle | θ ∈ {45°, 44°, 42°, 40°}, raw and von Neumann |
| Qiskit BB84 | 2,000 (100 circuits × 20 qubits) | 1 | f ∈ {0, 0.5, 1}, p ∈ {0, 5%} |
| Factory network | 4,000 per link | 30 | p = 0–8%, f ∈ {0, 0.3, 1} |

Root seed 2026 for the Python study. Raw per-run rows are in `results/bb84_qber_vs_noise.csv` and `results/bb84_qber_vs_eve.csv`.

## 5. Results (mean ± standard deviation across runs)

### 5.1 BB84: separating noise from eavesdropping

| Eve f | Noise p | QBER (sim) | QBER (theory) | Decision at 11% |
|---|---|---|---|---|
| 0 | 0 | 0.00 ± 0.00% | 0.00% | continue |
| 0 | 3% | 3.24 ± 0.63% | 3.00% | continue |
| 0 | 5% | 4.88 ± 0.76% | 5.00% | continue |
| 0 | 10% | 9.98 ± 1.04% | 10.00% | continue |
| 0.5 | 0 | 12.36 ± 0.99% | 12.50% | abort |
| 1 | 0 | 24.90 ± 1.39% | 25.00% | abort |
| 1 | 5% | 27.52 ± 1.22% | 27.50% | abort |

Sift efficiency 50.2% (theory 50%). Figures: `results/figures/bb84_qber_vs_noise.png`, `results/figures/bb84_qber_vs_eve.png`.

**Qiskit cross-check** (circuit-level, Eve as a real mid-circuit measurement): 0.00% with no Eve and no noise, 5.19 ± 0.69% with 5% noise, 24.16 ± 1.36% with full Eve, 28.79 ± 1.44% with full Eve and 5% noise (± standard error). All within about 1.1 standard errors of theory.

### 5.2 Secondary protocols

| Protocol | Key bits per photon / pair | QBER, no Eve, 2% noise | QBER, full Eve | Extra check |
|---|---|---|---|---|
| BB84 | 50.2% | ≈ 2% | 24.90 ± 1.39% | none |
| B92 | 25.1% | 3.79 ± 0.70% | 33.77 ± 1.98% | none |
| E91 | 22.3% | 1.93 ± 0.71% | 25.10 ± 2.18% | CHSH S |

E91 CHSH value: S = 2.841 ± 0.082 without Eve (theory 2√2 ≈ 2.828), 2.110 ± 0.103 with Eve on half the pairs (theory 2.121), and 1.391 ± 0.113 with full Eve (theory 1.414). S above the classical bound of 2 shows the pairs are still entangled. Figure: `results/figures/e91_chsh_vs_eve.png`.

### 5.3 QRNG

At 45° (fair source) all four tests pass on 100,000 bits: monobit p = 0.95, runs p = 0.83, 4-bit chi-square p = 0.39, lag-1 autocorrelation p = 0.82. A source tilted by only 1° (44°, 48.1% ones) fails monobit, runs and chi-square. After von Neumann extraction every tilted source passes all four tests, at the cost of keeping about 25% of the bits.

### 5.4 Factory network (key use)

| Noise per link | Eve | Aborted links | Final key bits per link (of 4,000 photons) | Keys identical after correction |
|---|---|---|---|---|
| 0% | none | 0/30 | 1,346 ± 29 | 30/30 |
| 2% | none | 0/30 | 936 ± 85 | 30/30 |
| 5% | none | 0/30 | 349 ± 122 | 30/30 |
| 8% | none | 0/30 | 25 ± 45 | 30/30 |
| 2% | 30% of photons | 2/30 | ≈ 0 | 28/28 |
| 2% | all photons | 30/30 | 0 | n/a |

A 75-character command needs 600 key bits, so one 4,000-photon session at 2% noise carries one command with margin. With Eve on the Control Room–Body Shop fibre, that link aborts and the command goes through the Paint Shop relay. With Eve on both paths no command is sent.

## 6. Observations and limitations

1. Without Eve, QBER equals the channel noise; full intercept-resend adds a clear 25% signature, so at our noise levels Eve is always caught.
2. From one QBER value Alice and Bob cannot tell noise from Eve, so every error is charged to Eve. Partial attacks hide under the 11% threshold (f ≈ 0.44 reaches it), but privacy amplification then shrinks the key to almost nothing (section 5.4, f = 0.3).
3. Noise is costly well before the abort threshold: at 8% noise error correction leaks so many bits that the final key is close to zero.
4. B92 needs only two states but keeps half as many bits as BB84 and shows a higher QBER under the same attack. E91 adds a source-independent check (the Bell test) at the cost of a lower key yield.
5. Passing statistical tests shows the absence of obvious bias, not true randomness: a pseudo-random generator also passes them. Our QRNG is a simulation.
6. Limitations: ideal single photons, no loss, intercept-resend only, asymptotic key-length formula, and trusted relays that learn every key they forward.

## 7. Reproduce

```
open index.html                                    # interactive demonstrator
node tests/test.js                                 # 27 maths tests
python3 sim/qkd_sim.py --runs 50 --n 2000 --seed 2026 --out results
python3 sim/qiskit_check.py --qubits 2000 --width 20 --seed 2026 --out results
```

Every tab of the demonstrator also has a seed field, and tab 02 exports its raw runs as CSV.
