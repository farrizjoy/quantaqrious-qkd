/* flow.js — animated "lab bench" for tab 01 (BB84). Simulation only.
   Reads the BB84 controls, recomputes the same run app.js shows (same QKD.bb84
   parameters), and animates the first 12 photons Alice -> (Eve) -> noise -> Bob.
   The stage is read from the #b-flow strip (the <li> with class "now"). */
(function () {
  'use strict';
  try {
    if (typeof document === 'undefined' || typeof QKD === 'undefined' || !QKD.bb84) return;
  } catch (e) { return; }

  const $ = (id) => document.getElementById(id);
  const NS = 'http://www.w3.org/2000/svg';
  const C = { q: '#1f45d6', qw: '#e8edfc', eve: '#d9401e', evew: '#fbe9e4', ink: '#111318', g2: '#5b6170', g3: '#8a90a0', line: '#e3e6ee', zone: '#f3f5fa', ok: '#12804b', bad: '#c62828', amber: '#b7791f' };
  const SHOW = 12;                 // photons animated
  const LAUNCH = 0.75, TRAVEL = 3.2, PAUSE = 1.2; // seconds
  // geometry (viewBox 900 x 230)
  const Y = 78, X0 = 138, XBOB = 755, XEVE = 440, XNOISE = 612, XDET = 812;
  const DETY = [54, 102];
  const COLX = (k) => 205 + k * 50;

  const ang = (bit, basis) => (basis === 0 ? 0 : 45) + bit * 90;          // degrees
  const glyph = (a) => ({ 0: '↔', 90: '↕', 45: '⤢', 135: '⤡' })[((a % 180) + 180) % 180] || '?';
  const bsym = (b) => (b === 0 ? '+' : '×');
  const num = (id, d) => { const el = $(id); const v = el ? +el.value : NaN; return isFinite(v) ? v : d; };

  let run = null, stage = 0, rows = [], key = '', svg = null, cap = null, ph = [], det = [], parts = {};
  let t0 = 0, raf = 0, lastCapK = -2, lastCap = '';
  const reduced = (() => { try { return typeof requestAnimationFrame !== 'function' || !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } })();
  const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()) / 1000;
  const frame = (fn) => requestAnimationFrame(fn);
  const cancel = (id) => { try { cancelAnimationFrame(id); } catch (e) { /* ignore */ } };

  function params() {
    return { n: Math.min(200, Math.max(8, num('b-n', 24) || 24)), eve: num('b-eve', 0) / 100, noise: num('b-noise', 0) / 100, seed: num('b-seed', 1) || 1 };
  }
  function readStage() {
    const lis = document.querySelectorAll('#b-flow li');
    for (let i = 0; i < lis.length; i++) if (lis[i].classList.contains('now')) return i;
    return 0;
  }

  // ---------- tiny SVG helpers ----------
  function el(tag, attrs, parent, text) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  const txt = (p, x, y, s, o) => el('text', Object.assign({ x, y, 'font-size': 11, fill: C.g2, 'font-family': 'Inter, system-ui, sans-serif' }, o || {}), p, s);
  const mono = (p, x, y, s, o) => txt(p, x, y, s, Object.assign({ 'font-family': 'JetBrains Mono, ui-monospace, monospace', 'text-anchor': 'middle' }, o || {}));

  // ---------- build the bench for the current run + stage ----------
  function build() {
    const host = $('b-anim');
    if (!host) return;
    const p = params();
    run = QKD.bb84(p);
    rows = run.rows.slice(0, SHOW);
    stage = readStage();
    const eveOn = p.eve > 0, noiseOn = p.noise > 0;
    const k2 = JSON.stringify(p);
    if (k2 !== key) { key = k2; t0 = now(); }

    host.textContent = '';
    svg = el('svg', { viewBox: '0 0 900 230', width: '100%', role: 'img', class: 'flow-svg', 'aria-label': 'Simulation of the BB84 lab bench: Alice sends polarised photons through a fibre, past Eve and channel noise, to Bob\'s two detectors; bases are compared on a public classical channel.' }, host);
    cap = document.createElement('p'); cap.className = 'flow-cap'; host.appendChild(cap);

    // stage highlight (pale wash behind the active part of the bench)
    const hl = (x, y, w, h, eve) => el('rect', { x, y, width: w, height: h, rx: 10, fill: eve ? C.evew : C.qw }, svg);
    if (stage === 0) hl(8, 14, 168, 116);
    if (stage === 1) hl(176, 14, 560, 116, eveOn);
    if (stage === 2) hl(728, 14, 166, 116);
    if (stage >= 3 && stage <= 5) hl(8, 138, 886, 90, stage === 5 && eveOn && run.qber > 0.11);
    if (stage === 6) { hl(8, 14, 168, 116); hl(728, 14, 166, 116); hl(8, 138, 886, 90); }

    // Alice: laser + polariser
    txt(svg, 20, 32, 'Alice', { 'font-size': 14, 'font-weight': 600, fill: C.ink, 'font-family': 'Space Grotesk, system-ui, sans-serif' });
    el('rect', { x: 20, y: 60, width: 58, height: 36, rx: 5, fill: '#fff', stroke: C.q, 'stroke-width': 1.5 }, svg);
    mono(svg, 49, 82, 'laser', { 'font-size': 10, fill: C.q });
    el('line', { x1: 78, y1: Y, x2: 98, y2: Y, stroke: C.q, 'stroke-width': 2 }, svg);
    el('circle', { cx: 116, cy: Y, r: 18, fill: '#fff', stroke: C.q, 'stroke-width': 1.5 }, svg);
    parts.aPol = el('line', { x1: -12, y1: 0, x2: 12, y2: 0, stroke: C.q, 'stroke-width': 2, transform: `translate(116 ${Y})` }, svg);
    txt(svg, 116, 114, 'polariser', { 'font-size': 10, 'text-anchor': 'middle', fill: C.g3 });

    // fibre
    el('line', { x1: 134, y1: Y, x2: XBOB - 18, y2: Y, stroke: C.q, 'stroke-width': 2, opacity: 0.55 }, svg);
    txt(svg, 250, Y + 22, 'quantum channel (fibre)', { 'font-size': 10, fill: C.q, 'text-anchor': 'middle' });

    // Eve
    const ev = el('g', {}, svg);
    if (eveOn) {
      parts.eveBox = el('rect', { x: 382, y: 50, width: 116, height: 56, rx: 6, fill: C.evew, stroke: C.eve, 'stroke-width': 1.5 }, ev);
      txt(ev, 440, 44, `Eve · intercept-resend ${Math.round(p.eve * 100)}%`, { 'text-anchor': 'middle', fill: C.eve, 'font-weight': 600 });
      txt(ev, 440, 122, 'measures, then resends', { 'font-size': 10, 'text-anchor': 'middle', fill: C.eve });
    } else {
      parts.eveBox = el('rect', { x: 382, y: 50, width: 116, height: 56, rx: 6, fill: 'none', stroke: C.g3, 'stroke-width': 1, 'stroke-dasharray': '4 4', opacity: 0.7 }, ev);
      txt(ev, 440, 44, 'Eve (off)', { 'text-anchor': 'middle', fill: C.g3 });
    }

    // noise point
    el('path', { d: `M${XNOISE - 10} ${Y - 16} l5 -5 l5 5 l5 -5 l5 5`, fill: 'none', stroke: noiseOn ? C.amber : C.line, 'stroke-width': 1.5 }, svg);
    txt(svg, XNOISE, Y - 28, noiseOn ? `noise ${(p.noise * 100).toFixed(1).replace(/\.0$/, '')}%` : 'no noise', { 'text-anchor': 'middle', 'font-size': 10, fill: noiseOn ? C.amber : C.g3 });
    parts.noiseRing = el('circle', { cx: XNOISE, cy: Y, r: 10, fill: 'none', stroke: C.amber, 'stroke-width': 2, opacity: 0 }, svg);

    // Bob: polariser + two detectors
    txt(svg, 770, 32, 'Bob', { 'font-size': 14, 'font-weight': 600, fill: C.ink, 'font-family': 'Space Grotesk, system-ui, sans-serif' });
    el('circle', { cx: XBOB, cy: Y, r: 18, fill: '#fff', stroke: C.q, 'stroke-width': 1.5 }, svg);
    parts.bPol = el('g', { transform: `translate(${XBOB} ${Y})` }, svg);
    el('line', { x1: -11, y1: 0, x2: 11, y2: 0, stroke: C.q, 'stroke-width': 1.5 }, parts.bPol);
    el('line', { x1: 0, y1: -11, x2: 0, y2: 11, stroke: C.q, 'stroke-width': 1.5 }, parts.bPol);
    DETY.forEach((dy) => el('line', { x1: XBOB + 18, y1: Y, x2: XDET, y2: dy, stroke: C.q, 'stroke-width': 1, opacity: 0.4 }, svg));
    det = DETY.map((dy, b) => {
      const g = el('g', {}, svg);
      const r = el('rect', { x: XDET, y: dy - 16, width: 74, height: 32, rx: 5, fill: '#fff', stroke: C.q, 'stroke-width': 1.5 }, g);
      mono(g, XDET + 20, dy + 4, 'D' + b, { 'font-size': 11, fill: C.q, 'font-weight': 700 });
      const c = mono(g, XDET + 52, dy + 4, '', { 'font-size': 11, fill: C.ink });
      return { r, c };
    });
    txt(svg, XBOB, 114, 'basis', { 'font-size': 10, 'text-anchor': 'middle', fill: C.g3 });

    // public classical channel
    const pubOn = stage >= 3;
    el('line', { x1: 20, y1: 152, x2: 880, y2: 152, stroke: pubOn ? C.ink : C.g3, 'stroke-width': pubOn ? 1.5 : 1, 'stroke-dasharray': pubOn ? '' : '2 4' }, svg);
    txt(svg, 20, 146, 'classical channel: bases only', { 'font-size': 10, fill: pubOn ? C.ink : C.g3 });
    const lbl = ['photon', 'Alice', 'Bob', stage >= 6 ? 'key' : 'match'];
    lbl.forEach((s, j) => txt(svg, 20, 170 + j * 17, s, { 'font-size': 10, fill: C.g3 }));
    rows.forEach((r, k) => {
      const x = COLX(k);
      const dropped = stage >= 4 && !r.match;
      const g = el('g', { opacity: dropped ? 0.35 : 1 }, svg);
      mono(g, x, 170, '#' + (k + 1), { 'font-size': 10, fill: C.g3 });
      if (!pubOn) return;
      mono(g, x, 187, bsym(r.aBasis), { 'font-size': 12, fill: C.q });
      mono(g, x, 204, bsym(r.bBasis), { 'font-size': 12, fill: C.q });
      let s = r.match ? '✓' : '✗', f = r.match ? C.ok : C.bad;
      if (stage >= 5 && r.match && r.error) { s = 'err'; f = C.bad; }
      if (stage >= 6 && r.match) { s = r.error ? '–' : String(r.aBit); f = r.error ? C.bad : C.ink; }
      mono(g, x, 221, s, { 'font-size': 12, fill: f, 'font-weight': 700 });
      if (dropped) el('line', { x1: x - 12, y1: 199, x2: x + 12, y2: 199, stroke: C.g3, 'stroke-width': 1 }, g);
    });

    // photons
    ph = rows.map(() => {
      const g = el('g', { opacity: 0 }, svg);
      const c = el('circle', { r: 7, fill: '#fff', stroke: C.q, 'stroke-width': 2 }, g);
      const l = el('line', { x1: -10, y1: 0, x2: 10, y2: 0, stroke: C.q, 'stroke-width': 2, 'stroke-linecap': 'round' }, g);
      return { g, c, l };
    });

    lastCapK = -2; lastCap = '';
    draw(reduced ? null : now() - t0);
  }

  // ---------- one photon's state at progress s (0..1) ----------
  function state(r, s) {
    const travel = 0.85;
    let x, y = Y, a = ang(r.aBit, r.aBasis), eve = false, phase = 'alice';
    if (s < travel) x = X0 + (XBOB - X0) * (s / travel);
    else { const u = Math.min(1, (s - travel) / (1 - travel)); x = XBOB + (XDET - XBOB) * u; y = Y + (DETY[r.bBit] - Y) * u; }
    if (r.eveBasis >= 0 && x >= XEVE) { a = ang(r.eveBit, r.eveBasis); eve = true; }
    if (x >= XEVE - 60) phase = r.eveBasis >= 0 ? 'eve' : 'fibre';
    if (r.flipped && x >= XNOISE) a += 90;
    if (x >= XNOISE - 30) phase = 'noise';
    if (x >= XBOB) { a = ang(r.bBit, r.bBasis); phase = 'bob'; }
    if (s >= 1) phase = 'landed';
    return { x, y, a, eve, phase };
  }

  function caption(k, phase) {
    const r = rows[k]; if (!r) return '';
    const n = `Photon #${k + 1}: `;
    const a = ang(r.aBit, r.aBasis);
    const alice = `Alice sends bit ${r.aBit} in ${bsym(r.aBasis)} basis, polarised ${a}° ${glyph(a)}`;
    const eve = r.eveBasis >= 0 ? `Eve measures in ${bsym(r.eveBasis)}, reads ${r.eveBit} and resends ${ang(r.eveBit, r.eveBasis)}° ${glyph(ang(r.eveBit, r.eveBasis))}` : '';
    const bob = `Bob measures in ${bsym(r.bBasis)}: detector D${r.bBit} clicks` + (r.aBasis === r.bBasis ? (r.bBit === r.aBit ? ' (same basis, bit matches)' : ' (same basis, bit wrong)') : ' (other basis, coin flip)');
    if (phase === 'alice') return n + alice + '.';
    if (phase === 'eve') return n + eve + '.';
    if (phase === 'fibre') return n + 'travels through the fibre untouched' + (r.flipped ? '.' : ', no one looks at it.');
    if (phase === 'noise') return n + (r.flipped ? 'channel noise flips it to the orthogonal state.' : (r.eveBasis >= 0 ? 'carries Eve\'s resent state on to Bob.' : 'passes the noisy section unchanged.'));
    if (phase === 'bob' || phase === 'landed') return n + bob + '.';
    return n + [alice, eve, bob].filter(Boolean).join(' → ') + '.';
  }

  function stageNote() {
    if (stage === 3) return ' Public channel: only the bases are announced, ✓ where they match.';
    if (stage === 4) return ' Sifting: ✗ positions are thrown away.';
    if (stage === 5) return ` QBER check: ${run.errors} of ${run.sifted} sifted bits differ (${(run.qber * 100).toFixed(1)}%).`;
    if (stage === 6) return run.qber > 0.11 ? ' QBER above 11%: abort, no key.' : ' Kept bits become the shared key (simulation).';
    return '';
  }

  // ---------- draw a frame; t = seconds since start, null = static frame ----------
  function draw(t) {
    if (!svg) return;
    const cycle = SHOW * LAUNCH + TRAVEL + PAUSE;
    const tc = t == null ? null : t % cycle;
    const counts = [0, 0];
    let capK = -1, capPhase = 'all', eveHot = false, noiseHot = 0;
    rows.forEach((r, k) => {
      const s = tc == null ? Math.max(0.1, 0.95 - k * 0.075) : (tc - k * LAUNCH) / TRAVEL;
      const P = ph[k];
      if (s < 0 || s >= 1) {
        P.g.setAttribute('opacity', 0);
        if (s >= 1) counts[r.bBit]++;
        return;
      }
      const st = state(r, s);
      const col = st.eve ? C.eve : C.q;
      P.g.setAttribute('opacity', 1);
      P.g.setAttribute('transform', `translate(${st.x.toFixed(1)} ${st.y.toFixed(1)})`);
      P.l.setAttribute('transform', `rotate(${-st.a})`);
      P.c.setAttribute('stroke', col); P.l.setAttribute('stroke', col);
      if (tc != null) {
        if (r.eveBasis >= 0 && Math.abs(st.x - XEVE) < 50) eveHot = true;
        if (r.flipped && st.x >= XNOISE - 4 && st.x < XNOISE + 40) noiseHot = Math.max(noiseHot, 1 - (st.x - XNOISE + 4) / 44);
        if (k > capK) { capK = k; capPhase = st.phase; }
      }
    });
    if (tc == null) { capK = 0; capPhase = 'all'; }
    else if (capK < 0) { capK = SHOW - 1; capPhase = 'landed'; }
    det.forEach((d, b) => { d.c.textContent = counts[b] ? '×' + counts[b] : ''; });
    if (parts.noiseRing) { parts.noiseRing.setAttribute('opacity', noiseHot.toFixed(2)); parts.noiseRing.setAttribute('r', (10 + 10 * (1 - noiseHot)).toFixed(1)); }
    if (parts.eveBox && params().eve > 0) parts.eveBox.setAttribute('stroke-width', eveHot ? 3 : 1.5);
    // Alice's polariser shows the photon being prepared; Bob's shows his basis for the photon nearest him
    const cur = rows[Math.min(rows.length - 1, Math.max(0, capK))];
    if (cur && parts.aPol) parts.aPol.setAttribute('transform', `translate(116 ${Y}) rotate(${-ang(cur.aBit, cur.aBasis)})`);
    if (cur && parts.bPol) parts.bPol.setAttribute('transform', `translate(${XBOB} ${Y}) rotate(${cur.bBasis ? -45 : 0})`);
    const s = caption(capK, capPhase) + stageNote();
    if (cap && s !== lastCap) { cap.textContent = s; lastCap = s; }
  }

  function loop() {
    raf = 0;
    if (!svg || !svg.isConnected) return;
    if (svg.getClientRects && svg.getClientRects().length) draw(now() - t0); // skip work when tab hidden
    raf = frame(loop);
  }

  let pending = false;
  function schedule() {
    if (pending) return; pending = true;
    Promise.resolve().then(() => {
      pending = false;
      try { build(); if (!reduced && !raf) raf = frame(loop); } catch (e) { if (typeof console !== 'undefined') console.warn('flow.js:', e); }
    });
  }

  function init() {
    if (!$('b-anim')) return;
    const fl = $('b-flow');
    if (fl && typeof MutationObserver === 'function') new MutationObserver(schedule).observe(fl, { childList: true, subtree: true });
    ['b-n', 'b-eve', 'b-noise', 'b-seed'].forEach((id) => { const e = $(id); if (e) e.addEventListener('input', schedule); });
    schedule();
  }
  window.Flow = { render: schedule, stop: () => { cancel(raf); raf = 0; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
