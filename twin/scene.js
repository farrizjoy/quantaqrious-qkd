// twin/scene.js: the 3D QKD factory twin (scene, links, photons, packets, picking, camera).
// Simulation only: a stylised plant campus. Real fibre lengths are given in lengthKm; scene distances are stylised.
// Optimisation (same rules as next/factory): static scenery baked into a few merged meshes with vertex colours,
// repeated props drawn with InstancedMesh, one pooled InstancedMesh for all photons, render-on-demand
// (the loop runs only while something moves), pixel density capped at 1.5, cheap Lambert/Basic shading, no shadows.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { mergeGeometries } from 'three/addons/BufferGeometryUtils.js';

// ---------- palette ----------
const COL = {
  white: 0xffffff, paper: 0xf3f5fa, line: 0xe3e6ee, mid: 0xc9ced9, grey: 0x8a90a0, ink2: 0x5b6170, ink: 0x111318,
  ground: 0xf3f5fa, road: 0xe3e6ee, grid: 0xeaedf3, shadow: 0xe2e5ec, trench: 0xd9dde6, glass: 0x5b6170,
  cobalt: 0x1f45d6, cobaltWash: 0xcfd9f7, eve: 0xd9401e, warn: 0xb7791f, bad: 0xc62828,
};
const STATUS_COL = { idle: COL.grey, ok: COL.cobalt, warn: COL.warn, aborted: COL.bad };
const STATUS_WORD = { idle: 'idle', ok: 'secure', warn: 'warning', aborted: 'aborted' };
const FONT = 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

const STATIONS = [
  { id: 'control', name: 'Control Room', pos: [-150, 0, 0] },
  { id: 'body', name: 'Body Shop (trusted relay)', pos: [0, 0, -95] },
  { id: 'paint', name: 'Paint Shop (trusted relay)', pos: [0, 0, 95] },
  { id: 'final', name: 'Final Assembly', pos: [150, 0, 0] },
];
// fibre terminal cabinets (station-local), where each fibre lands
const TERM = {
  control: { L0: [22.5, 0, -3], L2: [22.5, 0, 3] },
  body: { L0: [-22.5, 0, 6], L1: [22.5, 0, 6] },
  paint: { L2: [-22.5, 0, -6], L3: [22.5, 0, -6] },
  final: { L1: [-22.5, 0, -3], L3: [-22.5, 0, 3] },
};
const LINKS = [
  { id: 'L0', from: 'control', to: 'body', lengthKm: 1.2, via: [[-108, 7, -14], [-78, 7, -44], [-46, 7, -78]] },
  { id: 'L1', from: 'body', to: 'final', lengthKm: 0.8, via: [[42, 7, -80], [80, 7, -46], [110, 7, -16]] },
  { id: 'L2', from: 'control', to: 'paint', lengthKm: 1.5, via: [[-106, 7, 16], [-92, 7, 52], [-66, 7, 80], [-40, 7, 92]] },
  { id: 'L3', from: 'paint', to: 'final', lengthKm: 0.9, via: [[44, 7, 80], [82, 7, 44], [110, 7, 16]] },
];
const FIBRE_Y = 3.6; // height where a fibre enters its terminal cabinet
const PHOTON_MAX = 600, PACKET_MAX = 12, PHOTON_MS = 1200;
// detail modules loaded from twin/extras/<name>.js (missing ones are skipped)
const EXTRAS = ['machines', 'network', 'screens', 'flythrough', 'campus', 'campusnet', 'perf'];

// ---------- small helpers ----------
function rng(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (r, h, n = 10, r2 = r) => new THREE.CylinderGeometry(r2, r, h, n, 1);
const P = (g, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => ({ g, color, x, y, z, rx, ry, rz });
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _c = new THREE.Color(), _c2 = new THREE.Color();

function placed(part) {
  let g = part.g.clone();
  _e.set(part.rx, part.ry, part.rz); _q.setFromEuler(_e); _v.set(part.x, part.y, part.z);
  g.applyMatrix4(_m.compose(_v, _q, _s));
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  if (g.index) { const ng = g.toNonIndexed(); g.dispose(); g = ng; }
  paintGeo(g, part.color);
  g.clearGroups();
  return g;
}
function paintGeo(g, hex) {
  _c.setHex(hex);
  const n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = _c.r; a[i * 3 + 1] = _c.g; a[i * 3 + 2] = _c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
function bake(parts) {
  if (!parts.length) return new THREE.BufferGeometry();
  const gs = parts.map(placed);
  const out = mergeGeometries(gs, false);
  gs.forEach((g) => g.dispose());
  parts.forEach((p) => p.g.dispose());
  out.computeBoundingSphere();
  return out;
}
// a straight beam between two points (for wires, stalks, fence rails)
function beam(a, b, r, color, n = 6) {
  const len = a.distanceTo(b);
  const g = cyl(r, len, n);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  _q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  _e.setFromQuaternion(_q);
  return P(g, color, mid.x, mid.y, mid.z, _e.x, _e.y, _e.z);
}
// uniform arc-length lookup table of a curve: fast position lookups for photons, packets, vehicles
function makeLUT(curve, n) {
  const pts = curve.getSpacedPoints(n), a = new Float32Array(pts.length * 3);
  pts.forEach((p, i) => { a[i * 3] = p.x; a[i * 3 + 1] = p.y; a[i * 3 + 2] = p.z; });
  return a;
}
function lutAt(lut, u, out) {
  const n = lut.length / 3 - 1;
  const f = Math.min(Math.max(u, 0), 1) * n, i = Math.min(Math.floor(f), n - 1), t = f - i, j = i * 3;
  out.set(lut[j] + (lut[j + 3] - lut[j]) * t, lut[j + 1] + (lut[j + 4] - lut[j + 1]) * t, lut[j + 2] + (lut[j + 5] - lut[j + 2]) * t);
  return out;
}
function lutDir(lut, u, out) {
  const n = lut.length / 3 - 1;
  const i = Math.min(Math.floor(Math.min(Math.max(u, 0), 1) * n), n - 1), j = i * 3;
  return out.set(lut[j + 3] - lut[j], lut[j + 4] - lut[j + 1], lut[j + 5] - lut[j + 2]).normalize();
}
const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const hexCss = (h) => '#' + h.toString(16).padStart(6, '0');
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

// ---------- fallback station models (used when stations.js returns nothing) ----------
function windowsRow(parts, x0, x1, y, z, h, step, w, facing = 1) {
  for (let x = x0; x <= x1 + 0.01; x += step) parts.push(P(box(w, h, 0.25), COL.glass, x, y, z + facing * 0.1));
}
function fallbackStation(kind) {
  const p = [P(box(42, 0.3, 32), COL.line, 0, 0.15, 0)]; // apron
  if (kind === 'control') {
    p.push(P(box(30, 8, 18), COL.white, -2, 4.3, -2), P(box(31, 0.6, 19), COL.line, -2, 8.6, -2));
    p.push(P(box(28, 3.4, 0.3), COL.glass, -2, 4.8, 7.1));
    for (let x = -15; x <= 11.1; x += 3.5) p.push(P(box(0.35, 3.6, 0.45), COL.white, x, 4.8, 7.2));
    windowsRow(p, -14, 10, 4.8, -11.1, 2, 4, 2.4, -1);
    p.push(P(box(8, 0.4, 3.4), COL.white, -9, 3.6, 8.9), P(cyl(0.18, 3.4), COL.grey, -12.6, 1.9, 10.3), P(cyl(0.18, 3.4), COL.grey, -5.4, 1.9, 10.3));
    p.push(P(box(4, 1.6, 3), COL.mid, -10, 9.7, -5), P(box(3, 1.2, 2.4), COL.mid, -4, 9.5, -6), P(box(5, 0.8, 3.6), COL.line, 3, 9.3, 0));
    for (let i = 0; i < 3; i++) p.push(P(cyl(0.6, 0.5, 12), COL.grey, -11.2 + i * 1.2, 10.7, -5));
    p.push(P(cyl(0.22, 9, 6), COL.grey, 8, 13.3, -7), P(box(2.2, 0.15, 0.15), COL.grey, 8, 15.5, -7), P(box(1.6, 0.15, 0.15), COL.grey, 8, 17, -7));
    p.push(P(cyl(1.7, 0.3, 18), COL.line, 9.2, 12.6, -7, 0, 0, Math.PI / 2.6), P(cyl(0.12, 1.1, 6), COL.ink2, 9.7, 12.9, -7, 0, 0, Math.PI / 2.6));
    p.push(P(box(6, 1.8, 3), COL.mid, 9, 1.05, -9), P(box(5.6, 0.2, 2.6), COL.ink2, 9, 2.05, -9));
  } else if (kind === 'body') {
    p.push(P(box(34, 9, 22), COL.white, 0, 4.8, -2));
    for (let i = 0; i < 5; i++) {
      const x = -13.6 + i * 6.8;
      p.push(P(cyl(3.9, 22, 3), i % 2 ? COL.line : COL.white, x, 10.3, -2, -Math.PI / 2, 0, 0));
      p.push(P(box(0.4, 2.6, 21.6), COL.glass, x + 2.2, 10.4, -2, 0, 0, 0.45));
    }
    for (const x of [-10, 0, 10]) p.push(P(box(5, 5.6, 0.3), COL.mid, x, 3.1, 9.1), P(box(5.4, 0.4, 0.5), COL.grey, x, 6.1, 9.2));
    windowsRow(p, -14, 14, 7.4, 9, 1.2, 3.5, 2.4);
    p.push(P(box(3, 6, 3), COL.line, 14, 3.3, -13.5), P(cyl(0.5, 5, 8), COL.grey, 14, 9, -13.5));
  } else if (kind === 'paint') {
    p.push(P(box(30, 15, 20), COL.white, 0, 7.8, 1), P(box(31, 0.6, 21), COL.line, 0, 15.6, 1));
    p.push(P(box(12, 8, 9), COL.paper, -12, 4.3, -9), P(box(12.4, 0.4, 9.4), COL.line, -12, 8.5, -9));
    for (let i = 0; i < 4; i++) {
      const x = -10 + i * 6.6;
      p.push(P(cyl(0.95, 9, 12), COL.mid, x, 20.3, 5), P(cyl(1.15, 0.7, 12), COL.grey, x, 24.6, 5), P(box(2.4, 1.6, 2.4), COL.line, x, 16.6, 5));
    }
    p.push(P(cyl(1.1, 28, 12), COL.line, 0, 17.4, -4, 0, 0, Math.PI / 2), P(cyl(0.7, 28, 10), COL.mid, 0, 17.2, -1.6, 0, 0, Math.PI / 2));
    for (let x = -12; x <= 12; x += 6) p.push(P(cyl(0.6, 2.6, 8), COL.line, x, 16.6, -4));
    windowsRow(p, -12, 12, 11.5, -9, 1.4, 4, 2.6, -1);
    p.push(P(box(6, 5.2, 0.3), COL.mid, 6, 2.9, -9.1));
  } else if (kind === 'final') {
    p.push(P(box(38, 9, 24), COL.white, 0, 4.8, 0), P(box(39, 0.6, 25), COL.line, 0, 9.6, 0));
    for (let z = -8; z <= 8.1; z += 5.3) p.push(P(box(32, 0.5, 1.4), COL.glass, 0, 10.1, z));
    for (const x of [-12, -4, 4, 12]) p.push(P(box(4.2, 4.6, 0.3), COL.mid, x, 2.6, 12.1), P(box(5, 0.5, 1.6), COL.grey, x, 5.2, 12.6));
    for (const x of [-12, 4]) { // parked trailers at the docks
      p.push(P(box(3.2, 3.8, 11), COL.white, x, 3.0, 18), P(box(3.2, 0.5, 11), COL.ink2, x, 0.9, 18), P(cyl(0.55, 3.3, 10), COL.ink, x, 0.6, 21.5, 0, 0, Math.PI / 2));
    }
    windowsRow(p, -16, 16, 6.6, -12, 1.4, 4, 2.6, -1);
    p.push(P(box(4, 2.2, 4), COL.mid, -12, 11, -6), P(box(4, 2.2, 4), COL.mid, 10, 11, 4));
  }
  return bake(p);
}
function fallbackEve() {
  return bake([
    P(box(1.4, 0.3, 1.4), COL.ink2, 0, 0.15, 0),
    P(cyl(0.18, 2.2, 6), COL.ink2, 0, 1.3, 0),
    P(box(2.2, 1.6, 1.5), COL.eve, 0, 3.0, 0),
    P(box(1.4, 0.35, 0.1), COL.ink, 0, 3.2, 0.78),
    P(new THREE.ConeGeometry(0.9, 1.5, 8), COL.eve, 0, 4.55, 0),
  ]);
}
function terminalCabinet(parts, x, z) {
  parts.push(P(box(2.2, 0.3, 1.6), COL.ink2, x, 0.15, z), P(box(1.8, 3.2, 1.3), COL.cobalt, x, 1.9, z),
    P(box(1.5, 0.12, 1.32), COL.white, x, 2.6, z), P(box(1.5, 0.12, 1.32), COL.white, x, 1.6, z), P(box(0.5, 0.4, 0.5), COL.white, x, FIBRE_Y, z));
}

// ---------- vehicles and props (instanced) ----------
function treeGeo() {
  return bake([
    P(new THREE.CircleGeometry(2.6, 10), COL.shadow, 0.8, 0.03, -0.6, -Math.PI / 2),
    P(cyl(0.28, 2.6, 6, 0.2), COL.ink2, 0, 1.3, 0),
    P(new THREE.IcosahedronGeometry(2.4, 0), COL.mid, 0, 3.9, 0),
    P(new THREE.IcosahedronGeometry(1.7, 0), COL.line, 0.3, 5.5, 0.2, 0.4, 0.6, 0),
  ]);
}
function carGeo() {
  return bake([
    P(box(4.2, 0.9, 1.8), COL.white, 0, 0.75, 0), P(box(2.3, 0.75, 1.6), COL.white, -0.2, 1.55, 0),
    P(box(2.1, 0.55, 1.64), COL.glass, -0.2, 1.55, 0),
    P(cyl(0.36, 1.86, 8), COL.ink, 1.3, 0.36, 0, Math.PI / 2), P(cyl(0.36, 1.86, 8), COL.ink, -1.3, 0.36, 0, Math.PI / 2),
  ]);
}
function lampGeo() {
  return bake([P(cyl(0.14, 7, 6), COL.grey, 0, 3.5, 0), P(box(1.8, 0.14, 0.14), COL.grey, 0.8, 6.95, 0), P(box(0.9, 0.22, 0.5), COL.white, 1.6, 6.85, 0)]);
}
function poleGeo() { // unit height pole for the fibre, scaled per instance
  return bake([P(cyl(0.16, 1, 6), COL.grey, 0, 0.5, 0), P(box(1.2, 0.03, 0.12), COL.grey, 0, 0.97, 0), P(box(0.3, 0.06, 0.3), COL.ink2, 0, 1.0, 0)]);
}
function agvGeo() {
  return bake([
    P(box(3.2, 0.7, 2.0), COL.mid, 0, 0.55, 0), P(box(3.0, 0.12, 1.8), COL.white, 0, 0.96, 0),
    P(box(1.6, 1.0, 1.5), COL.white, -0.4, 1.55, 0), P(box(0.2, 0.5, 1.9), COL.ink, 1.65, 0.55, 0),
    P(cyl(0.12, 0.4, 6), COL.ink2, 1.2, 1.2, 0.7), P(box(0.25, 0.25, 0.25), COL.grey, 1.2, 1.45, 0.7),
  ]);
}
function forkliftGeo() {
  return bake([
    P(box(2.6, 0.9, 1.6), COL.ink2, 0, 0.75, 0), P(box(0.9, 1.1, 1.6), COL.ink, -0.95, 1.4, 0),
    P(box(1.6, 0.08, 1.6), COL.ink, -0.1, 2.85, 0),
    P(cyl(0.05, 1.7, 5), COL.ink, -0.8, 2.0, 0.7), P(cyl(0.05, 1.7, 5), COL.ink, 0.6, 2.0, 0.7), P(cyl(0.05, 1.7, 5), COL.ink, -0.8, 2.0, -0.7), P(cyl(0.05, 1.7, 5), COL.ink, 0.6, 2.0, -0.7),
    P(box(0.1, 3.0, 1.2), COL.grey, 1.35, 1.6, 0), P(box(1.3, 0.08, 0.2), COL.grey, 1.95, 0.25, 0.4), P(box(1.3, 0.08, 0.2), COL.grey, 1.95, 0.25, -0.4),
    P(box(1.2, 0.9, 1.1), COL.white, 2.0, 0.75, 0),
    P(cyl(0.36, 1.7, 8), COL.ink, 0.8, 0.36, 0, Math.PI / 2), P(cyl(0.36, 1.7, 8), COL.ink, -0.8, 0.36, 0, Math.PI / 2),
  ]);
}
function truckGeo() {
  return bake([
    P(box(2.4, 2.6, 2.4), COL.white, 3.4, 1.9, 0), P(box(0.12, 1.0, 2.2), COL.glass, 4.62, 2.4, 0),
    P(box(7.2, 3.0, 2.5), COL.line, -1.6, 2.3, 0), P(box(7.2, 0.3, 2.5), COL.ink2, -1.6, 0.65, 0),
    P(cyl(0.45, 2.5, 8), COL.ink, 3.4, 0.45, 0, Math.PI / 2), P(cyl(0.45, 2.5, 8), COL.ink, -3.6, 0.45, 0, Math.PI / 2), P(cyl(0.45, 2.5, 8), COL.ink, -2.4, 0.45, 0, Math.PI / 2),
  ]);
}
function packetGeo() { // a sealed envelope with a padlock: "this command is one-time-pad encrypted"
  const shackle = new THREE.TorusGeometry(0.42, 0.11, 6, 12, Math.PI);
  return bake([
    P(box(2.6, 1.7, 0.3), COL.white, 0, 0, 0), P(box(2.62, 0.12, 0.32), COL.line, 0, -0.8, 0),
    P(box(1.6, 0.1, 0.34), COL.mid, -0.55, 0.35, 0, 0, 0, -0.6), P(box(1.6, 0.1, 0.34), COL.mid, 0.55, 0.35, 0, 0, 0, 0.6),
    P(box(1.0, 0.8, 0.5), COL.cobalt, 0, -0.15, 0.25), P(shackle, COL.ink2, 0, 0.25, 0.25),
    P(box(0.14, 0.26, 0.52), COL.white, 0, -0.18, 0.26),
  ]);
}

// ---------- canvas labels ----------
function labelTexture(w, h) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 2;
  tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  return { cv, ctx: cv.getContext('2d'), tex };
}
function makeSprite(tex, hScreen, aspect) {
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false });
  const s = new THREE.Sprite(mat);
  s.center.set(0.5, 0); s.scale.set(hScreen * aspect, hScreen, 1); s.renderOrder = 10;
  return s;
}
function drawStationLabel(L, name) {
  const { cv, ctx } = L, W = cv.width, H = cv.height;
  const m = /^(.*?)\s*\((.*)\)\s*$/.exec(name);
  const title = m ? m[1] : name, sub = m ? m[2] : '';
  ctx.clearRect(0, 0, W, H);
  ctx.font = `600 40px ${FONT}`;
  const tw = ctx.measureText(title).width;
  ctx.font = `500 26px ${FONT}`;
  const sw = sub ? ctx.measureText(sub).width : 0;
  const bw = Math.min(W - 8, Math.max(tw, sw) + 56), bh = sub ? 96 : 64, bx = (W - bw) / 2, by = H - bh - 22;
  ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#e3e6ee'; ctx.lineWidth = 3;
  roundRect(ctx, bx, by, bw, bh, 14); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(W / 2 - 10, by + bh); ctx.lineTo(W / 2, H - 4); ctx.lineTo(W / 2 + 10, by + bh); ctx.closePath(); ctx.fillStyle = '#ffffff'; ctx.fill();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#111318'; ctx.font = `600 40px ${FONT}`; ctx.fillText(title, W / 2, by + (sub ? 34 : bh / 2 + 1));
  if (sub) { ctx.fillStyle = '#5b6170'; ctx.font = `500 26px ${FONT}`; ctx.fillText(sub, W / 2, by + 70); }
  L.tex.needsUpdate = true;
}
function pct(q) {
  if (q === null || q === undefined || !isFinite(q)) return null;
  return q > 1 ? q : q * 100; // accepts a fraction (0.031) or a percent (3.1)
}
function drawGauge(G, link, s) {
  const { cv, ctx } = G, W = cv.width, H = cv.height;
  const q = pct(s.qber), status = s.status || 'idle', col = s.eve ? COL.eve : (STATUS_COL[status] ?? COL.grey);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#ffffff'; ctx.strokeStyle = s.eve ? '#d9401e' : '#e3e6ee'; ctx.lineWidth = s.eve ? 4 : 3;
  roundRect(ctx, 4, 4, W - 8, H - 8, 18); ctx.fill(); ctx.stroke();
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  ctx.fillStyle = '#111318'; ctx.font = `700 38px ${FONT}`; ctx.fillText(link.id, 26, 50);
  const idw = ctx.measureText(link.id).width;
  ctx.font = `500 34px ${FONT}`; ctx.fillStyle = '#5b6170';
  ctx.fillText(` · QBER ${q === null ? '–' : q.toFixed(1) + '%'}`, 26 + idw, 50);
  ctx.textAlign = 'right'; ctx.font = `600 28px ${FONT}`; ctx.fillStyle = hexCss(col);
  ctx.fillText(s.eve ? 'Eve' : STATUS_WORD[status] || status, W - 26, 48);
  // bar: 0 to 20 % QBER, tick at the 11 % abort line
  const bx = 26, bw = W - 52, by = 70, bh = 16, scale = 20;
  ctx.fillStyle = '#e3e6ee'; roundRect(ctx, bx, by, bw, bh, 8); ctx.fill();
  if (q !== null) {
    const fw = Math.max(bh, Math.min(1, q / scale) * bw);
    ctx.fillStyle = hexCss(col); roundRect(ctx, bx, by, fw, bh, 8); ctx.fill();
  }
  const tx = bx + (11 / scale) * bw;
  ctx.fillStyle = '#111318'; ctx.fillRect(tx - 2, by - 8, 4, bh + 16);
  ctx.textAlign = 'center'; ctx.font = `600 20px ${FONT}`; ctx.fillStyle = '#5b6170'; ctx.fillText('11%', tx, by + bh + 30);
  ctx.font = `500 24px ${FONT}`; ctx.fillStyle = '#8a90a0';
  ctx.textAlign = 'left'; ctx.fillText(`${link.lengthKm} km`, 26, H - 20);
  if (s.keyBits != null) { ctx.textAlign = 'right'; ctx.fillText(`key ${Math.round(s.keyBits).toLocaleString('en-US')} b`, W - 26, H - 20); }
  G.tex.needsUpdate = true;
}

// ======================================================================
export async function createTwin(container, opts = {}) {
  if (!container) throw new Error('createTwin: container element required');
  let stationGeometry = null;
  try { ({ stationGeometry } = await import('./stations.js')); } catch (e) { console.warn('[twin] stations.js not loaded, using built-in models', e); }
  const callStation = (kind) => {
    if (typeof stationGeometry !== 'function') return null;
    try {
      const r = stationGeometry(kind, THREE, mergeGeometries);
      if (!r || !r.geometry || !r.geometry.attributes || !r.geometry.attributes.position) return null;
      const g = r.geometry;
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.color) paintGeo(g, kind === 'eve' ? COL.eve : COL.white);
      g.computeBoundingBox(); g.computeBoundingSphere();
      return { geometry: g, height: r.height || g.boundingBox.max.y };
    } catch (e) { console.warn(`[twin] stationGeometry('${kind}') failed, using built-in model`, e); return null; }
  };

  // ---------- renderer ----------
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'display:block;width:100%;height:100%;outline:none;touch-action:none;';
  container.appendChild(canvas);
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (e) { canvas.remove(); throw e; }
  const dprCap = opts.pixelRatioCap ?? 1.5;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
  renderer.setClearColor(COL.white);
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(COL.white, 520, 1150);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xc4c9d6, 2.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-120, 220, 140); scene.add(sun, sun.target);

  const camera = new THREE.PerspectiveCamera(40, 1, 4, 2600);
  const HOME = { pos: new THREE.Vector3(10, 265, 340), target: new THREE.Vector3(0, 0, 24) };
  const HOME_DIR = HOME.pos.clone().sub(HOME.target).normalize();
  // fit the four stations across the view, whatever the stage's shape
  const homePos = () => {
    const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.max(0.4, camera.aspect);
    const d = THREE.MathUtils.clamp(185 / tanH * 0.92, 250, 620);
    return HOME.target.clone().addScaledVector(HOME_DIR, d);
  };
  camera.position.copy(HOME.pos);
  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(HOME.target);
  controls.enableDamping = true; controls.dampingFactor = 0.08;
  controls.maxPolarAngle = 1.38; controls.minDistance = 25; controls.maxDistance = 760;
  controls.screenSpacePanning = false;
  controls.update();

  const matV = new THREE.MeshLambertMaterial({ vertexColors: true });
  const disposables = new Set([matV]);
  const keep = (x) => { disposables.add(x); return x; };
  const addStatic = (geo, mat = matV) => { const m = new THREE.Mesh(keep(geo), mat); m.matrixAutoUpdate = false; m.updateMatrix(); scene.add(m); return m; };
  const R = rng(2612);

  // ---------- stations ----------
  const stations = STATIONS.map((s) => ({ id: s.id, name: s.name, pos: new THREE.Vector3(...s.pos) }));
  const stById = Object.fromEntries(stations.map((s, i) => [s.id, { ...s, index: i }]));
  const stationHeight = {};
  const terminals = [];
  let usedTony = 0;
  for (const s of stations) {
    const got = callStation(s.id);
    if (got) usedTony++;
    const geo = got ? got.geometry : fallbackStation(s.id);
    if (!got) geo.computeBoundingBox();
    stationHeight[s.id] = got ? got.height : geo.boundingBox.max.y;
    const mesh = addStatic(geo);
    mesh.position.copy(s.pos); mesh.updateMatrix();
    for (const t of Object.values(TERM[s.id])) terminalCabinet(terminals, s.pos.x + t[0], s.pos.z + t[2]);
  }
  addStatic(bake(terminals));

  // ---------- links ----------
  const links = LINKS.map((L, index) => {
    const a = stById[L.from].pos, b = stById[L.to].pos;
    const ta = TERM[L.from][L.id], tb = TERM[L.to][L.id];
    const p0 = new THREE.Vector3(a.x + ta[0], FIBRE_Y, a.z + ta[2]), p1 = new THREE.Vector3(b.x + tb[0], FIBRE_Y, b.z + tb[2]);
    const out = p0.clone().add(new THREE.Vector3(Math.sign(ta[0]) * 5, 2.2, 0));
    const inn = p1.clone().add(new THREE.Vector3(Math.sign(tb[0]) * 5, 2.2, 0));
    const curve = new THREE.CatmullRomCurve3([p0, out, ...L.via.map((v) => new THREE.Vector3(...v)), inn, p1], false, 'centripetal');
    return { index, id: L.id, from: L.from, to: L.to, lengthKm: L.lengthKm, curve };
  });
  const linkView = links.map((L) => {
    const mat = keep(new THREE.MeshLambertMaterial({ color: COL.grey, emissive: 0x000000 }));
    const tube = new THREE.Mesh(keep(new THREE.TubeGeometry(L.curve, 180, 0.75, 8, false)), mat);
    tube.matrixAutoUpdate = false; scene.add(tube);
    const haloMat = keep(new THREE.MeshBasicMaterial({ color: COL.cobaltWash, transparent: true, opacity: 0.55, depthWrite: false }));
    const halo = new THREE.Mesh(keep(new THREE.TubeGeometry(L.curve, 120, 1.9, 8, false)), haloMat);
    halo.matrixAutoUpdate = false; halo.visible = false; halo.renderOrder = 1; scene.add(halo);
    const lut = makeLUT(L.curve, 256);
    const mid = L.curve.getPointAt(0.5), tan = L.curve.getTangentAt(0.5);
    const side = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
    return { L, mat, tube, halo, haloMat, lut, mid, side, state: { qber: null, status: 'idle', keyBits: null, eve: false }, eve: false, gaugeKey: '', gauge: null, eveGroup: null };
  });

  // fibre poles (one InstancedMesh) and the cable trench drawn on the ground
  const poleList = [], trench = [];
  for (const v of linkView) {
    const len = v.L.curve.getLength(), n = Math.max(2, Math.floor(len / 15));
    for (let k = 1; k < n; k++) {
      const u = k / n; if (u < 0.08 || u > 0.92) continue;
      poleList.push(v.L.curve.getPointAt(u));
    }
    const steps = Math.ceil(len / 3);
    for (let k = 0; k < steps; k++) {
      const a = v.L.curve.getPointAt(k / steps), b = v.L.curve.getPointAt((k + 1) / steps);
      a.y = b.y = 0.035;
      const g = box(1.4, 0.05, a.distanceTo(b) + 0.4);
      const mid = a.clone().add(b).multiplyScalar(0.5);
      trench.push(P(g, COL.trench, mid.x, mid.y, mid.z, 0, Math.atan2(b.x - a.x, b.z - a.z), 0));
    }
  }
  {
    const im = new THREE.InstancedMesh(keep(poleGeo()), matV, poleList.length);
    poleList.forEach((p, i) => { _m.compose(_v.set(p.x, 0, p.z), _q.identity(), _s.set(1, p.y - 0.5, 1)); im.setMatrixAt(i, _m); });
    _s.set(1, 1, 1);
    im.computeBoundingSphere(); im.matrixAutoUpdate = false; scene.add(im);
  }

  // ---------- campus ground (one merged mesh) ----------
  const W = 420, D = 300, RX = 110, RZ = 45, ROAD = 10;
  const avoid = []; // rectangles where trees may not grow: [x0, z0, x1, z1]
  const rect = (x0, z0, x1, z1) => avoid.push([Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)]);
  {
    const g = [P(box(W, 0.4, D), COL.ground, 0, -0.2, 0)];
    for (let x = -200; x <= 200; x += 20) g.push(P(box(0.18, 0.04, D - 8), COL.grid, x, 0.0, 0));
    for (let z = -140; z <= 140; z += 20) g.push(P(box(W - 8, 0.04, 0.18), COL.grid, 0, 0.0, z));
    // ring road and spurs to each station
    const road = (x0, z0, x1, z1) => { g.push(P(box(Math.abs(x1 - x0) || ROAD, 0.1, Math.abs(z1 - z0) || ROAD), COL.road, (x0 + x1) / 2, 0.05, (z0 + z1) / 2)); rect(x0 - 7, z0 - 7, x1 + 7, z1 + 7); };
    road(-RX - ROAD / 2, -RZ, RX + ROAD / 2, -RZ); road(-RX - ROAD / 2, RZ, RX + ROAD / 2, RZ);
    road(-RX, -RZ, -RX, RZ); road(RX, -RZ, RX, RZ);
    road(-128, 0, -RX, 0); road(RX, 0, 128, 0); road(0, -78, 0, -RZ); road(0, RZ, 0, 78);
    road(-60, RZ, -60, 150); // gate road
    const dashes = (x0, z0, x1, z1) => {
      const len = Math.hypot(x1 - x0, z1 - z0), n = Math.floor(len / 6), dx = (x1 - x0) / len, dz = (z1 - z0) / len;
      for (let k = 0; k < n; k++) { const t = k * 6 + 1.5; g.push(P(box(dx ? 3 : 0.3, 0.04, dz ? 3 : 0.3), COL.white, x0 + dx * t, 0.12, z0 + dz * t)); }
    };
    dashes(-RX + 6, -RZ, RX - 6, -RZ); dashes(-RX + 6, RZ, RX - 6, RZ); dashes(-RX, -RZ + 6, -RX, RZ - 6); dashes(RX, -RZ + 6, RX, RZ - 6); dashes(-60, RZ + 6, -60, 145);
    // zebra crossings at the spurs
    for (const [x, z, alongX] of [[-RX - 9, 0, true], [RX + 9, 0, true], [0, -RZ - 9, false], [0, RZ + 9, false]]) {
      for (let k = -3; k <= 3; k++) g.push(P(box(alongX ? 3.4 : 0.9, 0.04, alongX ? 0.9 : 3.4), COL.white, x + (alongX ? 0 : k * 1.6), 0.12, z + (alongX ? k * 1.6 : 0)));
    }
    // soft shadows under the buildings (light comes from the upper left)
    for (const s of stations) g.push(P(box(46, 0.05, 34), COL.shadow, s.pos.x + 5, 0.03, s.pos.z - 4));
    // parking lots with stall lines
    for (const [x0, z0, x1, z1] of [[-96, -34, -40, -8], [40, 8, 96, 34]]) {
      g.push(P(box(x1 - x0, 0.06, z1 - z0), COL.paper, (x0 + x1) / 2, 0.04, (z0 + z1) / 2));
      for (let x = x0 + 1; x <= x1 - 1; x += 3) { g.push(P(box(0.14, 0.04, 5.4), COL.white, x, 0.1, z0 + 3.4), P(box(0.14, 0.04, 5.4), COL.white, x, 0.1, z1 - 3.4)); }
      rect(x0 - 2, z0 - 2, x1 + 2, z1 + 2);
    }
    for (const s of stations) rect(s.pos.x - 28, s.pos.z - 22, s.pos.x + 28, s.pos.z + 22);
    g.push(...trench);
    addStatic(bake(g));
  }

  // ---------- campus buildings and fences (one merged mesh) ----------
  {
    const c = [];
    // perimeter fence with a gate
    const fx = 204, fz = 146;
    const fence = (x0, z0, x1, z1) => {
      const len = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(x1 - x0, z1 - z0);
      c.push(P(box(0.12, 1.8, len), COL.mid, (x0 + x1) / 2, 1.0, (z0 + z1) / 2, 0, ang, 0));
      const n = Math.floor(len / 10);
      for (let k = 0; k <= n; k++) { const t = k / Math.max(1, n); c.push(P(box(0.3, 2.2, 0.3), COL.grey, x0 + (x1 - x0) * t, 1.1, z0 + (z1 - z0) * t)); }
    };
    fence(-fx, -fz, fx, -fz); fence(-fx, -fz, -fx, fz); fence(fx, -fz, fx, fz); fence(-fx, fz, -68, fz); fence(-52, fz, fx, fz);
    // gatehouse and barrier
    c.push(P(box(8, 3.6, 6), COL.white, -44, 1.8, 136), P(box(9, 0.4, 7), COL.line, -44, 3.8, 136), P(box(7.6, 1.2, 0.2), COL.glass, -44, 2.4, 132.9));
    c.push(P(box(0.6, 1.2, 0.6), COL.ink2, -66, 0.6, 140), P(box(12, 0.18, 0.18), COL.bad, -60, 1.15, 140));
    // central canteen with a roof terrace
    c.push(P(box(26, 6, 16), COL.white, 0, 3, 0), P(box(27, 0.5, 17), COL.line, 0, 6.2, 0), P(box(24, 2.4, 0.25), COL.glass, 0, 3.4, 8.05), P(box(24, 2.4, 0.25), COL.glass, 0, 3.4, -8.05));
    for (let x = -10; x <= 10; x += 5) c.push(P(cyl(1.6, 0.12, 12), COL.mid, x, 6.6, 3), P(cyl(0.08, 1.8, 5), COL.grey, x, 7.4, 3), P(new THREE.ConeGeometry(1.8, 0.6, 10), COL.white, x, 8.4, 3));
    rect(-16, -12, 16, 12);
    // substation: fenced yard with transformers
    { const sx = -80, sz = 100;
      c.push(P(box(26, 0.2, 18), COL.line, sx, 0.1, sz));
      for (let k = 0; k < 3; k++) { const x = sx - 8 + k * 8; c.push(P(box(4, 3.2, 3), COL.mid, x, 1.8, sz - 2), P(box(4.4, 0.3, 3.4), COL.grey, x, 3.5, sz - 2)); for (const dz of [-0.9, 0, 0.9]) c.push(P(cyl(0.18, 1.6, 6), COL.white, x, 4.4, sz - 2 + dz)); }
      c.push(P(box(8, 3, 4), COL.white, sx + 6, 1.5, sz + 5));
      for (const [x0, z0, x1, z1] of [[sx - 13, sz - 9, sx + 13, sz - 9], [sx - 13, sz + 9, sx + 13, sz + 9], [sx - 13, sz - 9, sx - 13, sz + 9], [sx + 13, sz - 9, sx + 13, sz + 9]]) {
        const len = Math.hypot(x1 - x0, z1 - z0); c.push(P(box(0.1, 1.6, len), COL.mid, (x0 + x1) / 2, 0.9, (z0 + z1) / 2, 0, Math.atan2(x1 - x0, z1 - z0), 0));
      }
      rect(sx - 15, sz - 11, sx + 15, sz + 11); }
    // water tower
    { const wx = 80, wz = -102;
      for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) c.push(P(cyl(0.3, 16, 6), COL.grey, wx + dx, 8, wz + dz));
      c.push(P(cyl(5.2, 6, 16), COL.white, wx, 18, wz), P(new THREE.ConeGeometry(5.6, 2.4, 16), COL.line, wx, 22.2, wz), P(cyl(5.3, 0.4, 16), COL.mid, wx, 15.2, wz));
      rect(wx - 8, wz - 8, wx + 8, wz + 8); }
    // warehouse with loading bays
    { const hx = 82, hz = 100;
      c.push(P(box(34, 10, 20), COL.white, hx, 5, hz), P(cyl(10.4, 34, 16, 10.4), COL.line, hx, 10, hz, 0, 0, Math.PI / 2));
      for (let k = -2; k <= 2; k++) c.push(P(box(4.4, 5, 0.3), COL.mid, hx + k * 6.4, 2.6, hz - 10.1));
      rect(hx - 19, hz - 14, hx + 19, hz + 12); }
    // office annex near control and a small lab near final
    c.push(P(box(18, 12, 14), COL.white, -170, 6, -70), P(box(18.6, 0.4, 14.6), COL.line, -170, 12.2, -70));
    for (let y = 2.4; y < 12; y += 3.2) c.push(P(box(18.2, 1.2, 14.2), COL.glass, -170, y, -70));
    rect(-181, -79, -159, -61);
    c.push(P(box(22, 7, 14), COL.white, 165, 3.5, 72), P(box(22.6, 0.4, 14.6), COL.line, 165, 7.2, 72), P(box(20, 1.6, 0.25), COL.glass, 165, 4.2, 64.9));
    rect(152, 63, 178, 81);
    // solar canopy over the east car park
    for (let x = 44; x <= 92; x += 8) for (const z of [11.4, 30.6]) c.push(P(box(7.6, 0.18, 6.2), COL.glass, x, 4.6, z, z < 20 ? 0.18 : -0.18, 0, 0), P(cyl(0.14, 4.4, 5), COL.grey, x, 2.2, z));
    addStatic(bake(c));
  }

  // ---------- instanced props: trees, parked cars, lamp posts ----------
  const fibrePts = [];
  for (const v of linkView) for (let k = 0; k <= 60; k++) fibrePts.push(v.L.curve.getPointAt(k / 60));
  const inAvoid = (x, z, pad = 0) => avoid.some(([x0, z0, x1, z1]) => x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad);
  {
    const trees = [];
    const tryTree = (x, z) => {
      if (Math.abs(x) > 198 || Math.abs(z) > 140 || inAvoid(x, z, 1.5)) return;
      if (trees.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < 20)) return;
      if (fibrePts.some((f) => (f.x - x) ** 2 + (f.z - z) ** 2 < 36)) return;
      trees.push({ x, z, s: 0.8 + R() * 0.5, r: R() * 6.28, c: R() });
    };
    for (let x = -RX + 8; x <= RX - 8; x += 13) { tryTree(x, -RZ - 10); tryTree(x, RZ + 10); tryTree(x, -RZ + 10); tryTree(x, RZ - 10); }
    for (let z = -RZ + 10; z <= RZ - 10; z += 13) { tryTree(-RX - 10, z); tryTree(RX + 10, z); }
    for (let k = 0; k < 900 && trees.length < 260; k++) {
      const edge = R() < 0.55;
      const x = edge ? (R() < 0.5 ? -1 : 1) * (170 + R() * 28) : -195 + R() * 390;
      const z = edge ? -138 + R() * 276 : (R() < 0.5 ? -1 : 1) * (112 + R() * 28);
      if (R() < 0.3) tryTree(-190 + R() * 380, -135 + R() * 270); else tryTree(x, z);
    }
    const im = new THREE.InstancedMesh(keep(treeGeo()), matV, trees.length);
    trees.forEach((t, i) => {
      _m.compose(_v.set(t.x, 0, t.z), _q.setFromEuler(_e.set(0, t.r, 0)), _s.set(t.s, t.s * (0.9 + t.c * 0.3), t.s));
      im.setMatrixAt(i, _m); im.setColorAt(i, _c.setHex(t.c < 0.33 ? 0xffffff : t.c < 0.66 ? 0xf1f3f7 : 0xe4e8ee));
    });
    _s.set(1, 1, 1); im.computeBoundingSphere(); im.matrixAutoUpdate = false; scene.add(im);

    const cars = [], tints = [0xffffff, 0xffffff, 0xe3e6ee, 0xc9ced9, 0x8a90a0, 0x5b6170, 0x2a2d35];
    for (const [x0, z0, x1, z1] of [[-96, -34, -40, -8], [40, 8, 96, 34]]) {
      for (let x = x0 + 2.5; x <= x1 - 2; x += 3) for (const [z, ry] of [[z0 + 3.4, Math.PI / 2], [z1 - 3.4, -Math.PI / 2]]) if (R() < 0.72) cars.push({ x, z, ry: ry + (R() - 0.5) * 0.08, c: tints[Math.floor(R() * tints.length)] });
    }
    for (const [x, z] of [[-150, 26], [-142, 26], [150, -26], [158, -26]]) cars.push({ x, z, ry: Math.PI / 2, c: tints[Math.floor(R() * tints.length)] });
    const cm = new THREE.InstancedMesh(keep(carGeo()), matV, cars.length);
    cars.forEach((cc, i) => { _m.compose(_v.set(cc.x, 0, cc.z), _q.setFromEuler(_e.set(0, cc.ry, 0)), _s); cm.setMatrixAt(i, _m); cm.setColorAt(i, _c.setHex(cc.c)); });
    cm.computeBoundingSphere(); cm.matrixAutoUpdate = false; scene.add(cm);

    const lamps = [];
    for (let x = -RX + 12; x <= RX - 12; x += 22) { lamps.push([x, -RZ + 6.5, -Math.PI / 2]); lamps.push([x + 11, RZ - 6.5, Math.PI / 2]); }
    for (let z = -RZ + 18; z <= RZ - 18; z += 22) { lamps.push([-RX + 6.5, z, Math.PI]); lamps.push([RX - 6.5, z, 0]); }
    const lm = new THREE.InstancedMesh(keep(lampGeo()), matV, lamps.length);
    lamps.forEach(([x, z, ry], i) => { _m.compose(_v.set(x, 0, z), _q.setFromEuler(_e.set(0, ry, 0)), _s); lm.setMatrixAt(i, _m); });
    lm.computeBoundingSphere(); lm.matrixAutoUpdate = false; scene.add(lm);
  }

  // ---------- moving vehicles on the ring road (two InstancedMeshes) ----------
  const ringPts = [];
  for (const [x, z, dx, dz] of [[-RX, -RZ, 1, 1], [RX, -RZ, -1, 1], [RX, RZ, -1, -1], [-RX, RZ, 1, -1]]) {
    ringPts.push(new THREE.Vector3(x, 0, z + dz * 12), new THREE.Vector3(x + dx * 3.5, 0, z + dz * 3.5), new THREE.Vector3(x + dx * 12, 0, z));
  }
  // order the corners so the loop runs clockwise without crossing
  const ring = new THREE.CatmullRomCurve3([
    ringPts[0], ringPts[1], ringPts[2], ringPts[5], ringPts[4], ringPts[3], ringPts[6], ringPts[7], ringPts[8], ringPts[11], ringPts[10], ringPts[9],
  ].reverse(), true, 'centripetal');
  const ringLUT = makeLUT(ring, 400);
  const ringLen = ring.getLength();
  const vehicles = [];
  for (let k = 0; k < 4; k++) vehicles.push({ kind: 0, u: k / 4 + 0.05, v: 4.2, lane: 2.4 });
  for (let k = 0; k < 3; k++) vehicles.push({ kind: 1, u: k / 3 + 0.2, v: -3.2, lane: -2.4 });
  for (let k = 0; k < 2; k++) vehicles.push({ kind: 2, u: k / 2 + 0.6, v: 6.5, lane: 2.4 });
  const vehMesh = [agvGeo(), forkliftGeo(), truckGeo()].map((g, kind) => {
    const n = vehicles.filter((v) => v.kind === kind).length;
    const im = new THREE.InstancedMesh(keep(g), matV, n);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false; scene.add(im);
    return im;
  });
  const _vp = new THREE.Vector3(), _vd = new THREE.Vector3();
  function placeVehicles() {
    const idx = [0, 0, 0];
    for (const v of vehicles) {
      const u = ((v.u % 1) + 1) % 1;
      lutAt(ringLUT, u, _vp); lutDir(ringLUT, u, _vd);
      if (v.v < 0) _vd.negate();
      // lateral lane offset (right-hand side of travel)
      _vp.x += -_vd.z * v.lane * Math.sign(v.v); _vp.z += _vd.x * v.lane * Math.sign(v.v);
      _m.compose(_vp, _q.setFromEuler(_e.set(0, Math.atan2(-_vd.z, _vd.x), 0)), _s);
      vehMesh[v.kind].setMatrixAt(idx[v.kind]++, _m);
    }
    for (const im of vehMesh) im.instanceMatrix.needsUpdate = true;
  }
  placeVehicles();
  function stepVehicles(dt) {
    for (const v of vehicles) v.u += (v.v * dt) / ringLen;
    placeVehicles();
  }

  // ---------- labels ----------
  const labels = [];
  for (const s of stations) {
    const L = labelTexture(512, 150); keep(L.tex);
    drawStationLabel(L, s.name);
    const sp = makeSprite(L.tex, 0.05, 512 / 150);
    sp.position.set(s.pos.x, (stationHeight[s.id] || 12) + 4, s.pos.z); scene.add(sp); keep(sp.material);
    labels.push({ L, sp, name: s.name });
  }
  // gauges float above each fibre's mid-point on a thin stalk
  {
    const stalks = [];
    for (const v of linkView) {
      const G = labelTexture(512, 168); keep(G.tex);
      const sp = makeSprite(G.tex, 0.056, 512 / 168);
      sp.position.set(v.mid.x, v.mid.y + 9, v.mid.z); scene.add(sp); keep(sp.material);
      v.gauge = { ...G, sp };
      stalks.push(beam(new THREE.Vector3(v.mid.x, v.mid.y + 0.6, v.mid.z), new THREE.Vector3(v.mid.x, v.mid.y + 9, v.mid.z), 0.08, COL.grey, 4));
      redrawGauge(v);
    }
    addStatic(bake(stalks));
  }
  function redrawGauge(v) {
    const s = v.state;
    const key = `${pct(s.qber)?.toFixed(1)}|${s.status}|${s.keyBits == null ? '' : Math.round(s.keyBits)}|${v.eve}`;
    if (key === v.gaugeKey) return false;
    v.gaugeKey = key;
    drawGauge(v.gauge, v.L, { ...s, eve: v.eve });
    return true;
  }

  // ---------- Eve taps ----------
  const eveTony = callStation('eve');
  const eveGeo = keep(eveTony ? eveTony.geometry : fallbackEve());
  for (const v of linkView) {
    const g = new THREE.Group();
    const base = v.mid.clone().addScaledVector(v.side, 4.5); base.y = 0;
    const tapScale = eveTony ? Math.max(1, 5 / Math.max(1, eveTony.height)) : 1.6;
    const tap = new THREE.Mesh(eveGeo, matV); tap.position.copy(base); tap.scale.setScalar(tapScale);
    tap.rotation.y = Math.atan2(-v.side.x, -v.side.z); // face the fibre
    v.eveRy = tap.rotation.y;
    const topY = (eveTony ? eveTony.height * 0.85 : 3.8) * tapScale;
    const wire = new THREE.Mesh(keep(bake([
      beam(new THREE.Vector3(base.x, topY, base.z), v.mid.clone().addScaledVector(v.side, 0.2), 0.09, COL.eve, 5),
      P(cyl(0.85, 1.6, 10), COL.eve, v.mid.x, v.mid.y, v.mid.z, ...(() => { const t = v.L.curve.getTangentAt(0.5); _q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), t); _e.setFromQuaternion(_q); return [_e.x, _e.y, _e.z]; })()),
    ])), matV);
    g.add(tap, wire); g.visible = false; scene.add(g);
    v.eveGroup = g; v.eveTap = tap;
  }

  // ---------- photons: one pooled InstancedMesh ----------
  const photonMesh = new THREE.InstancedMesh(keep(new THREE.SphereGeometry(1.15, 8, 6)), keep(new THREE.MeshBasicMaterial({ color: 0xffffff })), PHOTON_MAX);
  photonMesh.count = 0; photonMesh.frustumCulled = false; photonMesh.renderOrder = 2;
  photonMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  photonMesh.setColorAt(0, _c.setHex(COL.cobalt)); photonMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  scene.add(photonMesh);
  const photons = [];
  const _pp = new THREE.Vector3();
  const C_COBALT = new THREE.Color(COL.cobalt), C_EVE = new THREE.Color(COL.eve), C_BAD = new THREE.Color(COL.bad);
  function stepPhotons(now) {
    let w = 0, c = 0;
    for (let i = 0; i < photons.length; i++) {
      const p = photons[i];
      const u = (now - p.t0) / PHOTON_MS;
      const hold = p.err ? 0.28 : 0.04;
      if (u > 1 + hold) continue; // done: drop
      photons[w++] = p;
      if (u < 0) continue; // not launched yet
      const uu = Math.min(u, 1), k = p.rev ? 1 - uu : uu;
      lutAt(p.lut, k, _pp);
      _pp.x += p.ox; _pp.y += p.oy; _pp.z += p.oz;
      let sc = 1, col = C_COBALT;
      if (p.eve && uu > 0.5) col = C_EVE;
      if (p.err && u >= 0.9) { col = C_BAD; sc = 1.6 + 0.6 * Math.sin(Math.min(1, (u - 0.9) / (0.1 + hold)) * Math.PI); }
      if (u > 1 && !p.err) sc = Math.max(0.01, 1 - (u - 1) / hold);
      _m.makeScale(sc, sc, sc).setPosition(_pp);
      photonMesh.setMatrixAt(c, _m); photonMesh.setColorAt(c, col); c++;
    }
    photons.length = w;
    photonMesh.count = c;
    photonMesh.instanceMatrix.needsUpdate = true; photonMesh.instanceColor.needsUpdate = true;
  }

  // ---------- packets: envelope + padlock riding the fibres ----------
  const packetMesh = new THREE.InstancedMesh(keep(packetGeo()), matV, PACKET_MAX);
  packetMesh.count = 0; packetMesh.frustumCulled = false; packetMesh.renderOrder = 3;
  packetMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(packetMesh);
  const packets = [];
  const _pk = new THREE.Vector3(), _pd = new THREE.Vector3();
  const segDur = (L) => 0.7 + 0.55 * L.lengthKm;
  function stepPackets(dt) {
    let c = 0;
    for (let i = 0; i < packets.length; i++) {
      const p = packets[i];
      p.t += dt;
      const seg = p.segs[p.seg];
      let spin = 0, lift = 0, sc = 1;
      if (p.phase === 'move') {
        const u = Math.min(1, p.t / seg.dur);
        const k = seg.rev ? 1 - u : u, e = easeIO(u);
        lutAt(seg.lut, seg.rev ? 1 - e : e, _pk); lutDir(seg.lut, k, _pd); if (seg.rev) _pd.negate();
        if (u >= 1) {
          p.t = 0;
          if (p.seg < p.segs.length - 1) p.phase = 'pause'; else p.phase = 'done';
        }
      } else if (p.phase === 'pause') { // at the trusted relay: decrypt with k1, re-encrypt with k2
        lutAt(seg.lut, seg.rev ? 0 : 1, _pk); _pd.set(1, 0, 0);
        const u = Math.min(1, p.t / 0.3);
        spin = u * Math.PI * 2; lift = Math.sin(u * Math.PI) * 1.4; sc = 1 + 0.25 * Math.sin(u * Math.PI);
        if (p.t >= 0.3) { p.t = 0; p.seg++; p.phase = 'move'; }
      }
      if (p.phase === 'done') { p.finish(); continue; }
      const yaw = Math.atan2(-_pd.z, _pd.x) + spin;
      _m.compose(_v.set(_pk.x, _pk.y + 3.4 + lift, _pk.z), _q.setFromEuler(_e.set(0, yaw, 0)), _s.set(sc * 1.7, sc * 1.7, sc * 1.7));
      _s.set(1, 1, 1);
      packetMesh.setMatrixAt(c++, _m);
    }
    for (let i = packets.length - 1; i >= 0; i--) if (packets[i].phase === 'done') packets.splice(i, 1);
    packetMesh.count = c; packetMesh.instanceMatrix.needsUpdate = true;
  }

  // ---------- hover ring + picking proxies (never drawn) ----------
  const hoverRing = new THREE.Mesh(keep(new THREE.RingGeometry(25, 26.4, 72)), keep(new THREE.MeshBasicMaterial({ color: COL.cobalt, side: THREE.DoubleSide })));
  hoverRing.rotation.x = -Math.PI / 2; hoverRing.visible = false; hoverRing.renderOrder = 1; scene.add(hoverRing);
  const proxies = new THREE.Group();
  const proxyMat = keep(new THREE.MeshBasicMaterial());
  stations.forEach((s, i) => {
    const h = stationHeight[s.id] || 12;
    const m = new THREE.Mesh(keep(new THREE.BoxGeometry(44, h, 34)), proxyMat);
    m.position.set(s.pos.x, h / 2, s.pos.z); m.userData.hit = { type: 'station', id: s.id, index: i }; proxies.add(m);
  });
  linkView.forEach((v, i) => {
    const m = new THREE.Mesh(keep(new THREE.TubeGeometry(v.L.curve, 48, 3.2, 5, false)), proxyMat);
    m.userData.hit = { type: 'link', index: i, id: v.L.id }; proxies.add(m);
    const g = new THREE.Mesh(keep(new THREE.BoxGeometry(5, 5, 5)), proxyMat); // the gauge stalk counts too
    g.position.set(v.mid.x, v.mid.y + 6, v.mid.z); g.userData.hit = m.userData.hit; proxies.add(g);
  });
  proxies.updateMatrixWorld(true);

  // ---------- state ----------
  const extras = [];
  function notifyExtras(i) { for (const x of extras) if (x.onLinkState) { try { x.onLinkState(i); } catch (e) { logOnce(e); } } }
  const st = {
    raf: 0, last: 0, dirty: true, idle: 0, onScreen: true, disposed: false,
    reduced: opts.reducedMotion ?? (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches),
    ambient: opts.ambient !== false, userMoved: false, ambAcc: 0, tween: null, route: null, eveOn: 0, pickCbs: [], hover: null,
    frames: [], lastFrame: 0, info: { calls: 0, triangles: 0 }, errLogged: false,
  };
  const logOnce = (e) => { if (!st.errLogged) { st.errLogged = true; console.error('[twin] frame error (logged once):', e); } };

  function applyLinkColor(v, now = performance.now()) {
    const base = STATUS_COL[v.state.status] ?? COL.grey;
    _c.setHex(base);
    if (st.route && !st.route.has(v.L.index)) _c.lerp(_c2.setHex(0xd5d9e3), 0.6);
    if (v.eve) {
      const k = st.reduced ? 1 : 0.5 + 0.5 * Math.sin(now / 160);
      _c.lerp(C_EVE, k);
    }
    v.mat.color.copy(_c);
    v.mat.emissive.copy(_c).multiplyScalar(0.35);
    const inRoute = !!(st.route && st.route.has(v.L.index)), hov = st.hover === 'link' + v.L.index;
    v.halo.visible = inRoute || hov;
    v.haloMat.color.setHex(v.eve ? 0xf6d5cc : inRoute ? COL.cobaltWash : 0xe3e6ee);
  }
  linkView.forEach((v) => applyLinkColor(v));

  // ---------- loop: render on demand ----------
  function render(now) {
    renderer.render(scene, camera);
    st.info.calls = renderer.info.render.calls; st.info.triangles = renderer.info.render.triangles;
    st.frames.push(now); st.lastFrame = now;
    while (st.frames.length && now - st.frames[0] > 1000) st.frames.shift();
  }
  const busy = () => photons.length > 0 || packets.length > 0 || !!st.tween || !!st.camAnim || (st.eveOn > 0 && !st.reduced);
  const ambientOn = () => st.ambient && !st.reduced;
  function kick() {
    if (!st.raf && !st.disposed && st.onScreen && !document.hidden) { st.last = performance.now(); st.raf = requestAnimationFrame(tick); }
  }
  function invalidate() { st.dirty = true; kick(); }
  function tick(now) {
    st.raf = 0;
    if (st.disposed) return;
    const dt = Math.min(0.1, Math.max(0, (now - st.last) / 1000)); st.last = now;
    try {
      if (st.tween) stepTween(now);
      if (st.camAnim) { let more = false; try { more = st.camAnim(now, dt); } catch (e) { logOnce(e); } if (!more) st.camAnim = null; st.dirty = true; }
      if (controls.update()) st.dirty = true;
      if (photons.length) { stepPhotons(now); st.dirty = true; }
      if (packets.length) { stepPackets(dt); st.dirty = true; }
      if (st.eveOn && !st.reduced) {
        for (const v of linkView) if (v.eve) {
          applyLinkColor(v, now);
          const a = Math.min(1, (now - (v.eveT0 || 0)) / 380), back = 1 + 2.2 * Math.pow(a - 1, 3) + 1.2 * Math.pow(a - 1, 2);
          v.eveGroup.scale.set(1, Math.max(0.01, back), 1);
          v.eveTap.rotation.y = v.eveRy + 0.3 * Math.sin(now / 420 + v.L.index);
        }
        st.dirty = true;
      }
      if (ambientOn()) {
        st.ambAcc += dt;
        // ambient life runs at up to 30 frames a second; faster only when something else is moving
        if (st.ambAcc >= 1 / 30 || st.dirty) {
          stepVehicles(st.ambAcc);
          for (const x of extras) if (x.update) { try { x.update(now, st.ambAcc); } catch (e) { logOnce(e); } }
          st.ambAcc = 0; st.dirty = true;
        }
      }
      if (st.dirty) { render(now); st.dirty = false; st.idle = 0; } else st.idle += dt;
    } catch (e) { logOnce(e); st.dirty = false; }
    if (busy() || ambientOn() || st.idle < 0.5) kick();
  }
  const onCtrlChange = () => invalidate();
  const onCtrlStart = () => { st.tween = null; st.camAnim = null; st.userMoved = true; };
  controls.addEventListener('change', onCtrlChange);
  controls.addEventListener('start', onCtrlStart);

  // ---------- camera focus ----------
  function stepTween(now) {
    const t = st.tween, u = Math.max(0, Math.min(1, (now - t.t0) / t.dur)), e = easeIO(u);
    camera.position.lerpVectors(t.p0, t.p1, e); controls.target.lerpVectors(t.q0, t.q1, e);
    st.dirty = true;
    if (u >= 1) st.tween = null;
  }
  function focus(id) {
    let pos, target;
    const s = stById[id];
    const li = typeof id === 'number' ? id : links.findIndex((l) => l.id === id);
    if (s) {
      target = s.pos.clone().setY(6);
      pos = target.clone().add(new THREE.Vector3(s.pos.x * 0.22, 58, 88 + s.pos.z * 0.25));
    } else if (li >= 0 && links[li]) {
      const v = linkView[li];
      target = v.mid.clone().setY(4);
      pos = target.clone().add(new THREE.Vector3(v.mid.x * 0.15, 72, 100 + v.mid.z * 0.2));
    } else { target = HOME.target.clone(); pos = homePos(); }
    st.userMoved = !!(s || li >= 0);
    if (st.reduced) { camera.position.copy(pos); controls.target.copy(target); controls.update(); st.tween = null; invalidate(); return; }
    st.tween = { t0: performance.now(), dur: 950, p0: camera.position.clone(), p1: pos, q0: controls.target.clone(), q1: target };
    invalidate();
  }

  // ---------- picking ----------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function hitAt(cx, cy) {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const h = ray.intersectObjects(proxies.children, false)[0];
    return h ? h.object.userData.hit : null;
  }
  let down = null, hoverQueued = false, lastMove = null;
  const onDown = (e) => { down = { x: e.clientX, y: e.clientY }; };
  const onUp = (e) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y); down = null;
    if (moved > 6) return;
    let hit = null;
    try { hit = hitAt(e.clientX, e.clientY); } catch (err) { logOnce(err); }
    if (!hit) return;
    const out = hit.type === 'station' ? { type: 'station', id: hit.id, index: hit.index } : { type: 'link', index: hit.index, id: hit.id };
    for (const cb of st.pickCbs) { try { cb(out); } catch (err) { console.error('[twin] onPick callback failed', err); } }
  };
  const onMove = (e) => {
    if (e.buttons) return;
    lastMove = e;
    if (hoverQueued) return;
    hoverQueued = true;
    requestAnimationFrame(() => {
      hoverQueued = false;
      if (st.disposed || !lastMove) return;
      let hit = null;
      try { hit = hitAt(lastMove.clientX, lastMove.clientY); } catch (err) { logOnce(err); }
      canvas.style.cursor = hit ? 'pointer' : '';
      const key = hit ? hit.type + hit.index : null;
      if (key !== st.hover) {
        st.hover = key;
        if (hit && hit.type === 'station') { hoverRing.position.set(stations[hit.index].pos.x, 0.2, stations[hit.index].pos.z); hoverRing.visible = true; } else hoverRing.visible = false;
        linkView.forEach((v) => applyLinkColor(v));
        invalidate();
      }
    });
  };
  const onLeave = () => { canvas.style.cursor = ''; if (st.hover) { st.hover = null; hoverRing.visible = false; linkView.forEach((v) => applyLinkColor(v)); invalidate(); } };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', onLeave);

  // ---------- size and visibility ----------
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // keep the whole campus in view on narrow (phone) screens
    camera.fov = w / h < 0.9 ? 58 : w / h < 1.3 ? 48 : 40;
    camera.updateProjectionMatrix();
    if (!st.userMoved && !st.tween) { camera.position.copy(homePos()); controls.target.copy(HOME.target); controls.update(); }
    else if (!st.userMoved && st.tween && st.tween.intro) st.tween.p1 = homePos();
    invalidate();
  }
  const ro = new ResizeObserver(resize); ro.observe(container);
  let io = null;
  if (typeof IntersectionObserver === 'function') {
    io = new IntersectionObserver(([en]) => { st.onScreen = en.isIntersecting; if (st.onScreen) invalidate(); });
    io.observe(container);
  }
  const onVis = () => { if (!document.hidden) invalidate(); };
  document.addEventListener('visibilitychange', onVis);
  resize();

  // ---------- public API ----------
  const linkAt = (i) => linkView[i] || linkView.find((v) => v.L.id === i) || null;
  const twin = {
    stations, links, scene, camera, renderer, controls,
    setLinkState(i, s = {}) {
      const v = linkAt(i); if (!v) return;
      try {
        for (const k of ['qber', 'status', 'keyBits']) if (s[k] !== undefined) v.state[k] = s[k];
        if (s.eve !== undefined) twin.setEve(v.L.index, !!s.eve);
        if (s.rate !== undefined) v.state.rate = s.rate;
        applyLinkColor(v);
        redrawGauge(v);
        notifyExtras(v.L.index);
        invalidate();
      } catch (e) { logOnce(e); }
    },
    setEve(i, on) {
      const v = linkAt(i); if (!v) return;
      on = !!on;
      if (v.eve === on) return;
      v.eve = on; v.state.eve = on; v.eveGroup.visible = on;
      v.eveTap.position.y = 0; v.eveT0 = performance.now(); v.eveGroup.scale.set(1, st.reduced ? 1 : 0.01, 1);
      st.eveOn = linkView.filter((x) => x.eve).length;
      applyLinkColor(v); redrawGauge(v); notifyExtras(v.L.index); invalidate();
    },
    emitPhotons(i, count, o = {}) {
      const v = linkAt(i); if (!v || st.reduced) { invalidate(); return 0; }
      const n = Math.max(0, Math.min(Math.floor(count) || 0, PHOTON_MAX - photons.length));
      if (!n) return 0;
      const eveF = o.eve === true ? 1 : typeof o.eve === 'number' ? Math.max(0, Math.min(1, o.eve)) : 0;
      const errs = new Set();
      const ne = Math.max(0, Math.min(n, Math.floor(o.errors) || 0));
      while (errs.size < ne) errs.add(Math.floor(Math.random() * n));
      const now = performance.now(), spread = Math.min(700, n * 12);
      const rev = o.reverse === true;
      for (let k = 0; k < n; k++) {
        photons.push({ lut: v.lut, rev, t0: now + (k / n) * spread, eve: Math.random() < eveF, err: errs.has(k), ox: (Math.random() - 0.5) * 0.5, oy: (Math.random() - 0.5) * 0.5, oz: (Math.random() - 0.5) * 0.5 });
      }
      kick();
      return n;
    },
    sendPacket(linkIdxs, o = {}) {
      const ids = (Array.isArray(linkIdxs) ? linkIdxs : [linkIdxs]).map((i) => linkAt(i)).filter(Boolean);
      return new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return; done = true;
          try { if (typeof o.onArrive === 'function') o.onArrive(); } catch (e) { console.error('[twin] onArrive failed', e); }
          resolve();
        };
        if (!ids.length || st.reduced || st.disposed || packets.length >= PACKET_MAX) { Promise.resolve().then(finish); invalidate(); return; }
        // walk the route: work out which way each fibre is travelled
        let cur = ids[0].L.from;
        if (ids.length > 1) { const n1 = ids[1].L; if (cur === n1.from || cur === n1.to) cur = ids[0].L.to; }
        const segs = ids.map((v) => {
          let rev = false;
          if (v.L.from === cur) cur = v.L.to; else if (v.L.to === cur) { rev = true; cur = v.L.from; } else cur = v.L.to;
          return { lut: v.lut, rev, dur: segDur(v.L) };
        });
        packets.push({ segs, seg: 0, t: 0, phase: 'move', finish });
        kick();
      });
    },
    setRoute(linkIdxs) {
      const arr = Array.isArray(linkIdxs) ? linkIdxs : linkIdxs == null ? [] : [linkIdxs];
      st.route = arr.length ? new Set(arr.map((i) => (linkAt(i) ? linkAt(i).L.index : -1))) : null;
      linkView.forEach((v) => applyLinkColor(v));
      notifyExtras(-1);
      invalidate();
    },
    onPick(cb) { if (typeof cb === 'function') st.pickCbs.push(cb); return () => { st.pickCbs = st.pickCbs.filter((x) => x !== cb); }; },
    focus,
    setReducedMotion(b) {
      st.reduced = !!b;
      if (st.reduced) {
        photons.length = 0; photonMesh.count = 0;
        for (const p of packets.splice(0)) p.finish();
        packetMesh.count = 0;
        if (st.tween) { camera.position.copy(st.tween.p1); controls.target.copy(st.tween.q1); st.tween = null; controls.update(); }
      }
      linkView.forEach((v) => { applyLinkColor(v); if (v.eveTap) v.eveTap.rotation.y = v.eveRy; if (v.eveGroup) v.eveGroup.scale.set(1, 1, 1); });
      invalidate();
    },
    setAmbient(b) { st.ambient = !!b; invalidate(); },
    // camera animation driven by the render loop; fn(now, dt) returns true while it wants more frames.
    // Any user drag cancels it.
    animateCamera(fn) { st.tween = null; st.camAnim = typeof fn === 'function' ? fn : null; st.userMoved = true; kick(); },
    stopCamera() { st.camAnim = null; },
    extras: () => extras.map((x) => x.name || '?'),
    extra: (name) => extras.find((x) => x.name === name) || null,
    invalidate,
    stats() {
      const now = performance.now();
      const recent = now - st.lastFrame < 1000;
      let objects = 0;
      scene.traverseVisible((o) => { if (o.isMesh || o.isSprite) objects++; });
      return { fps: recent ? st.frames.filter((t) => now - t <= 1000).length : 0, calls: st.info.calls, triangles: st.info.triangles, objects, photons: photons.length, packets: packets.length, stationsFrom: usedTony ? 'stations.js' : 'built-in' };
    },
    dispose() {
      if (st.disposed) return;
      st.disposed = true;
      if (st.raf) cancelAnimationFrame(st.raf); st.raf = 0;
      for (const p of packets.splice(0)) p.finish();
      for (const x of extras) { try { x.dispose && x.dispose(); } catch (e) { /* ignore */ } }
      ro.disconnect(); if (io) io.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      canvas.removeEventListener('pointerdown', onDown); canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointermove', onMove); canvas.removeEventListener('pointerleave', onLeave);
      controls.removeEventListener('change', onCtrlChange); controls.removeEventListener('start', onCtrlStart);
      controls.dispose();
      scene.traverse((o) => { if (o.isMesh && o.geometry) disposables.add(o.geometry); if (o.isInstancedMesh) o.dispose(); });
      for (const d of disposables) { try { d.dispose && d.dispose(); } catch (e) { /* ignore */ } }
      renderer.dispose();
      canvas.remove();
    },
  };
  // canvas text uses the page font once it has loaded
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      if (st.disposed) return;
      for (const l of labels) drawStationLabel(l.L, l.name);
      for (const v of linkView) { v.gaugeKey = ''; redrawGauge(v); }
      invalidate();
    }).catch(() => {});
  }
  // intro: a short fly-in to the overview
  if (!st.reduced && opts.intro !== false) {
    const p0 = new THREE.Vector3(-260, 420, 520);
    camera.position.copy(p0); controls.update();
    st.tween = { intro: true, t0: performance.now() + 150, dur: 1800, p0, p1: homePos(), q0: HOME.target.clone(), q1: HOME.target.clone() };
  }
  // ---------- extras: optional detail modules in twin/extras/*.js ----------
  // Each module exports install(api) and returns { name, update(now, dt)?, onLinkState(index)?, dispose()? }.
  // update runs at ~30 fps only while ambient motion is on and reduced motion is off.
  // A module that fails to load or install is skipped with a warning; the twin still works.
  const xapi = {
    THREE, scene, camera, controls, renderer, COL, STATUS_COL, STATUS_WORD, FONT, matV, keep, bake, P, box, cyl, beam, mergeGeometries,
    lutAt, lutDir, makeLUT, labelTexture, makeSprite, roundRect, TERM, FIBRE_Y, HOME, homePos,
    stations: stations.map((s) => ({ id: s.id, name: s.name, pos: s.pos.clone(), height: stationHeight[s.id] || 12 })),
    links: linkView.map((v) => ({
      index: v.L.index, id: v.L.id, from: v.L.from, to: v.L.to, lengthKm: v.L.lengthKm, curve: v.L.curve, lut: v.lut, mid: v.mid.clone(), side: v.side.clone(),
      get state() { return v.state; }, get eve() { return v.eve; }, get inRoute() { return !!(st.route && st.route.has(v.L.index)); },
    })),
    reduced: () => st.reduced, ambient: () => st.ambient && !st.reduced, invalidate, twin,
  };
  const names = opts.extras ?? EXTRAS;
  const mods = await Promise.allSettled(names.map((n) => import(`./extras/${n}.js`)));
  mods.forEach((m, i) => {
    if (m.status !== 'fulfilled' || typeof m.value.install !== 'function') { console.warn(`[twin] extra '${names[i]}' not loaded`, m.reason || ''); return; }
    try { const h = m.value.install(xapi); if (h) { h.name = h.name || names[i]; extras.push(h); } } catch (e) { console.warn(`[twin] extra '${names[i]}' failed to install`, e); }
  });
  for (const x of extras) if (x.onLinkState) linkView.forEach((v) => { try { x.onLinkState(v.L.index); } catch (e) { logOnce(e); } });
  invalidate();
  return twin;
}
