/* physics.js: physical link model for the 3D factory twin. Pure ES module, no DOM.
 *
 * What it estimates: how a real fibre BB84 link of a given length would perform
 * (detections, sifted and secret key per second), using typical published
 * component values. It is a back-of-envelope SIMULATION model, not a hardware
 * measurement.
 *
 * Assumptions (stated once):
 * - Ideal single-photon source at 1 GHz. Real systems use attenuated laser
 *   pulses plus the decoy-state method (Lo, Ma, Chen 2005) to get close to this.
 * - Standard single-mode fibre at 1550 nm, about 0.2 dB/km loss.
 * - InGaAs single-photon avalanche diode (SPAD) detectors: efficiency 10-25%
 *   (we use 20%), dark count about 1e-6 per gate, dead time limits the count
 *   rate (we assume 100 ns, so at most ~10 million counts per second).
 * - Optical misalignment error about 1%.
 * - Asymptotic secret fraction 1 - 2*h2(Q) (Shor-Preskill), abort above 11%.
 *   No finite-key corrections, so real numbers are lower.
 * - Eve: intercept-resend on a fraction f of photons, adding QBER f/4, combined
 *   exactly like QKD.bb84TheoryQBER in js/qkd.js.
 */

export const PARAMS = Object.freeze({
  alphaDbPerKm: 0.2,   // fibre attenuation at 1550 nm
  etaDet: 0.2,         // detector efficiency (typical InGaAs SPAD: 0.10-0.25)
  pDark: 1e-6,         // dark-count probability per gate
  eOpt: 0.01,          // optical misalignment error
  repRateHz: 1e9,      // source repetition rate
  deadTimeS: 100e-9,   // detector dead time (assumed, typical range 10 ns - 10 us)
  siftFactor: 0.5,     // BB84 with random bases keeps half
  abortQBER: 0.11,     // Shor-Preskill limit for one-way BB84
});

export const SOURCES = [
  { label: 'Fibre loss', value: '≈ 0.2 dB/km at 1550 nm', cite: 'ITU-T G.652 standard single-mode fibre; Corning SMF-28 data sheet', url: 'https://www.itu.int/rec/T-REC-G.652' },
  { label: 'Detectors', value: 'InGaAs SPAD, 10–25% efficient, dark counts ~1e-6 per gate', cite: 'Hadfield, Nature Photonics 3, 696 (2009)', url: 'https://doi.org/10.1038/nphoton.2009.230' },
  { label: 'QKD basics', value: 'BB84, QBER, error budget', cite: 'Gisin, Ribordy, Tittel, Zbinden, Rev. Mod. Phys. 74, 145 (2002)', url: 'https://doi.org/10.1103/RevModPhys.74.145' },
  { label: 'Secret key and 11% limit', value: 'r = 1 − 2·h(Q)', cite: 'Shor and Preskill, Phys. Rev. Lett. 85, 441 (2000)', url: 'https://doi.org/10.1103/PhysRevLett.85.441' },
  { label: 'Real sources', value: 'Laser pulses + decoy states instead of ideal single photons', cite: 'Lo, Ma, Chen, Phys. Rev. Lett. 94, 230504 (2005)', url: 'https://doi.org/10.1103/PhysRevLett.94.230504' },
  { label: 'Real networks', value: 'Metropolitan QKD networks deliver kbit/s-scale keys over tens of km', cite: 'Chen et al., Nature 589, 214 (2021)', url: 'https://doi.org/10.1038/s41586-020-03093-8' },
];

export const ASSUMPTIONS = [
  'Ideal single-photon source at 1 GHz (real systems: decoy-state laser pulses).',
  'Detector 20% efficient, dark count 1e-6 per gate, 100 ns dead time.',
  'Misalignment error 1%. Intercept-resend Eve adds f/4 to the QBER.',
  'Asymptotic key rate 1 − 2·h(Q), no finite-key effects: an upper estimate.',
  'Fibre lengths are invented for a compact plant. Everything here is a simulation.',
];

const h2 = (q) => (q <= 0 || q >= 1 ? 0 : -q * Math.log2(q) - (1 - q) * Math.log2(1 - q));
export { h2 };

const lenOf = (link) => (typeof link === 'number' ? link : link && link.lengthKm) || 0;

/** Fraction of photons that survive the fibre: 10^(-alpha*L/10). */
export function transmittance(lengthKm) {
  return Math.pow(10, -PARAMS.alphaDbPerKm * Math.max(0, lengthKm) / 10);
}

/** Probability that a gate gives a click at Bob (signal or dark count). */
export function detectionProb(link) {
  const s = PARAMS.etaDet * transmittance(lenOf(link));
  return s + PARAMS.pDark - s * PARAMS.pDark;
}

/** Hardware-only QBER: misaligned signal clicks plus half of the dark counts. */
export function baselineQBER(link) {
  const s = PARAMS.etaDet * transmittance(lenOf(link));
  return (PARAMS.eOpt * s + PARAMS.pDark / 2) / (s + PARAMS.pDark);
}

/** Two independent bit-flip sources combine like an XOR. */
export function combineFlips(a, b) { return a * (1 - b) + (1 - a) * b; }

/** Flip probability to feed QKD.bb84 for this link: hardware baseline plus the slider noise. */
export function channelNoise(link, noise) { return combineFlips(baselineQBER(link), Math.max(0, noise || 0)); }

/** Same formula as QKD.bb84TheoryQBER: e = f/4, Q = e(1-p) + (1-e)p. */
export function totalQBER(link, opts) {
  const o = opts || {};
  const p = channelNoise(link, o.noise);
  const e = Math.max(0, Math.min(1, o.eve || 0)) / 4;
  return e * (1 - p) + (1 - e) * p;
}

/** Per-second estimates for a real link at 1 GHz. */
export function rates(link, opts) {
  const q = totalQBER(link, opts);
  const raw = PARAMS.repRateHz * detectionProb(link);
  const detections = raw / (1 + raw * PARAMS.deadTimeS); // non-paralysable dead time
  const sifted = detections * PARAMS.siftFactor;
  const aborted = q > PARAMS.abortQBER;
  const secret = aborted ? 0 : Math.max(0, sifted * (1 - 2 * h2(q)));
  return { qber: q, transmittance: transmittance(lenOf(link)), detections, sifted, secret, aborted };
}

/** "4.1 Mbit/s" style formatting for rates in bit/s. */
export function fmtRate(bps) {
  if (!(bps > 0)) return '0 bit/s';
  if (bps >= 1e6) return (bps / 1e6).toFixed(bps >= 1e7 ? 0 : 1) + ' Mbit/s';
  if (bps >= 1e3) return (bps / 1e3).toFixed(bps >= 1e4 ? 0 : 1) + ' kbit/s';
  return Math.round(bps) + ' bit/s';
}
