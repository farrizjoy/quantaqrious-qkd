# QuantaQrious QKD: user and facilitator guide

**Software simulation** of ideal single photons with a seeded random generator; no hardware. Open `index.html` in any browser. Numbers below are what the page shows with default settings, so a facilitator can check the class is on track.

**Facilitator flow (15 minutes):** 01 step by step, then Eve at 100% (4 min) → 02 study (3 min) → 03 Bell test (3 min) → 04 bias (2 min) → 05 factory with Eve (3 min).

## 01 · BB84, step by step

**Objective:** follow one key from Alice's photons to a shared secret.
**Prerequisites:** a qubit has a basis; measuring in the wrong basis gives a random result.

**Do this**
1. Press **Next step →** six times, reading the line under the flow bar each time.
2. **Show all** jumps to the end; mismatched-basis rows fade out.
3. Drag **Eve intercepts** to 100%; red glyphs mark photons Eve changed.
4. Set Eve back to 0% and **Channel noise** to 5%.

**Expected output (seed 42)**
- 24 photons, 8 kept after sifting, QBER 0%: Alice's and Bob's sifted keys match.
- "Same settings with 4,000 qubits": 2,025 sifted bits, QBER 0.0%, 1,357 final secret key bits.
- Eve 100%: 4,000-qubit QBER 24.5% (theory 25%), sample QBER 25.3% > 11%, so **abort**.
- Noise 5%: QBER 4.7%, still below 11%, but the final key shrinks to 509 bits.

**Observation questions**
1. Why is the sifted key about half the photons? (8 of 24 is small-sample wobble; the 4,000 run shows 51%.)
2. With Eve at 100%, why are errors only on rows where Eve's basis differed from Alice's?
3. Can Alice and Bob tell 5% noise from Eve using QBER alone?

**Interpretation:** errors are Eve's only fingerprint, and noise leaves the same one, so every error counts against the key.

## 02 · Eavesdropping and QBER study

**Objective:** measure QBER over repeated runs, separating noise from Eve. **Prerequisites:** tab 01.

**Do this:** open the tab (it runs 30 × 2,000 qubits per point, seed 1000). **Download raw CSV** gives every run. Change **Seed** and **Run study** to show it is not a one-off.

**Expected output (table under the charts)**

| Eve | Noise | Mean QBER | Theory | Decision |
|---|---|---|---|---|
| 0% | 2% | 2.05% ± 0.51 | 2.00% | continue |
| 0% | 10% | 9.96% ± 0.92 | 10.00% | continue |
| 50% | 0% | 12.20% ± 0.99 | 12.50% | abort |
| 100% | 0% | 24.95% ± 1.24 | 25.00% | abort |

Right chart: about 2.5 QBER points per 10% of photons Eve touches; 11% is crossed between 40% and 50%.

**Observation questions**
1. Where does the no-Eve line cross 11%?
2. Why does the full-Eve line start at 25%, not 50%?
3. How many photons can Eve touch on a clean channel before she is caught?

**Interpretation:** dots sit on the theory lines (Q = e(1−p) + (1−e)p, e = f/4), validating the simulator. One QBER number cannot separate noise from Eve.

## 03 · B92 and E91

**Objective:** run two more protocols and compare with BB84. **Prerequisites:** tab 01; entangled pairs for E91.

**Do this:** **Run** each card, then set **Eve** to 100% and run again.

**Expected output**
- B92 (4,000 photons): 993 conclusive bits (24.8%), QBER 0%. Eve 100%: QBER 31.1%.
- E91 (9,000 pairs): CHSH |S| = 2.814, 1,993 key bits, QBER 0%, "Bell inequality violated". Eve 100%: |S| = 1.412, QBER 26.0%, "No Bell violation".
- Comparison table (20 runs): key per photon BB84 49.9%, B92 25.1%, E91 22.4%; QBER at 2% noise 2.0%, 3.9%, 2.1%.

**Observation questions**
1. Why does B92 keep only about a quarter of its photons?
2. Why does noise hurt B92 about twice as much as BB84?
3. Why can E91 catch Eve without trusting the photon source?

**Interpretation:** B92 needs only two states but wastes more and suffers more from noise. E91 adds a second alarm: the Bell test.

## 04 · QRNG

**Objective:** make random bits by measuring |+⟩ in H/V and test them.

**Do this:** open the tab (20,000 bits, 45°, seed 7). Set **Source angle** to 40°, then tick **Von Neumann extractor**.

**Expected output**
- 45°: 49.8% ones; all four tests pass (monobit p = 0.62, runs 0.50, chi-square 0.78, lag-1 0.50).
- 40°: 40.7% ones; all four tests fail. The pixel image looks lighter.
- 40° + extractor: 4,807 bits left from 20,000, 49.4% ones, all tests pass.

**Observation questions**
1. At p = 0.01, how often should a good generator fail a test by chance?
2. What did the extractor cost?

**Interpretation:** tests catch bias but cannot prove randomness; a real QRNG's value is a physically unpredictable source.

## 05 · Factory secure commands

**Objective:** send an encrypted command across a factory network with trusted relays. **Prerequisites:** tab 01; XOR.

**Do this**
1. Open the tab (4,000 qubits per link, 2% noise, seed 11); read the steps on the right.
2. Click the **Control Room – Body Shop** line to put Eve on it.
3. Also click **Control Room – Paint Shop**.

**Expected output**
- No Eve: all 4 links pass (QBER 1.6–2.0%), route via the Body Shop, 908-bit key, 560-bit command decrypted correctly.
- Eve on Control Room – Body Shop: QBER 24.4%, link aborts, route switches to the Paint Shop.
- Eve on both paths: "No secure route". The command is held.

**Observation questions**
1. The relay announces k1 ⊕ k2 in public. Why does that not reveal the key?
2. What can a dishonest relay do?
3. Why can each key bit be used only once?

**Interpretation:** QKD protects the fibres; relays must be trusted because each holds the key in the clear.
