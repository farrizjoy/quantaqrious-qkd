# Learning modules

All modules below are **software simulations**. No hardware is connected.

## 01. BB84: prepare, measure and sift

- **Objective:** follow Alice's random bit and basis through the channel to Bob, compare bases and form a sifted key.
- **Prerequisites:** bits, binary measurement outcomes and the idea that measuring in a different basis gives a random result.
- **Learning outcome:** explain why about half the photons survive sifting and how Eve or noise creates errors.
- **Sample input:** 4,000 qubits, Eve 100%, noise 0%, seed 42.
- **Expected output:** approximately 2,000 sifted bits; QBER around 25%, above the 11% abort threshold. The exact sample varies with seed.
- **Observe:** Why are mismatched bases discarded? Why does intercept-resend create errors? Why does a clean run retain about half the bits?
- **Label:** Simulation.

## 02. QBER study: noise and eavesdropping

- **Objective:** compare QBER across repeated runs while varying channel noise and Eve's interception fraction separately.
- **Prerequisites:** BB84 and the definition QBER = erroneous sifted bits / tested sifted bits.
- **Learning outcome:** recognise the noise floor, the 25% full intercept-resend signature and the 11% abort threshold.
- **Sample input:** 2,000 qubits per run, 50 runs, noise p = 0% and Eve f = 0%, 50%, 100%.
- **Expected output:** theory predicts 0%, 12.5% and 25% QBER respectively on a clean channel. The repository study measured 0.00 ± 0.00%, 12.36 ± 0.99% and 24.90 ± 1.39%.
- **Observe:** How does noise-only QBER change with p? Why is full Eve near 25%, not 50%? Can one QBER measurement identify whether errors came from noise or Eve?
- **Label:** Simulation.

## 03. B92 and E91

- **Objective:** compare a two-state protocol with an entanglement-based protocol and inspect the CHSH Bell value.
- **Prerequisites:** polarisation bases, non-orthogonal states and basic correlation.
- **Learning outcome:** explain B92's lower conclusive rate and how E91's Bell test responds to eavesdropping.
- **Sample input:** B92 2,000 photons with no Eve; E91 2,000 pairs with no Eve, then repeat with full Eve.
- **Expected output:** ideal B92 conclusive rate is about 25%. E91 no-Eve CHSH S is close to 2.83; full Eve reduces it to around 1.41, below the classical bound of 2.
- **Observe:** Why does B92 discard inconclusive outcomes? What does S > 2 tell us? What changes when Eve measures and resends?
- **Label:** Simulation.

## 04. QRNG and statistical checks

- **Objective:** generate a bit stream from simulated polarisation measurement and test for obvious statistical bias.
- **Prerequisites:** probability, frequency and the meaning of a p-value.
- **Learning outcome:** identify source bias and understand the trade-off of von Neumann extraction.
- **Sample input:** 20,000 bits, source angle 45°, seed 7; then change angle to 40° and enable the extractor.
- **Expected output:** the 45° source is approximately balanced and the four tests should generally pass. A 40° source is biased; extraction reduces the output length and can reduce bias.
- **Observe:** Why is 45° the balanced setting? Which tests respond to bias? Why do passing tests not prove that a source is truly random?
- **Label:** Simulation.

## 05. Factory secure commands and trusted relays

- **Objective:** use generated link keys to encrypt a command and observe link abort and route selection.
- **Prerequisites:** BB84, XOR and the one-time-pad rule that a key bit is used once per message bit.
- **Learning outcome:** describe how trusted nodes forward keys and why a compromised relay remains a trust risk.
- **Sample input:** 4,000 qubits per link, 2% noise, seed 11; place Eve on Control Room–Body Shop.
- **Expected output:** the tapped link exceeds the QBER threshold and is discarded. The network switches to the Paint Shop route. Tapping both paths prevents sending the command.
- **Observe:** Why does the relay need to be trusted? Why does the XOR forwarding value not directly disclose the key? What happens when both paths fail?
- **Label:** Simulation (factory network is an analogy).
