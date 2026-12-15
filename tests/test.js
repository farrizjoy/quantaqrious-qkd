/* Plain-Node test suite for js/qkd.js. Run: node tests/test.js */
'use strict';
const path = require('path');
const Q = require(path.join(__dirname, '..', 'js', 'qkd.js'));

const tests = [];
const test = (name, fn) => tests.push({ name, fn });
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function near(actual, expected, tol, what) {
  assert(Math.abs(actual - expected) <= tol,
    `${what || 'value'}: got ${actual}, expected ${expected} +/- ${tol}`);
}
// Binomial-proportion tolerance: k sigma of sqrt(p(1-p)/n)
const sig = (p, n, k = 5) => k * Math.sqrt(Math.max(p * (1 - p), 1e-12) / n);
const eqArr = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const randBits = (n, seed) => { const r = Q.mulberry32(seed); return Array.from({ length: n }, () => (r() < 0.5 ? 0 : 1)); };
const D = Q.DEG;

// ---------- PRNG ----------
test('mulberry32: same seed gives same sequence', () => {
  const a = Q.mulberry32(42), b = Q.mulberry32(42), c = Q.mulberry32(43);
  const sa = [], sb = [], sc = [];
  for (let i = 0; i < 100; i++) { sa.push(a()); sb.push(b()); sc.push(c()); }
  assert(eqArr(sa, sb), 'sequences differ for same seed');
  assert(!eqArr(sa, sc), 'different seeds gave same sequence');
  assert(sa.every((v) => v >= 0 && v < 1), 'values outside [0,1)');
});

// ---------- measure ----------
test('measure: aligned state always gives outcome 0', () => {
  const r = Q.mulberry32(1);
  for (const th of [0, 45 * D, 22.5 * D, 90 * D]) for (let i = 0; i < 2000; i++) {
    const m = Q.measure(th, th, r);
    assert(m.out === 0, 'aligned gave 1');
    near(m.phi, th, 1e-12, 'collapsed angle');
  }
});
test('measure: orthogonal state always gives outcome 1', () => {
  const r = Q.mulberry32(2);
  for (const th of [0, 45 * D, 22.5 * D]) for (let i = 0; i < 2000; i++) {
    const m = Q.measure(th + 90 * D, th, r);
    assert(m.out === 1, 'orthogonal gave 0');
    near(m.phi, th + 90 * D, 1e-12, 'collapsed angle');
  }
});
test('measure: 45 deg off gives ~50% each outcome', () => {
  const r = Q.mulberry32(3), n = 20000; let ones = 0;
  for (let i = 0; i < n; i++) ones += Q.measure(45 * D, 0, r).out;
  near(ones / n, 0.5, sig(0.5, n), 'fraction of 1s');
});

// ---------- BB84 ----------
test('bb84: no Eve, no noise -> QBER exactly 0, sifted ~ n/2', () => {
  const n = 20000, r = Q.bb84({ n, eve: 0, noise: 0, seed: 11 });
  assert(r.errors === 0 && r.qber === 0, `qber ${r.qber}`);
  near(r.sifted / n, 0.5, sig(0.5, n), 'sifted fraction');
  assert(r.rows.length === n && eqArr(r.aliceKey, r.bobKey), 'keys differ');
});
function qberCase(eve, noise, seed) {
  const n = 20000, r = Q.bb84({ n, eve, noise, seed });
  const th = Q.bb84TheoryQBER(eve, noise);
  near(r.qber, th, sig(th, r.sifted), `QBER (eve=${eve}, noise=${noise})`);
  return r;
}
test('bb84: full Eve -> QBER ~ 0.25', () => { const r = qberCase(1, 0, 21); near(r.qber, 0.25, sig(0.25, r.sifted)); });
test('bb84: half Eve -> QBER ~ 0.125', () => { const r = qberCase(0.5, 0, 22); near(r.qber, 0.125, sig(0.125, r.sifted)); });
test('bb84: noise 5% -> QBER ~ 0.05', () => { const r = qberCase(0, 0.05, 23); near(r.qber, 0.05, sig(0.05, r.sifted)); });
test('bb84: Eve 0.6 + noise 0.08 matches bb84TheoryQBER', () => { qberCase(0.6, 0.08, 24); qberCase(1, 0.1, 25); });
test('bb84TheoryQBER exact values', () => {
  near(Q.bb84TheoryQBER(0, 0), 0, 1e-15);
  near(Q.bb84TheoryQBER(1, 0), 0.25, 1e-15);
  near(Q.bb84TheoryQBER(0, 0.1), 0.1, 1e-15);
  near(Q.bb84TheoryQBER(1, 0.1), 0.25 * 0.9 + 0.75 * 0.1, 1e-15);
});
test('bb84: same seed -> identical run', () => {
  const a = Q.bb84({ n: 3000, eve: 0.4, noise: 0.03, seed: 99 });
  const b = Q.bb84({ n: 3000, eve: 0.4, noise: 0.03, seed: 99 });
  assert(JSON.stringify(a) === JSON.stringify(b), 'runs differ');
  const c = Q.bb84({ n: 3000, eve: 0.4, noise: 0.03, seed: 100 });
  assert(JSON.stringify(a) !== JSON.stringify(c), 'different seeds identical');
});

// ---------- post-processing ----------
test('distill: honest low-noise run -> matching final keys, finalLength > 0', () => {
  const run = Q.bb84({ n: 4000, eve: 0, noise: 0.02, seed: 5 });
  const d = Q.distill(run);
  assert(!d.aborted, 'aborted: ' + d.reason);
  assert(d.finalLength > 0, 'finalLength ' + d.finalLength);
  assert(d.ec.remainingErrors === 0, 'remaining errors ' + d.ec.remainingErrors);
  assert(d.match && eqArr(d.aliceFinal, d.bobFinal), 'final keys differ');
  assert(d.aliceFinal.length === d.finalLength, 'length mismatch');
});
test('distill: full-Eve run aborts on QBER', () => {
  const d = Q.distill(Q.bb84({ n: 4000, eve: 1, noise: 0, seed: 6 }));
  assert(d.aborted && d.reason === 'qber', 'did not abort on qber');
});
test('correctErrors: 0 remaining errors over 50 seeds at 3% noise', () => {
  for (let s = 1; s <= 50; s++) {
    const run = Q.bb84({ n: 2000, noise: 0.03, seed: 1000 + s });
    assert(run.errors > 0, 'no errors to correct');
    const ec = Q.correctErrors(run.aliceKey, run.bobKey, 0.03, s);
    assert(ec.remainingErrors === 0, `seed ${s}: ${ec.remainingErrors} errors left`);
    assert(eqArr(ec.key, run.aliceKey), `seed ${s}: key differs`);
    assert(ec.leaked > 0, 'nothing leaked');
  }
});
test('toeplitzHash: linear over GF(2) and deterministic', () => {
  for (let s = 0; s < 10; s++) {
    const a = randBits(257, 300 + s), b = randBits(257, 400 + s);
    const ab = Q.xorBits(a, b);
    const ha = Q.toeplitzHash(a, 100, s), hb = Q.toeplitzHash(b, 100, s), hab = Q.toeplitzHash(ab, 100, s);
    assert(eqArr(hab, Q.xorBits(ha, hb)), 'not linear');
    assert(eqArr(ha, Q.toeplitzHash(a, 100, s)), 'not deterministic');
    assert(ha.length === 100, 'wrong length');
  }
  assert(Q.toeplitzHash(new Array(64).fill(0), 20, 1).every((v) => v === 0), 'zero key not hashed to zero');
});

// ---------- OTP ----------
test('OTP: decrypt(encrypt(msg)) === msg, incl. unicode', () => {
  for (const msg of ['hello QKD', '', 'Quantum ⚛ ключ 量子 🔑 café']) {
    const key = randBits(Q.textToBits(msg).length + 13, 77);
    const c = Q.otpEncrypt(msg, key);
    assert(c !== null, 'null ciphertext');
    assert(Q.otpDecrypt(c, key) === msg, 'roundtrip failed for ' + msg);
  }
});
test('OTP: returns null when key too short', () => {
  const need = Q.textToBits('secret').length;
  assert(Q.otpEncrypt('secret', randBits(need - 1, 1)) === null, 'expected null');
  assert(Q.otpEncrypt('secret', randBits(need, 1)) !== null, 'exact length should work');
});

// ---------- relay ----------
test('relayForward: recovered equals endToEnd for 2- and 3-link chains', () => {
  for (const links of [2, 3]) {
    const keys = Array.from({ length: links }, (_, i) => randBits(128 + i * 7, 500 + i));
    const r = Q.relayForward(keys);
    assert(r.ok && eqArr(r.recovered, r.endToEnd), `${links}-link failed`);
    assert(r.length === 128 && r.announcements.length === links - 1, 'bad length/announcements');
    assert(eqArr(r.endToEnd, keys[0].slice(0, 128)), 'endToEnd not first link key');
  }
});

// ---------- B92 ----------
test('b92: no Eve -> QBER 0, conclusive fraction ~0.25', () => {
  const n = 20000, r = Q.b92({ n, seed: 8 });
  assert(r.qber === 0 && r.errors === 0, 'qber ' + r.qber);
  near(r.sifted / n, 0.25, sig(0.25, n), 'conclusive fraction');
});

// ---------- E91 ----------
test('e91: no Eve -> S ~ 2*sqrt(2)', () => {
  const r = Q.e91({ n: 60000, seed: 9 });
  near(r.S, 2 * Math.SQRT2, 0.1, 'S');
});
test('e91: full Eve -> |S| < 2', () => {
  const r = Q.e91({ n: 60000, eve: 1, seed: 10 });
  assert(Math.abs(r.S) < 2, 'S = ' + r.S);
});
test('e91: matching-angle key has QBER 0 without Eve', () => {
  const n = 60000, r = Q.e91({ n, seed: 12 });
  assert(r.errors === 0 && r.qber === 0, 'qber ' + r.qber);
  near(r.sifted / n, 2 / 9, sig(2 / 9, n), 'sifted fraction');
});

// ---------- QRNG & randomness ----------
test('randomnessTests: fair qrng(45) passes all four (seed 2026)', () => {
  const res = Q.randomnessTests(Q.qrng(20000, 2026, 45));
  assert(res.tests.length === 4, 'expected 4 tests');
  for (const t of res.tests) assert(t.pass && t.p >= 0.01, `${t.name} failed, p=${t.p}`);
});
test('randomnessTests: qrng at 40 deg fails monobit', () => {
  const res = Q.randomnessTests(Q.qrng(20000, 2026, 40));
  near(res.fractionOnes, Math.sin(40 * D) ** 2, sig(Math.sin(40 * D) ** 2, 20000), 'fraction of 1s');
  assert(!res.tests[0].pass, 'monobit passed, p=' + res.tests[0].p);
});
test('vonNeumann: output of biased source passes monobit', () => {
  const vn = Q.vonNeumann(Q.qrng(40000, 2026, 40));
  assert(vn.length > 8000, 'too few output bits: ' + vn.length);
  assert(Q.randomnessTests(vn).tests[0].pass, 'monobit failed after extraction');
  assert(eqArr(Q.vonNeumann([0, 1, 1, 0, 0, 0, 1, 1, 1]), [0, 1]), 'mapping wrong');
});

// ---------- special functions ----------
test('erfc reference values', () => {
  near(Q.erfc(0), 1, 1e-7, 'erfc(0)');
  near(Q.erfc(1), 0.1572992, 1e-6, 'erfc(1)');
  near(Q.erfc(-1), 1.8427008, 1e-6, 'erfc(-1)');
  near(Q.erfc(2), 0.004677735, 1e-7, 'erfc(2)');
});
test('igamc: chi-square p-values', () => {
  near(Q.igamc(7.5, 7.5), 0.4514, 1e-3, 'chi2(15 dof) at 15');
  near(Q.igamc(1, 2), Math.exp(-2), 1e-9, 'Q(1,x)=e^-x (continued fraction branch)');
  near(Q.igamc(1, 0.5), Math.exp(-0.5), 1e-9, 'Q(1,x)=e^-x (series branch)');
  near(Q.igamc(7.5, 30.578 / 2), 0.01, 1e-3, 'chi2(15) 1% critical value');
  assert(Q.igamc(3, 0) === 1, 'Q(a,0) != 1');
});

// ---------- runner ----------
let failed = 0;
for (const { name, fn } of tests) {
  try { fn(); console.log('  ok    ' + name); }
  catch (e) { failed++; console.log('  FAIL  ' + name + '\n        ' + e.message); }
}
if (failed) { console.log(`\n${failed} of ${tests.length} tests failed`); process.exit(1); }
console.log(`\nAll ${tests.length} tests passed`);
