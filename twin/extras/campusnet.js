// twin/extras/campusnet.js: the scaled-up campus QKD fibre network (simulation).
// Every campus fibre from campus-layout.js runs REAL BB84 batches (QKD.bb84 from js/qkd.js) on a timer:
// n = 128 photons per batch, a round-robin slice of at most 12 links per 300 ms tick, so 73 links refresh about every 2 s.
// Noise = physics.baselineQBER(link length) combined with 1% extra flip noise; Eve = full intercept-resend (f = 1).
// Rolling window of the last 8 batches per link gives the QBER; status ok / warn (> 6%) / aborted (> 11% with >= 60 sifted bits).
// Secret bits accumulate as sifted x max(0, 1 - 2 h2(Q)) (asymptotic Shor-Preskill fraction, no finite-key effects).
// Click a campus fibre to put Eve on it (or call setEve(index, on)).
// Draw calls: fibre segments 1, poles 1, relay racks 1, rack LEDs 1, Eve taps 1, relay labels 1 = 6 (click proxy is invisible).
// All geometry is sized once for the largest level; changing level only rewrites instance matrices and counts.
import { LEVELS, relaysFor, linksFor } from './campus-layout.js';
import * as PHYS from '../physics.js';

const SEG = 24;                 // cylinder segments per fibre
const PROXY = 6;                // click-proxy boxes per fibre
const BATCH = 128, SLICE = 12, TICK_MS = 300, WIN = 8, HOT_MAX = 6;
const WARN = 0.06, ABORT = 0.11, MIN_FOR_ABORT = 60, EXTRA_NOISE = 0.01;
const FIBRE_Y = 6, POLE_STEP = 30;
const EVE_HEX = 0xd9401e;
const C = { grey: 0x8a90a0, mid: 0xc9ced9, ink2: 0x5b6170, line: 0xe3e6ee, paper: 0xf3f5fa, rack: 0x3a3f4b };

export function install(api) {
  const { THREE, scene } = api;
  const STATUS_COL = api.STATUS_COL || { idle: C.grey, ok: 0x1f45d6, warn: 0xb7791f, aborted: 0xc62828 };
  const FONT = api.FONT || 'Inter, system-ui, sans-serif';
  const QK = () => (typeof globalThis !== 'undefined' && globalThis.QKD) || (typeof window !== 'undefined' && window.QKD) || null;
  const reduced = () => (api.reduced ? api.reduced() : false);
  const invalidate = () => { if (api.invalidate) api.invalidate(); };

  // ---------- capacities from the largest level ----------
  const BIG = LEVELS[LEVELS.length - 1].id;
  const allLinks = linksFor(BIG), allRelays = relaysFor(BIG);
  const MAXL = Math.max(1, allLinks.length), MAXR = Math.max(1, allRelays.length);
  let maxPoles = 0; for (const L of allLinks) maxPoles += poleCount(L) + 1;
  let maxLeds = 0; for (const R of allRelays) maxLeds += allLinks.filter((L) => L.from === R.id || L.to === R.id).length;
  maxLeds = Math.max(1, maxLeds);

  const added = [], geos = [], mats = [], texs = [];
  const add = (o) => { scene.add(o); added.push(o); return o; };
  const geo = (g) => { geos.push(g); return g; };
  const mat = (m) => { mats.push(m); return m; };

  function inst(g, m, n, colors) {
    const im = new THREE.InstancedMesh(geo(g), mat(m), n);
    im.count = 0; im.frustumCulled = false;
    if (colors) { const c = new THREE.Color(C.grey); for (let i = 0; i < n; i++) im.setColorAt(i, c); }
    return add(im);
  }

  // fibre segments: unit-height cylinder along +Y, scaled per instance
  const segGeo = new THREE.CylinderGeometry(0.32, 0.32, 1, 6, 1, true);
  const segMesh = inst(segGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), MAXL * SEG, true);
  // poles: post + cross-arm, base at y = 0
  const poleGeo = (() => {
    const post = new THREE.CylinderGeometry(0.22, 0.3, FIBRE_Y + 0.4, 6, 1); post.translate(0, (FIBRE_Y + 0.4) / 2, 0);
    const arm = new THREE.BoxGeometry(2.2, 0.25, 0.25); arm.translate(0, FIBRE_Y - 0.35, 0);
    const g = api.mergeGeometries ? api.mergeGeometries([post.toNonIndexed(), arm.toNonIndexed()], false) : post;
    post.dispose(); arm.dispose(); return g;
  })();
  const poleMesh = inst(poleGeo, new THREE.MeshLambertMaterial({ color: C.grey }), maxPoles, false);
  // relay racks: cabinet + plinth + roof, base at y = 0
  const rackGeo = (() => {
    const body = new THREE.BoxGeometry(4, 7, 2.6); body.translate(0, 4, 0);
    const plinth = new THREE.BoxGeometry(4.6, 0.5, 3.2); plinth.translate(0, 0.25, 0);
    const roof = new THREE.BoxGeometry(4.8, 0.35, 3.4); roof.translate(0, 7.7, 0);
    const parts = [body, plinth, roof].map((g) => g.toNonIndexed());
    const g = api.mergeGeometries ? api.mergeGeometries(parts, false) : body;
    for (const p of [body, plinth, roof]) p.dispose();
    return g;
  })();
  const rackMesh = inst(rackGeo, new THREE.MeshLambertMaterial({ color: C.rack }), MAXR, false);
  const ledMesh = inst(new THREE.BoxGeometry(0.7, 0.45, 0.2), new THREE.MeshBasicMaterial({ color: 0xffffff }), maxLeds, true);
  // Eve tap marker: clamp body with a small head, vermilion
  const tapGeo = (() => {
    const b = new THREE.BoxGeometry(1.6, 1.6, 1.6); const h = new THREE.OctahedronGeometry(1.1, 0); h.translate(0, 1.9, 0);
    const g = api.mergeGeometries ? api.mergeGeometries([b.toNonIndexed(), h.index ? h.toNonIndexed() : h], false) : b;
    b.dispose(); h.dispose(); return g;
  })();
  const tapMesh = inst(tapGeo, new THREE.MeshBasicMaterial({ color: EVE_HEX }), MAXL, false);
  // invisible click proxy (thick boxes along each fibre); raycast ignores .visible
  const proxyMesh = inst(new THREE.BoxGeometry(3.2, 3.2, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), MAXL * PROXY, false);
  proxyMesh.visible = false;

  // relay labels: one atlas texture, one merged mesh of upright quads
  const LW = 256, LH = 64;
  const atlas = makeAtlas();
  const labelMat = mat(new THREE.MeshBasicMaterial({ map: atlas.tex, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  let labelMesh = null;

  function makeAtlas() {
    let cv = null, ctx = null;
    if (typeof document !== 'undefined' && document.createElement) { cv = document.createElement('canvas'); cv.width = LW; cv.height = LH * MAXR; ctx = cv.getContext && cv.getContext('2d'); }
    const tex = new THREE.CanvasTexture(cv || { width: LW, height: LH * MAXR });
    if ('colorSpace' in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false; texs.push(tex);
    return { cv, ctx, tex };
  }
  function drawLabels(relays) {
    const { ctx } = atlas; if (!ctx) return;
    ctx.clearRect(0, 0, LW, LH * MAXR);
    relays.forEach((R, i) => {
      const y = i * LH, txt = R.kind === 'gate' ? 'Gate relay' : 'Relay ' + R.id;
      ctx.fillStyle = 'rgba(255,255,255,0.94)'; ctx.fillRect(6, y + 8, LW - 12, LH - 16);
      ctx.strokeStyle = '#e3e6ee'; ctx.lineWidth = 2; ctx.strokeRect(6, y + 8, LW - 12, LH - 16);
      ctx.fillStyle = '#1f45d6'; ctx.fillRect(6, y + 8, 6, LH - 16);
      ctx.fillStyle = '#111318'; ctx.font = `600 28px ${FONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
      ctx.fillText(txt, LW / 2 + 3, y + LH / 2);
    });
    atlas.tex.needsUpdate = true;
  }
  function buildLabelMesh(relays) {
    if (labelMesh) { scene.remove(labelMesh); labelMesh.geometry.dispose(); const k = added.indexOf(labelMesh); if (k >= 0) added.splice(k, 1); labelMesh = null; }
    if (!relays.length) return;
    const W = 16, H = 4;
    const pos = [], uv = [], idx = [];
    relays.forEach((R, i) => {
      const x = R.x, z = R.z + 1.8, y0 = 9.2, v0 = 1 - (i + 1) / MAXR, v1 = 1 - i / MAXR, b = i * 4;
      pos.push(x - W / 2, y0, z, x + W / 2, y0, z, x + W / 2, y0 + H, z, x - W / 2, y0 + H, z);
      uv.push(0, v0, 1, v0, 1, v1, 0, v1);
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    labelMesh = add(new THREE.Mesh(g, labelMat)); labelMesh.renderOrder = 5;
  }

  // ---------- per-link state (typed arrays, sized once) ----------
  const winS = new Int32Array(MAXL * WIN), winE = new Int32Array(MAXL * WIN), winN = new Uint8Array(MAXL), winP = new Uint8Array(MAXL);
  const sumS = new Int32Array(MAXL), sumE = new Int32Array(MAXL), qber = new Float64Array(MAXL), noiseOf = new Float64Array(MAXL);
  const status = new Uint8Array(MAXL);          // 0 idle, 1 ok, 2 warn, 3 aborted
  const eve = new Uint8Array(MAXL), shown = new Int16Array(MAXL).fill(-1); // shown = last drawn (status | eve<<2)
  const secretOf = new Float64Array(MAXL);
  const hot = new Uint8Array(MAXL);              // extra batches owed after an Eve toggle, so the change shows within ~2.4 s
  const ST = ['idle', 'ok', 'warn', 'aborted'];
  const stCol = ST.map((s) => new THREE.Color(STATUS_COL[s] != null ? STATUS_COL[s] : C.grey));
  const eveCol = new THREE.Color(EVE_HEX), _c = new THREE.Color();
  const ledsOf = []; // per link: LED instance indices
  const segMid = new Float32Array(MAXL * 3);

  let levelId = 'plant', links = [], relays = [];
  let batches = 0, qubits = 0, secretBits = 0, rr = 0, tickCount = 0, tpsT0 = now(), tps = 0, ticksSince = 0, seedBase = 20261215;
  let pulseOn = false;

  function now() { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); }
  function poleCount(L) { const len = Math.hypot(L.b.x - L.a.x, L.b.z - L.a.z); return Math.max(1, Math.round(len / POLE_STEP)); }
  const sagOf = (L) => Math.min(1.6, 0.012 * Math.hypot(L.b.x - L.a.x, L.b.z - L.a.z));
  function pointAt(L, t, out) {
    out.set(L.a.x + (L.b.x - L.a.x) * t, FIBRE_Y - sagOf(L) * 4 * t * (1 - t), L.a.z + (L.b.z - L.a.z) * t);
    return out;
  }

  const UP = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
  const _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _zero = new THREE.Matrix4().makeScale(0, 0, 0);

  function layout() {
    links = linksFor(levelId); relays = relaysFor(levelId);
    // fibres + proxies
    for (const L of links) {
      for (let k = 0; k < SEG; k++) {
        pointAt(L, k / SEG, _a); pointAt(L, (k + 1) / SEG, _b);
        _d.subVectors(_b, _a); const len = _d.length(); _d.normalize();
        _q.setFromUnitVectors(UP, _d); _p.addVectors(_a, _b).multiplyScalar(0.5); _s.set(1, len * 1.02, 1);
        segMesh.setMatrixAt(L.index * SEG + k, _m.compose(_p, _q, _s));
      }
      for (let k = 0; k < PROXY; k++) {
        pointAt(L, k / PROXY, _a); pointAt(L, (k + 1) / PROXY, _b);
        _d.subVectors(_b, _a); const len = _d.length(); _d.normalize();
        _q.setFromUnitVectors(Z, _d); _p.addVectors(_a, _b).multiplyScalar(0.5); _s.set(1, 1, len);
        proxyMesh.setMatrixAt(L.index * PROXY + k, _m.compose(_p, _q, _s));
      }
      pointAt(L, 0.5, _p); segMid[L.index * 3] = _p.x; segMid[L.index * 3 + 1] = _p.y; segMid[L.index * 3 + 2] = _p.z;
      noiseOf[L.index] = PHYS.combineFlips(PHYS.baselineQBER(L), EXTRA_NOISE);
    }
    segMesh.count = links.length * SEG; proxyMesh.count = links.length * PROXY;
    // poles
    let np = 0;
    for (const L of links) {
      const n = poleCount(L);
      for (let k = 0; k <= n; k++) {
        const t = k / n; _p.set(L.a.x + (L.b.x - L.a.x) * t, 0, L.a.z + (L.b.z - L.a.z) * t);
        const yaw = Math.atan2(L.b.x - L.a.x, L.b.z - L.a.z) + Math.PI / 2; // cross-arm across the fibre
        _q.setFromAxisAngle(UP, yaw); _s.set(1, 1, 1);
        poleMesh.setMatrixAt(np++, _m.compose(_p, _q, _s));
      }
    }
    poleMesh.count = np;
    // racks + LEDs
    for (let i = 0; i < MAXL; i++) ledsOf[i] = [];
    let nl = 0;
    relays.forEach((R, r) => {
      _p.set(R.x, 0, R.z); _q.identity(); _s.set(1, 1, 1); rackMesh.setMatrixAt(r, _m.compose(_p, _q, _s));
      const inc = links.filter((L) => L.from === R.id || L.to === R.id);
      inc.forEach((L, j) => {
        const col = j % 2, row = (j / 2) | 0;
        _p.set(R.x - 0.8 + col * 1.6, 6.6 - row * 0.8, R.z + 1.35);
        ledMesh.setMatrixAt(nl, _m.compose(_p, _q, _s)); ledsOf[L.index].push(nl); nl++;
      });
    });
    rackMesh.count = relays.length; ledMesh.count = nl;
    // taps: all hidden until Eve
    for (let i = 0; i < links.length; i++) tapMesh.setMatrixAt(i, _zero);
    tapMesh.count = links.length;
    for (const m of [segMesh, proxyMesh, poleMesh, rackMesh, ledMesh, tapMesh]) { m.instanceMatrix.needsUpdate = true; m.boundingSphere = null; m.boundingBox = null; }
    drawLabels(relays); buildLabelMesh(relays);
    // reset simulation state for this level
    winS.fill(0); winE.fill(0); winN.fill(0); winP.fill(0); sumS.fill(0); sumE.fill(0); qber.fill(0);
    status.fill(0); eve.fill(0); hot.fill(0); shown.fill(-1); secretOf.fill(0);
    batches = 0; qubits = 0; secretBits = 0; rr = 0;
    for (let i = 0; i < links.length; i++) paintLink(i, 0);
    flushColors();
    invalidate();
  }

  function setTap(i) {
    if (eve[i]) {
      _p.set(segMid[i * 3], segMid[i * 3 + 1] - 1.1, segMid[i * 3 + 2]); _q.identity(); _s.set(1, 1, 1);
      tapMesh.setMatrixAt(i, _m.compose(_p, _q, _s));
    } else tapMesh.setMatrixAt(i, _zero);
    tapMesh.instanceMatrix.needsUpdate = true;
  }
  // write link i's colour (mix 0..1 toward vermilion for pulsing)
  function paintLink(i, mix) {
    _c.copy(stCol[status[i]]);
    if (eve[i]) _c.lerp(eveCol, reduced() ? 1 : mix);
    const base = i * SEG;
    for (let k = 0; k < SEG; k++) segMesh.setColorAt(base + k, _c);
    const leds = ledsOf[i]; if (leds) for (let k = 0; k < leds.length; k++) ledMesh.setColorAt(leds[k], eve[i] ? eveCol : stCol[status[i]]);
  }
  function flushColors() {
    if (segMesh.instanceColor) segMesh.instanceColor.needsUpdate = true;
    if (ledMesh.instanceColor) ledMesh.instanceColor.needsUpdate = true;
  }
  function refreshChanged() {
    let changed = false;
    for (let i = 0; i < links.length; i++) {
      const key = status[i] | (eve[i] << 2);
      if (key !== shown[i]) { shown[i] = key; paintLink(i, 0.85); setTap(i); changed = true; }
    }
    if (changed) { flushColors(); invalidate(); }
    return changed;
  }

  // ---------- real BB84 batches ----------
  function runLink(i) {
    const Q = QK(); if (!Q) return;
    const seed = (seedBase + batches * 7919 + i * 104729) >>> 0;
    const run = Q.bb84({ n: BATCH, eve: eve[i] ? 1 : 0, noise: noiseOf[i], seed });
    batches++; qubits += BATCH;
    const slot = i * WIN + winP[i];
    if (winN[i] === WIN) { sumS[i] -= winS[slot]; sumE[i] -= winE[slot]; } else winN[i]++;
    winS[slot] = run.sifted; winE[slot] = run.errors; sumS[i] += run.sifted; sumE[i] += run.errors;
    winP[i] = (winP[i] + 1) % WIN;
    const q = sumS[i] ? sumE[i] / sumS[i] : 0; qber[i] = q;
    const judged = sumS[i] >= MIN_FOR_ABORT, was = status[i] === 3;
    if (judged && q > ABORT) status[i] = 3;
    else {
      status[i] = !judged ? (was ? 3 : 1) : q > WARN ? 2 : 1;
      if (status[i] !== 3) {
        const h2 = Q.h2 || PHYS.h2;
        const s = run.sifted * Math.max(0, 1 - 2 * h2(q));
        secretOf[i] += s; secretBits += s;
      }
    }
  }
  function tick() {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (!links.length || !QK()) return;
    const n = Math.min(SLICE, links.length);
    for (let k = 0; k < n; k++) { runLink(rr); rr = (rr + 1) % links.length; }
    // links whose Eve state just changed get one extra batch per tick until their window has turned over
    let extra = 0;
    for (let i = 0; i < links.length && extra < HOT_MAX; i++) if (eve[i] || hot[i]) { runLink(i); extra++; if (hot[i]) hot[i]--; }
    tickCount++; ticksSince++;
    const t = now(), el = t - tpsT0;
    if (el >= 1000) { tps = ticksSince * 1000 / el; ticksSince = 0; tpsT0 = t; }
    refreshChanged();
  }
  const timer = setInterval(tick, TICK_MS);

  // ---------- click to toggle Eve ----------
  const ray = new THREE.Raycaster(), _ndc = new THREE.Vector2();
  const el = api.renderer && api.renderer.domElement;
  let downX = 0, downY = 0, downOK = false;
  const onDown = (e) => { downX = e.clientX; downY = e.clientY; downOK = true; };
  const onUp = (e) => {
    if (!downOK) return; downOK = false;
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6 || !links.length) return;
    const r = el.getBoundingClientRect ? el.getBoundingClientRect() : { left: 0, top: 0, width: el.width || 1, height: el.height || 1 };
    _ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(_ndc, api.camera);
    const hit = ray.intersectObject(proxyMesh, false);
    if (hit.length && hit[0].instanceId != null) { const i = (hit[0].instanceId / PROXY) | 0; setEve(i, !eve[i]); }
  };
  const canListen = el && el.addEventListener;
  if (canListen) { el.addEventListener('pointerdown', onDown); el.addEventListener('pointerup', onUp); }

  function setEve(index, on) {
    const i = index | 0; if (i < 0 || i >= links.length) return false;
    const v = on ? 1 : 0; if (eve[i] === v) return true;
    eve[i] = v; hot[i] = WIN; refreshChanged(); return true;
  }

  // halls cut off: reachable from the plant only over links that are not aborted
  function cutOff() {
    if (!links.length) return [];
    const adj = {};
    for (const L of links) if (status[L.index] !== 3) { (adj[L.from] = adj[L.from] || []).push(L.to); (adj[L.to] = adj[L.to] || []).push(L.from); }
    const seen = new Set(['BODY']), stack = ['BODY'];
    while (stack.length) { const n = stack.pop(); for (const m of adj[n] || []) if (!seen.has(m)) { seen.add(m); stack.push(m); } }
    const halls = new Set(); for (const L of links) for (const id of [L.from, L.to]) if (/^H\d+$/.test(id)) halls.add(id);
    return [...halls].filter((h) => !seen.has(h));
  }

  layout();

  return {
    name: 'campusnet',
    setLevel(id) { if (!LEVELS.some((l) => l.id === id)) return false; levelId = id; layout(); return true; },
    level() { return levelId; },
    setEve,
    link(i) { if (i < 0 || i >= links.length) return null; const L = links[i]; return { index: i, id: L.id, from: L.from, to: L.to, lengthKm: L.lengthKm, qber: qber[i], status: ST[status[i]], eve: !!eve[i], windowSifted: sumS[i], secretBits: Math.floor(secretOf[i]) }; },
    info() {
      let ok = 0, warn = 0, aborted = 0, ev = 0;
      for (let i = 0; i < links.length; i++) { if (status[i] === 1) ok++; else if (status[i] === 2) warn++; else if (status[i] === 3) aborted++; if (eve[i]) ev++; }
      return { level: levelId, links: links.length, ok, warn, aborted, eve: ev, batches, qubits, secretBits: Math.floor(secretBits), ticksPerSec: Math.round(tps * 10) / 10, simulated: !!QK(), cutOff: cutOff() };
    },
    update(t) {
      // pulse Eve links between their status colour and vermilion (no allocations)
      if (reduced()) { if (pulseOn) { pulseOn = false; for (let i = 0; i < links.length; i++) if (eve[i]) paintLink(i, 1); flushColors(); invalidate(); } return; }
      let any = false; const mix = 0.55 + 0.45 * Math.sin((t || 0) * 0.006);
      for (let i = 0; i < links.length; i++) if (eve[i]) { paintLink(i, mix); any = true; }
      if (any) { pulseOn = true; flushColors(); invalidate(); }
    },
    onLinkState() { /* campus links are independent of the four plant links */ },
    dispose() {
      clearInterval(timer);
      if (canListen) { el.removeEventListener('pointerdown', onDown); el.removeEventListener('pointerup', onUp); }
      for (const o of added) scene.remove(o);
      if (labelMesh) labelMesh.geometry.dispose();
      for (const m of [segMesh, proxyMesh, poleMesh, rackMesh, ledMesh, tapMesh]) if (m.dispose) m.dispose();
      for (const g of geos) g.dispose(); for (const m of mats) m.dispose(); for (const t of texs) t.dispose();
      added.length = 0; links = []; relays = [];
    },
  };
}
