// Simulated traffic on the real OSM roads of central Chennai, with working traffic lights.
// This is a SIMULATION: vehicles, speeds and signal timings are modelled, not measured.
// Left-hand traffic (India). Density follows the real Chennai clock (IST, UTC+5:30).
// Called once by city.js: startTraffic({ THREE, scene, invalidate, roads, camera, controls, renderer, ll }).
// No imports: THREE comes in through the api argument. Optional: ./vehicles.js, results/osm/signals.json.

const GRID = 6;                       // metres, junction snap grid
const BASE_VEHICLES = 30000;          // at 100 % density (peak); a dense Chennai peak, simulated
const MAX_SLIDER = 2;                 // density slider up to 200 %
const HZ = 30;
const CYCLE = { green: 20, amber: 3, red: 2 };
const PERIOD = 2 * (CYCLE.green + CYCLE.amber + CYCLE.red);  // 50 s
const STOP_BACK = 6;                  // stop line, metres before the junction
const MAX_LIGHTS = 1500;
const SPEED = { trunk: 40, primary: 40, secondary: 32, tertiary: 25, residential: 18 };
const WEIGHT = { trunk: 6, primary: 6, secondary: 4, tertiary: 2, residential: 1 };
const MAJOR = { trunk: 1, primary: 1, secondary: 1 };
const TYPES = ['car', 'bike', 'auto', 'bus', 'truck'];
const LEN = { car: 4.3, bike: 1.9, auto: 2.7, bus: 11, truck: 7.5 };
const CAR_PALETTE = [[0.95, 0.95, 0.95], [0.97, 0.97, 0.96], [0.75, 0.77, 0.8], [0.72, 0.73, 0.75], [0.45, 0.47, 0.5],
  [0.16, 0.17, 0.19], [0.12, 0.12, 0.13], [0.78, 0.12, 0.12], [0.16, 0.3, 0.7], [0.92, 0.92, 0.9], [0.55, 0.1, 0.1], [0.3, 0.42, 0.62]];
const SHIRTS = [[0.95, 0.95, 0.95], [0.3, 0.45, 0.8], [0.85, 0.3, 0.25], [0.95, 0.8, 0.3], [0.35, 0.6, 0.4], [0.6, 0.6, 0.65]];
const TRUCK_TINTS = [[1, 1, 1], [1, 0.85, 0.55], [0.7, 0.85, 1], [0.8, 1, 0.75]];

function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// IST clock → density share and label
function istClock() {
  const d = new Date(Date.now() + 5.5 * 3600e3);
  const h = d.getUTCHours() + d.getUTCMinutes() / 60;
  if (h >= 8 && h < 11) return { share: 1, label: 'morning peak', h };
  if (h >= 17 && h < 21) return { share: 1, label: 'evening peak', h };
  if (h >= 23 || h < 6) return { share: 0.2, label: 'night, light traffic', h };
  return { share: 0.7, label: h < 12 ? 'morning' : h < 17 ? 'daytime' : 'late evening', h };
}

// ---------- geometry helpers (boxes with vertex colours, merged, non-indexed)
function makeBuilder(THREE) {
  const pos = [], nor = [], col = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  function add(geo, c, x, y, z, ry = 0, rz = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    e.set(0, ry, rz); q.setFromEuler(e); m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(m);
    const p = g.attributes.position.array, n = g.attributes.normal.array;
    for (let i = 0; i < p.length; i += 3) { pos.push(p[i], p[i + 1], p[i + 2]); nor.push(n[i], n[i + 1], n[i + 2]); col.push(c[0], c[1], c[2]); }
  }
  return {
    box(c, lx, ly, lz, x, y, z, ry, rz) { add(new THREE.BoxGeometry(lx, ly, lz), c, x, y, z, ry, rz); },
    cyl(c, r, h, x, y, z, seg = 6, rz = 0) { add(new THREE.CylinderGeometry(r, r, h, seg), c, x, y, z, 0, rz); },
    build() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      return g;
    },
  };
}

function ownVehicles(THREE) {
  const tyre = [0.08, 0.08, 0.09], glass = [0.13, 0.16, 0.2], white = [1, 1, 1], head = [1, 0.97, 0.85], tail = [0.9, 0.1, 0.08];
  const wheel = (b, x, z, r = 0.32) => b.box(tyre, r * 2, r * 2, 0.24, x, r, z);
  // car: body + cabin + windows + wheels + lamps (instance colour tints the white body)
  let b = makeBuilder(THREE);
  b.box(white, 4.2, 0.72, 1.74, 0, 0.66, 0);
  b.box(white, 2.1, 0.62, 1.56, -0.25, 1.32, 0);
  b.box(glass, 2.0, 0.5, 1.6, -0.25, 1.3, 0);
  b.box(glass, 0.08, 0.48, 1.44, 0.82, 1.3, 0, 0, 0.5);
  [-1.35, 1.35].forEach((x) => [-0.8, 0.8].forEach((z) => wheel(b, x, z)));
  b.box(head, 0.06, 0.16, 0.36, 2.11, 0.78, 0.6); b.box(head, 0.06, 0.16, 0.36, 2.11, 0.78, -0.6);
  b.box(tail, 0.06, 0.16, 0.34, -2.11, 0.82, 0.62); b.box(tail, 0.06, 0.16, 0.34, -2.11, 0.82, -0.62);
  const car = b.build();
  // auto-rickshaw: yellow lower body, black canopy, three wheels
  b = makeBuilder(THREE);
  const yel = [0.98, 0.8, 0.1], grn = [0.12, 0.5, 0.25], blk = [0.1, 0.1, 0.1];
  b.box(yel, 1.6, 0.75, 1.3, -0.35, 0.72, 0);
  b.box(grn, 0.6, 0.9, 0.8, 0.75, 0.85, 0);
  b.box(glass, 0.06, 0.55, 0.9, 1.1, 1.5, 0, 0, -0.25);
  b.box(blk, 2.2, 0.14, 1.36, 0.0, 1.95, 0);
  b.box(blk, 0.08, 0.9, 0.08, -1.0, 1.45, 0.62); b.box(blk, 0.08, 0.9, 0.08, -1.0, 1.45, -0.62);
  b.box(blk, 0.08, 0.9, 0.08, 0.95, 1.45, 0.5); b.box(blk, 0.08, 0.9, 0.08, 0.95, 1.45, -0.5);
  b.box(yel, 0.5, 0.35, 1.2, -1.0, 1.15, 0);
  wheel(b, 1.05, 0, 0.26); wheel(b, -0.85, 0.58, 0.26); wheel(b, -0.85, -0.58, 0.26);
  b.box(head, 0.05, 0.14, 0.2, 1.33, 0.9, 0);
  const auto = b.build();
  // MTC bus: red lower, window band, white roof
  b = makeBuilder(THREE);
  const red = [0.75, 0.1, 0.12], cream = [0.95, 0.93, 0.88];
  b.box(red, 11, 1.1, 2.55, 0, 1.05, 0);
  b.box(glass, 10.6, 0.95, 2.58, 0, 2.1, 0);
  b.box(cream, 11, 0.18, 2.55, 0, 2.6, 0);
  b.box(cream, 10.4, 0.3, 2.2, 0, 2.84, 0);
  b.box(glass, 0.08, 1.2, 2.3, 5.52, 1.9, 0);
  b.box([0.98, 0.6, 0.1], 0.06, 0.3, 1.6, 5.52, 2.62, 0);
  [3.6, -3.4].forEach((x) => [-1.15, 1.15].forEach((z) => wheel(b, x, z, 0.5)));
  b.box(head, 0.06, 0.2, 0.4, 5.52, 0.8, 0.9); b.box(head, 0.06, 0.2, 0.4, 5.52, 0.8, -0.9);
  b.box(tail, 0.06, 0.25, 0.35, -5.52, 0.85, 0.95); b.box(tail, 0.06, 0.25, 0.35, -5.52, 0.85, -0.95);
  const bus = b.build();
  // two-wheeler with rider (instance colour tints the shirt)
  b = makeBuilder(THREE);
  const grey = [0.25, 0.27, 0.3], skin = [0.55, 0.38, 0.28];
  b.box(grey, 1.3, 0.35, 0.3, 0, 0.6, 0);
  b.box(blk, 0.7, 0.12, 0.32, -0.25, 0.85, 0);
  b.box(grey, 0.12, 0.6, 0.12, 0.6, 0.95, 0, 0, 0.3);
  b.box(grey, 0.06, 0.06, 0.6, 0.68, 1.22, 0);
  b.box(white, 0.36, 0.62, 0.44, -0.2, 1.25, 0, 0, -0.2);
  b.box(skin, 0.24, 0.26, 0.24, -0.1, 1.7, 0);
  b.box(blk, 0.28, 0.12, 0.28, -0.1, 1.85, 0);
  b.box(grey, 0.5, 0.18, 0.12, 0.15, 0.75, 0.24); b.box(grey, 0.5, 0.18, 0.12, 0.15, 0.75, -0.24);
  b.box(tyre, 0.56, 0.56, 0.1, 0.65, 0.28, 0); b.box(tyre, 0.56, 0.56, 0.1, -0.6, 0.28, 0);
  b.box(head, 0.05, 0.12, 0.12, 0.72, 1.05, 0);
  const bike = b.build();
  // truck (lorry): orange cab, wooden-looking body, painted bumper
  b = makeBuilder(THREE);
  const org = [0.95, 0.5, 0.12], wood = [0.62, 0.42, 0.22], tarp = [0.2, 0.42, 0.7];
  b.box(org, 1.7, 1.6, 2.3, 2.85, 1.4, 0);
  b.box(glass, 0.06, 0.7, 2.1, 3.71, 1.75, 0);
  b.box(wood, 5.4, 1.4, 2.4, -0.7, 1.55, 0);
  b.box(tarp, 5.2, 0.5, 2.3, -0.7, 2.5, 0);
  b.box(grey, 7.2, 0.25, 1.6, 0, 0.62, 0);
  b.box([0.85, 0.15, 0.15], 0.1, 0.3, 2.3, 3.72, 0.65, 0);
  [2.9, -1.6, -2.7].forEach((x) => [-1.0, 1.0].forEach((z) => wheel(b, x, z, 0.48)));
  b.box(head, 0.05, 0.2, 0.3, 3.72, 1.0, 0.85); b.box(head, 0.05, 0.2, 0.3, 3.72, 1.0, -0.85);
  const truck = b.build();
  return { car, auto, bus, bike, truck };
}

function signalGeometries(THREE) {
  const b = makeBuilder(THREE);
  const pole = [0.3, 0.32, 0.36], house = [0.09, 0.09, 0.1], stripe = [0.95, 0.95, 0.95];
  b.cyl(pole, 0.11, 5.4, 0, 2.7, 0, 6);
  b.box(stripe, 0.24, 0.5, 0.24, 0, 0.9, 0);
  b.box(house, 0.42, 1.95, 0.42, 0, 4.6, 0);
  b.box(house, 0.6, 0.06, 0.6, 0, 5.62, 0);
  const lamp = new THREE.IcosahedronGeometry(0.27, 0);
  return { pole: b.build(), lamp };
}

// ---------- road graph
function buildGraph(roads) {
  const key = (x, y) => (Math.round(x / GRID) + 20000) * 40000 + (Math.round(y / GRID) + 20000);
  const cnt = new Map();
  for (const w of roads) {
    const seen = new Set();
    for (const p of w.p) { const k = key(p[0], p[1]); if (!seen.has(k)) { seen.add(k); cnt.set(k, (cnt.get(k) || 0) + 1); } }
  }
  const nodeId = new Map(), nodes = [];
  const node = (p) => { const k = key(p[0], p[1]); let i = nodeId.get(k); if (i == null) { i = nodes.length; nodeId.set(k, i); nodes.push({ x: p[0], y: p[1], out: [], deg: 0, major: 0, cls: 0 }); } return i; };
  const de = [];   // directed edges
  function mk(pts, cls, from, to, lanes) {
    const n = pts.length / 2, cum = new Float64Array(n);
    for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
    const d = { pts, cum, L: cum[n - 1], cls, from, to, rev: -1, lanes, sig: -1, grp: 0, v0: SPEED[cls] / 3.6, w: WEIGHT[cls] };
    // approach heading into "to": last segment direction
    const dx = pts[2 * n - 2] - pts[2 * n - 4], dy = pts[2 * n - 1] - pts[2 * n - 3];
    d.grp = Math.abs(dy) >= Math.abs(dx) ? 0 : 1;   // 0 = north-south, 1 = east-west
    de.push(d); nodes[from].out.push(de.length - 1);
    return de.length - 1;
  }
  for (const w of roads) {
    const cls = SPEED[w.k] ? w.k : 'residential';
    const P = w.p; if (!P || P.length < 2) continue;
    const major = !!MAJOR[cls];
    let perDir = major ? 2 : 1;
    if (w.n) perDir = Math.max(1, Math.min(3, Math.round(w.o ? w.n : w.n / 2)));
    let start = 0, startKey = key(P[0][0], P[0][1]);
    for (let i = 1; i < P.length; i++) {
      const k = key(P[i][0], P[i][1]);
      const isNode = i === P.length - 1 || cnt.get(k) >= 2;
      if (!isNode || k === startKey) continue;
      const seg = P.slice(start, i + 1);
      const fwd = new Float64Array(seg.length * 2), bwd = new Float64Array(seg.length * 2);
      seg.forEach((p, j) => { fwd[2 * j] = p[0]; fwd[2 * j + 1] = p[1]; const r = seg.length - 1 - j; bwd[2 * r] = p[0]; bwd[2 * r + 1] = p[1]; });
      const a = node(P[start]), b2 = node(P[i]);
      const f = mk(fwd, cls, a, b2, perDir);
      if (de[f].L < 0.5) { de.pop(); nodes[a].out.pop(); start = i; startKey = k; continue; }
      if (!w.o) { const r = mk(bwd, cls, b2, a, perDir); de[f].rev = r; de[r].rev = f; }
      for (const nn of [a, b2]) { nodes[nn].deg++; if (cls !== 'residential') nodes[nn].major++; nodes[nn].cls += WEIGHT[cls]; }
      start = i; startKey = k;
    }
  }
  return { nodes, de, key, nodeId };
}

// ---------- main
export function startTraffic(api) {
  const ctl = { stats: () => ({ vehicles: 0, moving: 0, stopped: 0, lights: 0, lightSource: 'junctions', drawCalls: 0 }), dispose() {} };
  // before the lights exist, offsets are queued and applied once init() has built them
  ctl.setSignalOffsets = (list) => { ctl._pendingOffsets = list || []; return 0; };
  try { init(api, ctl).catch((e) => console.warn('traffic off', e)); } catch (e) { console.warn('traffic off', e); }
  return ctl;
}

async function init(api, ctl) {
  const { THREE, scene } = api;
  const rnd = mulberry32(20261215);
  const G = buildGraph(api.roads || []);
  const { nodes, de } = G;
  if (!de.length) return;

  // ---- vehicle geometry (optional shared models from vehicles.js)
  let geos = null;
  try { const m = await import('./vehicles.js?v=0905'); if (m && typeof m.vehicleGeometries === 'function') geos = m.vehicleGeometries(THREE); } catch (e) { /* use our own */ }
  const own = (!geos || TYPES.some((t) => !geos[t])) ? ownVehicles(THREE) : null;
  if (own) geos = Object.assign({}, own, geos || {});

  // ---- traffic lights: OSM signals if available, else detected junctions
  let lightSource = 'junctions';
  const sigNodes = new Map(); // node index -> light index
  try {
    const r = await fetch('results/osm/signals.json');
    if (r && r.ok) {
      const S = (await r.json()).signals || [];
      // snap each signal to the nearest graph node within 25 m
      const cell = 25, grid = new Map();
      nodes.forEach((n, i) => { if (n.deg < 2) return; const k = Math.floor(n.x / cell) + ',' + Math.floor(n.y / cell); (grid.get(k) || grid.set(k, []).get(k)).push(i); });
      for (const s of S) {
        if (sigNodes.size >= MAX_LIGHTS) break;
        const cx = Math.floor(s.x / cell), cy = Math.floor(s.y / cell); let best = -1, bd = 25;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of grid.get((cx + a) + ',' + (cy + b)) || []) { const d = Math.hypot(nodes[i].x - s.x, nodes[i].y - s.y); if (d < bd) { bd = d; best = i; } }
        if (best >= 0 && !sigNodes.has(best)) sigNodes.set(best, sigNodes.size);
      }
      if (sigNodes.size) lightSource = 'osm';
    }
  } catch (e) { /* fall back */ }
  if (!sigNodes.size) {
    const cand = [];
    nodes.forEach((n, i) => { if (n.deg >= 3 && n.major >= 2) cand.push(i); });
    cand.sort((a, b) => nodes[b].cls - nodes[a].cls);
    // keep lights at least 60 m apart
    const taken = new Set(), cell = 60;
    for (const i of cand) {
      if (sigNodes.size >= MAX_LIGHTS) break;
      const n = nodes[i], cx = Math.floor(n.x / cell), cy = Math.floor(n.y / cell); let near = false;
      for (let a = -1; a <= 1 && !near; a++) for (let b = -1; b <= 1 && !near; b++) for (const j of (taken[(cx + a) + ',' + (cy + b)] || [])) if (Math.hypot(nodes[j].x - n.x, nodes[j].y - n.y) < 60) { near = true; break; }
      if (near) continue;
      (taken[cx + ',' + cy] || (taken[cx + ',' + cy] = [])).push(i);
      sigNodes.set(i, sigNodes.size);
    }
  }
  const lights = [];
  for (const [ni, li] of sigNodes) { let h = (ni * 2654435761) >>> 0; lights[li] = { node: ni, off: (h % 5000) / 100, state: -1 }; }
  de.forEach((d) => { const li = sigNodes.get(d.to); if (li != null) d.sig = li; });
  // signal-timing hook: shift the phase of the light nearest each {x, y, offset_s} (scene metres, same frame
  // as signals.json). An empty list restores the original phases. Returns how many lights were shifted.
  lights.forEach((L) => { L.off0 = L.off; });
  ctl.setSignalOffsets = (list) => {
    lights.forEach((L) => { L.off = L.off0; L.per = 0; });
    let n = 0;
    for (const o of list || []) {
      const x = Number(o && o.x), y = Number(o && o.y), off = Number(o && (o.offset_s != null ? o.offset_s : o.offset));
      if (!isFinite(x) || !isFinite(y) || !isFinite(off)) continue;
      let best = null, bd = 150; // only lights within 150 m
      for (const L of lights) { const nd = nodes[L.node], d = Math.hypot(nd.x - x, nd.y - y); if (d < bd) { bd = d; best = L; } }
      if (best) { const per = Number(o.cycle_s) > 0 ? Number(o.cycle_s) : 0; best.per = per; best.off = per ? -off : best.off0 + off; n++; } // with a plan cycle, main-road green starts at offset_s
    }
    if (api.invalidate) api.invalidate();
    return n;
  };
  if (ctl._pendingOffsets) { ctl.setSignalOffsets(ctl._pendingOffsets); ctl._pendingOffsets = null; }
  // light state for an approach group at time t: 0 green, 1 amber, 2 red
  const lightState = (L, grp, t) => {
    const P = L.per || PERIOD, k = P / PERIOD;
    let u = ((t + L.off) % P + P) % P; const half = P / 2;
    if (grp === 1) u = (u + half) % P;
    if (u < CYCLE.green * k) return 0; if (u < (CYCLE.green + CYCLE.amber) * k) return 1; return 2;
  };

  // ---- meshes
  const tmp = new THREE.Matrix4(), col = new THREE.Color();
  const vmat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const POOL = Math.round(BASE_VEHICLES * MAX_SLIDER);
  const mix = [['car', 0.55], ['bike', 0.2], ['auto', 0.12], ['bus', 0.06], ['truck', 0.07]];
  const vtype = new Uint8Array(POOL);
  for (let i = 0; i < POOL; i++) { let r = rnd(), t = 0; while (t < mix.length - 1 && r >= mix[t][1]) { r -= mix[t][1]; t++; } vtype[i] = TYPES.indexOf(mix[t][0]); }
  const typeCount = TYPES.map((_, t) => vtype.reduce((a, v) => a + (v === t ? 1 : 0), 0));
  const meshes = TYPES.map((t, ti) => {
    const m = new THREE.InstancedMesh(geos[t], vmat, Math.max(1, typeCount[ti]));
    m.frustumCulled = false; m.count = 0; m.name = 'traffic-' + t;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.setColorAt(0, col.setRGB(1, 1, 1));
    scene.add(m); return m;
  });
  const sg = signalGeometries(THREE);
  const nL = lights.length;
  const poles = new THREE.InstancedMesh(sg.pole, new THREE.MeshLambertMaterial({ vertexColors: true }), Math.max(1, nL * 2));
  const lamps = new THREE.InstancedMesh(sg.lamp, new THREE.MeshBasicMaterial({ color: 0xffffff }), Math.max(1, nL * 6));
  poles.frustumCulled = lamps.frustumCulled = false; poles.name = 'traffic-signal-poles'; lamps.name = 'traffic-signal-lamps';
  const HEAD = [[5.6, 5.6], [-5.6, -5.6]];  // corner offsets (x east, y north) for the NS head and the EW head
  const LAMP_Y = [5.18, 4.6, 4.02];         // red, amber, green
  lights.forEach((L, li) => {
    const n = nodes[L.node];
    for (let g = 0; g < 2; g++) {
      const x = n.x + HEAD[g][0], z = -(n.y + HEAD[g][1]);
      tmp.makeTranslation(x, 0, z); poles.setMatrixAt(li * 2 + g, tmp);
      for (let k = 0; k < 3; k++) { tmp.makeTranslation(x, LAMP_Y[k], z); lamps.setMatrixAt(li * 6 + g * 3 + k, tmp); lamps.setColorAt(li * 6 + g * 3 + k, col.setRGB(0.12, 0.12, 0.12)); }
    }
  });
  poles.count = nL * 2; lamps.count = nL * 6;
  if (nL) { scene.add(poles); scene.add(lamps); }
  const LIT = [[0.1, 1, 0.35], [1, 0.72, 0.05], [1, 0.1, 0.08]];  // green, amber, red
  const DARK = [[0.05, 0.16, 0.08], [0.2, 0.15, 0.04], [0.2, 0.05, 0.04]];

  // ---- spawn samplers (weighted by class × length)
  function sampler(filter) {
    const ids = [], cum = []; let s = 0;
    de.forEach((d, i) => { if (filter(d)) { s += d.w * d.L; ids.push(i); cum.push(s); } });
    return () => { const r = rnd() * s; let lo = 0, hi = cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < r) lo = m + 1; else hi = m; } return ids[lo]; };
  }
  const pickAny = sampler(() => true);
  const majorCount = de.filter((d) => MAJOR[d.cls]).length;
  const pickMajor = majorCount ? sampler((d) => !!MAJOR[d.cls]) : pickAny;

  // ---- vehicle state (struct of arrays)
  const V = {
    e: new Int32Array(POOL), nx: new Int32Array(POOL), lane: new Uint8Array(POOL), s: new Float64Array(POOL), v: new Float32Array(POOL),
    seg: new Int32Array(POOL), f: new Float32Array(POOL), len: new Float32Array(POOL), active: new Uint8Array(POOL), col: new Float32Array(POOL * 3), redStop: new Uint8Array(POOL),
  };
  for (let i = 0; i < POOL; i++) {
    const t = TYPES[vtype[i]]; V.len[i] = LEN[t]; V.f[i] = 0.8 + rnd() * 0.35; if (t === 'bus') V.f[i] *= 0.85; if (t === 'truck') V.f[i] *= 0.9;
    const c = t === 'car' ? CAR_PALETTE[(rnd() * CAR_PALETTE.length) | 0] : t === 'bike' ? SHIRTS[(rnd() * SHIRTS.length) | 0] : t === 'truck' ? TRUCK_TINTS[(rnd() * TRUCK_TINTS.length) | 0] : [1, 1, 1];
    V.col[3 * i] = c[0]; V.col[3 * i + 1] = c[1]; V.col[3 * i + 2] = c[2];
  }
  const laneLists = new Map(); // key e*4+lane -> array of vehicle ids
  const listOf = (e, l) => { const k = e * 4 + l; let a = laneLists.get(k); if (!a) { a = []; laneLists.set(k, a); } return a; };
  const unlist = (i) => { const k = V.e[i] * 4 + V.lane[i]; const a = laneLists.get(k); if (!a) return; const j = a.indexOf(i); if (j >= 0) { a[j] = a[a.length - 1]; a.pop(); } if (!a.length) laneLists.delete(k); };
  function chooseNext(i, e) {
    const d = de[e], outs = nodes[d.to].out, bus = TYPES[vtype[i]] === 'bus';
    let tot = 0; const w = [];
    for (const o of outs) { let x = o === d.rev ? 0 : (MAJOR[de[o].cls] ? (bus ? 8 : 2) : 1); if (de[o].to === d.from && de[o].from === d.to && o !== d.rev) x *= 0.3; w.push(x); tot += x; }
    if (tot <= 0) return d.rev >= 0 ? d.rev : (outs.length ? outs[0] : -1);
    let r = rnd() * tot; for (let k = 0; k < outs.length; k++) { r -= w[k]; if (r <= 0) return outs[k]; }
    return outs[outs.length - 1];
  }
  function place(i) {
    const e = TYPES[vtype[i]] === 'bus' ? pickMajor() : pickAny();
    const d = de[e];
    V.e[i] = e; V.lane[i] = (rnd() * d.lanes) | 0; V.s[i] = rnd() * d.L; V.v[i] = d.v0 * V.f[i] * 0.5; V.seg[i] = 0; V.nx[i] = chooseNext(i, e);
    listOf(e, V.lane[i]).push(i);
  }

  // ---- density
  let slider = 1, clock = istClock(), activeN = 0, colorsDirty = true;
  function setActive() {
    const want = Math.min(POOL, Math.round(BASE_VEHICLES * clock.share * slider));
    for (let i = 0; i < POOL; i++) {
      const on = i < want ? 1 : 0;
      if (on && !V.active[i]) { V.active[i] = 1; place(i); }
      else if (!on && V.active[i]) { V.active[i] = 0; unlist(i); }
    }
    activeN = want; colorsDirty = true;
  }
  setActive();

  // ---- simulation step
  let simT = 0, paused = false, moving = 0, stopped = 0, avgV = 0, redStopped = 0;
  const OFF = [1.75, 5.25, 8.75], OFF_MINOR = 1.5; // 3.5 m lanes (3 m on minor roads), matching roads3d.js widths
  const curLight = new Int8Array(nL * 2).fill(-1);
  function lightFor(d) { return d.sig >= 0 ? lightState(lights[d.sig], d.grp, simT) : 0; }
  function step(dt) {
    simT += dt;
    const moves = [];
    for (const a of laneLists.values()) {
      if (a.length > 1) a.sort((p, q) => V.s[q] - V.s[p]);
      for (let k = 0; k < a.length; k++) {
        const i = a[k], d = de[V.e[i]], s = V.s[i];
        const v0 = d.v0 * V.f[i];
        let gap = 1e9;
        if (k > 0) { const j = a[k - 1]; gap = V.s[j] - V.len[j] / 2 - V.len[i] / 2 - s; }
        else if (V.nx[i] >= 0) {
          const nl = laneLists.get(V.nx[i] * 4 + Math.min(V.lane[i], de[V.nx[i]].lanes - 1));
          if (nl && nl.length) { let mn = 1e9, mj = -1; for (const j of nl) if (V.s[j] < mn) { mn = V.s[j]; mj = j; } if (mj !== i) gap = d.L - s + mn - V.len[mj] / 2 - V.len[i] / 2; }
        }
        // signal
        let stopAt = -1; V.redStop[i] = 0;
        if (d.sig >= 0) {
          const st = lightFor(d), stopS = Math.max(0, d.L - STOP_BACK), dist = stopS - s - V.len[i] / 2;
          if (st !== 0 && dist > -0.5) {
            const canStop = st === 2 || dist > (V.v[i] * V.v[i]) / (2 * 4) + 1;
            if (canStop) { stopAt = stopS - V.len[i] / 2; gap = Math.min(gap, dist); V.redStop[i] = 1; }
          }
        }
        // target speed from gap (about 1.1 s headway, 2 m standstill)
        const vt = Math.max(0, Math.min(v0, (gap - 2) / 1.1));
        let v = V.v[i];
        if (vt > v) v = Math.min(vt, v + 2.2 * dt); else v = Math.max(vt, v - 7 * dt);
        if (gap < 2) v = 0;
        let ns = s + v * dt;
        if (k > 0) { const j = a[k - 1]; ns = Math.min(ns, Math.max(s, V.s[j] - V.len[j] / 2 - V.len[i] / 2 - 1)); }
        if (stopAt >= 0) ns = Math.min(ns, Math.max(s, stopAt));
        V.v[i] = (ns - s) / dt; V.s[i] = ns;
        if (ns >= d.L) moves.push(i);
      }
    }
    for (const i of moves) {
      unlist(i);
      let guard = 0;
      while (V.s[i] >= de[V.e[i]].L && guard++ < 8) {
        const n = V.nx[i];
        if (n < 0) { V.s[i] = de[V.e[i]].L - 0.01; break; }
        V.s[i] -= de[V.e[i]].L; V.e[i] = n; V.seg[i] = 0;
        V.lane[i] = Math.min(de[n].lanes - 1, rnd() < 0.85 ? V.lane[i] : (rnd() * de[n].lanes) | 0);
        V.nx[i] = chooseNext(i, n);
      }
      listOf(V.e[i], V.lane[i]).push(i);
    }
  }

  // ---- write instances
  const slot = new Int32Array(TYPES.length);
  function writeInstances() {
    slot.fill(0); moving = 0; stopped = 0; redStopped = 0; let vs = 0;
    const arrs = meshes.map((m) => m.instanceMatrix.array);
    for (let i = 0; i < POOL; i++) {
      if (!V.active[i]) continue;
      const t = vtype[i], d = de[V.e[i]], P = d.pts, C = d.cum, s = V.s[i];
      let g = V.seg[i]; const last = C.length - 2;
      while (g < last && C[g + 1] < s) g++;
      V.seg[i] = g;
      const sl = C[g + 1] - C[g] || 1, u = Math.min(1, Math.max(0, (s - C[g]) / sl));
      const dx = (P[2 * g + 2] - P[2 * g]) / sl, dy = (P[2 * g + 3] - P[2 * g + 1]) / sl;
      const off = (MAJOR[d.cls] || d.lanes > 1 ? OFF[V.lane[i]] : OFF_MINOR) + (d.cls === 'trunk' || d.cls === 'primary' ? 0.6 : 0);
      const x = P[2 * g] + (P[2 * g + 2] - P[2 * g]) * u - dy * off;   // left of travel = (-dy, dx)
      const y = P[2 * g + 1] + (P[2 * g + 3] - P[2 * g + 1]) * u + dx * off;
      const o = slot[t]++ * 16, A = arrs[t];
      A[o] = dx; A[o + 1] = 0; A[o + 2] = -dy; A[o + 3] = 0;
      A[o + 4] = 0; A[o + 5] = 1; A[o + 6] = 0; A[o + 7] = 0;
      A[o + 8] = dy; A[o + 9] = 0; A[o + 10] = dx; A[o + 11] = 0;
      A[o + 12] = x; A[o + 13] = 0.05; A[o + 14] = -y; A[o + 15] = 1;
      if (colorsDirty && meshes[t].instanceColor) { const ca = meshes[t].instanceColor.array, q = (slot[t] - 1) * 3; ca[q] = V.col[3 * i]; ca[q + 1] = V.col[3 * i + 1]; ca[q + 2] = V.col[3 * i + 2]; }
      if (V.v[i] < 0.5) { stopped++; if (V.redStop[i]) redStopped++; } else moving++;
      vs += V.v[i];
    }
    meshes.forEach((m, t) => { m.count = slot[t]; m.instanceMatrix.needsUpdate = true; if (colorsDirty && m.instanceColor) m.instanceColor.needsUpdate = true; });
    colorsDirty = false;
    avgV = (moving + stopped) ? vs / (moving + stopped) * 3.6 : 0;
    // lamps
    let lampDirty = false;
    for (let li = 0; li < nL; li++) for (let g = 0; g < 2; g++) {
      const st = lightState(lights[li], g, simT);
      if (curLight[li * 2 + g] === st) continue;
      curLight[li * 2 + g] = st; lampDirty = true;
      // lamp k: 0 red, 1 amber, 2 green; state: 0 green, 1 amber, 2 red
      for (let k = 0; k < 3; k++) { const want = 2 - k, c = st === want ? LIT[want] : DARK[want]; lamps.setColorAt(li * 6 + g * 3 + k, col.setRGB(c[0], c[1], c[2])); }
    }
    if (lampDirty && lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
  }

  // ---- UI card
  const card = buildCard();
  function buildCard() {
    try {
      if (typeof document === 'undefined' || !document.createElement) return null;
      const el = (tag, css, text) => { const e = document.createElement(tag); if (e.style && css) Object.assign(e.style, css); if (text != null) e.textContent = text; return e; };
      const add = (p, c) => { if (p && typeof p.appendChild === 'function') p.appendChild(c); return c; };
      const old = document.getElementById && document.getElementById('traffic-card'); if (old && old.parentNode && old.parentNode.removeChild) old.parentNode.removeChild(old);
      const root = el('div', { position: 'fixed', left: '12px', bottom: '300px', background: '#fff', border: '1px solid #e3e6ee', borderRadius: '12px', padding: '10px 14px', font: '13px Inter, system-ui, sans-serif', color: '#111318', zIndex: 20, minWidth: '210px', maxWidth: '250px' });
      root.id = 'traffic-card';
      const head = add(root, el('div', { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }));
      add(head, el('div', { font: '600 14px "Space Grotesk", Inter, sans-serif' }, 'Traffic (simulated)'));
      const minBtn = add(head, el('button', { border: '1px solid #e3e6ee', background: '#fff', borderRadius: '6px', width: '24px', height: '22px', cursor: 'pointer', color: '#5b6170', font: '600 13px Inter, sans-serif', padding: '0' }, '–'));
      minBtn.title = 'Hide or show';
      const body = add(root, el('div', { marginTop: '6px' }));
      const line = (label) => { const r = add(body, el('div', { display: 'flex', justifyContent: 'space-between', gap: '10px', lineHeight: '1.6' })); add(r, el('span', { color: '#5b6170' }, label)); return add(r, el('span', { font: '13px "JetBrains Mono", monospace' }, '–')); };
      const o = { root, moving: line('Moving'), stopped: line('Stopped'), lights: line('Traffic lights'), speed: line('Average speed'), time: line('Chennai time') };
      o.note = add(body, el('div', { color: '#8a90a0', fontSize: '12px', marginTop: '4px', lineHeight: '1.4' }, ''));
      const row = add(body, el('div', { display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px' }));
      const play = add(row, el('button', { border: '1px solid #1f45d6', background: '#e8edfc', color: '#1f45d6', borderRadius: '6px', padding: '3px 10px', cursor: 'pointer', font: '600 12px Inter, sans-serif' }, 'Pause'));
      const sl = el('input', { flex: '1', accentColor: '#1f45d6' }); sl.type = 'range'; sl.min = '0'; sl.max = String(MAX_SLIDER * 100); sl.step = '10'; sl.value = '100'; add(row, sl);
      o.dens = add(row, el('span', { font: '12px "JetBrains Mono", monospace', color: '#5b6170', minWidth: '38px', textAlign: 'right' }, '100%'));
      const on = (e, ev, f) => { if (e && typeof e.addEventListener === 'function') e.addEventListener(ev, f); };
      on(play, 'click', () => { paused = !paused; play.textContent = paused ? 'Play' : 'Pause'; });
      on(sl, 'input', () => { slider = Number(sl.value) / 100; o.dens.textContent = sl.value + '%'; setActive(); writeInstances(); api.invalidate(); refreshCard(); });
      const ls = typeof localStorage !== 'undefined' ? localStorage : null;
      const setMin = (m) => { body.style && (body.style.display = m ? 'none' : ''); minBtn.textContent = m ? '+' : '–'; try { ls && ls.setItem('qq-traffic-min', m ? '1' : '0'); } catch (e) { /* ignore */ } };
      let mini = false; try { mini = !!(ls && ls.getItem('qq-traffic-min') === '1'); } catch (e) { /* ignore */ }
      setMin(mini);
      on(minBtn, 'click', () => { mini = !mini; setMin(mini); });
      // inside the right-side drawer of city.html when its Traffic pane exists, else a floating card as before
      const pane = document.getElementById && document.getElementById('pane-traffic');
      if (pane && typeof pane.appendChild === 'function') {
        if (root.style) Object.assign(root.style, { position: 'static', left: '', bottom: '', border: '0', borderRadius: '0', padding: '0', minWidth: '0', maxWidth: 'none', background: 'transparent', zIndex: '' });
        if (minBtn.style) minBtn.style.display = 'none'; setMin(false);
        pane.appendChild(root);
      } else if (document.body && typeof document.body.appendChild === 'function') document.body.appendChild(root);
      return o;
    } catch (e) { console.warn('traffic card off', e); return null; }
  }
  const fmt = (n) => Math.round(n).toLocaleString('en-IN');
  function refreshCard() {
    if (!card) return;
    card.moving.textContent = fmt(moving);
    card.stopped.textContent = fmt(stopped) + (redStopped ? ' (' + fmt(redStopped) + ' at red)' : '');
    card.lights.textContent = fmt(nL);
    card.speed.textContent = avgV.toFixed(1) + ' km/h';
    const hh = Math.floor(clock.h), mm = Math.floor((clock.h - hh) * 60);
    card.time.textContent = String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0') + ' IST';
    card.note.textContent = 'Density: ' + clock.label + ' (' + Math.round(clock.share * 100) + '% of peak). Lights from ' + (lightSource === 'osm' ? 'OSM traffic signals' : 'detected major junctions') + '. Vehicles are simulated, not live.';
  }

  // ---- loop
  writeInstances(); refreshCard(); api.invalidate();
  let last = (typeof performance !== 'undefined' ? performance : Date).now(), ticks = 0;
  const now = () => (typeof performance !== 'undefined' ? performance : Date).now();
  const timer = setInterval(() => {
    const t = now(); const dt = Math.min(0.1, Math.max(0.001, (t - last) / 1000)); last = t;
    if ((typeof document !== 'undefined' && document.hidden) || paused) return;
    try {
      step(ctl.fixedDt || dt);
      if (++ticks % (HZ * 60) === 0) { const c = istClock(); if (c.share !== clock.share) { clock = c; setActive(); } else clock = c; }
      writeInstances();
      if (ticks % 15 === 0) refreshCard();
      api.invalidate();
    } catch (e) { console.warn('traffic step', e); }
  }, 1000 / HZ);

  ctl.stats = () => ({ vehicles: activeN, moving, stopped, stoppedAtRed: redStopped, avgKmh: avgV, lights: nL, lightSource, drawCalls: 5 + (nL ? 2 : 0), edges: de.length, density: clock.label });
  ctl.dispose = () => {
    clearInterval(timer);
    for (const m of [...meshes, poles, lamps]) { scene.remove(m); if (m.dispose) m.dispose(); }
    Object.values(geos).forEach((g) => g && g.dispose && g.dispose()); sg.pole.dispose(); sg.lamp.dispose();
    if (card && card.root && card.root.parentNode && card.root.parentNode.removeChild) card.root.parentNode.removeChild(card.root);
  };
  ctl._debug = { V, de, meshes, lamps, step, writeInstances, lights, get simT() { return simT; } };
  ctl.ready = true;
}

// Small exported setter for other modules (city.js quantum layer): shift the phase of the light nearest each
// {x, y, offset_s}. Works before the lights are built (queued). Returns how many lights were shifted.
export function setSignalOffsets(ctl, list) { return ctl && typeof ctl.setSignalOffsets === 'function' ? ctl.setSignalOffsets(list) : 0; }
