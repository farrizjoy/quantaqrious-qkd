/* QuantaQrious QKD \u2014 small looping demos for the long-scroll story page.
 * Mounts into every <div class="demo" data-demo="NAME">.
 * Integrity rule: every number drawn or written here comes from the real
 * simulator (window.QKD, js/qkd.js), run afresh each loop with a rolling seed.
 * Motion between those results (photons travelling, bars easing) is decoration. */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const C = {
    ink: '#111318', grey: '#5b6170', soft: '#8a90a0', line: '#e3e6ee', pale: '#f3f5fa',
    cob: '#1f45d6', cobW: '#e8edfc', ver: '#d9401e', verW: '#fbe9e4', amb: '#b7791f',
    ok: '#12804b', bad: '#c62828', white: '#ffffff',
  };
  const MONO = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  const SANS = 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  const mono = (px, w) => (w || 500) + ' ' + px + 'px ' + MONO;
  const sans = (px, w) => (w || 500) + ' ' + px + 'px ' + SANS;
  const DEG = Math.PI / 180;
  const HAS_RAF = typeof window.requestAnimationFrame === 'function';
  const REDUCED = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // ---------- small helpers ----------
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const seg = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const eout = (x) => 1 - Math.pow(1 - x, 3);
  const lerp = (a, b, x) => a + (b - a) * x;
  const fx = (v, d) => (typeof v === 'number' && isFinite(v) ? v.toFixed(d) : '\u2013');
  const pct = (v, d) => (typeof v === 'number' && isFinite(v) ? (v * 100).toFixed(d == null ? 1 : d) + '%' : '\u2013');
  // Polarisation angle in degrees for a BB84 bit in a basis: + gives 0/90, x gives 45/135.
  const polAngle = (basis, bit) => basis * 45 + bit * 90;

  function text(g, s, x, y, o) {
    o = o || {};
    g.font = o.font || sans(12);
    g.fillStyle = o.c || C.ink;
    g.textAlign = o.a || 'left';
    g.textBaseline = o.b || 'middle';
    g.fillText(s, x, y);
  }
  function line(g, x1, y1, x2, y2, c, w, dash) {
    g.strokeStyle = c; g.lineWidth = w || 1;
    if (dash) g.setLineDash(dash);
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    if (dash) g.setLineDash([]);
  }
  function circle(g, x, y, r, fill, stroke, w) {
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2);
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = w || 1; g.stroke(); }
  }
  function rrect(g, x, y, w, h, r, fill, stroke, lw) {
    g.beginPath();
    g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw || 1; g.stroke(); }
  }
  // A photon: dot with a polarisation bar through it.
  function photon(g, x, y, ang, col, r) {
    r = r || 6;
    const dx = Math.cos(ang * DEG) * r * 1.9, dy = -Math.sin(ang * DEG) * r * 1.9;
    circle(g, x, y, r + 3, C.white);
    line(g, x - dx, y - dy, x + dx, y + dy, col, Math.max(1.5, r * 0.38));
    circle(g, x, y, r * 0.55, col);
  }
  // Basis glyph: + or x.
  function basis(g, x, y, b, s, col, w) {
    g.save(); g.translate(x, y); g.rotate(-b * 45 * DEG);
    line(g, -s, 0, s, 0, col, w || 1.6); line(g, 0, -s, 0, s, col, w || 1.6);
    g.restore();
  }
  // Polarising filter: ring with a rotating grating cross.
  function filterGlyph(g, x, y, rot, s, col) {
    circle(g, x, y, s, C.white, col, 2);
    g.save(); g.translate(x, y); g.rotate(-rot * DEG);
    for (let k = -2; k <= 2; k++) line(g, -s * 0.72, k * s * 0.22, s * 0.72, k * s * 0.22, col, 1);
    line(g, 0, -s * 0.8, 0, s * 0.8, col, 1.4);
    g.restore();
  }
  function tag(g, s, x, y, col, bg, px) {
    g.font = mono(px || 11, 600);
    const w = g.measureText(s).width + 12, h = (px || 11) + 9;
    rrect(g, x - w / 2, y - h / 2, w, h, h / 2, bg || C.white, col, 1);
    text(g, s, x, y + 0.5, { font: mono(px || 11, 600), c: col, a: 'center' });
  }
  // cumulative sifted/error counts so the live QBER after k qubits is exactly
  // the QBER of a real run of length k (bb84 with a fixed seed is prefix-stable)
  function prefix(rows) {
    const s = new Int32Array(rows.length + 1), e = new Int32Array(rows.length + 1);
    for (let i = 0; i < rows.length; i++) { s[i + 1] = s[i] + (rows[i].match ? 1 : 0); e[i + 1] = e[i] + (rows[i].error ? 1 : 0); }
    return { s, e, q: (k) => (s[k] ? e[k] / s[k] : 0) };
  }

  // ---------- CSS ----------
  function injectCSS() {
    if (document.getElementById('demos-css')) return;
    const st = document.createElement('style');
    st.id = 'demos-css';
    st.textContent = [
      '.demo{position:relative}',
      '.demo .demo-cv{display:block;width:100%;background:#fff;border-radius:10px}',
      '.demo .demo-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 14px;margin-top:8px}',
      '.demo .demo-cap{font:500 12.5px/1.5 ' + MONO + ';color:#5b6170;flex:1 1 220px;min-height:19px}',
      '.demo .demo-cap b{color:#111318;font-weight:600}',
      '.demo .demo-ctl{display:flex;gap:8px;flex-wrap:wrap}',
      '.demo .demo-btn{min-height:44px;min-width:44px;padding:0 16px;border:1px solid #e3e6ee;border-radius:999px;background:#fff;color:#111318;font:500 13px/1 ' + SANS + ';cursor:pointer;transition:border-color .2s,color .2s,background .2s}',
      '.demo .demo-btn:hover{border-color:#8a90a0}',
      '.demo .demo-btn:focus-visible{outline:2px solid #1f45d6;outline-offset:2px}',
      '.demo .demo-btn[aria-pressed="true"]{border-color:#d9401e;color:#d9401e;background:#fbe9e4}',
      '.demo .demo-btn.alt[aria-pressed="true"]{border-color:#b7791f;color:#b7791f;background:#fff8ec}',
      '.demo .demo-note{font:500 11px/1.4 ' + SANS + ';color:#8a90a0;margin-top:2px}',
    ].join('\n');
    (document.head || document.documentElement).appendChild(st);
  }

  // =====================================================================
  // Demo specs. Each factory returns:
  //  h:[desktop, phone], label, toggles:[{key,label,on,off,cls}],
  //  build(seed,o) -> run (must set run.dur ms), draw(g,W,H,run,t,o),
  //  cap(run,t,o) -> html string, tick(run,t,o) optional
  // =====================================================================
  const DEMOS = {};

  // ---------- 1. polariser ----------
  DEMOS.polariser = function () {
    const N = 6, P = 1250;
    const tally = { sameN: 0, sameOK: 0, diffN: 0, diffOK: 0 };
    return {
      h: [340, 270], label: 'A photon meets a polarising filter. Same basis gives Alice\u2019s bit; different basis is a coin flip.',
      build(seed) {
        const rng = QKD.mulberry32(seed), ph = [];
        for (let k = 0; k < N; k++) {
          const aBasis = rng() < 0.5 ? 0 : 1, aBit = rng() < 0.5 ? 0 : 1, fBasis = rng() < 0.5 ? 0 : 1;
          const m = QKD.measure(polAngle(aBasis, aBit) * DEG, fBasis * 45 * DEG, rng);
          ph.push({ aBasis, aBit, fBasis, out: m.out, outAng: polAngle(fBasis, m.out), same: aBasis === fBasis });
        }
        return { ph, dur: N * P, counted: 0 };
      },
      tick(run, t) {
        while (run.counted < N && t >= (run.counted + 0.9) * P) {
          const p = run.ph[run.counted++];
          if (p.same) { tally.sameN++; if (p.out === p.aBit) tally.sameOK++; } else { tally.diffN++; if (p.out === p.aBit) tally.diffOK++; }
        }
      },
      draw(g, W, H, run, t) {
        const k = Math.min(N - 1, Math.floor(t / P)), p = clamp((t - k * P) / P, 0, 1), ph = run.ph[k];
        const y = H * 0.38, x0 = W * 0.13, xf = W * 0.5, xd = W * 0.86, s = Math.min(30, W * 0.06);
        const small = W < 520;
        line(g, x0, y, xd, y, C.line, 2, [4, 6]);
        // source
        rrect(g, x0 - 22, y - 18, 30, 36, 6, C.pale, C.line);
        text(g, 'Alice', x0 - 7, y - 34, { font: sans(12, 600), a: 'center' });
        text(g, 'bit ' + ph.aBit + ' \u00b7 ' + (ph.aBasis ? '\u00d7' : '+'), x0 - 7, y + 34, { font: mono(11), c: C.grey, a: 'center' });
        // filter (rotates into its basis at the start of each photon)
        const prevB = k > 0 ? run.ph[k - 1].fBasis : ph.fBasis;
        const rot = lerp(prevB * 45, ph.fBasis * 45, ease(seg(p, 0, 0.25)));
        filterGlyph(g, xf, y, rot, s, C.ink);
        text(g, 'Bob\u2019s filter ' + (ph.fBasis ? '\u00d7' : '+'), xf, y + s + 16, { font: sans(12, 600), a: 'center' });
        // detector
        const hit = p > 0.88;
        rrect(g, xd - 8, y - 18, 30, 36, 6, hit ? (ph.same ? C.cobW : '#fff8ec') : C.pale, hit ? (ph.same ? C.cob : C.amb) : C.line, 1.5);
        text(g, 'Bob', xd + 7, y - 34, { font: sans(12, 600), a: 'center' });
        if (hit) text(g, 'reads ' + ph.out, xd + 7, y + 34, { font: mono(11, 600), c: ph.same ? C.cob : C.amb, a: 'center' });
        // photon
        if (p < 0.42) {
          photon(g, lerp(x0 + 8, xf - s - 6, ease(p / 0.42)), y, polAngle(ph.aBasis, ph.aBit), C.cob, 7);
        } else if (p < 0.6) {
          const q = (p - 0.42) / 0.18;
          if (ph.same) {
            photon(g, xf, y, polAngle(ph.aBasis, ph.aBit), C.cob, 7);
            tag(g, 'same basis', xf, y - s - 18, C.cob, C.cobW);
          } else {
            // decorative wobble between the two possible outcomes
            photon(g, xf, y, polAngle(ph.fBasis, 0) + 90 * (0.5 - 0.5 * Math.cos(q * Math.PI * 3)), C.amb, 7);
            tag(g, '50/50', xf, y - s - 18, C.amb, '#fff8ec');
          }
        } else {
          const q = Math.min(1, (p - 0.6) / 0.28);
          photon(g, lerp(xf + s + 6, xd - 2, ease(q)), y, ph.outAng, ph.same ? C.cob : C.amb, 7);
          tag(g, ph.same ? 'same basis' : '50/50', xf, y - s - 18, ph.same ? C.cob : C.amb, ph.same ? C.cobW : '#fff8ec');
        }
        // history chips for this loop
        const cy = H * 0.82, cw = Math.min(110, (W - 24) / N);
        text(g, 'this loop', 12, cy - 30, { font: sans(11), c: C.soft });
        for (let j = 0; j < N; j++) {
          const done = j < k || (j === k && p > 0.9), q = run.ph[j], cx = 12 + cw * (j + 0.5);
          rrect(g, cx - cw / 2 + 3, cy - 18, cw - 6, 36, 8, done ? (q.same ? C.cobW : '#fff8ec') : C.pale, null);
          if (!done) continue;
          const col = q.same ? C.cob : C.amb;
          if (small) {
            text(g, q.aBit + '\u2192' + q.out, cx, cy - 5, { font: mono(11, 600), c: col, a: 'center' });
            text(g, q.out === q.aBit ? '\u2713' : '\u2717', cx, cy + 9, { font: mono(10, 600), c: col, a: 'center' });
          } else {
            text(g, (q.aBasis ? '\u00d7' : '+') + (q.fBasis ? '\u00d7' : '+'), cx - cw * 0.24, cy, { font: mono(12, 600), c: C.grey, a: 'center' });
            text(g, q.aBit + '\u2192' + q.out, cx + cw * 0.08, cy, { font: mono(12, 600), c: col, a: 'center' });
            text(g, q.out === q.aBit ? '\u2713' : '\u2717', cx + cw * 0.34, cy, { font: mono(11, 600), c: col, a: 'center' });
          }
        }
      },
      cap() {
        const d = tally.diffN ? tally.diffOK + '/' + tally.diffN + ' match (' + pct(tally.diffOK / tally.diffN, 0) + ')' : '\u2013';
        return 'same basis: <b>' + tally.sameOK + '/' + tally.sameN + '</b> correct \u00b7 different basis: <b>' + d + '</b>';
      },
    };
  };

  // ---------- shared row layout for sifting / eve / b92 ----------
  function cols(W, n, left) {
    const pad = left, cw = (W - pad - 10) / n;
    return { x: (i) => pad + cw * (i + 0.5), cw };
  }

  // ---------- 2. sifting ----------
  DEMOS.sifting = function () {
    const n = 16;
    return {
      h: [360, 270], label: 'Alice and Bob compare bases in public and keep only the matching columns.',
      build(seed) {
        const r = QKD.bb84({ n, seed });
        return { r, dur: 6800 };
      },
      draw(g, W, H, run, t) {
        const r = run.r, L = cols(W, n, W < 520 ? 44 : 62), small = W < 520;
        const yA = H * 0.16, yB = H * 0.5, yK = H * 0.84, gs = Math.min(7, L.cw * 0.3), pr = Math.min(6, L.cw * 0.26);
        text(g, 'Alice', 8, yA, { font: sans(12, 600) });
        text(g, 'Bob', 8, yB, { font: sans(12, 600) });
        const tC = seg(t, 3700, 4500), tD = ease(seg(t, 4800, 6200));
        if (tD > 0) text(g, 'key', 8, yK, { font: sans(12, 600), c: C.cob });
        const K = r.sifted, kw = Math.min(L.cw * 1.15, 28);
        let kk = 0;
        for (let i = 0; i < n; i++) {
          const row = r.rows[i], x = L.x(i);
          const aIn = seg(t, i * 90, i * 90 + 260);
          const fade = row.match ? 1 : 1 - 0.85 * tC, drop = row.match ? 0 : 18 * ease(tC);
          if (aIn <= 0) continue;
          g.globalAlpha = aIn * fade;
          // Alice: basis above, bit below
          basis(g, x, yA - 16 + drop, row.aBasis, gs, C.grey);
          text(g, String(row.aBit), x, yA + 6 + drop, { font: mono(small ? 11 : 13, 600), a: 'center' });
          // photon flight
          const fl = seg(t, 900 + i * 120, 900 + i * 120 + 800);
          if (fl > 0 && fl < 1) photon(g, x, lerp(yA + 20, yB - 24, ease(fl)), polAngle(row.aBasis, row.aBit), C.cob, pr);
          if (fl >= 1) {
            basis(g, x, yB - 16 + drop, row.bBasis, gs, C.grey);
            text(g, String(row.bBit), x, yB + 6 + drop, { font: mono(small ? 11 : 13, 600), c: row.match ? C.ink : C.soft, a: 'center' });
          }
          if (row.match && tC > 0) {
            g.globalAlpha = tC * (1 - tD * 0.7);
            rrect(g, x - L.cw * 0.42, yA - 30, L.cw * 0.84, yB - yA + 48, 6, null, C.cob, 1.5);
          }
          g.globalAlpha = 1;
          if (row.match && tD > 0) {
            const tx = W / 2 + (kk - K / 2 + 0.5) * kw;
            const kx = lerp(x, tx, tD), ky = lerp(yB + 6, yK, tD);
            rrect(g, kx - kw * 0.42, ky - 11, kw * 0.84, 22, 5, C.cobW, null);
            text(g, String(row.aBit), kx, ky, { font: mono(small ? 11 : 13, 600), c: C.cob, a: 'center' });
            kk++;
          }
        }
        g.globalAlpha = 1;
      },
      cap(run, t) {
        if (t < 4400) return 'sending 16 photons in random bases \u2026';
        return 'kept <b>' + run.r.sifted + ' of 16</b> \u00b7 the other ' + (16 - run.r.sifted) + ' used different bases and are dropped';
      },
    };
  };

  // ---------- 3. eve ----------
  DEMOS.eve = function () {
    const n = 24;
    return {
      h: [400, 300], label: 'Eve measures each photon and sends a copy. Wrong guesses show up as errors in the sifted key.',
      toggles: [{ key: 'eve', on: 'Eve: on', off: 'Eve: off', init: true }],
      build(seed, o) {
        const r = QKD.bb84({ n, eve: o.eve ? 1 : 0, seed });
        return { r, dur: 7600 };
      },
      draw(g, W, H, run, t, o) {
        const r = run.r, small = W < 520, L = cols(W, n, small ? 40 : 62);
        const yA = H * 0.1, yE = H * 0.33, yB = H * 0.56, yK = H * 0.82;
        const gs = Math.min(6, L.cw * 0.28), pr = Math.min(5.5, L.cw * 0.26), fs = small ? 10 : 12;
        text(g, 'Alice', 6, yA, { font: sans(small ? 11 : 12, 600) });
        text(g, 'Eve', 6, yE, { font: sans(small ? 11 : 12, 600), c: o.eve ? C.ver : C.soft });
        text(g, 'Bob', 6, yB, { font: sans(small ? 11 : 12, 600) });
        line(g, L.x(0) - L.cw / 2, yE, W - 10, yE, o.eve ? C.verW : C.line, o.eve ? 10 : 1, o.eve ? null : [3, 5]);
        const tS = seg(t, 4300, 5000), tK = ease(seg(t, 5200, 6200)), tF = seg(t, 6300, 6700);
        let kk = 0;
        const K = r.sifted, kw = Math.min(L.cw, 22);
        if (tK > 0) { text(g, 'A', 6, yK - 10, { font: mono(10, 600), c: C.grey }); text(g, 'B', 6, yK + 10, { font: mono(10, 600), c: C.grey }); }
        for (let i = 0; i < n; i++) {
          const row = r.rows[i], x = L.x(i);
          const fade = row.match ? 1 : 1 - 0.85 * tS;
          const aIn = seg(t, i * 45, i * 45 + 200);
          if (aIn <= 0) continue;
          g.globalAlpha = aIn * fade;
          basis(g, x, yA - 11, row.aBasis, gs, C.grey, 1.3);
          text(g, String(row.aBit), x, yA + 7, { font: mono(fs, 600), a: 'center' });
          const t0 = 700 + i * 110;
          const f1 = seg(t, t0, t0 + 500), f2 = seg(t, t0 + 650, t0 + 1150);
          const intercepted = row.eveBasis >= 0;
          const angA = polAngle(row.aBasis, row.aBit), angE = intercepted ? polAngle(row.eveBasis, row.eveBit) : angA;
          if (f1 > 0 && f1 < 1) photon(g, x, lerp(yA + 18, yE, ease(f1)), angA, C.cob, pr);
          if (intercepted && f1 >= 1) {
            basis(g, x, yE, row.eveBasis, gs, C.ver, 1.6);
            if (f2 === 0 || t < t0 + 650) circle(g, x, yE, pr + 5, null, C.ver, 1.5);
          }
          if (f2 > 0 && f2 < 1) photon(g, x, lerp(yE + 10, yB - 18, ease(f2)), angE, intercepted ? C.ver : C.cob, pr);
          if (f2 >= 1) {
            basis(g, x, yB - 11, row.bBasis, gs, C.grey, 1.3);
            text(g, String(row.bBit), x, yB + 7, { font: mono(fs, 600), c: row.match ? C.ink : C.soft, a: 'center' });
          }
          g.globalAlpha = 1;
          if (row.match && tK > 0) {
            const tx = W / 2 + (kk - K / 2 + 0.5) * kw, kx = lerp(x, tx, tK);
            const err = row.error && tF > 0;
            const flash = err ? 0.5 + 0.5 * Math.cos(seg(t, 6300, 7300) * Math.PI * 4) : 0;
            rrect(g, kx - kw * 0.44, yK - 20, kw * 0.88, 40, 5, err ? C.verW : C.cobW, err ? C.ver : null, err ? 1 + flash : 1);
            text(g, String(row.aBit), kx, yK - 9, { font: mono(fs, 600), c: C.cob, a: 'center' });
            text(g, String(row.bBit), kx, yK + 9, { font: mono(fs, 600), c: err ? C.ver : C.cob, a: 'center' });
            kk++;
          }
        }
        g.globalAlpha = 1;
      },
      cap(run, t, o) {
        const r = run.r;
        if (t < 6300) return (o.eve ? 'Eve intercepts every photon and resends what she saw \u2026' : 'no one on the line \u2026');
        return (o.eve ? '<b style="color:#d9401e">Eve on</b>' : 'Eve off') + ' \u00b7 kept ' + r.sifted + ' of 24 \u00b7 errors <b>' + r.errors + '</b> \u00b7 QBER <b>' + pct(r.qber) + '</b>';
      },
    };
  };

  // ---------- 4. qber meter ----------
  DEMOS.qber = function () {
    const n = 2000, MAX = 0.4;
    return {
      h: [320, 260], label: 'Error rate meter: without Eve it stays near zero, with Eve it climbs to about 25 percent, above the 11 percent abort line.',
      toggles: [{ key: 'noise', on: 'noise 5%', off: 'noise 0%', cls: 'alt' }],
      build(seed, o) {
        const p = o.noise ? 0.05 : 0;
        const a = QKD.bb84({ n, eve: 0, noise: p, seed }), b = QKD.bb84({ n, eve: 1, noise: p, seed: seed + 1 });
        return { a, b, pa: prefix(a.rows), pb: prefix(b.rows), dur: 5200 };
      },
      draw(g, W, H, run, t) {
        const small = W < 520, x0 = small ? 16 : 120, x1 = W - 20, X = (q) => x0 + (x1 - x0) * clamp(q / MAX, 0, 1);
        const k = Math.round(n * Math.pow(seg(t, 200, 4400), 1.3));
        const tracks = [
          { name: 'no Eve', p: run.pa, r: run.a, col: C.cob, wash: C.cobW, y: H * (small ? 0.3 : 0.32) },
          { name: 'Eve on', p: run.pb, r: run.b, col: C.ver, wash: C.verW, y: H * (small ? 0.62 : 0.6) },
        ];
        const th = small ? 22 : 30;
        // axis
        const ay = H * 0.82;
        line(g, x0, ay, x1, ay, C.line, 1);
        for (let v = 0; v <= MAX + 1e-9; v += 0.1) {
          line(g, X(v), ay - 4, X(v), ay + 4, C.soft, 1);
          text(g, Math.round(v * 100) + '%', X(v), ay + 15, { font: mono(11), c: C.soft, a: 'center' });
        }
        for (const tr of tracks) {
          const q = tr.p.q(k);
          if (small) text(g, tr.name, x0, tr.y - th / 2 - 10, { font: sans(12, 600), c: tr.col });
          else text(g, tr.name, 14, tr.y, { font: sans(13, 600), c: tr.col });
          rrect(g, x0, tr.y - th / 2, x1 - x0, th, 6, C.pale, null);
          if (k > 0) rrect(g, x0, tr.y - th / 2, Math.max(4, X(q) - x0), th, 6, tr.wash, tr.col, 1.5);
          const lab = pct(q), lx = X(q) + 8;
          text(g, lab, Math.min(lx, x1 - 50), tr.y, { font: mono(small ? 12 : 14, 600), c: tr.col });
        }
        // abort line
        const xl = X(0.11);
        line(g, xl, H * 0.12, xl, ay, C.bad, 1.5, [5, 4]);
        text(g, 'abort above 11%', xl + 6, H * 0.1, { font: sans(11, 600), c: C.bad });
        text(g, 'qubits sent: ' + k, x1, H * 0.1, { font: mono(11), c: C.soft, a: 'right' });
        if (t > 4500) {
          const qa = run.a.qber, qb = run.b.qber;
          const v = (q) => (q > 0.11 ? '\u2717 abort' : '\u2713 keep key');
          const y1 = tracks[0].y + th / 2 + 10, y2 = tracks[1].y + th / 2 + 10;
          text(g, v(qa), x1, y1, { font: sans(12, 600), c: qa > 0.11 ? C.bad : C.ok, a: 'right' });
          text(g, v(qb), x1, y2, { font: sans(12, 600), c: qb > 0.11 ? C.bad : C.ok, a: 'right' });
        }
      },
      cap(run, t, o) {
        if (t < 4500) return 'measuring error rate on ' + n + ' qubits per run' + (o.noise ? ', 5% channel noise' : '') + ' \u2026';
        return 'no Eve <b>' + pct(run.a.qber) + '</b> (' + run.a.errors + '/' + run.a.sifted + ') \u00b7 Eve on <b>' + pct(run.b.qber) + '</b> (' + run.b.errors + '/' + run.b.sifted + ')';
      },
    };
  };

  // ---------- 5. study (QBER vs noise sweep) ----------
  DEMOS.study = function () {
    const NOISES = [0, 0.02, 0.04, 0.06, 0.08, 0.1, 0.12];
    return {
      h: [400, 300], label: 'Simulation study: error rate against channel noise, with and without Eve, 8 runs per point, with theory lines.',
      build(seed) {
        const rows = QKD.qberSweep({ eves: [0, 1], noises: NOISES, runs: 8, n: 1000, seed });
        // reveal order: by noise, no-Eve first
        const order = [];
        NOISES.forEach((p) => { [0, 1].forEach((f) => order.push(rows.find((r) => r.eve === f && r.noise === p))); });
        return { order, step: 330, dur: order.length * 330 + 900 };
      },
      draw(g, W, H, run, t) {
        const small = W < 520, l = small ? 40 : 56, r = W - (small ? 12 : 120), top = 22, bot = H - 36;
        const X = (p) => l + (r - l) * (p / 0.12), Y = (q) => bot - (bot - top) * (q / 0.4);
        // grid
        for (let v = 0; v <= 0.4 + 1e-9; v += 0.1) { line(g, l, Y(v), r, Y(v), C.line, 1); text(g, Math.round(v * 100) + '%', l - 6, Y(v), { font: mono(10), c: C.soft, a: 'right' }); }
        for (const p of NOISES) text(g, Math.round(p * 100) + '%', X(p), bot + 14, { font: mono(10), c: C.soft, a: 'center' });
        text(g, 'channel noise', (l + r) / 2, bot + 29, { font: sans(11), c: C.grey, a: 'center' });
        text(g, 'QBER', l, top - 12, { font: sans(11, 600), c: C.grey, a: 'center' });
        // abort line
        line(g, l, Y(0.11), r, Y(0.11), C.bad, 1.2, [5, 4]);
        text(g, 'abort 11%', small ? r : r + 6, Y(0.11) - (small ? 9 : 0), { font: sans(11, 600), c: C.bad, a: small ? 'right' : 'left' });
        // theory lines (dashed) draw in
        const tl = ease(seg(t, 0, 700));
        [[0, C.cob], [1, C.ver]].forEach(([f, col]) => {
          g.strokeStyle = col; g.lineWidth = 1.3; g.setLineDash([4, 4]); g.beginPath();
          for (let s = 0; s <= 24; s++) { const p = 0.12 * s / 24 * tl; const x = X(p), y = Y(QKD.bb84TheoryQBER(f, p)); s ? g.lineTo(x, y) : g.moveTo(x, y); }
          g.stroke(); g.setLineDash([]);
        });
        if (!small) {
          text(g, 'no Eve', r + 6, Y(QKD.bb84TheoryQBER(0, 0.12)) + 14, { font: sans(12, 600), c: C.cob });
          text(g, 'Eve on', r + 6, Y(QKD.bb84TheoryQBER(1, 0.12)), { font: sans(12, 600), c: C.ver });
          text(g, '- - theory', r + 6, bot - 4, { font: sans(11), c: C.soft });
        }
        // points
        run.order.forEach((row, j) => {
          const a = eout(seg(t, 500 + j * run.step, 500 + j * run.step + 300));
          if (a <= 0) return;
          const col = row.eve ? C.ver : C.cob, x = X(row.noise) + (row.eve ? 3 : -3);
          g.globalAlpha = 0.35 * a;
          for (const q of row.raw) circle(g, x + (row.eve ? 7 : -7), Y(q), 1.6, col);
          g.globalAlpha = a;
          line(g, x, Y(row.mean - row.std), x, Y(row.mean + row.std), col, 1.4);
          circle(g, x, Y(row.mean), 2 + 2.5 * a, C.white, col, 2);
          g.globalAlpha = 1;
        });
      },
      cap(run, t) {
        const j = clamp(Math.floor((t - 500) / run.step), -1, run.order.length - 1);
        if (j < 1) return 'running 8 simulations of 1000 qubits per point \u2026';
        const p = run.order[j - (j % 2)].noise, a = run.order[j - (j % 2)], b = run.order[j - (j % 2) + 1];
        let s = 'noise ' + Math.round(p * 100) + '% \u00b7 no Eve <b>' + pct(a.mean) + '</b> (theory ' + pct(a.theory) + ')';
        if (j % 2 === 1 || j === run.order.length - 1) s += ' \u00b7 Eve <b>' + pct(b.mean) + '</b> (theory ' + pct(b.theory) + ')';
        return s;
      },
    };
  };

  // ---------- 6. E91 ----------
  DEMOS.e91 = function () {
    const STEPS = 24, PER = 250, A = [0, 22.5, 45], B = [22.5, 45, 67.5];
    return {
      h: [380, 290], label: 'Entangled pairs: the CHSH value S builds up above the classical limit of 2. With Eve it falls below 2.',
      toggles: [{ key: 'eve', on: 'Eve: on', off: 'Eve: off' }],
      build(seed, o) {
        // e91 with a fixed seed is prefix-stable, so S after k pairs is a real run of length k
        const pts = [];
        for (let s = 1; s <= STEPS; s++) { const r = QKD.e91({ n: s * PER, eve: o.eve ? 1 : 0, seed }); pts.push({ n: s * PER, S: r.S }); }
        return { pts, step: 220, dur: STEPS * 220 + 900, seed };
      },
      draw(g, W, H, run, t, o) {
        const small = W < 520, cy = H * 0.34, cx = W / 2, xa = W * 0.12, xb = W * 0.88;
        const j = clamp(Math.floor(t / run.step), 0, STEPS - 1), cur = run.pts[j];
        // source
        circle(g, cx, cy, 15, C.cobW, C.cob, 2);
        text(g, 'source', cx, cy + 30, { font: sans(11), c: C.grey, a: 'center' });
        // decorative pairs flying out (positions are illustration, not data)
        for (let m = 0; m < 4; m++) {
          const ph = ((t / 900) + m / 4) % 1, d = ease(ph) * (cx - xa - 30);
          const pa = cx - 18 - d, pb = cx + 18 + d, col = o.eve && ph > 0.45 ? C.ver : C.cob;
          g.globalAlpha = 0.25 * (1 - ph);
          g.strokeStyle = col; g.lineWidth = 1; g.beginPath();
          for (let s = 0; s <= 30; s++) { const x = lerp(pa, pb, s / 30); const y = cy + Math.sin(s / 30 * Math.PI * 6 + t / 120) * 4; s ? g.lineTo(x, y) : g.moveTo(x, y); }
          g.stroke(); g.globalAlpha = 1 - ph * 0.6;
          circle(g, pa, cy, 4, col); circle(g, pb, cy, 4, col);
          g.globalAlpha = 1;
        }
        if (o.eve) { circle(g, (cx + xa) / 2, cy, 11, null, C.ver, 1.5); text(g, 'Eve', (cx + xa) / 2, cy - 22, { font: sans(11, 600), c: C.ver, a: 'center' }); }
        // detectors with angle needles cycling through the allowed settings (decorative)
        [[xa, A, 'Alice'], [xb, B, 'Bob']].forEach(([x, set, nm], side) => {
          const ang = set[Math.floor(t / 600 + side * 1.7) % 3];
          circle(g, x, cy, 20, C.white, C.ink, 1.5);
          const dx = Math.cos(ang * DEG) * 15, dy = -Math.sin(ang * DEG) * 15;
          line(g, x - dx, cy - dy, x + dx, cy + dy, C.ink, 2);
          text(g, nm, x, cy - 32, { font: sans(12, 600), a: 'center' });
          if (!small) text(g, set.map((v) => v + '\u00b0').join(' '), x, cy + 34, { font: mono(10), c: C.soft, a: 'center' });
        });
        // S gauge 0..3
        const gl = small ? 16 : W * 0.12, gr = W - (small ? 16 : W * 0.12), gy = H * 0.74;
        const GX = (s) => gl + (gr - gl) * clamp(s / 3, 0, 1);
        rrect(g, gl, gy - 10, gr - gl, 20, 6, C.pale, null);
        const S = Math.abs(cur.S), col = S > 2 ? C.cob : C.ver;
        rrect(g, gl, gy - 10, Math.max(4, GX(S) - gl), 20, 6, S > 2 ? C.cobW : C.verW, col, 1.5);
        line(g, GX(2), gy - 22, GX(2), gy + 22, C.ink, 1.5, [4, 3]);
        text(g, 'classical limit 2', GX(2), gy + 32, { font: sans(11, 600), c: C.ink, a: 'center' });
        line(g, GX(2 * Math.SQRT2), gy - 16, GX(2 * Math.SQRT2), gy + 16, C.cob, 1.2);
        text(g, '2\u221a2', GX(2 * Math.SQRT2), gy + 32, { font: mono(11), c: C.cob, a: 'center' });
        text(g, 'S = ' + fx(S, 3), gl, gy - 26, { font: mono(small ? 15 : 18, 600), c: col });
        text(g, 'pairs ' + cur.n, gr, gy - 26, { font: mono(12), c: C.soft, a: 'right' });
      },
      cap(run, t, o) {
        const j = clamp(Math.floor(t / run.step), 0, STEPS - 1), S = Math.abs(run.pts[j].S);
        const v = S > 2 ? '<b style="color:#1f45d6">above 2: entanglement intact</b>' : '<b style="color:#d9401e">not above 2: pairs were disturbed</b>';
        return (o.eve ? 'Eve on \u00b7 ' : '') + 'pairs ' + run.pts[j].n + ' \u00b7 S = <b>' + fx(S, 3) + '</b> \u00b7 ' + v;
      },
    };
  };

  // ---------- 7. B92 ----------
  DEMOS.b92 = function () {
    const n = 20, BIG = 4000;
    return {
      h: [300, 240], label: 'B92 uses only two states. Bob keeps a bit only when his click rules one state out, about a quarter of the time.',
      build(seed) {
        const r = QKD.b92({ n, seed }), big = QKD.b92({ n: BIG, seed: seed + 7 });
        return { r, big, dur: 5600 };
      },
      draw(g, W, H, run, t) {
        const small = W < 520, L = cols(W, n, small ? 44 : 62), yA = H * 0.2, yB = H * 0.5, yK = H * 0.83;
        const pr = Math.min(6, L.cw * 0.27), fs = small ? 11 : 13;
        text(g, 'Alice', 8, yA, { font: sans(12, 600) });
        text(g, 'Bob', 8, yB, { font: sans(12, 600) });
        const tS = seg(t, 3300, 3900), tK = ease(seg(t, 4000, 5000));
        let kk = 0;
        const K = run.r.sifted, kw = Math.min(L.cw * 1.15, 28);
        if (tK > 0) text(g, 'key', 8, yK, { font: sans(12, 600), c: C.cob });
        run.r.rows.forEach((row, i) => {
          const x = L.x(i), a = seg(t, i * 70, i * 70 + 220);
          if (a <= 0) return;
          g.globalAlpha = a * (row.conclusive ? 1 : 1 - 0.8 * tS);
          photon(g, x, yA, row.aBit ? 45 : 0, C.cob, pr);
          const fl = seg(t, 700 + i * 110, 700 + i * 110 + 600);
          if (fl > 0 && fl < 1) photon(g, x, lerp(yA + 14, yB - 14, ease(fl)), row.aBit ? 45 : 0, C.cob, pr * 0.8);
          if (fl >= 1) {
            if (row.conclusive) {
              rrect(g, x - L.cw * 0.4, yB - 12, L.cw * 0.8, 24, 5, C.cobW, C.cob);
              text(g, String(row.bBit), x, yB, { font: mono(fs, 600), c: C.cob, a: 'center' });
            } else text(g, '?', x, yB + 18 * ease(tS), { font: mono(fs, 600), c: C.soft, a: 'center' });
          }
          g.globalAlpha = 1;
          if (row.conclusive && tK > 0) {
            const tx = W / 2 + (kk - K / 2 + 0.5) * kw, kx = lerp(x, tx, tK);
            rrect(g, kx - kw * 0.42, yK - 11, kw * 0.84, 22, 5, C.cobW, null);
            text(g, String(row.bBit), kx, yK, { font: mono(fs, 600), c: C.cob, a: 'center' });
            kk++;
          }
        });
      },
      cap(run, t) {
        const big = run.big;
        if (t < 3300) return 'two states only: \u2194 means 0, \u2922 means 1 \u2026';
        return 'kept <b>' + run.r.sifted + ' of ' + n + '</b> here \u00b7 over ' + BIG + ' photons kept <b>' + pct(big.sifted / BIG) + '</b> \u00b7 errors ' + big.errors;
      },
    };
  };

  // ---------- 8. QRNG ----------
  DEMOS.qrng = function () {
    const N = 1024, G = 32, SHORT = ['Monobit', 'Runs', '\u03c7\u00b2 blocks', 'Lag-1 corr.'];
    return {
      h: [400, 330], label: 'Quantum random numbers: each photon at a beam splitter gives one bit. The grid fills, then four statistical tests run.',
      toggles: [{ key: 'tilt', on: 'source 40\u00b0', off: 'source 45\u00b0', cls: 'alt' }],
      build(seed, o) {
        const bits = QKD.qrng(N, seed, o.tilt ? 40 : 45);
        return { bits, tests: QKD.randomnessTests(bits), fill: 4600, dur: 4600 + 4 * 380 + 1400 };
      },
      draw(g, W, H, run, t, o) {
        const small = W < 560;
        const cell = Math.max(3, Math.floor(Math.min((H - 30) / G, (W * (small ? 0.52 : 0.46)) / G)));
        const gw = cell * G, gx = W - gw - 12, gy = Math.round((H - gw) / 2);
        const k = Math.floor(N * seg(t, 0, run.fill));
        // optics on the left
        const ow = gx - 24, oy = H * 0.3, sx = 14, bx = 14 + ow * 0.55;
        rrect(g, sx, oy - 13, 22, 26, 5, C.pale, C.line);
        text(g, o.tilt ? '40\u00b0' : '|+\u27e9', sx + 11, oy + 26, { font: mono(10), c: o.tilt ? C.amb : C.grey, a: 'center' });
        line(g, sx + 22, oy, bx, oy, C.line, 1.5, [3, 4]);
        // beam splitter cube
        const bs = 16;
        rrect(g, bx - bs, oy - bs, bs * 2, bs * 2, 3, C.white, C.ink, 1.5);
        line(g, bx - bs, oy + bs, bx + bs, oy - bs, C.ink, 1.2);
        // detectors: D0 right, D1 below
        const d0x = Math.min(gx - 16, bx + ow * 0.38), d1y = oy + ow * 0.32 + 20;
        line(g, bx + bs, oy, d0x - 8, oy, C.line, 1.5, [3, 4]);
        line(g, bx, oy + bs, bx, d1y - 8, C.line, 1.5, [3, 4]);
        const last = k > 0 ? run.bits[k - 1] : -1, live = t < run.fill;
        rrect(g, d0x - 8, oy - 11, 16, 22, 4, live && last === 0 ? C.ink : C.white, C.ink, 1.3);
        rrect(g, bx - 11, d1y - 8, 22, 16, 4, live && last === 1 ? C.ink : C.white, C.ink, 1.3);
        text(g, '0', d0x, oy - 20, { font: mono(11, 600), c: C.grey, a: 'center' });
        text(g, '1', bx + 20, d1y, { font: mono(11, 600), c: C.grey });
        if (live) { // decorative photons in flight
          for (let m = 0; m < 3; m++) { const ph = ((t / 380) + m / 3) % 1; photon(g, lerp(sx + 26, bx - bs - 4, ph), oy, o.tilt ? 40 : 45, C.cob, 3.5); }
        }
        // grid
        rrect(g, gx - 1, gy - 1, gw + 2, gw + 2, 2, null, C.line);
        g.fillStyle = C.ink;
        for (let i = 0; i < k; i++) if (run.bits[i]) g.fillRect(gx + (i % G) * cell, gy + Math.floor(i / G) * cell, cell, cell);
        // tests
        const ty = d1y + 28, lh = small ? 17 : 20;
        run.tests.tests.forEach((ts, i) => {
          const a = seg(t, run.fill + 200 + i * 380, run.fill + 450 + i * 380);
          if (a <= 0) return;
          g.globalAlpha = a;
          const y = ty + i * lh;
          text(g, ts.pass ? '\u2713' : '\u2717', 14, y, { font: mono(12, 700), c: ts.pass ? C.ok : C.bad });
          text(g, SHORT[i], 30, y, { font: sans(small ? 11 : 12, 600), c: C.ink });
          text(g, 'p=' + fx(ts.p, 3), ow + 8, y, { font: mono(small ? 10 : 11), c: ts.pass ? C.grey : C.bad, a: 'right' });
          g.globalAlpha = 1;
        });
      },
      cap(run, t, o) {
        const k = Math.floor(N * seg(t, 0, run.fill));
        const ones = run.bits.slice(0, k).reduce((s, v) => s + v, 0);
        if (t < run.fill + 1700) return 'bits ' + k + '/' + N + (k ? ' \u00b7 ones ' + pct(ones / k) : '') + (o.tilt ? ' \u00b7 source tilted to 40\u00b0' : '');
        const pass = run.tests.tests.filter((x) => x.pass).length;
        return N + ' bits \u00b7 ones <b>' + pct(run.tests.fractionOnes) + '</b> \u00b7 <b style="color:' + (pass === 4 ? '#12804b' : '#c62828') + '">' + pass + '/4 tests pass</b>';
      },
    };
  };

  // ---------- 9. relay ----------
  DEMOS.relay = function () {
    const MSG = 'START LINE 3';
    return {
      h: [400, 330], label: 'Trusted relay: two QKD links, the body shop publishes k1 XOR k2, final assembly recovers k1 and decrypts a one-time-pad command.',
      toggles: [{ key: 'eve', on: 'Eve on link 1', off: 'Eve: off' }],
      build(seed, o) {
        const la = QKD.bb84({ n: 700, eve: o.eve ? 1 : 0, seed }), lb = QKD.bb84({ n: 700, seed: seed + 1 });
        const da = QKD.distill(la, { seed: seed + 11 }), db = QKD.distill(lb, { seed: seed + 12 });
        const run = { da, db, held: da.aborted || db.aborted };
        if (!run.held) {
          run.k1 = da.aliceFinal; run.k2 = db.aliceFinal;
          run.rel = QKD.relayForward([run.k1, run.k2]);
          run.ct = QKD.otpEncrypt(MSG, run.rel.endToEnd);
          if (run.ct) { run.hex = QKD.bitsToHex(run.ct); run.pt = QKD.otpDecrypt(run.ct, run.rel.recovered); } else run.short = true;
        }
        run.dur = run.held ? 5200 : 8400;
        return run;
      },
      draw(g, W, H, run, t) {
        const small = W < 560, y = H * 0.36, xs = [W * 0.1, W * 0.5, W * 0.9];
        const names = small ? ['Control', 'Body Shop', 'Assembly'] : ['Control Room', 'Body Shop', 'Final Assembly'];
        const nb = small ? 12 : 16, bw = small ? 7.5 : 9;
        const bad = [run.da.aborted, run.db.aborted], qb = [run.da.estimate.qber, run.db.estimate.qber];
        const tL = seg(t, 0, 1300), tq = t > 1300;
        // links
        [0, 1].forEach((i) => {
          const x1 = xs[i] + 22, x2 = xs[i + 1] - 22, red = bad[i] && tq;
          line(g, x1, y, x2, y, red ? C.ver : C.cob, red ? 3 : 2, red ? null : [6, 5]);
          if (tL < 1) for (let m = 0; m < 3; m++) { const ph = (t / 500 + m / 3) % 1; photon(g, lerp(x1, x2, ph), y, ((m + i) % 4) * 45, C.cob, 3.5); }
          if (tq) {
            const lab = 'QBER ' + pct(qb[i]) + (bad[i] ? ' > 11%' : '');
            text(g, lab, (x1 + x2) / 2, y + 18, { font: mono(small ? 10 : 11, 600), c: bad[i] ? C.ver : C.grey, a: 'center' });
          }
        });
        // nodes
        xs.forEach((x, i) => {
          circle(g, x, y, 18, i === 1 ? '#fff8ec' : C.cobW, i === 1 ? C.amb : C.cob, 2);
          text(g, names[i], x, y - 32, { font: sans(small ? 11 : 12, 600), a: 'center' });
          if (i === 1 && !small) text(g, 'trusted relay', x, y + 34, { font: sans(10), c: C.amb, a: 'center' });
        });
        const strip = (bits, cx, cy, col, label, a) => {
          if (a <= 0) return;
          g.globalAlpha = a;
          const w0 = nb * bw, x0 = cx - w0 / 2;
          for (let b = 0; b < nb; b++) { g.fillStyle = bits[b] ? col : C.white; g.fillRect(x0 + b * bw, cy - 6, bw - 1, 12); }
          rrect(g, x0 - 2, cy - 8, w0 + 1, 16, 2, null, col, 1);
          text(g, label, x0 - 5, cy, { font: mono(10, 600), c: col, a: 'right' });
          g.globalAlpha = 1;
        };
        if (run.held) {
          if (t > 1600) {
            tag(g, bad[0] ? 'link 1 aborted: key discarded' : 'link 2 aborted', W / 2, H * 0.62, C.ver, C.verW);
            const a = seg(t, 2400, 2900);
            g.globalAlpha = a;
            rrect(g, xs[0] - 30, H * 0.78 - 12, 60, 24, 6, C.pale, C.bad);
            text(g, 'held', xs[0], H * 0.78, { font: mono(11, 600), c: C.bad, a: 'center' });
            text(g, '\u201c' + MSG + '\u201d not sent', xs[0] + 40, H * 0.78, { font: sans(12), c: C.grey });
            g.globalAlpha = 1;
          }
          return;
        }
        // key strips (real first bits)
        const ka = seg(t, 1300, 1700);
        strip(run.k1, (xs[0] + xs[1]) / 2, y - 58, C.cob, 'k1', ka);
        strip(run.k2, (xs[1] + xs[2]) / 2, y - 58, C.cob, 'k2', ka);
        // published XOR
        const xa = seg(t, 1900, 2400);
        strip(run.rel.announcements[0], xs[1], H * 0.6, C.amb, 'public k1\u2295k2', xa);
        // recovery at the end node
        const ra = seg(t, 2800, 3300);
        if (ra > 0) {
          strip(run.rel.recovered, xs[2] - (small ? 40 : 60), H * 0.72, C.cob, 'k1', ra);
          g.globalAlpha = ra;
          text(g, run.rel.ok ? '\u2713' : '\u2717', xs[2] - (small ? 40 : 60) + nb * bw / 2 + 8, H * 0.72, { font: mono(13, 700), c: run.rel.ok ? C.ok : C.bad });
          g.globalAlpha = 1;
        }
        // packet travel
        if (run.short) return;
        const hexShort = run.hex.slice(0, small ? 10 : 16) + '\u2026';
        const pa = seg(t, 3700, 6600);
        if (pa > 0) {
          const px = lerp(xs[0], xs[2], ease(pa)), py = H * 0.88;
          text(g, '\u201c' + MSG + '\u201d', xs[0] - 10, H * 0.88 - 22, { font: sans(11), c: C.grey });
          const lab = pa < 1 ? hexShort : '\u201c' + run.pt + '\u201d \u2713', fpx = small ? 10 : 11;
          g.font = mono(fpx, 600);
          const hw = g.measureText(lab).width / 2 + 10;
          tag(g, lab, clamp(pa < 1 ? px + 30 : xs[2] - 50, hw, W - hw), py, pa < 1 ? C.ink : C.ok, pa < 1 ? C.pale : '#e8f5ee', fpx);
        }
      },
      cap(run, t) {
        if (run.held) return t < 1600 ? 'running QKD on both links \u2026' : 'link 1 QBER <b style="color:#d9401e">' + pct(run.da.estimate.qber) + '</b> > 11% \u00b7 key discarded \u00b7 <b>command held</b>';
        if (t < 3300) return 'k1 ' + run.k1.length + ' bits \u00b7 k2 ' + run.k2.length + ' bits \u00b7 relay publishes k1\u2295k2';
        if (run.short) return 'key too short for the message this run';
        return 'recovered k1 ' + (run.rel.ok ? '\u2713' : '\u2717') + ' \u00b7 ciphertext <b>' + run.hex.slice(0, 12) + '\u2026</b>' + (t > 6600 ? ' \u00b7 decrypted <b>\u201c' + run.pt + '\u201d</b>' : '');
      },
    };
  };

  // =====================================================================
  // Engine: one rAF loop for every visible demo.
  // =====================================================================
  const live = new Set();
  let rafId = 0, last = 0;
  const HOLD = 2200;

  function frame(now) {
    rafId = 0;
    const dt = last ? Math.min(50, now - last) : 16;
    last = now;
    live.forEach((d) => d.step(dt));
    if (live.size && !document.hidden) rafId = window.requestAnimationFrame(frame); else last = 0;
  }
  function wake() {
    if (!HAS_RAF || REDUCED || rafId || !live.size || document.hidden) return;
    last = 0; rafId = window.requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (rafId && window.cancelAnimationFrame) window.cancelAnimationFrame(rafId); rafId = 0; last = 0; } else wake();
  });

  let seedCounter = 0;
  function Demo(host, spec, name) {
    this.host = host; this.spec = spec; this.name = name;
    this.o = {}; this.seed = 20261215 + (seedCounter++) * 7919; this.t = 0; this.inView = false; this.capHTML = '';
    host.textContent = '';
    host.classList.add('demo-mounted');
    const cv = document.createElement('canvas');
    cv.className = 'demo-cv'; cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', spec.label + ' (simulation)');
    const bar = document.createElement('div'); bar.className = 'demo-bar';
    const cap = document.createElement('div'); cap.className = 'demo-cap';
    const ctl = document.createElement('div'); ctl.className = 'demo-ctl';
    bar.appendChild(cap); bar.appendChild(ctl);
    host.appendChild(cv); host.appendChild(bar);
    this.cv = cv; this.cap = cap; this.g = cv.getContext ? cv.getContext('2d') : null;
    (spec.toggles || []).forEach((tg) => {
      this.o[tg.key] = !!tg.init;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'demo-btn' + (tg.cls ? ' ' + tg.cls : '');
      const sync = () => { b.textContent = this.o[tg.key] ? tg.on : tg.off; b.setAttribute('aria-pressed', String(this.o[tg.key])); };
      sync();
      b.addEventListener('click', () => { this.o[tg.key] = !this.o[tg.key]; sync(); this.restart(false); });
      ctl.appendChild(b);
    });
    const rp = document.createElement('button');
    rp.type = 'button'; rp.className = 'demo-btn'; rp.textContent = '\u21bb Replay'; rp.setAttribute('aria-label', 'Replay with a new random seed');
    rp.addEventListener('click', () => this.restart(true));
    ctl.appendChild(rp);
    this.size();
    this.restart(false);
  }
  Demo.prototype.size = function () {
    const w = Math.max(280, Math.round(this.host.clientWidth || (this.host.getBoundingClientRect ? this.host.getBoundingClientRect().width : 0) || 640));
    const phone = w < 560;
    const h = this.spec.h[phone ? 1 : 0];
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    this.W = w; this.H = h;
    this.cv.width = Math.round(w * dpr); this.cv.height = Math.round(h * dpr);
    this.cv.style.height = h + 'px';
    this.dpr = dpr;
  };
  Demo.prototype.restart = function (newSeed) {
    if (newSeed) this.seed++;
    try { this.run = this.spec.build(this.seed, this.o); } catch (e) { this.run = null; if (window.console) console.error('[demos] ' + this.name, e); return; }
    this.t = (REDUCED || !HAS_RAF) ? this.run.dur : 0;
    if (this.spec.tick) this.spec.tick(this.run, this.t, this.o);
    this.render();
  };
  Demo.prototype.step = function (dt) {
    if (!this.run) return;
    this.t += dt;
    if (this.t > this.run.dur + HOLD) { this.seed++; this.restart(false); return; }
    if (this.spec.tick) this.spec.tick(this.run, this.t, this.o);
    this.render();
  };
  Demo.prototype.render = function () {
    const g = this.g; if (!g || !this.run) return;
    const t = Math.min(this.t, this.run.dur);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.W, this.H);
    g.globalAlpha = 1; g.setLineDash && g.setLineDash([]);
    try { this.spec.draw(g, this.W, this.H, this.run, t, this.o); } catch (e) { if (window.console) console.error('[demos] draw ' + this.name, e); }
    const html = this.spec.cap(this.run, t, this.o) + ' <span style="color:#8a90a0">\u00b7 simulation</span>';
    if (html !== this.capHTML) { this.capHTML = html; this.cap.innerHTML = html; }
  };
  Demo.prototype.flagActive = function () {
    const a = this.host.getAttribute('data-active');
    const byAttr = a == null ? true : !/^(0|false|off|no)$/i.test(a);
    const on = this.inView && byAttr;
    if (on) { live.add(this); wake(); } else live.delete(this);
  };

  const mounted = [];
  function mountAll(root) {
    if (typeof QKD === 'undefined') { if (window.console) console.warn('[demos] QKD simulator not loaded'); return; }
    injectCSS();
    const hosts = (root || document).querySelectorAll('.demo[data-demo]');
    const io = (typeof IntersectionObserver === 'function' && !REDUCED && HAS_RAF)
      ? new IntersectionObserver((es) => es.forEach((e) => { const d = e.target.__demo; if (d) { d.inView = e.isIntersecting; d.flagActive(); } }), { rootMargin: '80px 0px' })
      : null;
    const mo = typeof MutationObserver === 'function' && !REDUCED && HAS_RAF
      ? new MutationObserver((ms) => ms.forEach((m) => { const d = m.target.__demo; if (d) d.flagActive(); }))
      : null;
    hosts.forEach((host) => {
      if (host.__demo) return;
      const name = host.getAttribute('data-demo'), mk = DEMOS[name];
      if (!mk) return;
      try {
        const d = new Demo(host, mk(), name);
        host.__demo = d; mounted.push(d);
        if (io) io.observe(host);
        if (mo) mo.observe(host, { attributes: true, attributeFilter: ['data-active'] });
      } catch (e) { if (window.console) console.error('[demos] mount ' + name, e); }
    });
    if (!mountAll.resizeBound) {
      mountAll.resizeBound = true;
      let to = 0;
      const onResize = () => {
        if (to) clearTimeout(to);
        to = setTimeout(() => { to = 0; mounted.forEach((d) => { d.size(); d.render(); }); }, 120);
      };
      if (typeof ResizeObserver === 'function') {
        const ro = new ResizeObserver(onResize);
        mounted.forEach((d) => ro.observe(d.host));
      } else window.addEventListener('resize', onResize);
    }
  }

  window.QKDDemos = { mount: mountAll, names: Object.keys(DEMOS) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mountAll());
  else mountAll();
})();
