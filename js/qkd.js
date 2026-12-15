/* qkd.js — protocol maths for the QKD demonstrator. Pure functions, no DOM.
 * Global `QKD` in the browser, `require('./js/qkd.js')` in Node.
 *
 * SIMULATION MODEL (stated once, used everywhere)
 * - Qubits are ideal single photons with linear polarisation. A state is an
 *   angle phi (radians): |phi> = cos(phi)|H> + sin(phi)|V>.
 * - Measuring at angle theta gives outcome 0 ("aligned with theta") with
 *   probability cos^2(phi - theta) (Malus's law / Born rule), else outcome 1
 *   (aligned with theta + 90deg). The state collapses to the outcome's angle.
 * - BB84 bases: Z (rectilinear) = 0deg, X (diagonal) = 45deg. Bit b in basis
 *   B is the angle B + b*90deg.
 * - Channel noise: after the channel, each qubit's polarisation is flipped to
 *   the orthogonal state with probability p (a bit-flip error in whatever basis
 *   it was prepared). This gives QBER = p for an honest channel.
 * - Eve: intercept-resend. On a fraction f of qubits she measures in a random
 *   BB84 basis and resends the state she saw. Expected QBER from Eve alone is
 *   f/4. Combined with noise: Q = e(1-p) + (1-e)p, e = f/4.
 * - Randomness: a seeded PRNG (mulberry32) so every run is reproducible.
 *   It stands in for the quantum randomness of real hardware.
 */
(function (root) {
  'use strict';
  const DEG = Math.PI / 180;
  const Z = 0, X = 45 * DEG;

  // ---------- reproducible randomness ----------
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const bit = (rng) => (rng() < 0.5 ? 0 : 1);

  // ---------- single-qubit measurement ----------
  function measure(phi, theta, rng) {
    const c = Math.cos(phi - theta);
    const out = rng() < c * c ? 0 : 1;
    return { out, phi: theta + out * 90 * DEG };
  }
  const encode = (b, basisAngle) => basisAngle + b * 90 * DEG;
  const basisAngle = (k) => (k === 0 ? Z : X); // 0 -> Z (+), 1 -> X (x)

  // ---------- BB84 ----------
  /** Run BB84 over n qubits. opts: {n, eve (0..1), noise (0..1), seed}.
   *  Returns per-qubit rows plus raw/sifted keys and QBER. */
  function bb84(opts) {
    const n = opts.n | 0, f = opts.eve || 0, p = opts.noise || 0;
    const rng = mulberry32(opts.seed == null ? 1 : opts.seed);
    const rows = new Array(n);
    const aliceKey = [], bobKey = [];
    let errors = 0;
    for (let i = 0; i < n; i++) {
      const aBit = bit(rng), aBasis = bit(rng), bBasis = bit(rng);
      let phi = encode(aBit, basisAngle(aBasis));
      let eveBasis = -1, eveBit = -1;
      if (f > 0 && rng() < f) {
        eveBasis = bit(rng);
        const m = measure(phi, basisAngle(eveBasis), rng);
        eveBit = m.out; phi = m.phi; // resend what she saw
      }
      const flipped = p > 0 && rng() < p;
      if (flipped) phi += 90 * DEG;
      const bBit = measure(phi, basisAngle(bBasis), rng).out;
      const match = aBasis === bBasis;
      if (match) {
        aliceKey.push(aBit); bobKey.push(bBit);
        if (aBit !== bBit) errors++;
      }
      rows[i] = { i, aBit, aBasis, eveBasis, eveBit, flipped, bBasis, bBit, match, error: match && aBit !== bBit };
    }
    const sifted = aliceKey.length;
    return { n, eve: f, noise: p, rows, aliceKey, bobKey, sifted, errors, qber: sifted ? errors / sifted : 0 };
  }

  /** Expected BB84 QBER for intercept fraction f and flip noise p. */
  function bb84TheoryQBER(f, p) { const e = f / 4; return e * (1 - p) + (1 - e) * p; }

  /** Estimate QBER by publicly revealing a random sample of the sifted key.
   *  Returns the remaining (unrevealed) keys and the estimate. */
  function estimateQBER(aliceKey, bobKey, fraction, seed) {
    const rng = mulberry32(seed);
    const keepA = [], keepB = [];
    let shown = 0, bad = 0;
    for (let i = 0; i < aliceKey.length; i++) {
      if (rng() < fraction) { shown++; if (aliceKey[i] !== bobKey[i]) bad++; }
      else { keepA.push(aliceKey[i]); keepB.push(bobKey[i]); }
    }
    return { shown, bad, qber: shown ? bad / shown : 0, aliceKey: keepA, bobKey: keepB };
  }

  // ---------- error correction: Cascade-style block parity + binary search ----------
  /** Bob corrects his key against Alice's using public parities.
   *  Returns corrected key and number of parity bits leaked. Several passes with
   *  a shared random permutation, block size ~0.73/Q as in Cascade pass 1. */
  function correctErrors(aliceKey, bobKey, qber, seed, passes) {
    const n = aliceKey.length;
    const b = bobKey.slice();
    let leaked = 0;
    const rng = mulberry32(seed);
    let size = Math.max(4, Math.round(0.73 / Math.max(qber, 0.01)));
    const parity = (key, idx) => idx.reduce((s, j) => s ^ key[j], 0);
    const maxSize = Math.max(4, n >> 2);
    // Each pass: shuffle (after the first), split into blocks, fix one error in
    // every block whose parity differs. Stop once a public check of 32 random
    // subset parities agrees (those 32 bits also count as leaked).
    for (let pass = 0; pass < (passes || 40); pass++) {
      const perm = [...Array(n).keys()];
      if (pass > 0) for (let i = n - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
      for (let s = 0; s < n; s += size) {
        let idx = perm.slice(s, s + size);
        leaked++;
        if (parity(aliceKey, idx) === parity(b, idx)) continue;
        while (idx.length > 1) { // binary search for the odd error
          const half = idx.slice(0, idx.length >> 1);
          leaked++;
          idx = parity(aliceKey, half) !== parity(b, half) ? half : idx.slice(idx.length >> 1);
        }
        b[idx[0]] ^= 1;
      }
      size = Math.min(maxSize, size * 2);
      if (pass >= 3) {
        let agree = true;
        for (let k = 0; k < 32; k++) { leaked++; let pa = 0, pb = 0; for (let i = 0; i < n; i++) if (rng() < 0.5) { pa ^= aliceKey[i]; pb ^= b[i]; } if (pa !== pb) agree = false; }
        if (agree) break;
      }
    }
    let left = 0; for (let i = 0; i < n; i++) if (aliceKey[i] !== b[i]) left++;
    return { key: b, leaked, remainingErrors: left };
  }

  // ---------- privacy amplification: Toeplitz hashing ----------
  const h2 = (q) => (q <= 0 || q >= 1 ? 0 : -q * Math.log2(q) - (1 - q) * Math.log2(1 - q));
  /** Output length: n(1 - h(Q)) - leaked - safety, never below 0. */
  function finalKeyLength(n, qber, leaked, safety) {
    return Math.max(0, Math.floor(n * (1 - h2(qber)) - leaked - (safety == null ? 10 : safety)));
  }
  function toeplitzHash(key, outLen, seed) {
    const n = key.length, rng = mulberry32(seed);
    const diag = Array.from({ length: n + outLen - 1 }, () => bit(rng)); // public random seed
    const out = new Array(outLen);
    for (let r = 0; r < outLen; r++) {
      let s = 0;
      for (let c = 0; c < n; c++) s ^= diag[r - c + n - 1] & key[c];
      out[r] = s;
    }
    return out;
  }

  /** Full post-processing: sample for QBER, abort above threshold, correct,
   *  amplify. Returns everything the UI needs to show each step. */
  function distill(run, opts) {
    const o = Object.assign({ sample: 0.25, threshold: 0.11, seed: 7 }, opts || {});
    const est = estimateQBER(run.aliceKey, run.bobKey, o.sample, o.seed);
    const res = { estimate: est, threshold: o.threshold, aborted: false };
    if (est.qber > o.threshold || est.aliceKey.length < 16) { res.aborted = true; res.reason = est.qber > o.threshold ? 'qber' : 'short'; return res; }
    const ec = correctErrors(est.aliceKey, est.bobKey, est.qber, o.seed + 1);
    const len = finalKeyLength(est.aliceKey.length, Math.max(est.qber, 0.005), ec.leaked, 10);
    res.ec = ec;
    res.finalLength = len;
    res.aliceFinal = toeplitzHash(est.aliceKey, len, o.seed + 2);
    res.bobFinal = toeplitzHash(ec.key, len, o.seed + 2);
    res.match = res.aliceFinal.every((v, i) => v === res.bobFinal[i]);
    return res;
  }

  // ---------- symmetric cipher: one-time pad ----------
  function textToBits(str) {
    const bytes = new TextEncoder().encode(str), out = [];
    for (const by of bytes) for (let k = 7; k >= 0; k--) out.push((by >> k) & 1);
    return out;
  }
  function bitsToText(bits) {
    const bytes = new Uint8Array(bits.length >> 3);
    for (let i = 0; i < bytes.length; i++) { let v = 0; for (let k = 0; k < 8; k++) v = (v << 1) | bits[i * 8 + k]; bytes[i] = v; }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
  const xorBits = (a, k) => a.map((v, i) => v ^ k[i]);
  function bitsToHex(bits) {
    let s = '';
    for (let i = 0; i + 8 <= bits.length; i += 8) { let v = 0; for (let k = 0; k < 8; k++) v = (v << 1) | bits[i + k]; s += v.toString(16).padStart(2, '0'); }
    return s;
  }
  /** One-time pad. Needs key.length >= message bits; returns null if too short. */
  function otpEncrypt(text, key) {
    const m = textToBits(text);
    if (key.length < m.length) return null;
    return xorBits(m, key.slice(0, m.length));
  }
  function otpDecrypt(cipherBits, key) { return bitsToText(xorBits(cipherBits, key.slice(0, cipherBits.length))); }

  // ---------- trusted-node relay ----------
  /** Key forwarding along a path of nodes. linkKeys[i] is the QKD key shared by
   *  path[i] and path[i+1]. Each relay announces k_in XOR k_out publicly; the
   *  receiver XORs every announcement into its own link key to recover the
   *  first link's key, which becomes the end-to-end key. */
  function relayForward(linkKeys) {
    const len = Math.min(...linkKeys.map((k) => k.length));
    const keys = linkKeys.map((k) => k.slice(0, len));
    const announcements = [];
    for (let i = 0; i + 1 < keys.length; i++) announcements.push(xorBits(keys[i], keys[i + 1]));
    let recovered = keys[keys.length - 1];
    for (let i = announcements.length - 1; i >= 0; i--) recovered = xorBits(recovered, announcements[i]);
    return { endToEnd: keys[0], announcements, recovered, ok: recovered.every((v, i) => v === keys[0][i]), length: len };
  }

  // ---------- B92 ----------
  /** B92: bit 0 -> |H> (0deg), bit 1 -> |+45>. Bob measures in Z or X at random.
   *  Z giving outcome 1 (V) rules out |H>, so bit = 1. X giving outcome 1 (-45)
   *  rules out |+45>, so bit = 0. Everything else is inconclusive and dropped. */
  function b92(opts) {
    const n = opts.n | 0, f = opts.eve || 0, p = opts.noise || 0;
    const rng = mulberry32(opts.seed == null ? 1 : opts.seed);
    const rows = [], aliceKey = [], bobKey = [];
    let errors = 0;
    for (let i = 0; i < n; i++) {
      const aBit = bit(rng);
      let phi = aBit === 0 ? Z : X;
      let eve = false;
      if (f > 0 && rng() < f) { eve = true; phi = measure(phi, basisAngle(bit(rng)), rng).phi; }
      if (p > 0 && rng() < p) phi += 90 * DEG;
      const bBasis = bit(rng);
      const out = measure(phi, basisAngle(bBasis), rng).out;
      let bBit = -1;
      if (out === 1) bBit = bBasis === 0 ? 1 : 0; // conclusive
      if (bBit >= 0) { aliceKey.push(aBit); bobKey.push(bBit); if (aBit !== bBit) errors++; }
      rows.push({ i, aBit, eve, bBasis, out, bBit, conclusive: bBit >= 0, error: bBit >= 0 && aBit !== bBit });
    }
    return { n, rows, aliceKey, bobKey, sifted: aliceKey.length, errors, qber: aliceKey.length ? errors / aliceKey.length : 0 };
  }

  // ---------- E91 ----------
  // Pairs in |Phi+> = (|HH> + |VV>)/sqrt2. Correlation E(a,b) = cos(2(a-b)).
  const E91_A = [0, 22.5, 45].map((d) => d * DEG);
  const E91_B = [22.5, 45, 67.5].map((d) => d * DEG);
  /** opts: {n, eve (fraction of pairs intercepted), noise, seed}.
   *  Eve measures each photon of an intercepted pair in a random BB84 basis and
   *  resends, which breaks the entanglement. */
  function e91(opts) {
    const n = opts.n | 0, f = opts.eve || 0, p = opts.noise || 0;
    const rng = mulberry32(opts.seed == null ? 1 : opts.seed);
    const counts = {}; // key "ai,bi" -> [n, sum of products]
    const aliceKey = [], bobKey = [];
    let errors = 0;
    for (let i = 0; i < n; i++) {
      const ai = Math.floor(rng() * 3), bi = Math.floor(rng() * 3);
      const a = E91_A[ai], b = E91_B[bi];
      let oa, ob;
      if (f > 0 && rng() < f) {
        // Eve measures both photons in her basis: product state, each photon at that angle.
        const eb = basisAngle(bit(rng));
        const ephi = eb + (rng() < 0.5 ? 0 : 90 * DEG); // her outcome is 50/50; both photons collapse to it
        oa = measure(ephi, a, rng).out; ob = measure(ephi, b, rng).out;
      } else {
        oa = bit(rng);                       // Alice's outcome is 50/50
        const post = a + oa * 90 * DEG;      // Bob's photon collapses to the same polarisation
        ob = measure(post, b, rng).out;
      }
      if (p > 0 && rng() < p) ob ^= 1;
      const key = ai + ',' + bi;
      if (!counts[key]) counts[key] = [0, 0];
      counts[key][0]++; counts[key][1] += oa === ob ? 1 : -1;
      if (Math.abs(a - b) < 1e-9) { aliceKey.push(oa); bobKey.push(ob); if (oa !== ob) errors++; }
    }
    const E = (ai, bi) => { const c = counts[ai + ',' + bi]; return c && c[0] ? c[1] / c[0] : 0; };
    // CHSH with a = 0, 45 and b = 22.5, 67.5
    const S = E(0, 0) - E(0, 2) + E(2, 0) + E(2, 2);
    return { n, counts, E, S, aliceKey, bobKey, sifted: aliceKey.length, errors, qber: aliceKey.length ? errors / aliceKey.length : 0 };
  }

  // ---------- QRNG ----------
  /** Simulated QRNG: prepare |phi> and measure in Z. phi = 45deg is a fair
   *  coin (|+>); other angles model a biased/misaligned source. */
  function qrng(n, seed, angleDeg) {
    const rng = mulberry32(seed), phi = (angleDeg == null ? 45 : angleDeg) * DEG;
    const out = new Array(n);
    for (let i = 0; i < n; i++) out[i] = measure(phi, Z, rng).out;
    return out;
  }
  /** Von Neumann extractor: 01 -> 0, 10 -> 1, 00/11 dropped. Removes bias from
   *  independent bits. */
  function vonNeumann(bits) { const o = []; for (let i = 0; i + 1 < bits.length; i += 2) if (bits[i] !== bits[i + 1]) o.push(bits[i]); return o; }

  // special functions for p-values
  function erfc(x) { // Numerical Recipes erfcc, |err| < 1.2e-7
    const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
    const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? r : 2 - r;
  }
  function lgamma(x) {
    const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
    let y = x, tmp = x + 5.5; tmp -= (x + 0.5) * Math.log(tmp);
    let ser = 1.000000000190015; for (const v of c) ser += v / ++y;
    return -tmp + Math.log(2.5066282746310005 * ser / x);
  }
  /** Regularised upper incomplete gamma Q(a, x), for chi-square p-values. */
  function igamc(a, x) {
    if (x <= 0) return 1;
    if (x < a + 1) { // series for P, return 1 - P
      let sum = 1 / a, del = sum, ap = a;
      for (let n = 0; n < 500; n++) { ap++; del *= x / ap; sum += del; if (Math.abs(del) < Math.abs(sum) * 1e-14) break; }
      return 1 - sum * Math.exp(-x + a * Math.log(x) - lgamma(a));
    }
    let b = x + 1 - a, c = 1 / 1e-300, d = 1 / b, h = d; // continued fraction
    for (let i = 1; i < 500; i++) {
      const an = -i * (i - a); b += 2;
      d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300;
      c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300;
      d = 1 / d; const del = d * c; h *= del; if (Math.abs(del - 1) < 1e-14) break;
    }
    return Math.exp(-x + a * Math.log(x) - lgamma(a)) * h;
  }

  /** Basic randomness checks (NIST SP 800-22 style, simplified). Pass if p >= 0.01. */
  function randomnessTests(bits) {
    const n = bits.length, ones = bits.reduce((s, v) => s + v, 0), pi = ones / n;
    // 1. Monobit frequency
    const sObs = Math.abs(2 * ones - n) / Math.sqrt(n);
    const pMono = erfc(sObs / Math.SQRT2);
    // 2. Runs test
    let runs = 1; for (let i = 1; i < n; i++) if (bits[i] !== bits[i - 1]) runs++;
    const tau = 2 / Math.sqrt(n);
    const pRuns = Math.abs(pi - 0.5) >= tau ? 0 : erfc(Math.abs(runs - 2 * n * pi * (1 - pi)) / (2 * Math.sqrt(2 * n) * pi * (1 - pi)));
    // 3. Chi-square on 4-bit blocks (16 categories, 15 dof)
    const m = Math.floor(n / 4), freq = new Array(16).fill(0);
    for (let i = 0; i < m; i++) freq[(bits[4 * i] << 3) | (bits[4 * i + 1] << 2) | (bits[4 * i + 2] << 1) | bits[4 * i + 3]]++;
    const expct = m / 16; let chi = 0; for (const f of freq) chi += (f - expct) ** 2 / expct;
    const pChi = igamc(7.5, chi / 2);
    // 4. Lag-1 serial correlation
    let same = 0; for (let i = 1; i < n; i++) if (bits[i] === bits[i - 1]) same++;
    const corr = (2 * same - (n - 1)) / (n - 1);
    const pCorr = erfc(Math.abs(corr) * Math.sqrt(n - 1) / Math.SQRT2);
    const t = (name, stat, p) => ({ name, stat, p, pass: p >= 0.01 });
    return {
      n, ones, fractionOnes: pi, blockFreq: freq,
      tests: [t('Monobit frequency', sObs, pMono), t('Runs', runs, pRuns), t('Chi-square, 4-bit blocks (15 dof)', chi, pChi), t('Lag-1 autocorrelation', corr, pCorr)],
    };
  }

  // ---------- statistics over repeated runs ----------
  function meanStd(xs) {
    const m = xs.reduce((s, v) => s + v, 0) / xs.length;
    const v = xs.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, xs.length - 1);
    return { mean: m, std: Math.sqrt(v) };
  }
  /** Repeat BB84 `runs` times per setting. Returns rows {eve, noise, mean, std, theory, raw[]}. */
  function qberSweep(cfg) {
    const out = [];
    let seed = cfg.seed || 1000;
    for (const f of cfg.eves) for (const p of cfg.noises) {
      const raw = [];
      for (let r = 0; r < cfg.runs; r++) raw.push(bb84({ n: cfg.n, eve: f, noise: p, seed: seed++ }).qber);
      const s = meanStd(raw);
      out.push({ eve: f, noise: p, mean: s.mean, std: s.std, theory: bb84TheoryQBER(f, p), raw });
    }
    return out;
  }

  const api = {
    DEG, mulberry32, measure, bb84, bb84TheoryQBER, estimateQBER, correctErrors, h2, finalKeyLength, toeplitzHash, distill,
    textToBits, bitsToText, xorBits, bitsToHex, otpEncrypt, otpDecrypt, relayForward,
    b92, e91, E91_A, E91_B, qrng, vonNeumann, randomnessTests, erfc, igamc, meanStd, qberSweep,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QKD = api;
})(typeof window !== 'undefined' ? window : globalThis);
