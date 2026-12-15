// twin/extras/network.js: fibre-network detail for the factory twin (simulation).
// 1. Splice boxes on the fibre at pole tops (~every 40 m of route) and a patch-panel rack at each trusted relay
//    (Body Shop, Paint Shop) with one status LED per link that lands there, plus a "Trusted relay" label.
// 2. Key-rate beacons at both ends of every link. The pulse FREQUENCY is a log mapping of the MODELLED secret-key
//    rate (state.rate.secret, bit/s, from the modelled 1 GHz link in main.js): f = clamp(0.4 + 0.5*log10(1 + secret/1e3), 0.4, 3.5) Hz.
//    It is a visual scale for a simulation, not real time and not one pulse per bit. No secret key (0 or aborted) = dim grey, no pulse.
// 3. Eve's clamp-on fibre tap (intercept-resend) on the fibre at u = 0.42, with a label showing the link's current QBER.
// Draw calls: static racks/masts 1, splice boxes 1, LEDs+beacon rings 1, Eve taps 1, relay labels 2, Eve labels 4 (hidden unless Eve).
// Every number shown comes from the link state. No lights, no shadows, no allocations in update().

const MONO = '"JetBrains Mono", ui-monospace, monospace';
const RELAYS = ['body', 'paint'];
const EVE_U = 0.42;
const C = { white: 0xffffff, paper: 0xf3f5fa, line: 0xe3e6ee, mid: 0xc9ced9, grey: 0x8a90a0, ink2: 0x5b6170, ink: 0x111318, cobalt: 0x1f45d6, eve: 0xd9401e, dim: 0xc9ced9 };
const HEX = { ok: '#12804b', bad: '#c62828', warn: '#b7791f', cobalt: '#1f45d6', eve: '#d9401e', ink: '#111318', ink2: '#5b6170', cap: '#8a90a0', line: '#e3e6ee' };
const WORD_FALLBACK = { idle: 'idle', ok: 'secure', warn: 'warning', aborted: 'aborted' };

export function install(api) {
  const { THREE, scene, P, box, cyl } = api;
  const STATUS_COL = api.STATUS_COL || { idle: C.grey, ok: C.cobalt, warn: 0xb7791f, aborted: 0xc62828 };
  const WORD = api.STATUS_WORD || WORD_FALLBACK;
  const FONT = api.FONT || 'Inter, system-ui, sans-serif';
  const added = [], geos = [], mats = [], texs = [];
  const add = (o) => { scene.add(o); added.push(o); return o; };
  const UP = new THREE.Vector3(0, 1, 0);
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
  const _m = new THREE.Matrix4(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color(), _c2 = new THREE.Color();
  const stById = {}; for (const s of api.stations) stById[s.id] = s;

  // a thin cylinder between two points, as a bake part
  function rod(a, b, r, color, n = 6) {
    const len = a.distanceTo(b); _d.copy(b).sub(a).normalize();
    _q.setFromUnitVectors(UP, _d); _e.setFromQuaternion(_q);
    return P(cyl(r, len, n), color, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, _e.x, _e.y, _e.z);
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }
  function label(w, h, hScreen) {
    const T = api.labelTexture(w, h); texs.push(T.tex);
    const sp = api.makeSprite(T.tex, hScreen, w / h); mats.push(sp.material);
    return { cv: T.cv || T.c, ctx: T.ctx, tex: T.tex, w, h, sp, key: '' };
  }
  const endPoint = (L, end, out) => api.lutAt(L.lut, end, out);
  // horizontal direction pointing from the terminal out along the fibre
  function outDir(L, end, out) {
    const u = end === 0 ? 0.06 : 0.94;
    api.lutAt(L.lut, end, _a); api.lutAt(L.lut, u, out); out.sub(_a); out.y = 0;
    if (out.lengthSq() < 1e-6) out.set(1, 0, 0);
    return out.normalize();
  }

  const statics = [];

  // ---------- 1a. splice / joint boxes, at pole tops, about every 40 m of route ----------
  const splices = [];
  for (const L of api.links) {
    const len = L.curve.getLength(), n = Math.max(2, Math.floor(len / 15)); // same pole spacing as scene.js
    const step = Math.max(1, Math.round(40 / (len / n)));
    for (let k = step; k < n; k += step) {
      const u = k / n; if (u < 0.08 || u > 0.92) continue;
      const p = L.curve.getPointAt(u), t = L.curve.getTangentAt(u);
      splices.push({ p, yaw: Math.atan2(t.x, t.z) });
    }
  }
  let spliceMesh = null;
  if (splices.length) {
    const g = api.bake([
      P(box(1.9, 1.7, 3.0), C.mid, 0, 0, 0), P(box(1.96, 0.5, 0.5), C.cobalt, 0, 0, 0), // body + cobalt band
      P(box(2.0, 0.16, 3.1), C.ink2, 0, 0.9, 0), // lid seam
      P(box(0.9, 0.5, 0.7), C.line, 0, -1.05, 0), // clamp onto the pole top
    ]);
    geos.push(g);
    spliceMesh = new THREE.InstancedMesh(g, api.matV, splices.length);
    splices.forEach((s, i) => {
      _q.setFromAxisAngle(UP, s.yaw); _m.compose(s.p, _q, _s.set(1, 1, 1)); spliceMesh.setMatrixAt(i, _m);
    });
    if (spliceMesh.computeBoundingSphere) spliceMesh.computeBoundingSphere();
    spliceMesh.matrixAutoUpdate = false;
    add(spliceMesh);
  }

  // ---------- glow instances: relay LEDs (one per link landing at a relay) + beacon rings (both ends of each link) ----------
  const leds = [];   // { link, pos, quat }
  const beacons = []; // { link, pos, phase }
  const relays = []; // { id, links:[L], lab }

  // ---------- 1b. trusted relay racks ----------
  for (const id of RELAYS) {
    const st = stById[id]; if (!st) continue;
    const here = api.links.filter((L) => L.from === id || L.to === id);
    if (!here.length) continue;
    const L0 = here[0], end0 = L0.to === id ? 1 : 0;
    const term = endPoint(L0, end0, new THREE.Vector3());
    const out = outDir(L0, end0, new THREE.Vector3());
    // front of the rack faces the campus centre (z towards 0)
    const fz = st.pos.z > 0 ? -1 : 1;
    const base = new THREE.Vector3(term.x + out.x * 2.6, 0, term.z + fz * 3.6);
    const yaw = fz > 0 ? 0 : Math.PI; // local +z = front
    const rot = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    const loc = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(rot).add(base);
    const part = (g, col, x, y, z) => { const w = loc(x, y, z); return P(g, col, w.x, w.y, w.z, 0, yaw, 0); };
    statics.push(
      part(box(2.6, 0.25, 1.8), C.ink2, 0, 0.125, 0),          // plinth
      part(box(2.2, 3.4, 1.4), C.line, 0, 1.95, 0),            // cabinet
      part(box(2.3, 0.14, 1.5), C.ink2, 0, 3.7, 0),            // roof
      part(box(1.9, 0.5, 0.06), C.ink, 0, 3.0, 0.72),          // patch panel strip
      part(box(1.9, 0.42, 0.06), C.white, 0, 2.35, 0.72),      // LED plate
      part(box(1.9, 0.9, 0.06), C.ink2, 0, 1.45, 0.72),        // key-store / KMS unit
      part(box(1.9, 0.08, 0.08), C.cobalt, 0, 1.0, 0.74),      // cobalt trim
    );
    for (let k = 0; k < 6; k++) statics.push(part(box(0.18, 0.16, 0.04), C.grey, -0.75 + k * 0.3, 3.0, 0.76)); // ports
    // patch cords: rack top to each terminal cabinet's fibre entry
    const top = loc(0, 3.4, -0.4);
    for (const L of here) {
      const e = L.to === id ? 1 : 0;
      const t = endPoint(L, e, new THREE.Vector3());
      const mid = new THREE.Vector3((top.x + t.x) / 2, Math.max(top.y, t.y) + 0.8, (top.z + t.z) / 2);
      statics.push(rod(top, mid, 0.07, C.cobalt, 5), rod(mid, t, 0.07, C.cobalt, 5));
    }
    // one status LED per link, on the LED plate
    here.forEach((L, k) => {
      const x = here.length === 1 ? 0 : -0.55 + (1.1 * k) / (here.length - 1);
      leds.push({ link: L, pos: loc(x, 2.35, 0.77), quat: rot.clone() });
    });
    const lab = label(360, 150, 0.05);
    lab.sp.position.copy(loc(0, 4.6, 0)); lab.sp.visible = false; add(lab.sp); // shown only when a link here is not secure
    relays.push({ id, links: here, lab });
  }

  // ---------- 2. key-rate beacon masts at both ends of each link ----------
  for (const L of api.links) {
    for (const end of [0, 1]) {
      const t = endPoint(L, end, new THREE.Vector3());
      const out = outDir(L, end, new THREE.Vector3());
      const side = new THREE.Vector3(-out.z, 0, out.x);
      const p = new THREE.Vector3(t.x + out.x * 1.2 + side.x * 2.2, 0, t.z + out.z * 1.2 + side.z * 2.2);
      statics.push(P(cyl(0.12, 5.4, 6), C.grey, p.x, 2.7, p.z), P(cyl(0.34, 0.5, 10), C.ink2, p.x, 5.55, p.z), P(cyl(0.22, 0.3, 10), C.white, p.x, 5.95, p.z));
      beacons.push({ link: L, pos: new THREE.Vector3(p.x, 5.9, p.z), phase: (L.index * 0.37 + end * 0.5) % 1 });
    }
  }
  let staticMesh = null;
  if (statics.length) {
    const g = api.bake(statics); geos.push(g);
    staticMesh = new THREE.Mesh(g, api.matV); staticMesh.matrixAutoUpdate = false; add(staticMesh);
  }

  // one InstancedMesh for LEDs and beacon rings (flat ring, colour per instance)
  const glowGeo = new THREE.RingGeometry(0.62, 1, 20); geos.push(glowGeo);
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }); mats.push(glowMat);
  const nGlow = leds.length + beacons.length;
  const glow = new THREE.InstancedMesh(glowGeo, glowMat, Math.max(1, nGlow));
  glow.count = nGlow; glow.frustumCulled = false; glow.matrixAutoUpdate = false;
  if (glow.instanceMatrix.setUsage) glow.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const LED_R = 0.2, RING_R = 0.55, RING_GROW = 1.6;
  const flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  leds.forEach((l, i) => { _m.compose(l.pos, l.quat, _s.set(LED_R, LED_R, LED_R)); glow.setMatrixAt(i, _m); glow.setColorAt(i, _c.setHex(C.dim)); });
  function setRing(j, scale, colHex, mix) {
    const b = beacons[j];
    _m.compose(b.pos, flat, _s.set(scale, scale, scale)); glow.setMatrixAt(leds.length + j, _m);
    _c.setHex(colHex); if (mix > 0) _c.lerp(_c2.setHex(C.paper), mix);
    glow.setColorAt(leds.length + j, _c);
  }
  beacons.forEach((b, j) => setRing(j, RING_R, C.dim, 0));
  if (glow.instanceColor && glow.instanceColor.setUsage) glow.instanceColor.setUsage(THREE.DynamicDrawUsage);
  add(glow);

  // modelled secret-key rate -> pulse frequency (Hz). Log mapping, simulation: not real time.
  function pulseHz(L) {
    const s = L.state || {}, r = s.rate;
    if (!r || s.status === 'aborted' || !(r.secret > 0)) return 0;
    return Math.min(3.5, Math.max(0.4, 0.4 + 0.5 * Math.log10(1 + r.secret / 1e3)));
  }
  const ringCol = (L) => (pulseHz(L) > 0 ? (STATUS_COL[L.state.status] ?? C.grey) : C.dim);

  // ---------- 3. Eve's clamp-on tap (intercept-resend), one instance per link, hidden unless Eve is on ----------
  // local frame: z along the fibre, x to the side, y up
  const eveGeo = api.bake([
    P(cyl(1.15, 2.6, 12), C.eve, 0, 0, 0, Math.PI / 2, 0, 0),           // clamp body around the fibre
    P(cyl(1.3, 0.35, 12), C.ink2, 0, 0, -1.2, Math.PI / 2, 0, 0),       // clamp collars
    P(cyl(1.3, 0.35, 12), C.ink2, 0, 0, 1.2, Math.PI / 2, 0, 0),
    P(box(0.5, 0.5, 1.6), C.ink, 1.25, 0, 0),                           // hinge / bolt block
    P(cyl(0.09, 1.4, 6), C.eve, 1.9, -0.55, 0, 0, 0, Math.PI / 2 - 0.5), // tapped fibre lead
    P(cyl(0.09, 1.2, 6), C.eve, 2.55, -1.55, 0),
    P(box(1.5, 1.0, 1.2), C.ink2, 2.55, -2.6, -0.7),                    // detector (intercept)
    P(box(1.52, 0.18, 1.22), C.eve, 2.55, -2.2, -0.7),
    P(box(1.5, 1.0, 1.2), C.white, 2.55, -2.6, 0.7),                    // laser (resend)
    P(box(1.52, 0.18, 1.22), C.eve, 2.55, -2.2, 0.7),
    P(cyl(0.18, 0.3, 8), C.ink, 2.55, -2.6, 1.4, Math.PI / 2, 0, 0),    // laser aperture
    P(cyl(0.05, 3.2, 5), C.eve, 0, 2.75, 0),                            // label stalk
  ]);
  geos.push(eveGeo);
  const eveMesh = new THREE.InstancedMesh(eveGeo, api.matV, api.links.length);
  eveMesh.frustumCulled = false; eveMesh.matrixAutoUpdate = false;
  const eveShow = [], ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  const eveLabs = [];
  for (const L of api.links) {
    const p = api.lutAt(L.lut, EVE_U, new THREE.Vector3());
    const z = api.lutDir(L.lut, EVE_U, new THREE.Vector3());
    const x = new THREE.Vector3().crossVectors(UP, z); if (x.lengthSq() < 1e-6) x.set(1, 0, 0); x.normalize();
    const y = new THREE.Vector3().crossVectors(z, x).normalize();
    eveShow.push(new THREE.Matrix4().makeBasis(x, y, z).setPosition(p));
    eveMesh.setMatrixAt(L.index, ZERO);
    const lab = label(400, 128, 0.048);
    lab.sp.position.set(p.x, p.y + 4.4, p.z); lab.sp.visible = false; add(lab.sp);
    eveLabs.push(lab);
  }
  add(eveMesh);

  // ---------- canvas drawing (only when the text changes) ----------
  function panel(ctx, w, h, stroke) {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = stroke; ctx.lineWidth = 3;
    roundRect(ctx, 3, 3, w - 6, h - 6, 14); ctx.fill(); ctx.stroke();
  }
  const statusHex = (s) => (s === 'ok' ? HEX.ok : s === 'aborted' ? HEX.bad : s === 'warn' ? HEX.warn : HEX.cap);
  function drawRelay(R) {
    R.lab.sp.visible = R.links.some((L) => L.state && (L.state.status === 'aborted' || L.state.status === 'warn' || L.eve));
    const rows = R.links.map((L) => [L.id, L.state.status || 'idle']);
    const key = rows.map((r) => r.join(':')).join('|');
    if (key === R.lab.key) return false;
    R.lab.key = key;
    const { ctx, w, h } = R.lab;
    panel(ctx, w, h, HEX.line);
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.fillStyle = HEX.cobalt; ctx.font = `600 30px ${FONT}`; ctx.fillText('Trusted relay', 22, 34);
    ctx.fillStyle = HEX.cap; ctx.font = `500 18px ${FONT}`; ctx.fillText('patch panel, key store', 212, 36);
    rows.forEach(([id, s], k) => {
      const y = 76 + k * 34;
      ctx.fillStyle = statusHex(s); ctx.beginPath(); ctx.arc(32, y, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = HEX.ink; ctx.font = `600 24px ${MONO}`; ctx.fillText(id, 52, y);
      ctx.fillStyle = statusHex(s); ctx.font = `600 24px ${FONT}`; ctx.fillText(WORD[s] || s, 106, y);
    });
    R.lab.tex.needsUpdate = true;
    return true;
  }
  function drawEve(L) {
    const lab = eveLabs[L.index], s = L.state || {};
    const q = typeof s.qber === 'number' ? `QBER ${(s.qber * 100).toFixed(1)}%` : 'QBER –';
    const word = WORD[s.status] || s.status || 'idle';
    const key = `${q}|${word}`;
    if (key === lab.key) return false;
    lab.key = key;
    const { ctx, w, h } = lab;
    panel(ctx, w, h, HEX.eve);
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.fillStyle = HEX.eve; ctx.font = `600 28px ${FONT}`; ctx.fillText('Eve: intercept-resend', 22, 38);
    ctx.fillStyle = HEX.ink; ctx.font = `600 26px ${MONO}`; ctx.fillText(q, 22, 88);
    ctx.fillStyle = statusHex(s.status); ctx.font = `600 22px ${FONT}`; ctx.fillText(word, 236, 88);
    lab.tex.needsUpdate = true;
    return true;
  }

  // ---------- state application ----------
  const steady = () => !api.ambient() || api.reduced();
  function applyLink(L) {
    for (let i = 0; i < leds.length; i++) if (leds[i].link === L) glow.setColorAt(i, _c.setHex(STATUS_COL[L.state.status] ?? C.grey));
    if (steady()) for (let j = 0; j < beacons.length; j++) if (beacons[j].link === L) setRing(j, RING_R, ringCol(L), 0);
    const on = !!L.eve;
    eveMesh.setMatrixAt(L.index, on ? eveShow[L.index] : ZERO);
    eveLabs[L.index].sp.visible = on;
    if (on) drawEve(L);
  }
  function onLinkState(i) {
    if (i >= 0 && api.links[i]) applyLink(api.links[i]); else for (const L of api.links) applyLink(L);
    for (const R of relays) drawRelay(R);
    glow.instanceMatrix.needsUpdate = true; if (glow.instanceColor) glow.instanceColor.needsUpdate = true;
    eveMesh.instanceMatrix.needsUpdate = true;
    api.invalidate();
  }
  for (const R of relays) drawRelay(R);

  let wasSteady = true;
  function update(now, dt) {
    if (api.reduced()) {
      if (!wasSteady) { for (let j = 0; j < beacons.length; j++) setRing(j, RING_R, ringCol(beacons[j].link), 0); glow.instanceMatrix.needsUpdate = true; if (glow.instanceColor) glow.instanceColor.needsUpdate = true; wasSteady = true; }
      return;
    }
    wasSteady = false;
    const step = Math.min(0.1, Math.max(0, dt || 0));
    for (let j = 0; j < beacons.length; j++) {
      const b = beacons[j], f = pulseHz(b.link);
      if (f <= 0) { setRing(j, RING_R, C.dim, 0); continue; }
      b.phase = (b.phase + f * step) % 1; // pulse rate follows the modelled secret-key rate (log scale, simulation)
      setRing(j, RING_R * (1 + RING_GROW * b.phase), ringCol(b.link), b.phase * 0.85);
    }
    glow.instanceMatrix.needsUpdate = true; if (glow.instanceColor) glow.instanceColor.needsUpdate = true;
  }

  function dispose() {
    for (const o of added) scene.remove(o);
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
    for (const t of texs) t.dispose();
    if (spliceMesh && spliceMesh.dispose) spliceMesh.dispose();
    if (glow.dispose) glow.dispose();
    if (eveMesh.dispose) eveMesh.dispose();
    added.length = 0;
  }

  return { name: 'network', update, onLinkState, dispose };
}
