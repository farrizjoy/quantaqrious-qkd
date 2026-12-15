# User and facilitator guide

## Before the session
Open `index.html` in a modern browser. No install, build step or internet connection is required once the files are available. Alternatively run `python3 -m http.server 8000` and open `http://localhost:8000`. This is a **software simulation**, not a hardware experiment.

## User instructions
1. Select a tab from the top navigation and read its objective and model notes.
2. Change the qubit count, Eve fraction, noise or seed as needed.
3. Use **Run**, **Generate** or **Distribute keys** to update the simulation.
4. Compare measurements with the displayed theory and the 11% BB84 abort threshold.
5. In the factory tab, click a fibre to toggle Eve on that link, then distribute keys again.

## Facilitator instructions
Ask learners to predict outcomes before enabling Eve. Keep noise-only and Eve-only cases separate when explaining QBER. Explain that statistical tests can reveal bias but cannot prove physical randomness. In the factory example, make clear that relays are trusted and may learn the keys they forward.

## Five-step judge walkthrough (about 3 minutes)

1. **BB84 (40 s):** Open tab 01. Press **Next step** through preparation, channel, measurement, basis comparison and sifting. Set Eve to 100%. Show QBER near 25%, above the 11% abort threshold.
2. **QBER study (35 s):** Open tab 02 and run the study. Compare the separate noise and Eve sweeps, repeated-run spread and theory lines. Full intercept-resend predicts 25% QBER on a clean channel.
3. **B92 and E91 (35 s):** Open tab 03 and run both cards. Highlight B92's lower conclusive rate and E91's honest CHSH value near 2.83. Enable Eve and show S falling below 2.
4. **QRNG (30 s):** Open tab 04 and generate at 45°. Point to the four statistical checks. Change the source angle to 40° and enable the von Neumann extractor to demonstrate bias reduction and output cost.
5. **Factory (40 s):** Open tab 05 and distribute keys. Click Control Room–Body Shop to enable Eve, then distribute again. Show the link abort and route switch to Paint Shop. Enable Eve on both routes to show the command is held.

## Interpretation notes
- BB84 retains about half its photons because Alice and Bob choose between two bases independently.
- Full intercept-resend creates about 25% QBER: Eve chooses the wrong basis half the time, disturbing those states.
- QBER alone cannot distinguish channel noise from Eve.
- Trusted relays are a security assumption, not a solved problem.
- Do not describe the app as a hardware QRNG, production QKD deployment or security certification.
