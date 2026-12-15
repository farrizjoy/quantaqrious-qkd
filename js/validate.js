/* validate.js — live validation of the simulator against reference cases.
 * Fills #validation on the Method tab the first time it becomes visible.
 * Fixed seeds, so the numbers are the same on every load. */
(function () {
  'use strict';
  const RUNS = 20, N = 2000, QRNG_BITS = 100000;
  const pct = (v, d = 2) => (v * 100).toFixed(d) + '%';
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

  // Repeat a protocol RUNS times with seeds base, base+1, ... and collect a statistic.
  function repeat(fn, base) {
    const xs = [];
    for (let r = 0; r < RUNS; r++) xs.push(fn(base + r));
    const s = QKD.meanStd(xs);
    s.se = s.std / Math.sqrt(xs.length);
    return s;
  }
  // Pass if |mean - theory| <= 3 standard errors (or exact match when the spread is zero).
  function within(s, theory) { return Math.abs(s.mean - theory) <= Math.max(3 * s.se, 1e-12); }
  const fmtP = (s) => `${pct(s.mean)} ± ${pct(s.std)}`;
  const tolP = (s) => (s.se > 0 ? `± ${pct(3 * s.se)}` : 'exact');

  function compute() {
    const rows = [];
    const add = (name, expected, measured, tol, pass) => rows.push({ name, expected, measured, tol, pass: !!pass });

    // ---------- BB84 ----------
    const bbQ = (eve, noise, base) => repeat((seed) => QKD.bb84({ n: N, eve, noise, seed }).qber, base);
    const ideal = bbQ(0, 0, 101);
    add('1. BB84, ideal channel: QBER', '0 (exact)', fmtP(ideal), 'exact', ideal.mean === 0 && ideal.std === 0);
    const sift = repeat((seed) => QKD.bb84({ n: N, seed }).sifted / N, 101);
    add('2. BB84 sift fraction (bases match)', '50.00%', fmtP(sift), tolP(sift), within(sift, 0.5));
    const cases = [
      ['3. BB84, full intercept-resend (Eve 100%)', 1, 0, 201],
      ['4. BB84, Eve 50%', 0.5, 0, 301],
      ['5. BB84, noise 5%, no Eve', 0, 0.05, 401],
      ['6. BB84, Eve 100% + noise 5%', 1, 0.05, 501],
    ];
    for (const [name, f, p, base] of cases) {
      const s = bbQ(f, p, base), th = QKD.bb84TheoryQBER(f, p);
      add(name + ': QBER', pct(th) + (f && p ? ' (e(1−p)+(1−e)p, e=f/4)' : ''), fmtP(s), tolP(s), within(s, th));
    }

    // ---------- B92 ----------
    const b92Runs = (eve, base) => { const fr = [], q = []; for (let r = 0; r < RUNS; r++) { const o = QKD.b92({ n: N, eve, seed: base + r }); fr.push(o.sifted / N); q.push(o.qber); } return [fr, q]; };
    const stat = (xs) => { const s = QKD.meanStd(xs); s.se = s.std / Math.sqrt(xs.length); return s; };
    const [b0f, b0q] = b92Runs(0, 601).map(stat);
    add('7. B92, no Eve: conclusive fraction and QBER', '25.00% and 0 (exact)', `${fmtP(b0f)}; QBER ${fmtP(b0q)}`, `${tolP(b0f)}; exact`, within(b0f, 0.25) && b0q.mean === 0 && b0q.std === 0);
    const b1q = stat(b92Runs(1, 701)[1]);
    add('8. B92, full Eve: QBER', '33.33% (1/3)', fmtP(b1q), tolP(b1q), within(b1q, 1 / 3));

    // ---------- E91 ----------
    const e0 = repeat((seed) => QKD.e91({ n: N, seed }).S, 801);
    add('9. E91, no Eve: CHSH S', '2√2 ≈ 2.828', `${e0.mean.toFixed(3)} ± ${e0.std.toFixed(3)}`, `± ${(3 * e0.se).toFixed(3)}`, within(e0, 2 * Math.SQRT2) && e0.mean > 2);
    const e1 = repeat((seed) => QKD.e91({ n: N, eve: 1, seed }).S, 901);
    add('10. E91, full Eve: CHSH S', '√2 ≈ 1.414 (≤ 2, classical)', `${e1.mean.toFixed(3)} ± ${e1.std.toFixed(3)}`, `± ${(3 * e1.se).toFixed(3)}`, within(e1, Math.SQRT2) && e1.mean <= 2);

    // ---------- QRNG ----------
    const t45 = QKD.randomnessTests(QKD.qrng(QRNG_BITS, 2026, 45));
    const nPass = t45.tests.filter((t) => t.pass).length;
    add('11. QRNG at 45°, 100k bits: 4 randomness tests', '4 of 4 pass (p ≥ 0.01)', `${nPass} of 4 pass (min p = ${Math.min(...t45.tests.map((t) => t.p)).toFixed(3)})`, 'all p ≥ 0.01', nPass === 4);
    const b40 = QKD.qrng(QRNG_BITS, 2027, 40), th40 = Math.sin(40 * QKD.DEG) ** 2;
    const f40 = b40.reduce((s, v) => s + v, 0) / QRNG_BITS, se40 = Math.sqrt(th40 * (1 - th40) / QRNG_BITS);
    add('12. QRNG at 40°, 100k bits: fraction of ones', `sin²40° = ${th40.toFixed(4)}`, f40.toFixed(4), `± ${(3 * se40).toFixed(4)}`, Math.abs(f40 - th40) <= 3 * se40);

    // ---------- post-processing, cipher, relay ----------
    let same = 0, minLen = Infinity;
    const finals = [];
    for (let r = 0; r < RUNS; r++) {
      const d = QKD.distill(QKD.bb84({ n: N, noise: 0.03, seed: 1001 + r }), { seed: 7 + 10 * r });
      if (!d.aborted && d.match && d.finalLength > 0) { same++; minLen = Math.min(minLen, d.finalLength); finals.push(d.aliceFinal); }
    }
    add('13. Error correction + privacy amplification, noise 3%', `${RUNS} of ${RUNS} final keys identical`, `${same} of ${RUNS} identical (shortest ${minLen === Infinity ? 0 : minLen} bits)`, 'exact', same === RUNS);

    const msg = 'Start line 3: 120 units, torque 45 Nm';
    const key = finals[0] && finals[0].length >= msg.length * 8 ? finals[0] : QKD.qrng(msg.length * 8, 31, 45);
    const back = QKD.otpDecrypt(QKD.otpEncrypt(msg, key), key);
    add('14. One-time pad round trip', 'decrypt(encrypt(m)) = m', back === msg ? 'identical' : 'different', 'exact', back === msg);

    const links = [QKD.qrng(256, 41, 45), QKD.qrng(256, 42, 45), QKD.qrng(256, 43, 45)];
    const rel = QKD.relayForward(links);
    add('15. Trusted relay (Control Room → Body Shop → Paint Shop → Final Assembly)', 'recovered key = Control Room key', `${rel.ok ? 'identical' : 'different'} (${rel.length} bits)`, 'exact', rel.ok);
    return rows;
  }

  function render(el) {
    const t0 = (typeof performance !== 'undefined' ? performance : Date).now();
    let rows;
    try { rows = compute(); } catch (e) { el.innerHTML = `<p class="small bad">✗ Validation could not run: ${esc(e.message)}</p>`; return; }
    const ms = Math.round((typeof performance !== 'undefined' ? performance : Date).now() - t0);
    const passed = rows.filter((r) => r.pass).length;
    const body = rows.map((r) => `<tr><td class="l">${esc(r.name)}</td><td class="mono">${esc(r.expected)}</td><td class="mono">${esc(r.measured)}</td><td class="mono">${esc(r.tol)}</td><td class="${r.pass ? 'ok' : 'bad'}">${r.pass ? '✓ pass' : '✗ fail'}</td></tr>`).join('');
    el.innerHTML =
      `<div class="tablewrap"><table><thead><tr><th class="l">Reference case</th><th>Expected (theory)</th><th>Measured in this browser</th><th>Tolerance</th><th>Result</th></tr></thead><tbody>${body}</tbody></table></div>` +
      `<p class="small"><b class="${passed === rows.length ? 'ok' : 'bad'}">${passed} of ${rows.length} checks pass</b> (computed in ${ms} ms). ` +
      `Repeated cases: ${RUNS} runs × ${N} qubits (or pairs) with fixed seeds, shown as mean ± sample standard deviation. ` +
      `Tolerance is 3 standard errors of the mean (3·std/√${RUNS}); QRNG fractions use the binomial standard error over ${QRNG_BITS / 1000}k bits; "exact" means no deviation allowed.</p>` +
      `<p class="small">Python/NumPy (50 runs × 2000, seed 2026) and Qiskit Aer give the same values: see <span class="mono">results/README.md</span>.</p>`;
  }

  function start() {
    const el = document.getElementById('validation'), sec = document.getElementById('about');
    if (!el || !sec || typeof QKD === 'undefined') return;
    let done = false;
    const go = () => { if (done) return; done = true; el.innerHTML = '<p class="small">Running validation…</p>'; setTimeout(() => render(el), 30); };
    if (sec.classList.contains('active')) { go(); return; }
    const mo = new MutationObserver(() => { if (sec.classList.contains('active')) { mo.disconnect(); go(); } });
    mo.observe(sec, { attributes: true, attributeFilter: ['class'] });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else setTimeout(start, 0);
})();
