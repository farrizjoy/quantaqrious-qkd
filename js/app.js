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

  // ================= 01 BB84 =================
  const STAGES = [
    { name: 'Alice prepares', text: 'Alice picks a random bit and a random basis for each photon: + (rectilinear, ↔ = 0, ↕ = 1) or × (diagonal, ⤢ = 0, ⤡ = 1). She sends the polarised photon.' },
    { name: 'Channel / Eve', eve: true, text: 'The photon travels through the channel. If Eve is active she measures some photons in her own random basis and resends what she saw. Noise may flip a photon to the orthogonal state.' },
    { name: 'Bob measures', text: 'Bob picks his own random basis for each photon. Same basis as Alice: he reads her bit. Different basis: the result is a coin flip.' },
    { name: 'Basis comparison', text: 'Over a public (authenticated) channel, Alice and Bob announce their bases, never their bits. They mark the positions where the bases match.' },
    { name: 'Sifting', text: 'Positions with different bases are thrown away. What is left is the sifted key: about half of the photons sent.' },
    { name: 'QBER check', eve: true, text: 'They compare some sifted bits to estimate the quantum bit error rate (QBER). Errors come from noise or from Eve. Above 11% they abort.' },
    { name: 'Shared key', text: 'If QBER is low enough, the remaining sifted key is corrected and shortened (privacy amplification) into a secret key shared only by Alice and Bob.' },
  ];
  let bRun = null, bStage = 0;
  function bb84Params() { return { n: Math.min(200, Math.max(8, +$('b-n').value || 24)), eve: +$('b-eve').value / 100, noise: +$('b-noise').value / 100, seed: +$('b-seed').value || 1 }; }
  function bb84New(keepStage) { bRun = QKD.bb84(bb84Params()); if (!keepStage) bStage = 0; renderBB84(); renderBig(); }
  function renderBB84() {
    $('b-flow').innerHTML = STAGES.map((s, i) => `<li class="${s.eve ? 'eve ' : ''}${i < bStage ? 'done' : i === bStage ? 'now' : ''}">${i + 1}. ${s.name}</li>`).join('');
    $('b-explain').textContent = STAGES[bStage].text;
    $('b-step').disabled = bStage >= STAGES.length - 1;
    const show = (st) => (bStage >= st ? '' : ' hide');
    const head = [['#', 0], ['Alice bit', 0], ['Alice basis', 0], ['Photon sent', 0], ['Eve basis', 1], ['Eve bit', 1], ['Noise', 1], ['Photon at Bob', 1], ['Bob basis', 2], ['Bob bit', 2], ['Bases match', 3], ['Sifted bit', 4], ['Error', 5]];
    let h = '<tr>' + head.map(([t, s]) => `<th class="${show(s)}">${t}</th>`).join('') + '</tr>';
    for (const r of bRun.rows) {
      let atBob = r.eveBasis >= 0 ? enc(r.eveBit, r.eveBasis) : enc(r.aBit, r.aBasis);
      if (r.flipped) atBob += 90 * DEG;
      const cls = (bStage >= 4 && !r.match ? 'drop' : '') + (bStage >= 5 && r.error ? ' err' : '');
      const changed = r.eveBasis >= 0 || r.flipped;
      h += `<tr class="${cls}">` + [
        [r.i + 1, 0], [r.aBit, 0], [basisSym(r.aBasis), 0], [`<span class="pol">${glyph(enc(r.aBit, r.aBasis))}</span>`, 0],
        [r.eveBasis >= 0 ? `<span class="eve">${basisSym(r.eveBasis)}</span>` : '·', 1], [r.eveBasis >= 0 ? `<span class="eve">${r.eveBit}</span>` : '·', 1],
        [r.flipped ? '<span class="eve">flip</span>' : '·', 1], [`<span class="pol${changed ? ' e' : ''}">${glyph(atBob)}</span>`, 1],
        [basisSym(r.bBasis), 2], [r.bBit, 2], [r.match ? '<span class="ok">✓</span>' : '✗', 3], [r.match ? r.bBit : '', 4],
        [r.match ? (r.error ? '<span class="bad">✗ error</span>' : '<span class="ok">ok</span>') : '', 5],
      ].map(([v, s]) => `<td class="${show(s)}">${v}</td>`).join('') + '</tr>';
    }
    $('b-table').innerHTML = h;
    let s = stat(bRun.n, 'photons sent');
    if (bStage >= 3) s += stat(bRun.sifted, 'bases matched (' + pct(bRun.sifted / bRun.n, 0) + ')');
    if (bStage >= 4) s += `<div class="stat"><span>Alice sifted</span><div class="keybits">${bRun.aliceKey.join('')}</div></div><div class="stat"><span>Bob sifted</span><div class="keybits">${bRun.bobKey.map((v, i) => (v !== bRun.aliceKey[i] && bStage >= 5 ? `<span class="x">${v}</span>` : v)).join('')}</div></div>`;
    if (bStage >= 5) s += stat(bRun.errors, 'sifted bits that differ', bRun.errors ? 'bad' : 'ok') + stat(pct(bRun.qber), 'QBER', bRun.qber > THRESH ? 'bad' : 'ok');
    $('b-stats').innerHTML = s;
    $('b-verdict').innerHTML = bStage >= 5 ? verdict(bRun.qber, bRun.sifted) : '';
  }
  function verdict(q, sifted) {
    const note = sifted < 40 ? ` <span class="small">(only ${sifted} sifted bits, so this estimate is rough: see the 4,000-qubit run below)</span>` : '';
    return (q > THRESH ? `<span class="verdict bad">✗ QBER ${pct(q)} is above 11%: Alice and Bob abort and discard this key.</span>`
      : `<span class="verdict ok">✓ QBER ${pct(q)} is below 11%: they continue to error correction and privacy amplification.</span>`) + note;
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
    $('b-step').addEventListener('click', () => { bStage = Math.min(STAGES.length - 1, bStage + 1); renderBB84(); });
    $('b-all').addEventListener('click', () => { bStage = STAGES.length - 1; renderBB84(); });
    bb84New();
  }

  // ================= 02 QBER study =================
  let lastSweep = null;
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
      drawSweep();
      $('q-run').textContent = 'Run study'; $('q-run').disabled = false;
    }, 30);
  }
  function drawSweep() {
    const { a, b, n, runs } = lastSweep;
    $('q-leg1').innerHTML = S1.map((s) => `<span><i style="background:${s.color}"></i>${s.label}</span>`).join('');
    $('q-leg2').innerHTML = S2.map((s) => `<span><i style="background:${s.color}"></i>${s.label}</span>`).join('');
    Chart.draw($('q-c1'), {
      x: [0, 0.15], y: [0, 0.4], xfmt: (v) => Math.round(v * 100) + '%', yfmt: (v) => Math.round(v * 100) + '%', xlabel: 'Channel noise p', ylabel: 'QBER',
      hlines: [{ y: THRESH, label: '11% abort threshold' }, { y: 0.25, label: '25% full intercept-resend', color: C.eve }],
      series: S1.map((s) => ({ color: s.color, points: a.filter((r) => r.eve === s.eve).map((r) => ({ x: r.noise, y: r.mean, err: r.std })), theory: NOISES.map((p) => ({ x: p, y: QKD.bb84TheoryQBER(s.eve, p) })) })),
    });
    Chart.draw($('q-c2'), {
      x: [0, 1], y: [0, 0.4], xfmt: (v) => Math.round(v * 100) + '%', yfmt: (v) => Math.round(v * 100) + '%', xlabel: "Fraction of photons Eve intercepts f", ylabel: 'QBER',
      hlines: [{ y: THRESH, label: '11% abort threshold' }],
      series: S2.map((s) => ({ color: s.color, points: b.filter((r) => r.noise === s.noise).map((r) => ({ x: r.eve, y: r.mean, err: r.std })), theory: EVES.map((f) => ({ x: f, y: QKD.bb84TheoryQBER(f, s.noise) })) })),
    });
    const pick = [...a.filter((r) => [0, 0.02, 0.05, 0.1].includes(r.noise))];
    $('q-table').innerHTML = `<p class="small">${runs} runs of ${n} qubits per point. Selected settings:</p><div class="tablewrap"><table><tr><th>Eve f</th><th>Noise p</th><th>Mean QBER</th><th>Std dev</th><th>Theory</th><th>Decision</th></tr>` +
      pick.map((r) => `<tr><td>${pct(r.eve, 0)}</td><td>${pct(r.noise, 0)}</td><td class="mono">${pct(r.mean, 2)}</td><td class="mono">${pct(r.std, 2)}</td><td class="mono">${pct(r.theory, 2)}</td><td>${r.mean > THRESH ? '<span class="bad">abort</span>' : '<span class="ok">continue</span>'}</td></tr>`).join('') + '</table></div>';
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
  function runE91() {
    const r = QKD.e91({ n: +$('e91-n').value || 9000, eve: +$('e91-eve').value / 100, noise: +$('e91-noise').value / 100, seed: 91 });
    const S = Math.abs(r.S), W = (v) => (v / 3 * 100).toFixed(2) + '%';
    $('e91-gauge').innerHTML = `<div class="fill" style="width:${W(Math.min(S, 3))};background:${S > 2 ? C.q : C.eve}"></div><div class="mark" style="left:${W(2)}"><span>2 classical limit</span></div><div class="mark" style="left:${W(2 * Math.SQRT2)}"><span>2√2 quantum</span></div>`;
    $('e91-stats').innerHTML = stat(S.toFixed(3), 'CHSH |S|', S > 2 ? 'ok' : 'bad') + stat(r.sifted, 'key bits (matching angles)') + stat(pct(r.qber), 'key QBER', r.qber > THRESH ? 'bad' : 'ok') +
      `<div class="stat" style="grid-column:1/-1"><span>${S > 2 ? '✓ Bell inequality violated: the pairs are entangled, so no one could have measured them in transit.' : '✗ No Bell violation: the correlations could be classical. Alice and Bob must assume Eve and abort.'}</span></div>`;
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
    ctx.putImageData(img, 0, 0);
    $('r-stats').innerHTML = stat(bits.length, $('r-vn').checked ? `bits after extractor (from ${raw})` : 'bits') + stat(pct(t.fractionOnes, 2), 'ones') + stat(pct(Math.sin(ang * DEG) ** 2, 1), 'expected ones, raw source');
    $('r-tests').innerHTML = '<div class="tablewrap"><table><tr><th class="l">Test</th><th>Statistic</th><th>p-value</th><th>Result</th></tr>' + t.tests.map((x) => `<tr><td class="l">${x.name}</td><td class="mono">${x.stat.toFixed(3)}</td><td class="mono">${x.p < 1e-4 ? x.p.toExponential(1) : x.p.toFixed(4)}</td><td>${x.pass ? '<span class="ok">✓ pass</span>' : '<span class="bad">✗ fail</span>'}</td></tr>`).join('') + '</table></div>';
    const max = Math.max(...t.blockFreq) * 1.15;
    Chart.draw($('r-hist'), { x: [0, 16], y: [0, max], yfmt: (v) => Math.round(v), bars: t.blockFreq.map((v, i) => ({ value: v, label: i.toString(16) })), hlines: [{ y: bits.length / 64, label: 'expected', color: C.eve }] });
  }
  init.qrng = () => { sliderOut('r-ang', '°'); ['r-ang', 'r-vn', 'r-n', 'r-seed'].forEach((id) => $(id).addEventListener('change', runQRNG)); $('r-run').addEventListener('click', runQRNG); runQRNG(); };

  // ================= 05 Secure message =================
  const NODES = { A: { x: 60, y: 130, label: 'Control Room' }, R1: { x: 220, y: 42, label: 'Body Shop (relay)' }, R2: { x: 220, y: 218, label: 'Paint Shop (relay)' }, B: { x: 380, y: 130, label: 'Final Assembly' } };
  const LINKS = [['A', 'R1'], ['R1', 'B'], ['A', 'R2'], ['R2', 'B']];
  const ROUTES = [[0, 1, 'Body Shop'], [2, 3, 'Paint Shop']];
  const eveOn = new Set();
  let net = null;
  function drawNet() {
    let s = '';
    LINKS.forEach(([u, v], i) => {
      const a = NODES[u], b = NODES[v], st = net && net.links[i];
      const col = eveOn.has(i) ? C.eve : st ? (st.res.aborted ? C.bad : C.q) : C.grey;
      const used = net && net.route && net.route.slice(0, 2).includes(i);
      s += `<line class="link" data-i="${i}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${col}" stroke-dasharray="${used ? '' : '6 5'}" opacity="${used || !net ? 1 : 0.55}"><title>Click to toggle Eve</title></line>`;
      if (eveOn.has(i)) s += `<text x="${(a.x + b.x) / 2}" y="${(a.y + b.y) / 2 - 8}" text-anchor="middle" fill="${C.eve}">Eve</text>`;
    });
    for (const k in NODES) { const n = NODES[k]; s += `<circle cx="${n.x}" cy="${n.y}" r="16" fill="#fff" stroke="${C.ink}" stroke-width="2"/><text x="${n.x}" y="${n.y + (n.y > 200 ? 36 : n.y < 60 ? -24 : 36)}" text-anchor="middle">${n.label}</text>`; }
    $('n-svg').innerHTML = s;
    $('n-svg').querySelectorAll('.link').forEach((l) => l.addEventListener('click', () => { const i = +l.dataset.i; eveOn.has(i) ? eveOn.delete(i) : eveOn.add(i); runNet(); }));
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
  }
  function renderMessage() {
    if (!net) return;
    const text = $('m-text').value, li = (cls, h) => `<li class="${cls || ''}">${h}</li>`;
    let h = '';
    const ok = net.links.filter((l) => !l.res.aborted).length;
    h += li('', `<b>Distribute keys.</b> BB84 ran on all 4 links. ${ok} passed the QBER check; ${4 - ok} aborted.`);
    if (!net.route) { $('m-steps').innerHTML = h + li('fail', '<b>No secure route.</b> Both paths have a link with QBER above 11%. The Control Room holds the command and alerts security. This is the protocol working: Eve is detected before any secret is used.'); return; }
    const [x, y, via] = net.route;
    const fw = QKD.relayForward([net.links[x].res.aliceFinal, net.links[y].res.aliceFinal]);
    h += li('', `<b>Choose a route</b> via the ${via}. ${net.route === ROUTES[1] && (net.links[0].res.aborted || net.links[1].res.aborted) ? 'The Body Shop path was rejected because Eve raised its QBER there, so its key was discarded.' : ''}`);
    h += li('', `<b>Relay forwards the key.</b> The relay publicly announces k(Control Room–relay) ⊕ k(relay–Final Assembly), ${fw.length} bits. Anyone can read it; it reveals nothing without one of the two keys.<div class="keybits">${QKD.bitsToHex(fw.announcements[0]).slice(0, 64)}…</div>`);
    h += li('', `<b>Final Assembly recovers the key</b> by XOR-ing the announcement with its own link key: ${fw.ok ? '<span class="ok">✓ identical to the Control Room key</span>' : '<span class="bad">✗ mismatch</span>'}.`);
    const c = QKD.otpEncrypt(text, fw.endToEnd);
    if (!c) { $('m-steps').innerHTML = h + li('fail', `<b>Key too short.</b> The message needs ${QKD.textToBits(text).length} bits but the end-to-end key has ${fw.length}. Send more qubits per link or shorten the message.`); return; }
    h += li('', `<b>Encrypt with a one-time pad.</b> ${c.length} message bits ⊕ the first ${c.length} key bits. Ciphertext sent over the open network:<div class="keybits">${QKD.bitsToHex(c)}</div>`);
    h += li('', `<b>Final Assembly decrypts</b> with its recovered key:<div class="keybits" style="color:#111318">${escapeHtml(QKD.otpDecrypt(c, fw.recovered))}</div>`);
    const wrong = QKD.bb84({ n: c.length * 2 + 20, seed: 999 }).aliceKey.concat(Array(c.length).fill(0));
    h += li('', `<b>What Eve sees.</b> Only the ciphertext and the relay announcement. Decrypting with a guessed key gives noise:<div class="keybits">${escapeHtml(QKD.otpDecrypt(c, wrong)).replace(/[\u0000-\u001f�]/g, '·')}</div><span class="small">${fw.length - c.length} key bits left for the next message. Each key bit is used once.</span>`);
    $('m-steps').innerHTML = h;
  }
  const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  init.secure = () => { sliderOut('n-noise'); ['n-n', 'n-noise', 'n-seed'].forEach((id) => $(id).addEventListener('change', runNet)); $('n-run').addEventListener('click', runNet); $('m-text').addEventListener('input', renderMessage); runNet(); };

  // deep link
  const h0 = location.hash.slice(1);
  drawn.bb84 = true;
  if (h0 && document.getElementById(h0)) openTab(h0);
})();
