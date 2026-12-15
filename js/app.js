/* app.js — renders the five modules. All maths lives in qkd.js. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const pct = (v, d = 1) => (v * 100).toFixed(d) + '%';
  const DEG = QKD.DEG;
  const C = { q: '#1f45d6', eve: '#d9401e', amber: '#b7791f', ink: '#111318', grey: '#8a90a0', ok: '#12804b', bad: '#c62828' };
  const THRESH = 0.11;

  // ---------- tabs ----------
  const drawn = {};
  function openTab(name) {
    document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === name));
    document.querySelectorAll('section.panel').forEach((s) => s.classList.toggle('active', s.id === name));
    if (!drawn[name]) { drawn[name] = true; (init[name] || (() => {}))(); }
    else if (name === 'qber' && lastSweep) drawSweep();
    history.replaceState(null, '', '#' + name);
  }
  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => openTab(b.dataset.tab)));

  const sliderOut = (id, suffix = '%') => { const s = $(id), o = $(id + '-o'); const f = () => (o.textContent = s.value + suffix); s.addEventListener('input', f); f(); };
  const stat = (v, label, cls) => `<div class="stat"><b class="${cls || ''}">${v}</b><span>${label}</span></div>`;

  // polarisation glyphs: 0deg H, 90 V, 45, 135
  function glyph(rad) {
    const d = ((Math.round(rad / DEG) % 180) + 180) % 180;
    return { 0: '↔', 90: '↕', 45: '⤢', 135: '⤡' }[d] || '?';
  }
  const basisSym = (b) => (b === 0 ? '+' : '×');
  const enc = (bit, basis) => (basis === 0 ? 0 : 45 * DEG) + bit * 90 * DEG;

  // ---------- animation helpers (no-ops to the final state when motion is reduced or rAF is missing) ----------
  const reduced = () => { try { return typeof requestAnimationFrame !== 'function' || !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return true; } };
  const ease = { out: (t) => 1 - Math.pow(1 - t, 3), inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2) };
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  /** Run frame(t_ms, isFinal) every animation frame for ms milliseconds; always ends with frame(ms, true). */
  function timeline(ms, frame) {
    const h = { stopped: false, stop() { h.stopped = true; } };
    const fin = () => { if (h.stopped) return; h.stopped = true; try { frame(ms, true); } catch (e) { if (window.console) console.warn('anim', e); } };
    if (reduced()) { fin(); return h; }
    let t0 = null;
    const tick = (now) => {
      if (h.stopped) return;
      if (t0 === null) t0 = now;
      const t = now - t0;
      if (t >= ms) return fin();
      try { frame(t, false); } catch (e) { if (window.console) console.warn('anim', e); return fin(); }
      requestAnimationFrame(tick);
    };
    try { requestAnimationFrame(tick); } catch (e) { fin(); }
    return h;
  }
  window.QQAnim = { reduced, ease, timeline };

  // ================= 01 BB84 =================
  const STAGES = [
    { name: 'Alice prepares', short: 'Alice sends each bit as a photon, in a random basis: + or ×.', text: 'Alice picks a random bit and a random basis for each photon: + (rectilinear, ↔ = 0, ↕ = 1) or × (diagonal, ⤢ = 0, ⤡ = 1). She sends the polarised photon.' },
    { name: 'Channel / Eve', eve: true, short: 'Photons cross the fibre. Eve may measure them; noise may flip them.', text: 'The photon travels through the channel. If Eve is active she measures some photons in her own random basis and resends what she saw. Noise may flip a photon to the orthogonal state.' },
    { name: 'Bob measures', short: 'Bob measures each photon in his own random basis.', text: 'Bob picks his own random basis for each photon. Same basis as Alice: he reads her bit. Different basis: the result is a coin flip.' },
    { name: 'Basis comparison', short: 'They announce their bases in public, never their bits.', text: 'Over a public (authenticated) channel, Alice and Bob announce their bases, never their bits. They mark the positions where the bases match.' },
    { name: 'Sifting', short: 'Mismatched positions are dropped. About half the bits are left.', text: 'Positions with different bases are thrown away. What is left is the sifted key: about half of the photons sent.' },
    { name: 'QBER check', eve: true, short: 'They compare bits. Too many errors (over 11%) means abort.', text: 'They compare some sifted bits to estimate the quantum bit error rate (QBER). Errors come from noise or from Eve. Above 11% they abort.' },
    { name: 'Shared key', short: 'Low error rate: the sifted bits become their shared key.', text: 'If QBER is low enough, the remaining sifted key is corrected and shortened (privacy amplification) into a secret key shared only by Alice and Bob.' },
  ];
  const QMAX = 0.4; // QBER meter full scale
  let bRun = null, bStage = 0, qTween = null;
  function bb84Params() { return { n: Math.min(200, Math.max(8, +$('b-n').value || 24)), eve: +$('b-eve').value / 100, noise: +$('b-noise').value / 100, seed: +$('b-seed').value || 1 }; }
  function bb84New(keepStage) { bRun = QKD.bb84(bb84Params()); if (!keepStage) bStage = 0; renderBB84(); renderBig(); }
  /** from: the stage we came from (animate what is new since then); undefined = no animation */
  function renderBB84(from) {
    const anim = from !== undefined && from < bStage && !reduced();
    const isNew = (s) => anim && s > from && s <= bStage;
    const n = bRun.rows.length, step = Math.min(18, 600 / Math.max(1, n));
    $('b-flow').innerHTML = STAGES.map((s, i) => `<li class="${s.eve ? 'eve ' : ''}${i < bStage ? 'done' : i === bStage ? 'now' + (anim ? ' fx-pop' : '') : ''}">${i + 1}. ${s.name}</li>`).join('');
    const st = STAGES[bStage];
    $('b-explain').innerHTML = `<span class="${anim ? 'fx-in' : ''}">${st.short}</span><details class="more"><summary>More</summary>${st.text}</details>`;
    $('b-step').disabled = bStage >= STAGES.length - 1;
    const show = (s) => (bStage >= s ? '' : ' hide');
    const cell = (v, s) => `<td class="${show(s)}${isNew(s) ? ' rv' : ''}">${v}</td>`;
    const head = [['#', 0], ['Alice bit', 0], ['Alice basis', 0], ['Photon sent', 0], ['Eve basis', 1], ['Eve bit', 1], ['Noise', 1], ['Photon at Bob', 1], ['Bob basis', 2], ['Bob bit', 2], ['Bases match', 3], ['Sifted bit', 4], ['Error', 5]];
    let h = '<tr>' + head.map(([t, s]) => `<th class="${show(s)}${isNew(s) ? ' rv' : ''}">${t}</th>`).join('') + '</tr>';
    for (const r of bRun.rows) {
      let atBob = r.eveBasis >= 0 ? enc(r.eveBit, r.eveBasis) : enc(r.aBit, r.aBasis);
      if (r.flipped) atBob += 90 * DEG;
      const drop = bStage >= 4 && !r.match, err = bStage >= 5 && r.error;
      const cls = (drop ? 'drop' : '') + (err ? ' err' : '') + (drop && isNew(4) ? ' fx-drop' : '') + (err && isNew(5) ? ' fx-err' : '');
      const changed = r.eveBasis >= 0 || r.flipped;
      h += `<tr class="${cls}" style="--d:${Math.round(r.i * step)}ms">` + [
        [r.i + 1, 0], [r.aBit, 0], [basisSym(r.aBasis), 0], [`<span class="pol">${glyph(enc(r.aBit, r.aBasis))}</span>`, 0],
        [r.eveBasis >= 0 ? `<span class="eve">${basisSym(r.eveBasis)}</span>` : '·', 1], [r.eveBasis >= 0 ? `<span class="eve">${r.eveBit}</span>` : '·', 1],
        [r.flipped ? '<span class="eve">flip</span>' : '·', 1], [`<span class="pol${changed ? ' e' : ''}">${glyph(atBob)}</span>`, 1],
        [basisSym(r.bBasis), 2], [r.bBit, 2], [r.match ? '<span class="ok">✓</span>' : '✗', 3], [r.match ? r.bBit : '', 4],
        [r.match ? (r.error ? '<span class="bad">✗ error</span>' : '<span class="ok">ok</span>') : '', 5],
      ].map(([v, s]) => cell(v, s)).join('') + '</tr>';
    }
    $('b-table').innerHTML = h;
    // sifted keys build bit by bit; wrong bits flash vermilion at the QBER check
    const len = bRun.aliceKey.length, bstep = Math.min(28, 900 / Math.max(1, len));
    const bits = (arr, other) => arr.map((v, i) => {
      const wrong = other && bStage >= 5 && v !== other[i];
      const c = (isNew(4) ? 'kb' : '') + (wrong ? ' x' + (isNew(5) ? ' fx-x' : '') : '');
      return c.trim() ? `<span class="${c.trim()}" style="--d:${Math.round(i * bstep)}ms">${v}</span>` : v;
    }).join('');
    let s = stat(bRun.n, 'photons sent');
    if (bStage >= 3) s += stat(bRun.sifted, 'bases matched (' + pct(bRun.sifted / bRun.n, 0) + ')');
    if (bStage >= 4) s += `<div class="stat"><span>Alice sifted</span><div class="keybits">${bits(bRun.aliceKey)}</div></div><div class="stat"><span>Bob sifted</span><div class="keybits">${bits(bRun.bobKey, bRun.aliceKey)}</div></div>`;
    if (bStage >= 5) {
      const q = bRun.qber, W = (v) => (clamp01(v / QMAX) * 100).toFixed(2) + '%';
      s += stat(bRun.errors, 'sifted bits that differ', bRun.errors ? 'bad' : 'ok') + stat(pct(q), 'QBER', q > THRESH ? 'bad' : 'ok');
      s += `<div class="stat qmeter" style="grid-column:1/-1"><div class="qm-top"><span>QBER</span><b class="qm-val ${q > THRESH ? 'bad' : 'ok'}">${pct(q)}</b></div><div class="qm-bar"><div class="qm-fill" style="width:${W(q)};background:${q > THRESH ? C.eve : C.q}"></div><div class="qm-mark" style="left:${W(THRESH)}"><span>11% abort</span></div></div><div class="qm-scale"><span>0%</span><span>${Math.round(QMAX * 100)}%</span></div></div>`;
    }
    if (bStage >= 6) {
      const ok = bRun.qber <= THRESH && len > 0;
      s += ok
        ? `<div class="stat keymerge${isNew(6) ? ' play' : ''}" style="grid-column:1/-1"><span>Shared key, after error correction</span><div class="km"><div class="keybits km-k">${bRun.aliceKey.join('')}</div><div class="keybits km-a">${bRun.aliceKey.join('')}</div><div class="keybits km-b">${bits(bRun.bobKey, bRun.aliceKey)}</div></div></div>`
        : `<div class="stat keymerge nokey${isNew(6) ? ' play' : ''}" style="grid-column:1/-1"><span>Shared key</span><b class="bad">none</b><span>${len ? 'QBER above 11%: the key is thrown away.' : 'No sifted bits.'}</span></div>`;
    }
    $('b-stats').innerHTML = s;
    $('b-verdict').innerHTML = bStage >= 5 ? verdict(bRun.qber, bRun.sifted) : '';
    if (qTween) { qTween.stop(); qTween = null; }
    if (bStage >= 5 && isNew(5)) {
      const fill = document.querySelector('#b-stats .qm-fill'), val = document.querySelector('#b-stats .qm-val'), q = bRun.qber;
      const delay = 500; // let the error flashes start first
      if (fill && val) qTween = timeline(1400 + delay, (t, fin) => {
        const v = fin ? q : q * ease.out(clamp01((t - delay) / 1400));
        fill.style.width = (clamp01(v / QMAX) * 100).toFixed(2) + '%';
        fill.style.background = v > THRESH ? C.eve : C.q;
        val.textContent = pct(v); val.className = 'qm-val ' + (v > THRESH ? 'bad' : 'ok');
      });
    }
  }
  function verdict(q, sifted) {
    const note = sifted < 40 ? `<details class="more"><summary>More</summary>Only ${sifted} sifted bits, so this estimate is rough: see the 4,000-qubit run below.</details>` : '';
    return (q > THRESH ? `<span class="verdict bad">✗ QBER ${pct(q)} is above 11%: abort, key discarded.</span>`
      : `<span class="verdict ok">✓ QBER ${pct(q)} is below 11%: keep the key.</span>`) + note;
  }
  function renderBig() {
    const p = bb84Params(); const r = QKD.bb84({ n: 4000, eve: p.eve, noise: p.noise, seed: p.seed });
    const d = QKD.distill(r, { seed: p.seed });
    $('b-big').innerHTML = stat(r.sifted, 'sifted bits of 4,000') + stat(pct(r.qber), 'measured QBER', r.qber > THRESH ? 'bad' : 'ok') +
      stat(pct(QKD.bb84TheoryQBER(p.eve, p.noise)), 'theory QBER') +
      (d.aborted ? stat('abort', 'sample QBER ' + pct(d.estimate.qber) + ' > 11%', 'bad') : stat(d.finalLength, 'final secret key bits', 'ok'));
  }
  init_bb84();
  function init_bb84() {
    sliderOut('b-eve'); sliderOut('b-noise');
    ['b-eve', 'b-noise', 'b-seed', 'b-n'].forEach((id) => $(id).addEventListener('input', () => bb84New(true)));
    $('b-new').addEventListener('click', () => { $('b-seed').value = Math.floor(Math.random() * 1e6); bb84New(); });
    $('b-step').addEventListener('click', () => { const from = bStage; bStage = Math.min(STAGES.length - 1, bStage + 1); renderBB84(from); });
    $('b-all').addEventListener('click', () => { const from = bStage; bStage = STAGES.length - 1; renderBB84(from); });
    bb84New();
  }

  // ================= 02 QBER study =================
  let lastSweep = null, sweepAnim = null;
  const NOISES = Array.from({ length: 16 }, (_, i) => i / 100);
  const EVES = Array.from({ length: 11 }, (_, i) => i / 10);
  const S1 = [{ eve: 0, color: C.q, label: 'No Eve' }, { eve: 0.5, color: C.amber, label: 'Eve on 50%' }, { eve: 1, color: C.eve, label: 'Eve on 100%' }];
  const S2 = [{ noise: 0, color: C.q, label: 'Noise 0%' }, { noise: 0.03, color: C.ink, label: 'Noise 3%' }];
  function runSweep() {
    $('q-run').textContent = 'Running…'; $('q-run').disabled = true;
    setTimeout(() => {
      const n = +$('q-n').value || 2000, runs = +$('q-runs').value || 30, seed = +$('q-seed').value || 1000;
      const a = QKD.qberSweep({ n, runs, seed, eves: S1.map((s) => s.eve), noises: NOISES });
      const b = QKD.qberSweep({ n, runs, seed: seed + 100000, eves: EVES, noises: S2.map((s) => s.noise) });
      lastSweep = { n, runs, seed, a, b };
      if (sweepAnim) sweepAnim.stop();
      drawSweep();
      sweepAnim = timeline(1300, (t, fin) => drawCharts(a, b, fin ? 1 : t / 1300));
      $('q-run').textContent = 'Run study'; $('q-run').disabled = false;
    }, 30);
  }
  function drawSweep() {
    const { a, b, n, runs } = lastSweep;
    $('q-leg1').innerHTML = S1.map((s) => `<span><i style="background:${s.color}"></i>${s.label}</span>`).join('');
    $('q-leg2').innerHTML = S2.map((s) => `<span><i style="background:${s.color}"></i>${s.label}</span>`).join('');
    drawCharts(a, b, 1);
    const pick = [...a.filter((r) => [0, 0.02, 0.05, 0.1].includes(r.noise))];
    $('q-table').innerHTML = `<p class="small">${runs} runs of ${n} qubits per point. Selected settings:</p><div class="tablewrap"><table><tr><th>Eve f</th><th>Noise p</th><th>Mean QBER</th><th>Std dev</th><th>Theory</th><th>Decision</th></tr>` +
      pick.map((r) => `<tr><td>${pct(r.eve, 0)}</td><td>${pct(r.noise, 0)}</td><td class="mono">${pct(r.mean, 2)}</td><td class="mono">${pct(r.std, 2)}</td><td class="mono">${pct(r.theory, 2)}</td><td>${r.mean > THRESH ? '<span class="bad">abort</span>' : '<span class="ok">continue</span>'}</td></tr>`).join('') + '</table></div>';
  }
  function drawCharts(a, b, progress) {
    Chart.draw($('q-c1'), {
      progress,
      x: [0, 0.15], y: [0, 0.4], xfmt: (v) => Math.round(v * 100) + '%', yfmt: (v) => Math.round(v * 100) + '%', xlabel: 'Channel noise p', ylabel: 'QBER',
      hlines: [{ y: THRESH, label: '11% abort threshold' }, { y: 0.25, label: '25% full intercept-resend', color: C.eve }],
      series: S1.map((s) => ({ color: s.color, points: a.filter((r) => r.eve === s.eve).map((r) => ({ x: r.noise, y: r.mean, err: r.std })), theory: NOISES.map((p) => ({ x: p, y: QKD.bb84TheoryQBER(s.eve, p) })) })),
    });
    Chart.draw($('q-c2'), {
      progress,
      x: [0, 1], y: [0, 0.4], xfmt: (v) => Math.round(v * 100) + '%', yfmt: (v) => Math.round(v * 100) + '%', xlabel: "Fraction of photons Eve intercepts f", ylabel: 'QBER',
      hlines: [{ y: THRESH, label: '11% abort threshold' }],
      series: S2.map((s) => ({ color: s.color, points: b.filter((r) => r.noise === s.noise).map((r) => ({ x: r.eve, y: r.mean, err: r.std })), theory: EVES.map((f) => ({ x: f, y: QKD.bb84TheoryQBER(f, s.noise) })) })),
    });
  }
  function sweepCSV() {
    if (!lastSweep) return;
    let csv = 'study,eve_fraction,noise,run,qubits,qber,theory_qber\n';
    for (const [name, rows] of [['vs_noise', lastSweep.a], ['vs_eve', lastSweep.b]]) for (const r of rows) r.raw.forEach((q, i) => (csv += `${name},${r.eve},${r.noise},${i},${lastSweep.n},${q.toFixed(6)},${r.theory.toFixed(6)}\n`));
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const el = document.createElement('a'); el.href = url; el.download = `bb84_qber_sweep_seed${lastSweep.seed}.csv`; el.click(); URL.revokeObjectURL(url);
  }
  const init = {};
  init.qber = () => { $('q-run').addEventListener('click', runSweep); $('q-csv').addEventListener('click', sweepCSV); runSweep(); };
  window.addEventListener('resize', () => { if (lastSweep && $('qber').classList.contains('active')) drawSweep(); });

  // ================= 03 B92 & E91 =================
  function runB92() {
    const r = QKD.b92({ n: +$('b92-n').value || 4000, eve: +$('b92-eve').value / 100, noise: +$('b92-noise').value / 100, seed: 92 });
    $('b92-stats').innerHTML = stat(r.sifted, 'conclusive bits (' + pct(r.sifted / r.n) + ')') + stat(pct(r.qber), 'QBER', r.qber > THRESH ? 'bad' : 'ok');
    let h = '<tr><th>#</th><th>Alice bit</th><th>State</th><th>Eve</th><th>Bob basis</th><th>Bob result</th><th>Conclusive?</th><th>Bob bit</th></tr>';
    r.rows.slice(0, 40).forEach((x) => {
      h += `<tr class="${x.conclusive ? '' : 'drop'}${x.error ? ' err' : ''}"><td>${x.i + 1}</td><td>${x.aBit}</td><td><span class="pol">${x.aBit ? '⤢' : '↔'}</span></td><td>${x.eve ? '<span class="eve">●</span>' : '·'}</td><td>${basisSym(x.bBasis)}</td><td>${x.bBasis === 0 ? (x.out ? '↕' : '↔') : (x.out ? '⤡' : '⤢')}</td><td>${x.conclusive ? '<span class="ok">yes</span>' : 'no'}</td><td>${x.conclusive ? x.bBit : ''}</td></tr>`;
    });
    $('b92-table').innerHTML = h;
  }
  let e91Anim = null, qrngAnim = null;
  function runE91() {
    const r = QKD.e91({ n: +$('e91-n').value || 9000, eve: +$('e91-eve').value / 100, noise: +$('e91-noise').value / 100, seed: 91 });
    const S = Math.abs(r.S), W = (v) => (v / 3 * 100).toFixed(2) + '%';
    $('e91-gauge').classList.add('fx-grow');
    $('e91-gauge').innerHTML = `<div class="fill" style="width:${W(Math.min(S, 3))};background:${S > 2 ? C.q : C.eve}"></div><div class="mark" style="left:${W(2)}"><span>2 classical limit</span></div><div class="mark" style="left:${W(2 * Math.SQRT2)}"><span>2√2 quantum</span></div>`;
    if (e91Anim) e91Anim.stop();
    e91Anim = timeline(1200, (t, fin) => { const b = document.querySelector('#e91-stats .stat b'); if (b) b.textContent = (fin ? S : S * ease.out(t / 1200)).toFixed(3); });
    $('e91-stats').innerHTML = stat(S.toFixed(3), 'CHSH |S|', S > 2 ? 'ok' : 'bad') + stat(r.sifted, 'key bits (matching angles)') + stat(pct(r.qber), 'key QBER', r.qber > THRESH ? 'bad' : 'ok') +
      `<div class="stat" style="grid-column:1/-1"><span>${S > 2 ? '✓ S above 2: the pairs are entangled.' : '✗ S not above 2: assume Eve and abort.'}</span><details class="more"><summary>More</summary>${S > 2 ? 'The Bell inequality is violated, so the pairs are entangled and no one could have measured them in transit.' : 'No Bell violation: the correlations could be classical, so Alice and Bob must assume Eve and abort.'}</details></div>`;
    const ang = (v) => (v / DEG).toFixed(1) + '°';
    let h = '<table><tr><th>E(a,b)</th>' + QKD.E91_B.map((b) => `<th>Bob ${ang(b)}</th>`).join('') + '</tr>';
    QKD.E91_A.forEach((a, i) => { h += `<tr><th>Alice ${ang(a)}</th>` + QKD.E91_B.map((b, j) => `<td class="mono">${r.E(i, j).toFixed(3)} <span class="small">(${Math.cos(2 * (a - b)).toFixed(3)})</span></td>`).join('') + '</tr>'; });
    $('e91-corr').innerHTML = '<p class="small">Measured correlation E(a,b), theory in brackets. S = E(0°,22.5°) − E(0°,67.5°) + E(45°,22.5°) + E(45°,67.5°). Equal angles give the key.</p><div class="tablewrap">' + h + '</table></div>';
  }
  function runCompare() {
    const R = 20, n = 4000, rows = [];
    const avg = (fn) => { const xs = []; for (let s = 0; s < R; s++) xs.push(fn(s)); return QKD.meanStd(xs); };
    const proto = [
      ['BB84', (o) => QKD.bb84(o), 'QBER'],
      ['B92', (o) => QKD.b92(o), 'QBER'],
      ['E91', (o) => QKD.e91(o), 'CHSH S + QBER'],
    ];
    for (const [name, fn, check] of proto) {
      const eff = avg((s) => { const r = fn({ n, seed: 500 + s }); return r.sifted / n; });
      const q0 = avg((s) => fn({ n, seed: 600 + s, noise: 0.02 }).qber);
      const q1 = avg((s) => fn({ n, seed: 700 + s, eve: 1 }).qber);
      const sv = name === 'E91' ? [avg((s) => Math.abs(fn({ n, seed: 800 + s }).S)), avg((s) => Math.abs(fn({ n, seed: 900 + s, eve: 1 }).S))] : null;
      rows.push({ name, check, eff, q0, q1, sv });
    }
    const f = (m) => `${pct(m.mean)} <span class="small">± ${pct(m.std)}</span>`;
    $('cmp-table').innerHTML = '<div class="tablewrap"><table><tr><th class="l">Protocol</th><th>States / resource</th><th>Key bits per photon (pair)</th><th>QBER, 2% noise</th><th>QBER, Eve on 100%</th><th>Security check</th></tr>' +
      rows.map((r) => `<tr><td class="l"><b>${r.name}</b></td><td>${{ BB84: '4 states, 2 bases', B92: '2 non-orthogonal states', E91: 'entangled pairs, 3 angles each' }[r.name]}</td><td class="mono">${f(r.eff)}</td><td class="mono">${f(r.q0)}</td><td class="mono">${f(r.q1)}</td><td>${r.check}${r.sv ? `<br><span class="small mono">S = ${r.sv[0].mean.toFixed(2)} → ${r.sv[1].mean.toFixed(2)} with Eve</span>` : ''}</td></tr>`).join('') + '</table></div>';
    $('cmp-note').textContent = `Each cell is the mean ± standard deviation over ${R} runs of ${n} photons or pairs. B92 keeps only conclusive results, so it is less efficient but needs only two states. E91 detects Eve twice: through the key's QBER and through the loss of Bell violation, which does not need trust in the source.`;
  }
  init.second = () => {
    ['b92-eve', 'b92-noise', 'e91-eve', 'e91-noise'].forEach((id) => sliderOut(id));
    ['b92-eve', 'b92-noise', 'b92-n'].forEach((id) => $(id).addEventListener('change', runB92));
    ['e91-eve', 'e91-noise', 'e91-n'].forEach((id) => $(id).addEventListener('change', runE91));
    $('b92-run').addEventListener('click', runB92); $('e91-run').addEventListener('click', runE91);
    runB92(); runE91(); setTimeout(runCompare, 20);
  };

  // ================= 04 QRNG =================
  function runQRNG() {
    const n = +$('r-n').value || 20000, ang = +$('r-ang').value, seed = +$('r-seed').value || 7;
    let bits = QKD.qrng(n, seed, ang); const raw = bits.length;
    if ($('r-vn').checked) bits = QKD.vonNeumann(bits);
    const t = QKD.randomnessTests(bits);
    const cv = $('r-img'), ctx = cv.getContext('2d'), img = ctx.createImageData(64, 64);
    for (let i = 0; i < 4096; i++) { const v = i < bits.length ? (bits[i] ? 17 : 255) : 230; img.data.set([v, v, bits[i] ? 60 : v, 255], i * 4); }
    if (qrngAnim) qrngAnim.stop();
    const tests = t, histMax = Math.max(...t.blockFreq) * 1.15;
    const hist = (progress) => Chart.draw($('r-hist'), { progress, x: [0, 16], y: [0, histMax], yfmt: (v) => Math.round(v), bars: tests.blockFreq.map((v, i) => ({ value: v, label: i.toString(16) })), hlines: [{ y: bits.length / 64, label: 'expected', color: C.eve }] });
    // reveal the bit image row by row, and grow the histogram bars, together
    qrngAnim = timeline(1100, (tm, fin) => {
      const u = fin ? 1 : tm / 1100, rows = fin ? 64 : Math.ceil(64 * ease.inOut(clamp01(u / 0.85)));
      if (rows >= 64) ctx.putImageData(img, 0, 0);
      else { ctx.fillStyle = '#f3f5fa'; ctx.fillRect(0, 0, 64, 64); if (rows > 0) ctx.putImageData(img, 0, 0, 0, 0, 64, rows); }
      hist(u);
    });
    $('r-stats').innerHTML = stat(bits.length, $('r-vn').checked ? `bits after extractor (from ${raw})` : 'bits') + stat(pct(t.fractionOnes, 2), 'ones') + stat(pct(Math.sin(ang * DEG) ** 2, 1), 'expected ones, raw source');
    $('r-tests').innerHTML = '<div class="tablewrap"><table><tr><th class="l">Test</th><th>Statistic</th><th>p-value</th><th>Result</th></tr>' + t.tests.map((x) => `<tr><td class="l">${x.name}</td><td class="mono">${x.stat.toFixed(3)}</td><td class="mono">${x.p < 1e-4 ? x.p.toExponential(1) : x.p.toFixed(4)}</td><td>${x.pass ? '<span class="ok">✓ pass</span>' : '<span class="bad">✗ fail</span>'}</td></tr>`).join('') + '</table></div>';
  }
  init.qrng = () => { sliderOut('r-ang', '°'); ['r-ang', 'r-vn', 'r-n', 'r-seed'].forEach((id) => $(id).addEventListener('change', runQRNG)); $('r-run').addEventListener('click', runQRNG); runQRNG(); };

  // ================= 05 Secure message =================
  const NODES = { A: { x: 60, y: 130, label: 'Control Room' }, R1: { x: 220, y: 42, label: 'Body Shop (relay)' }, R2: { x: 220, y: 218, label: 'Paint Shop (relay)' }, B: { x: 380, y: 130, label: 'Final Assembly' } };
  const LINKS = [['A', 'R1'], ['R1', 'B'], ['A', 'R2'], ['R2', 'B']];
  const ROUTES = [[0, 1, 'Body Shop'], [2, 3, 'Paint Shop']];
  const eveOn = new Set();
  let net = null, netAnim = null;
  // timeline of the network animation (ms)
  const NT = { keys: 1900, tap: 3100, route: 3800, send: 5600, end: 6600 };
  const PH = 4; // photons in flight per link
  const lerp = (a, b, t) => a + (b - a) * t;
  function envelope() {
    return `<g class="pkt" opacity="0"><rect x="-13" y="-9" width="26" height="18" rx="2" fill="#fff" stroke="${C.q}" stroke-width="1.8"/><path d="M-13 -9 L0 2 L13 -9" fill="none" stroke="${C.q}" stroke-width="1.5"/>` +
      `<g class="lock" transform="translate(11 7)"><path class="shackle" d="M-3 -1 v-3 a3 3 0 0 1 6 0 v3" fill="none" stroke="${C.ink}" stroke-width="1.6"/><rect x="-4.5" y="-1" width="9" height="7" rx="1.5" fill="${C.ink}"/></g></g>`;
  }
  function drawNet() {
    let s = '';
    const bad = (i) => net && net.links[i].res.aborted;
    LINKS.forEach(([u, v], i) => {
      const a = NODES[u], b = NODES[v], st = net && net.links[i];
      const col = eveOn.has(i) ? C.eve : st ? (st.res.aborted ? C.bad : C.q) : C.grey;
      const used = net && net.route && net.route.slice(0, 2).includes(i);
      s += `<line class="link" data-i="${i}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${col}" stroke-dasharray="${used ? '' : '6 5'}" opacity="${used || !net ? 1 : 0.55}" data-col="${col}" data-used="${used ? 1 : 0}"><title>Click to toggle Eve</title></line>`;
    });
    // photons (one group per link)
    LINKS.forEach(([u, v], i) => { for (let k = 0; k < PH; k++) s += `<circle class="ph" data-i="${i}" data-k="${k}" r="3.2" fill="${C.q}" opacity="0" pointer-events="none"/>`; });
    // QBER badge + cross for tapped or aborted links
    LINKS.forEach(([u, v], i) => {
      if (!net || !(eveOn.has(i) || bad(i))) return;
      const a = NODES[u], b = NODES[v], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, by = my + (my < 130 ? -24 : 24);
      const col = eveOn.has(i) ? C.eve : C.bad, label = (eveOn.has(i) ? 'Eve · ' : '') + 'QBER ' + pct(net.links[i].res.estimate.qber);
      const w = label.length * 6.9 + 14;
      s += `<g class="badge" data-i="${i}" pointer-events="none"><rect x="${mx - w / 2}" y="${by - 10}" width="${w}" height="20" rx="10" fill="${col}"/><text x="${mx}" y="${by + 4}" text-anchor="middle" fill="#fff">${label}</text></g>`;
      if (bad(i)) s += `<g class="cross" data-i="${i}" pointer-events="none" stroke="${C.bad}" stroke-width="3.5" stroke-linecap="round"><line x1="${mx - 8}" y1="${my - 8}" x2="${mx + 8}" y2="${my + 8}"/><line x1="${mx + 8}" y1="${my - 8}" x2="${mx - 8}" y2="${my + 8}"/></g>`;
    });
    for (const k in NODES) { const n = NODES[k]; s += `<circle class="node" data-k="${k}" cx="${n.x}" cy="${n.y}" r="16" fill="#fff" stroke="${C.ink}" stroke-width="2"/><text class="lbl" x="${n.x}" y="${n.y + (n.y > 200 ? 36 : n.y < 60 ? -24 : 36)}" text-anchor="middle">${n.label}</text>`; }
    if (net) s += envelope() + `<g class="tag" opacity="0" pointer-events="none"><rect x="-30" y="-10" width="60" height="20" rx="10" fill="${net.route ? C.ok : C.bad}"/><text x="0" y="4" text-anchor="middle" fill="#fff" style="font:600 11px var(--mono, monospace)">${net.route ? '✓ opened' : '✗ held'}</text></g>`;
    $('n-svg').innerHTML = s;
    $('n-svg').querySelectorAll('.link').forEach((l) => l.addEventListener('click', () => { const i = +l.dataset.i; eveOn.has(i) ? eveOn.delete(i) : eveOn.add(i); runNet(); }));
  }
  /** Animate the network: photons on every link, tapped links pulse and are crossed out, the route lights up, the command travels and unlocks. */
  function animateNet() {
    if (netAnim) netAnim.stop();
    const svg = $('n-svg'); if (!svg || !net) return;
    const q = (sel) => Array.from(svg.querySelectorAll(sel));
    const links = q('.link'), phs = q('.ph'), badges = q('.badge'), crosses = q('.cross');
    const pkt = svg.querySelector('.pkt'), shackle = svg.querySelector('.shackle'), tag = svg.querySelector('.tag');
    const steps = Array.from(document.querySelectorAll('#m-steps > li'));
    const route = net.route, path = route ? [NODES.A, NODES[LINKS[route[0]][1]], NODES.B] : null;
    // when each step of the list appears
    const when = route ? [300, NT.tap + 300, NT.route + 700, NT.send, NT.send + 250, NT.send + 550, NT.send + 850] : [300, NT.tap + 300];
    if (!reduced()) steps.forEach((li) => li.classList.add('wait'));
    netAnim = timeline(NT.end, (t, fin) => {
      // links
      links.forEach((l, i) => {
        const tapped = eveOn.has(i), aborted = net.links[i].res.aborted, used = l.dataset.used === '1';
        let col = C.q, w = 5, op = 1, dash = '';
        if (fin || t >= NT.route) { col = l.dataset.col; op = used || !route ? 1 : 0.55; dash = used ? '' : '6 5'; if (used) w = fin ? 5 : 5 + 3 * Math.sin(Math.PI * clamp01((t - NT.route) / 900)); }
        else if (t >= NT.keys && (tapped || aborted)) {
          const u = clamp01((t - NT.keys) / (NT.tap - NT.keys));
          col = tapped ? C.eve : C.bad; w = 5 + 3 * Math.abs(Math.sin(u * Math.PI * 3)); dash = u > 0.8 ? '6 5' : '';
        } else if (t < NT.keys && tapped && t > 500) col = C.eve;
        l.setAttribute('stroke', col); l.style.strokeWidth = w.toFixed(2); l.setAttribute('opacity', op); l.setAttribute('stroke-dasharray', dash);
      });
      // photons: cobalt dots streaming along every link while keys distribute
      phs.forEach((c) => {
        const i = +c.dataset.i, k = +c.dataset.k, [u, v] = LINKS[i], a = NODES[u], b = NODES[v];
        if (fin || t >= NT.keys) { c.setAttribute('opacity', 0); return; }
        const s = ((t / 650) + k / PH) % 1, x = lerp(a.x, b.x, s), y = lerp(a.y, b.y, s);
        const fade = Math.min(clamp01(t / 250), clamp01((NT.keys - t) / 250));
        c.setAttribute('cx', x.toFixed(1)); c.setAttribute('cy', y.toFixed(1));
        c.setAttribute('fill', eveOn.has(i) && s > 0.5 ? C.eve : C.q); c.setAttribute('opacity', (fade * (s < 0.08 ? s / 0.08 : s > 0.92 ? (1 - s) / 0.08 : 1)).toFixed(2));
      });
      // QBER badges pop in, then the cross is drawn
      badges.forEach((g) => { const u = fin ? 1 : clamp01((t - NT.keys - 150) / 350); g.setAttribute('opacity', u.toFixed(2)); });
      crosses.forEach((g) => { const u = fin ? 1 : clamp01((t - NT.tap + 450) / 400); g.setAttribute('opacity', u.toFixed(2)); const sc = 1.6 - 0.6 * ease.out(u); const [x, y] = [+g.firstChild.getAttribute('x1') + 8, +g.firstChild.getAttribute('y1') + 8]; g.setAttribute('transform', `translate(${x} ${y}) scale(${sc.toFixed(3)}) translate(${-x} ${-y})`); });
      // the command packet
      if (pkt) {
        let x = NODES.A.x, y = NODES.A.y - 30, op = clamp01((t - NT.route) / 300), open = 0;
        if (route) {
          const u = fin ? 1 : clamp01((t - NT.route - 200) / (NT.send - NT.route - 200));
          if (u > 0) { const seg = u < 0.5 ? 0 : 1, f = ease.inOut(u < 0.5 ? u * 2 : u * 2 - 1); x = lerp(path[seg].x, path[seg + 1].x, f); y = lerp(path[seg].y, path[seg + 1].y, f); }
          if (u >= 1) { const e = fin ? 1 : clamp01((t - NT.send) / 400); y = NODES.B.y - 30 * ease.out(e); open = fin ? 1 : clamp01((t - NT.send - 300) / 400); }
          else if (u === 0) y = NODES.A.y;
        }
        if (fin) op = 1;
        pkt.setAttribute('opacity', op.toFixed(2));
        pkt.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
        const col = open > 0.5 ? C.ok : C.q;
        pkt.firstChild.setAttribute('stroke', col); pkt.children[1].setAttribute('stroke', col);
        if (shackle) shackle.setAttribute('transform', `translate(${(3 * open).toFixed(2)} ${(-3 * open).toFixed(2)}) rotate(${(25 * open).toFixed(1)})`);
        if (tag) {
          const tv = fin ? 1 : clamp01((t - (route ? NT.send + 500 : NT.route + 300)) / 300);
          tag.setAttribute('opacity', tv.toFixed(2));
          tag.setAttribute('transform', `translate(${(route ? NODES.B : NODES.A).x} ${NODES.A.y + 60})`);
        }
      }
      // step list revealed in sync
      steps.forEach((li, j) => { if (fin || t >= (when[j] !== undefined ? when[j] : NT.send + 1100)) { if (li.classList.contains('wait')) { li.classList.add('shown'); li.classList.remove('wait'); } } });
    });
  }
  function runNet() {
    const n = +$('n-n').value || 4000, noise = +$('n-noise').value / 100, seed = +$('n-seed').value || 11;
    const links = LINKS.map((_, i) => { const run = QKD.bb84({ n, noise, eve: eveOn.has(i) ? 1 : 0, seed: seed * 10 + i }); return { run, res: QKD.distill(run, { seed: seed * 10 + i }) }; });
    const route = ROUTES.find(([x, y]) => !links[x].res.aborted && !links[y].res.aborted && links[x].res.match && links[y].res.match) || null;
    net = { links, route };
    drawNet();
    $('n-links').innerHTML = '<div class="tablewrap"><table><tr><th class="l">Link</th><th>Eve</th><th>Sifted</th><th>Sample QBER</th><th>Leaked (EC)</th><th>Final key</th></tr>' + links.map((l, i) => {
      const [u, v] = LINKS[i], r = l.res;
      return `<tr><td class="l">${NODES[u].label.replace(' (relay)', '')} – ${NODES[v].label.replace(' (relay)', '')}</td><td>${eveOn.has(i) ? '<span class="eve">yes</span>' : '·'}</td><td class="mono">${l.run.sifted}</td><td class="mono ${r.estimate.qber > THRESH ? 'bad' : ''}">${pct(r.estimate.qber)}</td><td class="mono">${r.ec ? r.ec.leaked : '–'}</td><td>${r.aborted ? '<span class="bad">✗ aborted</span>' : `<span class="ok">${r.finalLength} bits ${r.match ? '✓' : '✗'}</span>`}</td></tr>`;
    }).join('') + '</table></div>';
    renderMessage();
    animateNet();
  }
  const more = (h) => (h ? `<details class="more"><summary>More</summary>${h}</details>` : '');
  function renderMessage() {
    if (!net) return;
    const text = $('m-text').value, li = (cls, lead, rest, extra) => `<li class="${cls || ''}"><span class="lead">${lead}</span>${extra || ''}${more(rest)}</li>`;
    let h = '';
    const ok = net.links.filter((l) => !l.res.aborted).length;
    h += li('', `<b>Distribute keys:</b> ${ok} of 4 links pass the QBER check.`, `BB84 ran on all 4 links. ${ok} passed the QBER check` + (ok < 4 ? `; ${4 - ok} aborted (sample QBER above 11%, so that link's key is discarded).` : '.'));
    if (!net.route) { $('m-steps').innerHTML = h + li('fail', '<b>No secure route.</b> The command is held.', 'Both paths have a link with QBER above 11%. The Control Room holds the command and alerts security. This is the protocol working: Eve is detected before any secret is used.'); return; }
    const [x, y, via] = net.route;
    const fw = QKD.relayForward([net.links[x].res.aliceFinal, net.links[y].res.aliceFinal]);
    const rejected = net.route === ROUTES[1] && (net.links[0].res.aborted || net.links[1].res.aborted);
    h += li('', `<b>Route</b> via the ${via}.`, rejected ? 'The Body Shop path was rejected because its QBER was too high, so its key was discarded.' : 'Both links on this path passed the QBER check.');
    h += li('', `<b>Relay forwards the key</b> (${fw.length} bits).`, `The relay publicly announces k(Control Room–relay) ⊕ k(relay–Final Assembly). Anyone can read it; it reveals nothing without one of the two keys.<div class="keybits">${QKD.bitsToHex(fw.announcements[0]).slice(0, 64)}…</div>`);
    h += li('', `<b>Final Assembly recovers the key:</b> ${fw.ok ? '<span class="ok">✓ same as the Control Room</span>' : '<span class="bad">✗ mismatch</span>'}`, 'It XORs the public announcement with its own link key.');
    const c = QKD.otpEncrypt(text, fw.endToEnd);
    if (!c) { $('m-steps').innerHTML = h + li('fail', '<b>Key too short</b> for this message.', `The message needs ${QKD.textToBits(text).length} bits but the end-to-end key has ${fw.length}. Send more qubits per link or shorten the message.`); return; }
    h += li('', '<b>Encrypt</b> with a one-time pad:', `${c.length} message bits ⊕ the first ${c.length} key bits. This ciphertext is all that crosses the open network.`, `<div class="keybits one">${QKD.bitsToHex(c)}</div>`);
    h += li('', '<b>Final Assembly decrypts:</b>', '', `<div class="keybits msg">${escapeHtml(QKD.otpDecrypt(c, fw.recovered))}</div>`);
    const wrong = QKD.bb84({ n: c.length * 2 + 20, seed: 999 }).aliceKey.concat(Array(c.length).fill(0));
    h += li('', '<b>Eve, with a guessed key, gets noise:</b>', `She sees only the ciphertext and the relay announcement. ${fw.length - c.length} key bits are left for the next message; each key bit is used once.`, `<div class="keybits one">${escapeHtml(QKD.otpDecrypt(c, wrong)).replace(/[\u0000-\u001f�]/g, '·')}</div>`);
    $('m-steps').innerHTML = h;
  }
  const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  init.secure = () => { sliderOut('n-noise'); ['n-n', 'n-noise', 'n-seed'].forEach((id) => $(id).addEventListener('change', runNet)); $('n-run').addEventListener('click', runNet); $('m-text').addEventListener('input', renderMessage); runNet(); };

  // deep link
  const h0 = location.hash.slice(1);
  drawn.bb84 = true;
  if (h0 && document.getElementById(h0)) openTab(h0);
})();
