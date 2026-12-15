/*
 * hero3d.js — first-screen 3D hero for the QKD story page.
 *
 * A laser emits single photons. Alice's polariser disc turns to each photon's
 * BB84 state, an optional Eve tap intercepts and resends, and Bob's analyser
 * sends each photon to detector D0 or D1. Every state and every click comes
 * from window.QKD.measure() on a seeded QKD.mulberry32 stream, so the counter
 * in the overlay is an honest BB84 tally (incl. sifted QBER).
 *
 * Performance: one renderer, InstancedMesh pools, DPR <= 1.5, paused when the
 * hero is off-screen or the tab is hidden, ~17-19 draw calls.
 * prefers-reduced-motion: one static frame. No WebGL / no QKD: static SVG.
 */

const INK = '#111318', COBALT = '#1f45d6', VERM = '#d9401e', GREY = '#9aa0ab', LIGHT = '#c9ccd4';
const POOL = 200;
const SEED = 20261215;
// Beam positions along the rig's local x axis.
const X_LASER = -4.2, X_POL = -2.75, X_EVE = -0.7, X_BOB = 1.35, X_DET = 2.55, Y_DET = 0.72;
const SPEED = 3.2, EMIT_EVERY = 0.55;

const SVG_NS = 'http://www.w3.org/2000/svg';

function hostHeight(host) {
  return host.clientHeight > 40 ? host.clientHeight : Math.max(320, Math.round(window.innerHeight * 0.55));
}

/* ---------------- static SVG fallback ---------------- */
function drawFallback(host) {
  const old = host.querySelector('svg[data-hero3d-fallback]');
  if (old) return old;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 640 300');
  svg.setAttribute('data-hero3d-fallback', '');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Single photons travel from a laser through a polariser to two detectors; a Bloch sphere shows the four BB84 states.');
  svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
  const t = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${o.fs || 13}" fill="${o.fill || INK}" text-anchor="${o.a || 'middle'}" font-family="system-ui,sans-serif">${s}</text>`;
  const arrow = (x2, y2, col, w) => `<line x1="500" y1="150" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="${w}" marker-end="url(#h3a)"/>`;
  svg.innerHTML =
    `<defs><marker id="h3a" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0L10,5L0,10z" fill="context-stroke"/></marker></defs>` +
    `<rect x="20" y="132" width="56" height="36" rx="5" fill="${INK}"/>` + t(48, 190, 'laser', { fs: 11, fill: GREY }) +
    `<line x1="76" y1="150" x2="330" y2="150" stroke="${LIGHT}" stroke-width="2" stroke-dasharray="3 5"/>` +
    `<ellipse cx="140" cy="150" rx="16" ry="40" fill="none" stroke="${COBALT}" stroke-width="4"/>` + t(140, 210, 'polariser', { fs: 11, fill: GREY }) +
    [100, 170, 225, 285].map((x, i) => `<circle cx="${x}" cy="150" r="5" fill="${i ? COBALT : GREY}" opacity="${i ? 0.9 : 0.6}"/>`).join('') +
    `<rect x="300" y="134" width="32" height="32" fill="${COBALT}" opacity=".18" stroke="${COBALT}"/>` +
    `<rect x="356" y="98" width="30" height="26" rx="4" fill="${LIGHT}"/>` + t(371, 92, 'D0', { fs: 11 }) +
    `<rect x="356" y="176" width="30" height="26" rx="4" fill="${LIGHT}"/>` + t(371, 218, 'D1', { fs: 11 }) +
    `<line x1="332" y1="150" x2="356" y2="111" stroke="${LIGHT}" stroke-width="2"/><line x1="332" y1="150" x2="356" y2="189" stroke="${LIGHT}" stroke-width="2"/>` +
    `<circle cx="500" cy="150" r="90" fill="${COBALT}" fill-opacity=".04" stroke="${GREY}"/>` +
    `<ellipse cx="500" cy="150" rx="90" ry="24" fill="none" stroke="${GREY}" stroke-dasharray="3 4"/>` +
    arrow(500, 66, COBALT, 3) + arrow(500, 234, GREY, 2) + arrow(584, 150, GREY, 2) + arrow(416, 150, GREY, 2) +
    t(500, 54, '|0⟩', { fs: 15, fill: COBALT }) + t(500, 258, '|1⟩') + t(604, 155, '|+⟩', { a: 'start' }) + t(396, 155, '|−⟩', { a: 'end' });
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  if (host.clientHeight < 40) host.style.minHeight = 'max(320px, 55vh)';
  host.appendChild(svg);
  return svg;
}

function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch (e) { return false; }
}

/* ---------------- canvas textures ---------------- */
function textCanvas(text, { w = 256, h = 128, font = '600 72px ui-sans-serif, system-ui, "Segoe UI Symbol", sans-serif', color = '#ffffff' } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.font = font; g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, w / 2, h / 2 + 4);
  return c;
}

function haloCanvas() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  gr.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return c;
}

/** Polariser face: ticks + labels for 0/45/90/135 and a faint grid. Drawn once. */
function discCanvas() {
  const S = 512, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d'), m = S / 2;
  g.fillStyle = 'rgba(31,69,214,0.07)';
  g.beginPath(); g.arc(m, m, m - 6, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(31,69,214,0.18)'; g.lineWidth = 2;
  for (let k = -3; k <= 3; k++) { g.beginPath(); g.moveTo(m - 200, m + k * 44); g.lineTo(m + 200, m + k * 44); g.stroke(); }
  // transmission axis
  g.strokeStyle = COBALT; g.lineWidth = 7;
  g.beginPath(); g.moveTo(m - 214, m); g.lineTo(m + 214, m); g.stroke();
  g.font = '600 38px ui-sans-serif, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  [0, 45, 90, 135].forEach((d) => {
    for (const s of [0, 180]) {
      const a = (d + s) * Math.PI / 180, ca = Math.cos(a), sa = -Math.sin(a);
      g.strokeStyle = INK; g.lineWidth = 6;
      g.beginPath(); g.moveTo(m + ca * 214, m + sa * 214); g.lineTo(m + ca * 246, m + sa * 246); g.stroke();
      if (!s) { g.fillStyle = INK; g.fillText(d + '°', m + ca * 168, m + sa * 168); }
    }
  });
  return c;
}

/** Two-cell label strip for the detectors (one draw call). */
function detLabelCanvas() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const g = c.getContext('2d');
  g.font = '700 54px ui-sans-serif, system-ui, sans-serif'; g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('D0', 64, 64); g.fillText('D1', 64, 192);
  return c;
}

/* ---------------- main ---------------- */
async function mount(host) {
  if (!host || host.__hero3d) return;
  host.__hero3d = true;
  const fallback = drawFallback(host);
  const Q = window.QKD;
  if (!Q || typeof Q.measure !== 'function' || typeof Q.mulberry32 !== 'function' || !hasWebGL()) return;

  let THREE;
  try { THREE = await import('three'); } catch (e) { return; }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (e) { return; }
  try { build(THREE, host, renderer, Q, fallback); } catch (e) {
    try { renderer.dispose(); } catch (_) { /* ignore */ }
    if (renderer.domElement.parentNode) renderer.domElement.remove();
    if (!fallback.isConnected) host.appendChild(fallback);
    if (window.console) console.warn('hero3d fallback:', e);
  }
}

function build(THREE, host, renderer, Q, fallback) {
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DEG = Q.DEG || Math.PI / 180;
  const col = (hex) => new THREE.Color(hex);
  const cInk = col(INK), cCob = col(COBALT), cVer = col(VERM), cGrey = col(GREY), cLight = col(LIGHT);

  /* renderer + canvas */
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setClearColor(0xffffff, 0);
  const canvas = renderer.domElement;
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:pan-y';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Animated BB84 demo: single photons are polarised by Alice, optionally intercepted by Eve, and detected by Bob at D0 or D1. A Bloch sphere highlights the current photon state.');
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  if (host.clientHeight < 40) host.style.minHeight = 'max(320px, 55vh)';

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 2, 0.1, 100);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd6d9e2, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4);
  sun.position.set(3, 6, 8); scene.add(sun);

  /* ---------- beam rig (rotated so the polariser faces the camera a bit) ---------- */
  const rig = new THREE.Group();
  rig.rotation.y = -0.5;
  scene.add(rig);

  // laser body
  const laser = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.5, 0.5),
    new THREE.MeshStandardMaterial({ color: INK, roughness: 0.45, metalness: 0.3 }));
  laser.position.set(X_LASER - 0.55, 0, 0);
  rig.add(laser);

  // faint beam path: main line + both detector branches (one LineSegments)
  const beamGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(X_LASER, 0, 0), new THREE.Vector3(X_BOB, 0, 0),
    new THREE.Vector3(X_BOB, 0, 0), new THREE.Vector3(X_DET, Y_DET, 0),
    new THREE.Vector3(X_BOB, 0, 0), new THREE.Vector3(X_DET, -Y_DET, 0),
  ]);
  const beam = new THREE.LineSegments(beamGeo, new THREE.LineBasicMaterial({ color: LIGHT, transparent: true, opacity: 0.9 }));
  rig.add(beam);

  // Alice's polariser: cobalt rim + textured face, rotating about the beam axis
  const pol = new THREE.Group();
  pol.position.x = X_POL;
  pol.rotation.y = Math.PI / 2; // face +x (local z -> rig x)
  rig.add(pol);
  const polSpin = new THREE.Group();
  pol.add(polSpin);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.86, 0.05, 10, 64),
    new THREE.MeshStandardMaterial({ color: COBALT, roughness: 0.35, metalness: 0.4 }));
  pol.add(rim);
  const discTex = new THREE.CanvasTexture(discCanvas());
  discTex.colorSpace = THREE.SRGBColorSpace;
  discTex.anisotropy = 4;
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.84, 48),
    new THREE.MeshBasicMaterial({ map: discTex, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
  polSpin.add(disc);

  // Eve's tap (hidden unless toggled)
  const eveGroup = new THREE.Group();
  eveGroup.position.x = X_EVE;
  eveGroup.visible = false;
  rig.add(eveGroup);
  const eveRing = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.06, 8, 40),
    new THREE.MeshStandardMaterial({ color: VERM, roughness: 0.4, emissive: VERM, emissiveIntensity: 0.15 }));
  eveRing.rotation.y = Math.PI / 2;
  eveGroup.add(eveRing);
  const eveTex = new THREE.CanvasTexture(textCanvas('Eve', { font: '700 70px ui-sans-serif, system-ui, sans-serif' }));
  eveTex.colorSpace = THREE.SRGBColorSpace;
  const eveLabel = new THREE.Sprite(new THREE.SpriteMaterial({ map: eveTex, color: VERM, depthWrite: false }));
  eveLabel.scale.set(0.8, 0.4, 1); eveLabel.position.set(0, 0.68, 0);
  eveGroup.add(eveLabel);

  // Bob's analyser cube (rotates to his basis)
  const pbs = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5),
    new THREE.MeshStandardMaterial({ color: COBALT, transparent: true, opacity: 0.22, roughness: 0.1, metalness: 0.1, depthWrite: false }));
  pbs.position.x = X_BOB;
  rig.add(pbs);

  // detectors D0 / D1 (one InstancedMesh, colour flashes per click)
  const det = new THREE.InstancedMesh(new THREE.BoxGeometry(0.42, 0.42, 0.42),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.15 }), 2);
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < 2; i++) {
    m4.makeTranslation(X_DET + 0.18, i ? -Y_DET : Y_DET, 0);
    det.setMatrixAt(i, m4); det.setColorAt(i, cLight);
  }
  rig.add(det);
  const detFlash = [0, 0], detFlashCol = [cCob.clone(), cCob.clone()];
  const detLabTex = new THREE.CanvasTexture(detLabelCanvas());
  detLabTex.colorSpace = THREE.SRGBColorSpace;
  const detLab = new THREE.Sprite(new THREE.SpriteMaterial({ map: detLabTex, depthWrite: false }));
  detLab.position.set(X_DET + 0.78, 0, 0);
  // stretch so D0/D1 cells sit at the detector heights
  detLab.scale.y = Y_DET * 4; detLab.scale.x = detLab.scale.y * 0.5;
  rig.add(detLab);

  /* ---------- Bloch sphere ---------- */
  const bloch = new THREE.Group();
  scene.add(bloch);
  const R = 1.12;
  const blochTilt = new THREE.Group();
  blochTilt.rotation.set(0.22, -0.55, 0);
  bloch.add(blochTilt);
  const shell = new THREE.Mesh(new THREE.SphereGeometry(R, 28, 18),
    new THREE.MeshStandardMaterial({ color: COBALT, transparent: true, opacity: 0.06, roughness: 0.2, depthWrite: false }));
  blochTilt.add(shell);
  {
    const pts = [], N = 72;
    const ring = (f) => { for (let i = 0; i < N; i++) { pts.push(f(i / N * Math.PI * 2), f((i + 1) / N * Math.PI * 2)); } };
    ring((a) => new THREE.Vector3(Math.cos(a) * R, 0, Math.sin(a) * R)); // equator
    ring((a) => new THREE.Vector3(Math.cos(a) * R, Math.sin(a) * R, 0)); // X-Z meridian
    ring((a) => new THREE.Vector3(0, Math.sin(a) * R, Math.cos(a) * R)); // Y-Z meridian
    pts.push(new THREE.Vector3(-R * 1.08, 0, 0), new THREE.Vector3(R * 1.08, 0, 0),
      new THREE.Vector3(0, -R * 1.08, 0), new THREE.Vector3(0, R * 1.08, 0),
      new THREE.Vector3(0, 0, -R * 1.08), new THREE.Vector3(0, 0, R * 1.08));
    const wire = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: GREY, transparent: true, opacity: 0.55 }));
    blochTilt.add(wire);
  }
  // state arrows: |0> +y, |1> -y, |+> +x, |-> -x  (polarisation 0/90/45/135 deg)
  const STATES = [
    { deg: 0, ket: '|0⟩', dir: new THREE.Vector3(0, 1, 0) },
    { deg: 90, ket: '|1⟩', dir: new THREE.Vector3(0, -1, 0) },
    { deg: 45, ket: '|+⟩', dir: new THREE.Vector3(1, 0, 0) },
    { deg: 135, ket: '|−⟩', dir: new THREE.Vector3(-1, 0, 0) },
  ];
  const shaftGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 8); shaftGeo.translate(0, 0.5, 0);
  const coneGeo = new THREE.ConeGeometry(0.075, 0.2, 14); coneGeo.translate(0, -0.1, 0);
  const arrowMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
  const shafts = new THREE.InstancedMesh(shaftGeo, arrowMat, 4);
  const cones = new THREE.InstancedMesh(coneGeo, arrowMat, 4);
  blochTilt.add(shafts, cones);
  const labels = STATES.map((s) => {
    const tex = new THREE.CanvasTexture(textCanvas(s.ket));
    tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: GREY, depthWrite: false, depthTest: false }));
    sp.scale.set(0.62, 0.31, 1);
    sp.position.copy(s.dir).multiplyScalar(R + 0.36);
    sp.renderOrder = 2;
    blochTilt.add(sp);
    return sp;
  });
  const arrowW = [0, 0, 0, 0]; // highlight weights (animated)
  let hiIdx = 0, hiCol = cCob;
  const qA = new THREE.Quaternion(), vUp = new THREE.Vector3(0, 1, 0), vS = new THREE.Vector3(), vP = new THREE.Vector3(), tmpC = new THREE.Color();
  function layoutArrows() {
    for (let i = 0; i < 4; i++) {
      const w = arrowW[i], s = STATES[i];
      qA.setFromUnitVectors(vUp, s.dir);
      const thick = 1 + w * 0.9;
      m4.compose(vP.set(0, 0, 0), qA, vS.set(thick, R, thick)); shafts.setMatrixAt(i, m4);
      m4.compose(vP.copy(s.dir).multiplyScalar(R + 0.02), qA, vS.set(1 + w * 0.4, 1 + w * 0.4, 1 + w * 0.4)); cones.setMatrixAt(i, m4);
      tmpC.copy(cGrey).lerp(hiCol, w);
      shafts.setColorAt(i, tmpC); cones.setColorAt(i, tmpC);
      labels[i].material.color.copy(cGrey).lerp(hiCol, w);
      labels[i].material.opacity = 0.75 + 0.25 * w;
      const ls = 0.62 * (1 + 0.25 * w); labels[i].scale.set(ls, ls / 2, 1);
    }
    shafts.instanceMatrix.needsUpdate = cones.instanceMatrix.needsUpdate = true;
    shafts.instanceColor.needsUpdate = cones.instanceColor.needsUpdate = true;
  }
  const stateIndex = (phi) => {
    const d = Math.round(((phi / DEG) % 180 + 180) % 180);
    return d === 0 || d === 180 ? 0 : d === 90 ? 1 : d === 45 ? 2 : 3;
  };

  /* ---------- photons (InstancedMesh core + billboard halo) ---------- */
  const core = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 14, 10),
    new THREE.MeshBasicMaterial({ color: 0xffffff }), POOL);
  const haloTex = new THREE.CanvasTexture(haloCanvas());
  // On a white page additive blending is invisible, so the "bloom" halo is a soft alpha sprite.
  const halo = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.62, 0.62),
    new THREE.MeshBasicMaterial({ map: haloTex, transparent: true, depthWrite: false, opacity: 0.85 }), POOL);
  core.frustumCulled = halo.frustumCulled = false;
  core.count = halo.count = 0;
  for (let i = 0; i < POOL; i++) { core.setColorAt(i, cGrey); halo.setColorAt(i, cGrey); }
  scene.add(halo, core);

  const P = []; // active photons
  const free = [];
  for (let i = POOL - 1; i >= 0; i--) free.push({ x: 0, y: 0, stage: 0, phi: 0, a: 0, ab: 0, bb: 0, tainted: false, out: 0, t: 0 });

  /* ---------- honest QKD stream ---------- */
  let rng = Q.mulberry32(SEED);
  const coin = () => (rng() < 0.5 ? 0 : 1);
  const stats = { n: 0, d0: 0, d1: 0, sift: 0, err: 0 };
  let eveOn = false;

  function newPhoton() {
    const p = free.pop();
    if (!p) return null;
    p.a = coin(); p.ab = coin(); p.bb = coin();
    p.phi = (p.ab * 45 + p.a * 90) * DEG; // Alice: bit + basis -> polarisation
    p.x = X_LASER; p.y = 0; p.stage = 0; p.tainted = false; p.out = 0; p.t = 0;
    P.push(p);
    return p;
  }
  // Eve: intercept-resend in a random basis (same physics as QKD.bb84)
  function eveTap(p) {
    const m = Q.measure(p.phi, coin() * 45 * DEG, rng);
    p.phi = m.phi; p.tainted = true;
  }
  // Bob: measure in his basis; result picks the detector
  function bobMeasure(p) {
    const m = Q.measure(p.phi, p.bb * 45 * DEG, rng);
    p.out = m.out; p.phi = m.phi;
    stats.n++; if (m.out) stats.d1++; else stats.d0++;
    if (p.ab === p.bb) { stats.sift++; if (m.out !== p.a) stats.err++; }
  }

  /* ---------- DOM overlay ---------- */
  const ui = document.createElement('div');
  ui.style.cssText = 'position:absolute;left:12px;right:12px;bottom:10px;display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;pointer-events:none;font:12px/1.35 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:' + INK;
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.setAttribute('aria-pressed', 'false');
  chip.style.cssText = 'pointer-events:auto;cursor:pointer;font:inherit;font-weight:600;padding:4px 10px;border-radius:999px;border:1.5px solid ' + VERM + ';background:#fff;color:' + VERM;
  const count = document.createElement('span');
  count.style.cssText = 'background:rgba(255,255,255,.82);padding:3px 8px;border-radius:6px;font-variant-numeric:tabular-nums';
  ui.append(chip, count);
  host.append(canvas, ui);
  if (fallback && fallback.isConnected) fallback.remove();

  const pct = (a, b) => (b ? (100 * a / b).toFixed(0) + '%' : '–');
  function renderUI() {
    chip.textContent = eveOn ? 'Eve: on' : 'Eve: off';
    chip.style.background = eveOn ? VERM : '#fff';
    chip.style.color = eveOn ? '#fff' : VERM;
    chip.setAttribute('aria-pressed', String(eveOn));
    count.textContent = `photons ${stats.n} · detector 0: ${stats.d0} · 1: ${stats.d1} · sifted ${stats.sift} · QBER ${pct(stats.err, stats.sift)}`;
  }

  /* ---------- per-frame photon matrices ---------- */
  const lp = new THREE.Vector3(), wp = new THREE.Vector3(), pq = new THREE.Quaternion(), pdir = new THREE.Vector3(), sc = new THREE.Vector3();
  const rigQ = new THREE.Quaternion();
  function writePhotons() {
    rig.updateMatrixWorld();
    rigQ.setFromRotationMatrix(rig.matrixWorld);
    let k = 0;
    for (const p of P) {
      lp.set(p.x, p.y, 0); wp.copy(lp).applyMatrix4(rig.matrixWorld);
      const c = p.stage === 0 ? cGrey : p.tainted ? cVer : cCob;
      if (p.stage === 0) { pq.identity(); sc.set(1, 1, 1); }
      else { // elongate along the polarisation direction (perpendicular to the beam)
        pdir.set(0, Math.sin(p.phi), Math.cos(p.phi)).applyQuaternion(rigQ);
        pq.setFromUnitVectors(vUp, pdir); sc.set(0.9, 1.9, 0.9);
      }
      const fade = p.stage === 3 ? Math.max(0, 1 - p.t / 0.25) : 1;
      sc.multiplyScalar(fade);
      m4.compose(wp, pq, sc); core.setMatrixAt(k, m4); core.setColorAt(k, c);
      sc.set(fade, fade, fade);
      m4.compose(wp, camera.quaternion, sc); halo.setMatrixAt(k, m4); halo.setColorAt(k, c);
      k++;
    }
    core.count = halo.count = k;
    core.instanceMatrix.needsUpdate = halo.instanceMatrix.needsUpdate = true;
    if (core.instanceColor) core.instanceColor.needsUpdate = true;
    if (halo.instanceColor) halo.instanceColor.needsUpdate = true;
  }

  /* ---------- simulation step ---------- */
  let emitT = 0, polAngle = 0, pbsAngle = 0;
  const highlight = (p) => { hiIdx = stateIndex(p.phi); hiCol = p.tainted ? cVer : cCob; };

  function step(dt) {
    emitT -= dt;
    if (emitT <= 0) { emitT += EMIT_EVERY; newPhoton(); }
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      if (p.stage < 2) {
        const nx = p.x + SPEED * dt;
        if (p.stage === 0 && nx >= X_POL) { p.stage = 1; highlight(p); }
        if (p.stage === 1 && eveOn && p.x < X_EVE && nx >= X_EVE) { eveTap(p); highlight(p); }
        if (nx >= X_BOB) { bobMeasure(p); p.stage = 2; p.x = X_BOB; renderUI(); }
        else p.x = nx;
      } else if (p.stage === 2) {
        const ty = p.out ? -Y_DET : Y_DET, dx = X_DET - X_BOB, len = Math.hypot(dx, ty);
        p.x += SPEED * dt * dx / len; p.y += SPEED * dt * ty / len;
        if (p.x >= X_DET) {
          p.x = X_DET; p.y = ty; p.stage = 3; p.t = 0;
          detFlash[p.out] = 1; detFlashCol[p.out].copy(p.tainted ? cVer : cCob);
        }
      } else {
        p.t += dt;
        if (p.t > 0.25) { P.splice(i, 1); free.push(p); }
      }
    }
    // Alice's disc turns to the next photon still to reach it; Bob's cube to the next one to reach him.
    const nextA = P.find((p) => p.stage === 0), nextB = P.find((p) => p.stage === 1);
    if (nextA) polAngle = approachAngle(polAngle, nextA.phi, dt * 9);
    if (nextB) pbsAngle = approachAngle(pbsAngle, nextB.bb * 45 * DEG, dt * 9);
    polSpin.rotation.z = polAngle;
    pbs.rotation.x = pbsAngle;
    for (let i = 0; i < 4; i++) arrowW[i] += ((i === hiIdx ? 1 : 0) - arrowW[i]) * Math.min(1, dt * 8);
    for (let i = 0; i < 2; i++) {
      detFlash[i] = Math.max(0, detFlash[i] - dt * 2.2);
      det.setColorAt(i, tmpC.copy(cLight).lerp(detFlashCol[i], detFlash[i]));
    }
    det.instanceColor.needsUpdate = true;
    layoutArrows();
  }
  // polarisation is mod 180 deg: turn the short way
  function approachAngle(cur, target, k) {
    let d = target - cur;
    d = ((d + Math.PI / 2) % Math.PI + Math.PI) % Math.PI - Math.PI / 2;
    return cur + d * Math.min(1, k);
  }

  /* ---------- camera framing, parallax, slow orbit ---------- */
  const look = new THREE.Vector3();
  let wide = true, dist = 12, W = 1, H = 1;
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  function frame() {
    const aspect = W / H;
    wide = aspect >= 1.15;
    if (wide) { bloch.position.set(4.55, 0.15, 0); look.set(0.55, 0.05, 0); }
    else { bloch.position.set(-0.2, 2.35, 0); look.set(-0.55, 0.9, 0); }
    rig.position.set(0, wide ? 0 : -0.25, 0);
    const halfW = wide ? 5.6 : 4.4, halfH = wide ? 2.0 : 3.9;
    const vf = camera.fov * DEG / 2, hf = Math.atan(Math.tan(vf) * aspect);
    dist = Math.max(halfW / Math.tan(hf), halfH / Math.tan(vf)) + 1.2;
  }
  function placeCamera(t) {
    pointer.x += (pointer.tx - pointer.x) * 0.06; pointer.y += (pointer.ty - pointer.y) * 0.06;
    const yaw = (reduced ? 0 : Math.sin(t * 0.12) * 0.07) + pointer.x * 0.09;
    const pitch = 0.16 + pointer.y * 0.06;
    camera.position.set(look.x + Math.sin(yaw) * dist, look.y + Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist);
    camera.lookAt(look);
    if (!reduced) bloch.rotation.y = Math.sin(t * 0.25) * 0.35;
  }
  function resize() {
    W = Math.max(1, host.clientWidth); H = Math.max(1, hostHeight(host));
    renderer.setSize(W, H, false);
    camera.aspect = W / H; camera.updateProjectionMatrix();
    frame();
  }
  const onPointer = (e) => {
    const r = host.getBoundingClientRect();
    if (!r.width) return;
    pointer.tx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
    pointer.ty = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
  };

  /* ---------- reduced motion: one honest static frame ---------- */
  function staticFrame() {
    // Run a short honest stream to fill the counter, then freeze four photons mid-flight.
    rng = Q.mulberry32(SEED + (eveOn ? 1 : 0)); P.length = 0; free.length = 0;
    for (let i = 0; i < POOL; i++) free.push({ x: 0, y: 0, stage: 0, phi: 0, a: 0, ab: 0, bb: 0, tainted: false, out: 0, t: 0 });
    stats.n = stats.d0 = stats.d1 = stats.sift = stats.err = 0;
    for (let i = 0; i < 40; i++) {
      const p = newPhoton(); p.stage = 1;
      if (eveOn) eveTap(p);
      bobMeasure(p);
      P.pop(); free.push(p);
    }
    const xs = [X_LASER + 0.6, X_POL + 1.0, X_EVE + 0.9, -1];
    xs.forEach((x, i) => {
      const p = newPhoton();
      if (i === 0) { p.x = x; return; }
      p.stage = 1; p.x = x;
      if (i >= 2 && eveOn) eveTap(p);
      if (i === 3) { bobMeasure(p); p.stage = 2; const ty = p.out ? -Y_DET : Y_DET; p.x = X_BOB + (X_DET - X_BOB) * 0.55; p.y = ty * 0.55; }
    });
    const lead = P[P.length - 2];
    highlight(lead);
    for (let i = 0; i < 4; i++) arrowW[i] = i === hiIdx ? 1 : 0;
    polAngle = P[1].phi; polSpin.rotation.z = polAngle;
    pbs.rotation.x = P[3].bb * 45 * DEG;
    layoutArrows();
    renderUI();
    placeCamera(0);
    writePhotons();
    renderer.render(scene, camera);
  }

  /* ---------- loop (wake/tick: runs only while visible) ---------- */
  const S = { raf: 0, last: 0, t: 0, onScreen: true };
  const canRun = () => S.onScreen && !document.hidden;
  let dead = false;
  function bail(e) {
    // runtime failure: stop the loop and put the static SVG back
    dead = true; if (S.raf) cancelAnimationFrame(S.raf); S.raf = 0;
    try { renderer.dispose(); } catch (_) { /* ignore */ }
    if (canvas.parentNode) canvas.remove();
    if (ui.parentNode) ui.remove();
    if (fallback && !fallback.isConnected) host.appendChild(fallback);
    if (window.console) console.warn('hero3d fallback:', e);
  }
  function tick(now) {
    S.raf = 0;
    if (dead) return;
    try {
      const dt = Math.min(0.05, Math.max(0, (now - S.last) / 1000));
      S.last = now; S.t += dt;
      step(dt);
      placeCamera(S.t);
      writePhotons();
      renderer.render(scene, camera);
    } catch (e) { bail(e); return; }
    if (canRun()) S.raf = requestAnimationFrame(tick);
  }
  function wake() {
    if (dead) return;
    if (reduced) { try { staticFrame(); } catch (e) { bail(e); } return; }
    if (!S.raf && canRun()) { S.last = performance.now(); S.raf = requestAnimationFrame(tick); }
  }

  chip.addEventListener('click', () => {
    eveOn = !eveOn;
    eveGroup.visible = eveOn;
    stats.n = stats.d0 = stats.d1 = stats.sift = stats.err = 0; // fresh tally per regime
    renderUI();
    if (reduced) staticFrame(); else wake();
  });

  if ('ResizeObserver' in window) new ResizeObserver(() => { resize(); if (reduced) staticFrame(); else if (!S.raf) { placeCamera(S.t); writePhotons(); renderer.render(scene, camera); } }).observe(host);
  else window.addEventListener('resize', () => { resize(); wake(); });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([en]) => { S.onScreen = en.isIntersecting; if (S.onScreen) wake(); }).observe(host);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  if (!reduced) {
    window.addEventListener('pointermove', onPointer, { passive: true });
    host.addEventListener('pointerleave', () => { pointer.tx = pointer.ty = 0; }, { passive: true });
  }
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (S.raf) cancelAnimationFrame(S.raf); S.raf = 0; }, false);
  canvas.addEventListener('webglcontextrestored', () => wake(), false);

  resize();
  renderUI();
  layoutArrows();
  if (reduced) staticFrame();
  else {
    // Pre-roll so the first frame already shows photons in flight.
    for (let i = 0; i < 60; i++) step(1 / 30);
    wake();
  }
}

function init() {
  document.querySelectorAll('[data-hero3d]').forEach((h) => { mount(h).catch((e) => { if (window.console) console.warn('hero3d:', e); try { if (!h.querySelector('svg[data-hero3d-fallback]') && !h.querySelector('canvas')) drawFallback(h); } catch (_) { /* ignore */ } }); });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
}

export { mount };
