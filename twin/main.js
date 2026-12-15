/* main.js: live engine + UI for the 3D factory twin (simulation).
 * Every tick, each fibre link runs a real BB84 batch (QKD.bb84 from js/qkd.js),
 * keeps a rolling QBER, grows or discards its key, and the 3D scene (scene.js)
 * is told what to show. physics.js adds what a real 1 GHz link would do. */
import * as P from './physics.js';

const QKD = window.QKD;
const $ = (id) => document.getElementById(id);
const setText = (id, v) => { const e = $(id); if (e) e.textContent = v; };
const setHTML = (id, v) => { const e = $(id); if (e) e.innerHTML = v; };
const on = (id, ev, fn) => { const e = $(id); if (e) e.addEventListener(ev, fn); };
const TICK_MS = 300;
const BATCH = 256;            // qubits per link per tick
const WINDOW_BITS = 2000;     // rolling QBER window (sifted bits)
const MIN_FOR_ABORT = 300;    // need this many sifted bits before judging
const WARN = 0.06, ABORT = 0.11;
const POOL_CAP = 8192;        // key bits kept per link
const HISTORY = Math.round(60000 / TICK_MS);
const ROUTES = [[0, 1], [2, 3]];
const COMMANDS = ['START LINE 2', 'PAINT: COBALT', 'ROBOT 7 HOLD', 'SPEED 80%', 'TORQUE 45 NM', 'QC CHECK 114', 'SHIFT B GO'];
const LINE_COLORS = ['#1f45d6', '#7b93ec', '#111318', '#8a90a0'];

const STATIONS_DEFAULT = [
  { id: 'control', name: 'Control Room' }, { id: 'body', name: 'Body Shop' },
  { id: 'paint', name: 'Paint Shop' }, { id: 'final', name: 'Final Assembly' },
];
const ROLE = { control: 'Sender', body: 'Trusted relay', paint: 'Trusted relay', final: 'Receiver' };
const LINKS_DEFAULT = [
  { index: 0, id: 'L0', from: 'control', to: 'body', lengthKm: 1.2 },
  { index: 1, id: 'L1', from: 'body', to: 'final', lengthKm: 0.8 },
  { index: 2, id: 'L2', from: 'control', to: 'paint', lengthKm: 1.5 },
  { index: 3, id: 'L3', from: 'paint', to: 'final', lengthKm: 0.9 },
];

const S = {
  twin: null, stations: STATIONS_DEFAULT, links: [],
  noise: 0.01, eveF: 1, paused: false, tick: 0, seedBase: 2026,
  route: null, sel: { type: 'link', id: 'L0', index: 0 }, sending: false, cmd: 0,
  reduced: false, lastHud: 0,
};
const nameOf = (id) => (S.stations.find((s) => s.id === id) || { name: id }).name;
const short = (id) => nameOf(id).split(' ')[0];

function freshLink(def) {
  return {
    ...def, eve: false, window: [], winSifted: 0, winErrors: 0, qber: 0, status: 'idle',
    siftedTotal: 0, secretTotal: 0, secretAcc: 0, pool: [], discarded: 0, history: [], lastBatch: null,
  };
}

// ---------------- engine ----------------
function linkNoise(L) { return P.channelNoise(L, S.noise); }

function stepLink(L, i) {
  const eve = L.eve ? S.eveF : 0;
  const seed = (S.seedBase + S.tick * 7919 + i * 104729) >>> 0;
  const run = QKD.bb84({ n: BATCH, eve, noise: linkNoise(L), seed });
  L.lastBatch = { sifted: run.sifted, errors: run.errors };
  L.window.push(L.lastBatch); L.winSifted += run.sifted; L.winErrors += run.errors;
  while (L.window.length > 1 && L.winSifted - L.window[0].sifted >= WINDOW_BITS) {
    const o = L.window.shift(); L.winSifted -= o.sifted; L.winErrors -= o.errors;
  }
  L.qber = L.winSifted ? L.winErrors / L.winSifted : 0;
  L.siftedTotal += run.sifted;

  const judged = L.winSifted >= MIN_FOR_ABORT;
  const wasAborted = L.status === 'aborted';
  if (judged && L.qber > ABORT) {
    if (!wasAborted) { L.discarded += L.pool.length; toast(`${L.id} QBER ${pct(L.qber)} > 11%: key discarded`, 'bad'); }
    L.status = 'aborted'; L.pool = []; L.secretAcc = 0;
  } else {
    L.status = !judged && wasAborted ? 'aborted' : L.qber > WARN ? 'warn' : 'ok';
    if (L.status !== 'aborted') {
      // Asymptotic secret fraction 1 - 2 h2(Q). The kept bits stand in for the
      // output of error correction + privacy amplification (simulation).
      L.secretAcc += run.sifted * Math.max(0, 1 - 2 * QKD.h2(L.qber));
      const take = Math.min(Math.floor(L.secretAcc), run.aliceKey.length);
      L.secretAcc -= take;
      if (take > 0) {
        for (let k = 0; k < take; k++) L.pool.push(run.aliceKey[k]);
        if (L.pool.length > POOL_CAP) L.pool.splice(0, L.pool.length - POOL_CAP);
        L.secretTotal += take;
      }
    }
  }
  L.history.push({ q: L.qber, s: L.status });
  if (L.history.length > HISTORY) L.history.shift();

  const twin = S.twin;
  if (twin) {
    const k = Math.max(1, Math.min(12, Math.round(BATCH * P.detectionProb(L) / 4)));
    const errs = Math.min(k, Math.round(k * L.qber));
    safe(() => twin.emitPhotons(i, L.status === 'aborted' ? Math.ceil(k / 3) : k, { eve: L.eve ? S.eveF : 0, errors: errs }));
    const rt = P.rates(L, { noise: S.noise, eve: L.eve ? S.eveF : 0 });
    safe(() => twin.setLinkState(i, { qber: L.qber, status: L.status, keyBits: L.pool.length, eve: L.eve,
      rate: { sifted: rt.sifted, secret: L.status === 'aborted' ? 0 : rt.secret, detections: rt.detections, secretTotal: L.secretTotal, discarded: L.discarded, lengthKm: L.lengthKm } }));
  }
}

function pickRoute() {
  return ROUTES.find((r) => r.every((i) => S.links[i].status !== 'aborted')) || null;
}

function tick() {
  S.tick++;
  S.links.forEach(stepLink);
  const r = pickRoute();
  if (String(r) !== String(S.route)) {
    if (S.tick > 1) {
      if (!r) toast('No secure route: commands held', 'bad');
      else toast(`Rerouted via ${nameOf(S.links[r[0]].to)}`, 'ok');
    }
    S.route = r;
    if (S.twin) safe(() => S.twin.setRoute(r || []));
  }
  render();
}

let timer = null;
function startLoop() {
  if (timer) return;
  timer = setInterval(() => { if (!S.paused && !document.hidden) tick(); }, TICK_MS);
}

function safe(fn) { try { return fn(); } catch (e) { console.warn('[twin]', e); return undefined; } }

// ---------------- actions ----------------
function setEve(i, on) {
  const L = S.links[i]; if (!L) return;
  on = on == null ? !L.eve : !!on;
  if (L.eve === on) return;
  L.eve = on;
  // a new eavesdropping situation starts a fresh QBER estimate
  L.window = []; L.winSifted = 0; L.winErrors = 0;
  if (S.twin) safe(() => S.twin.setEve(i, on));
  render();
}

function e2eBits() {
  if (!S.route) return 0;
  return Math.min(...S.route.map((i) => S.links[i].pool.length));
}

async function sendCommand() {
  if (S.sending) return;
  const box = $('packet'); if (!box) return;
  box.hidden = false;
  const route = S.route;
  if (!route) {
    box.className = 'tw-packet held';
    box.innerHTML = '<b>Held:</b> no secure route';
    return;
  }
  const text = COMMANDS[S.cmd % COMMANDS.length];
  const need = QKD.textToBits(text).length;
  const have = e2eBits();
  if (!(have >= need) || !need) {
    box.className = 'tw-packet held';
    box.innerHTML = `Building key… <span class="mono">${have}/${need} bits</span>`;
    return;
  }
  S.cmd++;
  // Each relay announces k_in XOR k_out; Final Assembly recovers the Control Room's key.
  const linkKeys = route.map((i) => S.links[i].pool.slice(0, need));
  route.forEach((i) => S.links[i].pool.splice(0, need)); // one-time pad: never reuse
  const relay = QKD.relayForward(linkKeys);
  const cipher = QKD.otpEncrypt(text, relay.endToEnd);
  const hex = QKD.bitsToHex(cipher);
  const path = [S.links[route[0]].from, ...route.map((i) => S.links[i].to)].map(short).join(' → ');
  box.className = 'tw-packet flying';
  box.innerHTML = `<span class="tw-p-path">${path}</span><code class="tw-hex">${(String(hex).match(/.{1,2}/g) || []).map((b) => '<span style="white-space:nowrap">' + b + '</span>').join(' ')}</code><span class="tw-p-out">in flight…</span>`;
  S.sending = true; render();
  const arrive = () => {
    const plain = QKD.otpDecrypt(cipher, relay.recovered);
    const ok = relay.ok && plain === text;
    box.className = 'tw-packet ' + (ok ? 'done' : 'held');
    const out = box.querySelector('.tw-p-out'); if (!out) { S.sending = false; render(); return; }
    out.innerHTML = ok
      ? `<span class="tw-ok-mark" aria-hidden="true">✓</span> <b>${esc(plain)}</b> <span class="tw-at">at Final Assembly</span>`
      : `<b>Mismatch</b>`;
    S.sending = false; render();
  };
  let done = false;
  const finish = () => { if (!done) { done = true; arrive(); } };
  if (S.twin && S.twin.sendPacket) {
    try { await S.twin.sendPacket(route, { onArrive: finish }); } catch (e) { console.warn(e); }
    finish();
  } else {
    setTimeout(finish, S.reduced ? 0 : 900);
  }
  return { text, hex };
}

function reset() {
  S.seedBase = (Math.random() * 1e9) >>> 0; S.tick = 0;
  S.links = S.links.map((L) => {
    const n = freshLink(stripState(L));
    return n;
  });
  S.links.forEach((L, i) => S.twin && safe(() => S.twin.setEve(i, false)));
  S.route = null; S.cmd = 0; S.sending = false;
  const pk = $('packet'); if (pk) pk.hidden = true;
  tick();
}
function stripState(L) { return { index: L.index, id: L.id, from: L.from, to: L.to, lengthKm: L.lengthKm, curve: L.curve }; }

function select(sel) {
  S.sel = sel;
  const card = $('card'); if (card) card.hidden = !sel;
  render();
}

// ---------------- rendering ----------------
let toastTimer = null;
function toast(msg, kind) {
  const t = $('toast'); if (!t) return;
  t.textContent = msg; t.className = 'tw-toast ' + (kind || '');
  t.hidden = false; void t.offsetWidth; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.classList.remove('show'); }, 2600);
}
const pct = (q, d = 1) => (Number.isFinite(q) ? (q * 100).toFixed(d) + '%' : '–');
const fmtN = (n) => (Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '–');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const STATUS_WORD = { idle: 'Starting', ok: 'Secure', warn: 'Noisy', aborted: 'Key discarded' };
const STATUS_ICON = { idle: '○', ok: '●', warn: '▲', aborted: '✕' };

function buildLinkList() {
  setHTML('links', S.links.map((L, i) => `
    <li class="tw-link" data-i="${i}">
      <button type="button" class="tw-link-main" data-pick="${i}" aria-label="${L.id}: ${esc(nameOf(L.from))} to ${esc(nameOf(L.to))}">
        <span class="tw-lid mono">${L.id}</span>
        <span class="tw-lname">${esc(short(L.from))} → ${esc(short(L.to))}</span>
        <span class="tw-lq mono"></span>
        <span class="tw-lst"></span>
      </button>
      <button type="button" class="tw-evetog" data-eve="${i}" aria-pressed="false" title="Eve on ${L.id} (key ${i + 1})">Eve</button>
    </li>`).join(''));
  setHTML('legend', S.links.map((L, i) => `<i style="--c:${LINE_COLORS[i]}">${L.id}</i>`).join(''));
}

function render() {
  // link list
  const ul = $('links');
  S.links.forEach((L, i) => {
    const li = ul && ul.children[i]; if (!li) return;
    li.dataset.st = L.status;
    li.classList.toggle('sel', S.sel && S.sel.type === 'link' && S.sel.index === i);
    li.classList.toggle('onroute', !!(S.route && S.route.includes(i)));
    li.querySelector('.tw-lq').textContent = L.status === 'idle' ? '–' : pct(L.qber);
    li.querySelector('.tw-lst').textContent = STATUS_ICON[L.status];
    li.querySelector('.tw-lst').title = STATUS_WORD[L.status];
    const t = li.querySelector('.tw-evetog'); t.setAttribute('aria-pressed', L.eve); t.classList.toggle('on', L.eve);
  });
  // route chip
  const rc = $('route');
  if (!rc) { /* no route chip */ } else if (S.route) {
    const p = [S.links[S.route[0]].from, ...S.route.map((i) => S.links[i].to)].map(short).join(' → ');
    rc.className = 'tw-route ok'; rc.textContent = `Route: ${p}`;
  } else { rc.className = 'tw-route bad'; rc.textContent = 'No secure route'; }
  // key info + send button
  const bits = e2eBits();
  setText('keyinfo', S.route ? `${fmtN(bits)} key bits` : 'held');
  const sendBtn = $('send'); if (sendBtn) sendBtn.disabled = S.sending;
  const pauseBtn = $('pause');
  if (pauseBtn) { pauseBtn.textContent = S.paused ? 'Resume' : 'Pause'; pauseBtn.setAttribute('aria-pressed', S.paused); }
  renderCard();
  drawChart();
}

function qbarHTML(q) {
  const w = Math.min(100, (q / 0.3) * 100), t = (ABORT / 0.3) * 100;
  const cls = q > ABORT ? 'bad' : q > WARN ? 'warn' : 'ok';
  return `<div class="tw-qbar ${cls}" role="img" aria-label="QBER ${pct(q)}, abort line at 11%"><span style="width:${w.toFixed(1)}%"></span><i style="left:${t.toFixed(1)}%"></i></div>`;
}

function renderCard() {
  const sel = S.sel; if (!sel) return;
  const card = $('card'); if (!card) return;
  card.hidden = false;
  const eveBtn = $('card-eve') || document.createElement('button');
  const st = $('card-status') || document.createElement('span');
  if (sel.type === 'link') {
    const L = S.links[sel.index]; if (!L) return;
    const r = P.rates(L, { noise: S.noise, eve: L.eve ? S.eveF : 0 });
    setText('card-kind', `Fibre ${L.id} · ${L.lengthKm} km`);
    setText('card-name', `${nameOf(L.from)} → ${nameOf(L.to)}`);
    st.className = 'tw-status st-' + L.status;
    st.innerHTML = `<i aria-hidden="true">${STATUS_ICON[L.status]}</i>${STATUS_WORD[L.status]}${L.eve ? ' <span class="eve">· Eve tapping</span>' : ''}`;
    setHTML('card-body', `
      <div class="tw-big"><b class="mono">${L.status === 'idle' ? '–' : pct(L.qber)}</b><span>QBER</span></div>
      ${qbarHTML(L.qber)}
      <dl class="tw-dl">
        <dt>Sifted bits</dt><dd>${fmtN(L.siftedTotal)}</dd>
        <dt>Key ready</dt><dd>${fmtN(L.pool.length)}</dd>
        ${L.discarded ? `<dt>Discarded</dt><dd class="bad">${fmtN(L.discarded)}</dd>` : ''}
      </dl>
      <p class="tw-sub">Physical estimate · 1 GHz</p>
      <dl class="tw-dl">
        <dt>Fibre transmits</dt><dd>${pct(r.transmittance, 1)}</dd>
        <dt>Clicks</dt><dd>${(r.detections / 1e6).toFixed(1)} M/s</dd>
        <dt>Sifted</dt><dd>${P.fmtRate(r.sifted)}</dd>
        <dt>Secret key</dt><dd class="${r.aborted ? 'bad' : 'ok'}">${r.aborted ? 'none (abort)' : P.fmtRate(r.secret)}</dd>
      </dl>`);
    eveBtn.hidden = false;
    eveBtn.setAttribute('aria-pressed', L.eve);
    eveBtn.classList.toggle('on', L.eve);
    eveBtn.textContent = L.eve ? 'Remove Eve' : 'Put Eve here';
  } else {
    const id = sel.id;
    const conn = S.links.filter((L) => L.from === id || L.to === id);
    setText('card-kind', ROLE[id] || 'Station');
    setText('card-name', nameOf(id));
    const bad = conn.some((L) => L.status === 'aborted');
    const onRoute = S.route && S.route.some((i) => S.links[i].from === id || S.links[i].to === id);
    st.className = 'tw-status ' + (onRoute ? 'st-ok' : bad ? 'st-aborted' : 'st-idle');
    st.innerHTML = `<i aria-hidden="true">${onRoute ? '●' : bad ? '✕' : '○'}</i>${onRoute ? 'On the secure route' : bad ? 'Cut off' : 'Standby'}`;
    setHTML('card-body', `<ul class="tw-conn">${conn.map((L) => `
      <li data-st="${L.status}"><button type="button" data-pick="${L.index}"><span class="mono">${L.id}</span> ${esc(short(L.from))} → ${esc(short(L.to))}<b class="mono">${L.status === 'idle' ? '–' : pct(L.qber)}</b><i>${STATUS_ICON[L.status]}</i></button></li>`).join('')}</ul>
      ${ROLE[id] === 'Trusted relay' ? '<p class="tw-sub">Relays XOR keys: it must be trusted.</p>' : ''}`);
    eveBtn.hidden = true;
  }
}

// chart: cheap full redraw once per tick
let chartCtx = null, chartW = 300, chartH = 120;
function setupChart() {
  const c = $('chart'); if (!c || !c.getContext) return;
  let ctx = null; try { ctx = c.getContext('2d'); } catch (e) { ctx = null; }
  if (!ctx) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  chartW = c.clientWidth || 300; chartH = c.clientHeight || 120;
  c.width = Math.round(chartW * dpr); c.height = Math.round(chartH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  chartCtx = ctx;
}
function drawChart() {
  const ctx = chartCtx; if (!ctx) return;
  const W = chartW, H = chartH, top = 6, bot = H - 14, left = 26, right = W - 4, MAXQ = 0.3;
  const y = (q) => bot - Math.min(q, MAXQ) / MAXQ * (bot - top);
  const x = (k) => left + (k / (HISTORY - 1)) * (right - left);
  ctx.clearRect(0, 0, W, H);
  ctx.font = '10px "JetBrains Mono", monospace'; ctx.fillStyle = '#8a90a0'; ctx.textBaseline = 'middle';
  ctx.strokeStyle = '#e3e6ee'; ctx.lineWidth = 1;
  [0, 0.1, 0.2, 0.3].forEach((q) => { ctx.beginPath(); ctx.moveTo(left, y(q) + 0.5); ctx.lineTo(right, y(q) + 0.5); ctx.stroke(); ctx.fillText(Math.round(q * 100) + '%', 0, y(q)); });
  // 11% abort line
  ctx.strokeStyle = '#c62828'; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(left, y(ABORT)); ctx.lineTo(right, y(ABORT)); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = '#c62828'; ctx.textAlign = 'right'; ctx.fillText('11% abort', right, y(ABORT) - 7); ctx.textAlign = 'left';
  ctx.fillStyle = '#8a90a0'; ctx.fillText('−60 s', left, H - 5); ctx.textAlign = 'right'; ctx.fillText('now', right, H - 5); ctx.textAlign = 'left';
  ctx.lineWidth = 1.75; ctx.lineJoin = 'round';
  S.links.forEach((L, i) => {
    const h = L.history; if (h.length < 2) return;
    const off = HISTORY - h.length;
    ctx.strokeStyle = LINE_COLORS[i]; ctx.beginPath();
    h.forEach((p, k) => { const X = x(off + k), Y = y(p.q); k ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); });
    ctx.stroke();
    // attacked stretches in vermilion on top
    ctx.strokeStyle = '#d9401e'; ctx.beginPath(); let pen = false;
    h.forEach((p, k) => {
      const X = x(off + k), Y = y(p.q);
      if (p.s === 'aborted') { pen ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); pen = true; } else pen = false;
    });
    ctx.stroke();
  });
}

function hudLoop(now) {
  if (S.twin && now - S.lastHud > 500) {
    S.lastHud = now;
    const st = safe(() => S.twin.stats());
    if (st) setText('hud', `${st.fps ? Math.round(st.fps) + ' fps' : 'idle'} · ${fmtN(st.calls || 0)} calls · ${fmtK(st.triangles || 0)} tris`);
  }
  requestAnimationFrame(hudLoop);
}
const fmtK = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(n));

// ---------------- wiring ----------------
function wire() {
  const noise = $('noise'), evef = $('evef');
  const upd = () => {
    if (noise) { const v = +noise.value; if (Number.isFinite(v)) { S.noise = v / 100; setText('noise-out', v.toFixed(1) + '%'); } }
    if (evef) { const v = +evef.value; if (Number.isFinite(v)) { S.eveF = v / 100; setText('evef-out', v + '%'); } }
    render();
  };
  on('noise', 'input', upd); on('evef', 'input', upd); upd();

  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-eve],[data-pick]'); if (!t) return;
    if (t.dataset.eve != null) setEve(+t.dataset.eve);
    else { const i = +t.dataset.pick; if (!S.links[i]) return; select({ type: 'link', id: S.links[i].id, index: i }); if (S.twin) safe(() => S.twin.focus(S.links[i].id)); }
  });
  on('send', 'click', () => { sendCommand().catch((e) => console.warn('[twin] send failed', e)); });
  on('pause', 'click', () => { S.paused = !S.paused; render(); });
  on('reset', 'click', reset);
  on('card-x', 'click', () => select(null));
  on('card-eve', 'click', () => { if (S.sel && S.sel.type === 'link') setEve(S.sel.index); });
  on('card-focus', 'click', () => { if (S.sel && S.twin) safe(() => S.twin.focus(S.sel.id)); });

  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' && e.target.type !== 'range') return;
    if (/^[1-4]$/.test(e.key)) { setEve(+e.key - 1); e.preventDefault(); }
    else if (e.key === ' ' || e.code === 'Space') {
      // Space always sends (a demo shortcut); the Send button itself and links/summary keep their native Space
      if (e.target.id === 'send' || tag === 'SUMMARY' || tag === 'A') return;
      e.preventDefault(); sendCommand().catch((err) => console.warn('[twin] send failed', err));
    } else if (e.key === 'Escape') select(null);
  });

  setHTML('sources', (P.SOURCES || []).map((s) => `<li><b>${esc(s.label)}:</b> ${esc(s.value)}. <a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.cite)}</a></li>`).join(''));
  setHTML('assumptions', (P.ASSUMPTIONS || []).map((a) => `<li>${esc(a)}</li>`).join(''));

  const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const applyRM = () => { S.reduced = !!(mq && mq.matches); if (S.twin) safe(() => S.twin.setReducedMotion(S.reduced)); };
  if (mq) { applyRM(); (mq.addEventListener ? mq.addEventListener('change', applyRM) : mq.addListener && mq.addListener(applyRM)); }
  document.addEventListener('visibilitychange', () => { if (S.twin && !document.hidden) safe(() => S.twin.invalidate()); });
  window.addEventListener('resize', () => { setupChart(); drawChart(); });
}

function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl')));
  } catch (e) { return false; }
}

function showFallback(msg) {
  const fb = $('fallback'); if (fb) fb.hidden = false;
  if (msg) setText('fallback-msg', msg);
  const hud = $('hud'); if (hud) hud.hidden = true;
  const ld = $('loading'); if (ld) ld.hidden = true;
  document.body.classList.add('no3d');
}

async function boot() {
  S.links = LINKS_DEFAULT.map(freshLink);
  safe(buildLinkList); safe(wire); safe(setupChart); safe(render);
  startLoop();
  safe(tick);
  try {
    const { createTwin } = await import('./scene.js');
    const twin = await createTwin($('stage'));
    if (!twin) throw new Error('no twin');
    S.twin = twin;
    if (Array.isArray(twin.stations) && twin.stations.length) S.stations = twin.stations;
    if (Array.isArray(twin.links) && twin.links.length === 4) {
      S.links = S.links.map((L, i) => Object.assign(L, { from: twin.links[i].from, to: twin.links[i].to, lengthKm: twin.links[i].lengthKm, curve: twin.links[i].curve }));
      buildLinkList();
    }
    safe(() => twin.setReducedMotion(S.reduced));
    S.links.forEach((L, i) => { if (L.eve) safe(() => twin.setEve(i, true)); });
    safe(() => twin.setRoute(S.route || []));
    safe(() => twin.onPick((p) => {
      if (!p) return select(null);
      if (p.type === 'link') { const i = p.index != null ? p.index : S.links.findIndex((L) => L.id === p.id); if (i >= 0) select({ type: 'link', id: S.links[i].id, index: i }); }
      else select({ type: 'station', id: p.id });
    }));
    requestAnimationFrame(hudLoop);
  } catch (e) {
    console.warn('[twin] 3D view unavailable:', e);
    S.twin = null;
    showFallback(hasWebGL() ? 'The 3D view could not start here. The simulation still runs: the numbers on the left are live.' : '');
  } finally {
    const ld = $('loading'); if (ld) ld.hidden = true;
  }
  safe(render);
}

// small hook for tests and the console
window.__twinApp = { S, tick, setEve, sendCommand, reset, select, pickRoute, P };

if (!QKD) {
  showFallback('Could not load js/qkd.js, so the simulation cannot run.');
} else {
  boot().catch((e) => { console.warn('[twin] boot failed', e); showFallback(); });
}
