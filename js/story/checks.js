/* checks.js: section 9 "Checked three ways" on the story page.
 * Three columns: live JavaScript (js/qkd.js), Python / NumPy (results/*.csv),
 * Qiskit Aer circuits (results/qiskit/*.json, else results/qiskit_check.csv).
 * Every number shown is either computed here with fixed seeds or read from
 * those files. The fallback numbers below are copied from results/README.md
 * and results/qiskit_check.csv (used only when fetch is unavailable, e.g. on
 * file://). Anything not available is shown as "not run", never invented.
 */
(function () {
  'use strict';
  const RUNS = 20, N = 2000, QRNG_BITS = 20000;

  // results/README.md (sim/qkd_sim.py --runs 50 --n 2000 --seed 2026)
  const PY_FALLBACK = {
    bbNo: { m: 0, s: 0 }, bbFull: { m: 0.2490, s: 0.0139 }, bbNoise: { m: 0.0488, s: 0.0076 },
    sNo: { m: 2.841, s: 0.082 }, sFull: { m: 1.391, s: 0.113 }, qrng: { pass: 4, total: 4 },
  };
  // results/qiskit_check.csv (sim/qiskit_check.py --qubits 2000 --seed 2026), ± is the standard error
  const QK_FALLBACK = {
    bbNo: { m: 0, s: 0 }, bbFull: { m: 0.2416, s: 0.0136 }, bbNoise: { m: 0.0519, s: 0.0069 },
  };

  const ROWS = [
    ['bbNo', 'BB84 QBER, no Eve', 'pct'],
    ['bbFull', 'BB84 QBER, Eve on every photon', 'pct'],
    ['bbNoise', 'BB84 QBER, 5% noise', 'pct'],
    ['sNo', 'E91 CHSH S, no Eve', 's'],
    ['sFull', 'E91 CHSH S, Eve on every pair', 's'],
    ['qrng', 'QRNG tests passed at 45°', 'pass'],
  ];

  const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  function fmt(kind, v, naText) {
    if (!v) return '<div class="ck-v na">' + (naText || 'not run') + '</div>';
    if (kind !== 'pass' && !(typeof v.m === 'number' && isFinite(v.m))) return '<div class="ck-v na">' + (naText || 'not run') + '</div>';
    if (kind === 'pass' && !(isFinite(v.pass) && isFinite(v.total))) return '<div class="ck-v na">' + (naText || 'not run') + '</div>';
    if (kind === 'pass') return '<div class="ck-v">' + v.pass + ' / ' + v.total + '</div>';
    if (kind === 'pct') {
      const sd = typeof v.s === 'number' && isFinite(v.s) ? '<small>± ' + (v.s * 100).toFixed(2) + '%</small>' : '';
      return '<div class="ck-v">' + (v.m * 100).toFixed(2) + '%' + sd + '</div>';
    }
    const sd = typeof v.s === 'number' && isFinite(v.s) ? '<small>± ' + v.s.toFixed(3) + '</small>' : '';
    return '<div class="ck-v">' + v.m.toFixed(3) + sd + '</div>';
  }

  function column(title, src, vals, note, naText) {
    let h = '<div class="ck-col"><h3>' + esc(title) + '</h3><p class="ck-src">' + esc(src) + '</p>';
    ROWS.forEach(function (r) {
      h += '<div class="ck-row"><span class="ck-k">' + esc(r[1]) + '</span>' + fmt(r[2], vals && vals[r[0]], naText) + '</div>';
    });
    if (note) h += '<p class="ck-note">' + esc(note) + '</p>';
    return h + '</div>';
  }

  /* ---------- 1. live JavaScript ---------- */
  function meanStd(xs) {
    if (window.QKD && QKD.meanStd) { const r = QKD.meanStd(xs); return { m: r.mean, s: r.std }; }
    const m = xs.reduce((a, b) => a + b, 0) / xs.length;
    const v = xs.length > 1 ? xs.reduce((a, b) => a + (b - m) * (b - m), 0) / (xs.length - 1) : 0;
    return { m: m, s: Math.sqrt(v) };
  }
  function computeJS() {
    if (!window.QKD) return null;
    const t0 = (window.performance || Date).now();
    const rep = function (fn, base) { const xs = []; for (let r = 0; r < RUNS; r++) xs.push(fn(base + r)); return meanStd(xs); };
    const out = {
      bbNo: rep(function (seed) { return QKD.bb84({ n: N, eve: 0, noise: 0, seed: seed }).qber; }, 101),
      bbFull: rep(function (seed) { return QKD.bb84({ n: N, eve: 1, noise: 0, seed: seed }).qber; }, 201),
      bbNoise: rep(function (seed) { return QKD.bb84({ n: N, eve: 0, noise: 0.05, seed: seed }).qber; }, 401),
      sNo: rep(function (seed) { return QKD.e91({ n: N, eve: 0, noise: 0, seed: seed }).S; }, 601),
      sFull: rep(function (seed) { return QKD.e91({ n: N, eve: 1, noise: 0, seed: seed }).S; }, 701),
    };
    const t = QKD.randomnessTests(QKD.qrng(QRNG_BITS, 7, 45)).tests;
    out.qrng = { pass: t.filter(function (x) { return x.pass; }).length, total: t.length };
    out.ms = Math.round((window.performance || Date).now() - t0);
    return out;
  }

  /* ---------- helpers for files ---------- */
  function get(url, asJson) {
    if (typeof fetch !== 'function' || typeof Promise !== 'function' || location.protocol === 'file:') return Promise.resolve(null);
    try {
      return fetch(url, { cache: 'no-cache' }).then(function (r) {
        if (!r || !r.ok) return null;
        return r.text().then(function (t) {
          if (!t || /^\s*</.test(t)) return null; // empty file or an HTML error page
          if (!asJson) return t;
          try { return JSON.parse(t); } catch (e) { return null; }
        });
      }).catch(function (e) { if (window.console) console.warn('[checks] ' + url + ':', e); return null; });
    } catch (e) { return Promise.resolve(null); }
  }
  function parseCSV(text) {
    if (!text || typeof text !== 'string') return null;
    const lines = text.split(/\r?\n/).filter(function (l) { return l.trim() && l.charAt(0) !== '#'; });
    if (lines.length < 2) return null;
    const head = lines[0].split(',').map(function (s) { return s.trim(); });
    return lines.slice(1).map(function (l) {
      const c = l.split(','), o = {};
      head.forEach(function (k, i) { o[k] = (c[i] || '').trim(); });
      return o;
    });
  }
  const num = (x) => (x === '' || x == null ? NaN : Number(x));
  function findRow(rows, eve, noise) {
    if (!rows) return null;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (Math.abs(num(r.eve_fraction) - eve) < 1e-9 && Math.abs(num(r.noise) - noise) < 1e-9) return r;
    }
    return null;
  }

  /* ---------- 2. Python / NumPy ---------- */
  function loadPython() {
    return Promise.all([get('results/bb84_summary.csv'), get('results/e91_summary.csv'), get('results/qrng_tests.csv')]).then(function (t) {
      const bb = parseCSV(t[0]), e9 = parseCSV(t[1]), qr = parseCSV(t[2]);
      const v = {}; let fromFiles = 0;
      const pick = function (key, rows, eve, noise, mk, sk) {
        const r = findRow(rows, eve, noise);
        if (r && isFinite(num(r[mk]))) { v[key] = { m: num(r[mk]), s: num(r[sk]) }; fromFiles++; }
        else v[key] = PY_FALLBACK[key];
      };
      pick('bbNo', bb, 0, 0, 'qber_mean', 'qber_std');
      pick('bbFull', bb, 1, 0, 'qber_mean', 'qber_std');
      pick('bbNoise', bb, 0, 0.05, 'qber_mean', 'qber_std');
      pick('sNo', e9, 0, 0, 'S_mean', 'S_std');
      pick('sFull', e9, 1, 0, 'S_mean', 'S_std');
      const q45 = qr ? qr.filter(function (r) { return num(r.source_angle_deg) === 45 && r.stage === 'raw'; }) : [];
      if (q45.length) { v.qrng = { pass: q45.filter(function (r) { return /pass/i.test(r.result); }).length, total: q45.length }; fromFiles++; }
      else v.qrng = PY_FALLBACK.qrng;
      v.src = fromFiles ? 'Read from results/*.csv: sim/qkd_sim.py, 50 runs × 2,000 qubits, seed 2026'
        : 'From results/README.md: sim/qkd_sim.py, 50 runs × 2,000 qubits, seed 2026';
      return v;
    });
  }

  /* ---------- 3. Qiskit Aer ---------- */
  // Collect every object in a JSON tree, with the key path that led to it.
  function walk(node, path, out) {
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) { node.forEach(function (x, i) { walk(x, path, out); }); return out; }
    out.push({ o: node, path: path });
    Object.keys(node).forEach(function (k) { walk(node[k], path + '/' + k, out); });
    return out;
  }
  function field(o, keys) {
    for (let i = 0; i < keys.length; i++) {
      if (Object.prototype.hasOwnProperty.call(o, keys[i])) {
        const v = o[keys[i]];
        if (typeof v === 'boolean') return v ? 1 : 0;
        const n = Number(v);
        if (isFinite(n)) return n;
      }
    }
    return NaN;
  }
  const EVE_K = ['eve_fraction', 'eve', 'f', 'eve_frac', 'intercept_fraction', 'eve_prob'];
  const NOISE_K = ['noise', 'p', 'noise_p', 'noise_prob', 'flip_prob'];
  function eveOf(e) {
    let f = field(e.o, EVE_K);
    if (isNaN(f)) {
      const p = e.path.toLowerCase();
      if (/(no|without)[_\- ]?eve|honest|ideal|clean/.test(p)) f = 0;
      else if (/(full|with|all)[_\- ]?eve|eve[_\- ]?(1|100|full)/.test(p)) f = 1;
    }
    if (f > 1) f = f / 100;
    return f;
  }
  function noiseOf(e) {
    let p = field(e.o, NOISE_K);
    if (isNaN(p)) p = /noise/.test(e.path.toLowerCase()) ? NaN : 0;
    if (p > 1) p = p / 100;
    return p;
  }
  function pickStat(objs, eve, noise, mKeys, sKeys, isPct) {
    for (let i = 0; i < objs.length; i++) {
      const e = objs[i];
      let m = field(e.o, mKeys);
      if (isNaN(m)) continue;
      if (Math.abs(eveOf(e) - eve) > 1e-6 || Math.abs(noiseOf(e) - noise) > 1e-6) continue;
      let s = field(e.o, sKeys);
      if (isPct && m > 1) { m /= 100; if (isFinite(s)) s /= 100; }
      return { m: m, s: isFinite(s) ? s : null };
    }
    return null;
  }
  function qrngFrom(json) {
    if (!json) return null;
    const objs = walk(json, '', []);
    for (let i = 0; i < objs.length; i++) {
      const o = objs[i].o;
      const ang = field(o, ['angle', 'source_angle_deg', 'angle_deg', 'theta_deg']);
      if (!isNaN(ang) && ang !== 45) continue;
      const p = field(o, ['passed', 'tests_passed', 'n_pass', 'pass_count']);
      const t = field(o, ['total', 'tests_total', 'n_tests', 'test_count']);
      if (isFinite(p) && isFinite(t) && t > 0) return { pass: p, total: t };
      const list = o.tests || o.results;
      if (Array.isArray(list) && list.length && typeof list[0] === 'object') {
        const ok = list.filter(function (x) { return x.pass === true || /pass/i.test(String(x.result || x.status || '')) || (typeof x.passed === 'boolean' && x.passed); }).length;
        return { pass: ok, total: list.length };
      }
    }
    return null;
  }
  function svgsFrom(json, out) {
    walk(json, '', []).forEach(function (e) {
      Object.keys(e.o).forEach(function (k) {
        const v = e.o[k];
        if (typeof v === 'string' && /\.svg$/i.test(v) && !/^[a-z]+:/i.test(v) && v.indexOf('..') < 0) {
          const url = /^results\//.test(v) ? v : 'results/qiskit/' + v.split('/').pop();
          if (out.indexOf(url) < 0) out.push(url);
        }
      });
    });
  }
  function loadQiskit() {
    return Promise.all([
      get('results/qiskit/bb84.json', true), get('results/qiskit/e91.json', true),
      get('results/qiskit/qrng.json', true), get('results/qiskit_check.csv'),
    ]).then(function (r) {
      const bbJ = r[0], e9J = r[1], qrJ = r[2], csv = parseCSV(r[3]);
      const v = {}, used = [], svgs = [];
      const QK = ['qber_mean', 'qber', 'QBER', 'mean_qber', 'qber_avg'];
      const QS = ['qber_std', 'qber_std_err', 'qber_sd', 'qber_stderr', 'std', 'std_err', 'stderr', 'sd'];
      const SK = ['S_mean', 'S', 's', 'chsh', 'chsh_S', 'S_value', 'chsh_s'];
      const SS = ['S_std', 'S_sd', 'S_std_err', 'chsh_std', 'std', 'std_err', 'sd'];
      if (bbJ) {
        const objs = walk(bbJ, '', []);
        v.bbNo = pickStat(objs, 0, 0, QK, QS, true);
        v.bbFull = pickStat(objs, 1, 0, QK, QS, true);
        v.bbNoise = pickStat(objs, 0, 0.05, QK, QS, true);
        if (v.bbNo || v.bbFull || v.bbNoise) used.push('bb84.json');
        svgsFrom(bbJ, svgs);
      }
      const fromCsv = function (key, eve, noise) {
        if (v[key]) return;
        const row = findRow(csv, eve, noise);
        if (row && isFinite(num(row.qber))) { v[key] = { m: num(row.qber), s: num(row.qber_std_err) }; if (used.indexOf('qiskit_check.csv') < 0) used.push('qiskit_check.csv'); }
      };
      fromCsv('bbNo', 0, 0); fromCsv('bbFull', 1, 0); fromCsv('bbNoise', 0, 0.05);
      ['bbNo', 'bbFull', 'bbNoise'].forEach(function (k) {
        if (!v[k]) { v[k] = QK_FALLBACK[k]; if (used.indexOf('qiskit_check.csv (copied)') < 0) used.push('qiskit_check.csv (copied)'); }
      });
      if (e9J) {
        const objs = walk(e9J, '', []);
        v.sNo = pickStat(objs, 0, 0, SK, SS, false);
        v.sFull = pickStat(objs, 1, 0, SK, SS, false);
        if (v.sNo || v.sFull) used.push('e91.json');
        svgsFrom(e9J, svgs);
      }
      if (qrJ) {
        v.qrng = qrngFrom(qrJ);
        if (v.qrng) used.push('qrng.json');
        svgsFrom(qrJ, svgs);
      }
      v.src = 'AerSimulator circuits, sim/qiskit_check.py. Read from results/' + (used.length ? (used.length > 1 ? '{' + used.join(', ') + '}' : used[0]) : '');
      v.svgs = svgs;
      return v;
    });
  }

  /* ---------- circuit diagrams ---------- */
  const SVG_CANDIDATES = [
    ['results/qiskit/bb84_z0.svg', 'BB84 |0⟩: Z basis, bit 0, Bob measures in Z'],
    ['results/qiskit/bb84_z1.svg', 'BB84 |1⟩: Z basis, bit 1 (X gate)'],
    ['results/qiskit/bb84_x0.svg', 'BB84 |+⟩: X basis, bit 0 (H, then H to measure)'],
    ['results/qiskit/bb84_x1.svg', 'BB84 |−⟩: X basis, bit 1 (X, H, then H to measure)'],
    ['results/qiskit/bb84_circuit.svg', 'BB84: Alice prepares, Bob measures'],
    ['results/qiskit/bb84_eve_circuit.svg', 'BB84 with Eve intercept-resend'],
    ['results/qiskit/bb84.svg', 'BB84 circuit'],
    ['results/qiskit/e91_circuit.svg', 'E91: Bell pair and measurement angles'],
    ['results/qiskit/e91.svg', 'E91 circuit'],
    ['results/qiskit/qrng_circuit.svg', 'QRNG: Hadamard then measure'],
    ['results/qiskit/qrng.svg', 'QRNG circuit'],
  ];
  function captionFor(url) {
    for (let i = 0; i < SVG_CANDIDATES.length; i++) if (SVG_CANDIDATES[i][0] === url) return SVG_CANDIDATES[i][1];
    return url.split('/').pop().replace(/\.svg$/i, '').replace(/[_-]+/g, ' ');
  }
  function renderFigs(root, extra) {
    if (typeof location !== 'undefined' && location.protocol === 'file:') return;
    const urls = SVG_CANDIDATES.map(function (c) { return c[0]; });
    (extra || []).forEach(function (u) { if (urls.indexOf(u) < 0) urls.push(u); });
    const box = document.createElement('div');
    box.className = 'ck-figs'; box.hidden = true;
    box.innerHTML = '<h3>Qiskit circuits</h3><div class="ck-scroll" role="list"></div>';
    const sc = box.querySelector('.ck-scroll');
    root.appendChild(box);
    urls.forEach(function (u) {
      const fig = document.createElement('figure');
      fig.setAttribute('role', 'listitem');
      const img = new Image();
      img.alt = captionFor(u) + ' (Qiskit circuit diagram)';
      img.loading = 'lazy';
      img.onload = function () { sc.appendChild(fig); box.hidden = false; };
      img.src = u;
      fig.appendChild(img);
      const cap = document.createElement('figcaption');
      cap.textContent = captionFor(u);
      fig.appendChild(cap);
    });
  }

  /* ---------- render ---------- */
  let started = false;
  function run() {
    if (started) return; started = true;
    const root = document.getElementById('checks');
    if (!root) return;
    root.innerHTML = '<p class="ck-status">Running the checks…</p>';
    // let the status paint before the ~0.3 s of maths
    setTimeout(function () {
      let js = null;
      try { js = computeJS(); } catch (err) { js = null; }
      const soft = function (p) { return p.catch(function (e) { if (window.console) console.warn('[checks]', e); return null; }); };
      const paint = function (py, qk) {
        const jsSrc = js ? 'Computed live in this tab with js/qkd.js: ' + RUNS + ' runs × ' + N.toLocaleString('en') + ' qubits, fixed seeds'
          : 'js/qkd.js did not load';
        let h = '<div class="ck-grid">';
        h += column('In your browser (JS)', jsSrc, js || {}, js ? 'Took ' + js.ms + ' ms. QRNG: ' + QRNG_BITS.toLocaleString('en') + ' bits, seed 7.' : '');
        h += py ? column('Python / NumPy', py.src, py, 'QRNG: 100,000 bits.') : column('Python / NumPy', 'results/*.csv not available', {}, '', 'not available');
        h += qk ? column('Qiskit Aer circuits', qk.src, qk, (qk.sNo || qk.qrng) ? '' : 'E91 and QRNG rows: not run as circuits yet.') : column('Qiskit Aer circuits', 'results/qiskit not available', {}, '', 'not available');
        h += '</div>';
        h += '<p class="ck-theory">Theory: QBER 0%, 25% and 5%; S = 2√2 ≈ 2.828 and √2 ≈ 1.414; tests pass if p ≥ 0.01. Values are mean ± standard deviation over runs; rows read from qiskit_check.csv show ± standard error.</p>';
        root.innerHTML = h;
        try { if (qk) renderFigs(root, qk.svgs); } catch (e) { if (window.console) console.warn('[checks] figures:', e); }
      };
      let lp, lq;
      try { lp = soft(loadPython()); } catch (e) { lp = Promise.resolve(null); }
      try { lq = soft(loadQiskit()); } catch (e) { lq = Promise.resolve(null); }
      Promise.all([lp, lq]).then(function (r) {
        try { paint(r[0], r[1]); } catch (e) { if (window.console) console.warn('[checks]', e); paint(null, null); }
      }).catch(function (e) { if (window.console) console.warn('[checks]', e); try { paint(null, null); } catch (_) { /* ignore */ } });
    }, 30);
  }

  function init() {
    const root = document.getElementById('checks');
    if (!root) return;
    if (typeof window.IntersectionObserver === 'function') {
      const io = new IntersectionObserver(function (es) {
        if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); run(); }
      }, { rootMargin: '300px 0px' });
      io.observe(root);
    } else run();
  }
  window.StoryChecks = { run: run };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
