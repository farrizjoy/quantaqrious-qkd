// twin/extras/campus.js: the scaled-up factory campus (decorative simulation visual, no QKD maths here).
// Levels from campus-layout.js: plant (nothing added), one hall, ten halls, full campus (64 halls).
// Each hall: cutaway shell (low front wall, open roof trusses), 24 articulated robots (base, upper arm,
// forearm), 3 conveyor lines of 40 segments, 30 car bodies on the lines, 6 AGVs on a loop, 40 light
// panels, 20 cable-tray segments, 6 racks with 72 pallets, 12 workers. Outside: trees, shrubs, lamps and
// parked cars along the roads.
// Optimisation (real, measured by info()):
// - Instancing: one InstancedMesh per (part type x chunk). A chunk is one hall row (up to 8 halls).
//   Each InstancedMesh gets the chunk's bounding sphere, so three.js frustum-culls whole chunks.
// - LOD: near chunks (< LOD_NEAR units from the camera: 900 at one hall, 650 at ten, 300 at full) show the detailed instanced parts and animate.
//   Far chunks hide them and show one merged low-poly box mesh (1 draw call per far chunk).
//   Checked on OrbitControls 'change', throttled to 5 Hz.
// - Animation only for near chunks that are in view; no allocations in update().
// - setNaive(true) builds one THREE.Mesh per object (shared geometry and material), so the renderer
//   issues one draw call per object: the honest "before" for the comparison.
import { LEVELS, HALL, hallsFor, boundsFor } from './campus-layout.js';

export function install(api) {
  const THREE = api.THREE, P = api.P, box = api.box, cyl = api.cyl;
  const C = { white: 0xffffff, paper: 0xf3f5fa, line: 0xe3e6ee, mid: 0xc9ced9, grey: 0x8a90a0, ink2: 0x5b6170, ink: 0x111318, cobalt: 0x1f45d6 };
  const HALF = Math.PI / 2;
  const LOD_NEAR = { one: 900, ten: 650, full: 300 }, LOD_HYST = 20, NAIVE_HALLS = 10, NAIVE_CAP = 12000;
  const matV = api.matV;
  const matLight = new THREE.MeshBasicMaterial({ vertexColors: true }); // the one extra material (light panels)
  const sph = (r, w = 8, h = 6) => new THREE.SphereGeometry(r, w, h);

  // ---------- part geometries (stand-ins; swapped for Tony's assets if twin/assets/campus/index.js exists) ----------
  const SH = 1.5, L1 = 2.6, L2 = 2.2;
  function shellGeo() {
    const p = [
      P(box(64.6, 0.25, 36.6), C.paper, 0, 0.125, 0),
      P(box(64, 12, 0.5), C.line, 0, 6, -17.75),
      P(box(0.5, 12, 36), C.line, -31.75, 6, 0), P(box(0.5, 12, 36), C.line, 31.75, 6, 0),
      P(box(0.56, 1.6, 30), C.mid, -31.75, 9, 0), P(box(0.56, 1.6, 30), C.mid, 31.75, 9, 0),
      P(box(64, 1.4, 0.4), C.line, 0, 0.7, 17.8),
      P(box(64.4, 0.6, 0.6), C.mid, 0, 12, 17.8), P(box(64.4, 0.6, 0.6), C.mid, 0, 12, -17.8),
    ];
    for (let x = -32; x <= 32; x += 8) p.push(P(box(0.6, 12, 0.6), C.mid, x, 6, 17.8));
    const a = Math.atan2(2, 18), rl = Math.hypot(18, 2);
    for (let x = -28; x <= 28; x += 8) {
      p.push(P(box(0.3, 0.3, 36), C.grey, x, 12, 0));
      p.push(P(box(0.35, 0.35, rl), C.grey, x, 13, -9, -a, 0, 0));
      p.push(P(box(0.35, 0.35, rl), C.grey, x, 13, 9, a, 0, 0));
      p.push(P(box(0.25, 2, 0.25), C.grey, x, 13, 0));
      p.push(P(box(0.2, 1.4, 0.2), C.grey, x, 12.7, -8)); p.push(P(box(0.2, 1.4, 0.2), C.grey, x, 12.7, 8));
    }
    for (const z of [-12, -4, 4, 12]) p.push(P(box(64, 0.25, 0.25), C.grey, 0, 12 + 2 * (18 - Math.abs(z)) / 18 + 0.25, z));
    for (const z of [-12.2, -14.8, 13.2, 15.8]) p.push(P(box(60, 0.04, 0.2), C.mid, 0, 0.27, z));
    for (const x of [-28.2, -30.8, 28.2, 30.8]) p.push(P(box(0.2, 0.04, 28), C.mid, x, 0.27, 0.5));
    return api.bake(p);
  }
  const mk = {
    shell: shellGeo,
    rBase: () => api.bake([P(cyl(0.8, 0.5, 10, 0.9), C.ink2, 0, 0.25, 0), P(cyl(0.82, 0.12, 10), C.cobalt, 0, 0.55, 0), P(box(1.1, 0.9, 1.0), C.mid, 0, 0.95 + 0.1, 0)]),
    rUpper: () => api.bake([P(cyl(0.4, 0.8, 8), C.grey, 0, 0, 0, HALF, 0, 0), P(box(0.55, L1, 0.45), C.white, 0, L1 / 2, 0), P(box(0.58, 0.25, 0.48), C.cobalt, 0, L1 * 0.62, 0)]),
    rFore: () => api.bake([P(cyl(0.32, 0.7, 8), C.grey, 0, 0, 0, HALF, 0, 0), P(box(0.38, L2, 0.38), C.line, 0, L2 / 2, 0), P(box(0.5, 0.5, 0.5), C.ink2, 0, L2 + 0.2, 0), P(cyl(0.1, 0.4, 6), C.ink2, 0, L2 + 0.6, 0)]),
    conv: () => {
      const p = [P(box(1.4, 0.18, 2.4), C.grey, 0, 0.9, 0), P(box(1.38, 0.06, 2.2), C.ink2, 0, 1.02, 0), P(box(1.4, 0.2, 0.08), C.mid, 0, 1.12, -1.2), P(box(1.4, 0.2, 0.08), C.mid, 0, 1.12, 1.2)];
      for (const sx of [-0.55, 0.55]) for (const sz of [-1.05, 1.05]) p.push(P(box(0.12, 0.8, 0.12), C.grey, sx, 0.4, sz));
      return api.bake(p);
    },
    car: () => api.bake([P(box(4.2, 0.7, 1.8), C.white, 0, 0.4, 0), P(box(2.2, 0.6, 1.6), C.white, -0.2, 1.05, 0), P(box(2.0, 0.36, 1.64), C.ink2, -0.2, 1.08, 0), P(box(0.9, 0.3, 1.82), C.line, 1.4, 0.6, 0)]),
    agv: () => api.bake([P(box(2.4, 0.5, 1.4), C.line, 0, 0.35, 0), P(box(2.42, 0.12, 1.42), C.cobalt, 0, 0.45, 0), P(box(2.0, 0.1, 1.2), C.grey, 0, 0.65, 0), P(box(0.2, 0.3, 0.2), C.cobalt, 0.9, 0.85, 0)]),
    light: () => api.bake([P(box(3.2, 0.2, 0.6), C.mid, 0, 0.1, 0), P(box(3.0, 0.06, 0.45), C.white, 0, -0.03, 0)]),
    tray: () => api.bake([P(box(6, 0.08, 0.8), C.grey, 0, 0, 0), P(box(6, 0.25, 0.06), C.grey, 0, 0.12, -0.4), P(box(6, 0.25, 0.06), C.grey, 0, 0.12, 0.4), P(box(5.9, 0.1, 0.6), C.ink2, 0, 0.09, 0), P(box(0.06, 1.4, 0.06), C.mid, -2.8, 0.8, 0), P(box(0.06, 1.4, 0.06), C.mid, 2.8, 0.8, 0)]),
    rack: () => {
      const p = [];
      for (let x = -4; x <= 4; x += 2) for (const z of [-0.65, 0.65]) p.push(P(box(0.12, 5, 0.12), C.cobalt, x, 2.5, z));
      for (const y of [1.5, 3, 4.5]) for (const z of [-0.65, 0.65]) p.push(P(box(8, 0.15, 0.1), C.mid, 0, y, z));
      return api.bake(p);
    },
    pallet: () => api.bake([P(box(1.6, 0.15, 1.2), C.mid, 0, 0.075, 0), P(box(1.5, 1.0, 1.1), C.white, 0, 0.65, 0)]),
    worker: () => api.bake([P(cyl(0.22, 0.8, 6), C.ink2, 0, 0.4, 0), P(cyl(0.3, 0.7, 8), C.cobalt, 0, 1.15, 0), P(sph(0.22), C.paper, 0, 1.72, 0), P(sph(0.25, 8, 4), C.white, 0, 1.82, 0)]),
    tree: () => api.bake([P(cyl(0.18, 1.6, 5), C.grey, 0, 0.8, 0), P(cyl(1.5, 2.4, 7, 0.6), C.mid, 0, 2.6, 0), P(cyl(1.0, 1.8, 7, 0.1), C.mid, 0, 4.2, 0)]),
    shrub: () => api.bake([P(cyl(0.7, 0.7, 6, 0.5), C.mid, 0, 0.35, 0)]),
    lamp: () => api.bake([P(cyl(0.1, 6, 6), C.grey, 0, 3, 0), P(box(1.4, 0.1, 0.1), C.grey, 0.6, 5.95, 0), P(box(0.6, 0.15, 0.35), C.white, 1.2, 5.85, 0)]),
    pcar: () => {
      const p = [P(box(3.8, 0.7, 1.7), C.white, 0, 0.55, 0), P(box(2, 0.55, 1.5), C.white, -0.2, 1.15, 0), P(box(1.8, 0.34, 1.54), C.ink2, -0.2, 1.18, 0)];
      for (const sx of [-1.25, 1.25]) for (const sz of [-0.8, 0.8]) p.push(P(cyl(0.32, 0.3, 8), C.ink2, sx, 0.32, sz, HALF, 0, 0));
      return api.bake(p);
    },
  };
  const TYPES = Object.keys(mk);
  const COLORED = new Set(['car', 'pallet', 'pcar']);
  const geo = {};
  for (const t of TYPES) geo[t] = mk[t]();
  const BY_TYPE = { robots: ['rBase'], conveyors: ['conv'], cars: ['car'], agvs: ['agv'], lights: ['light'], trays: ['tray'], racks: ['rack'], pallets: ['pallet'], workers: ['worker'], props: ['tree', 'shrub', 'lamp', 'pcar'] };

  // ---------- deterministic layout of one hall (hall-local coords) ----------
  function rng(seed) {
    return function () { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const LINES_Z = [-7, 1, 9], CONV_N = 40, CONV_L = 1.4, CARS_PER_LINE = 10, CAR_Y = 1.05;
  const AGV_W = 59, AGV_D = 28, AGV_Z0 = -13.5, AGV_PER = 2 * (AGV_W + AGV_D);
  const CAR_COLS = [C.white, C.white, C.paper, C.line, C.mid, C.cobalt];
  const LOAD_COLS = [C.white, C.paper, C.line, C.mid];
  const PCAR_COLS = [C.white, C.line, C.mid, C.grey, C.ink2, C.cobalt, C.white, C.paper];

  // ---------- small merged-box builder for LOD1 and the ground (indexed boxes, no per-box geometry objects) ----------
  const UB = new THREE.BoxGeometry(1, 1, 1), UBP = UB.attributes.position.array, UBN = UB.attributes.normal.array, UBI = UB.index.array;
  function boxBatch() { return { p: [], n: [], c: [], i: [], v: 0 }; }
  const _col = new THREE.Color();
  function addBox(b, x, y, z, w, h, d, ry, hex) {
    _col.setHex(hex);
    const cs = Math.cos(ry), sn = Math.sin(ry);
    for (let k = 0; k < 24; k++) {
      const lx = UBP[k * 3] * w, ly = UBP[k * 3 + 1] * h, lz = UBP[k * 3 + 2] * d;
      b.p.push(x + lx * cs + lz * sn, y + ly, z - lx * sn + lz * cs);
      const nx = UBN[k * 3], ny = UBN[k * 3 + 1], nz = UBN[k * 3 + 2];
      b.n.push(nx * cs + nz * sn, ny, -nx * sn + nz * cs);
      b.c.push(_col.r, _col.g, _col.b);
    }
    for (let k = 0; k < 36; k++) b.i.push(b.v + UBI[k]);
    b.v += 24;
  }
  function batchGeo(b) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3));
    g.setIndex(b.v > 65535 ? new THREE.Uint32BufferAttribute(b.i, 1) : new THREE.Uint16BufferAttribute(b.i, 1));
    g.computeBoundingSphere();
    return g;
  }

  // ---------- state ----------
  const S = {
    level: 'plant', naive: false, naiveCapped: false, naiveMeshes: 0, disposed: false,
    root: null, ground: null, chunks: [], naiveGroup: null, lastLod: 0, lodTimer: 0,
    registry: Object.fromEntries(TYPES.map((t) => [t, []])), // live meshes per type (for the asset swap)
  };
  const orig = {
    far: api.camera.far, maxDist: api.controls.maxDistance,
    fogNear: api.scene.fog ? api.scene.fog.near : 0, fogFar: api.scene.fog ? api.scene.fog.far : 0,
  };
  const VIEW = {
    one: { far: 3000, maxDist: 950, fogNear: 700, fogFar: 1700 },
    ten: { far: 3000, maxDist: 1150, fogNear: 820, fogFar: 2000 },
    full: { far: 3600, maxDist: 1500, fogNear: 950, fogFar: 2600 },
  };
  function applyView(id) {
    const v = VIEW[id];
    api.camera.far = v ? Math.max(orig.far, v.far) : orig.far;
    api.camera.updateProjectionMatrix();
    if (api.controls) api.controls.maxDistance = v ? Math.max(orig.maxDist || 0, v.maxDist) : orig.maxDist;
    if (api.scene.fog && api.scene.fog.isFog) { api.scene.fog.near = v ? v.fogNear : orig.fogNear; api.scene.fog.far = v ? v.fogFar : orig.fogFar; }
  }

  // ---------- build ----------
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YZX'), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _c = new THREE.Color();
  const _frustum = new THREE.Frustum(), _pv = new THREE.Matrix4();

  function buildChunk(row, halls) {
    // collect instance lists: [x, y, z, ry, colorHex(-1 none), hallIndex]
    const L = Object.fromEntries(TYPES.map((t) => [t, []]));
    const push = (t, x, y, z, ry, col, hi) => L[t].push(x, y, z, ry, col, hi);
    const robots = [], cars = [], agvs = [];
    const lod1 = boxBatch();
    for (const h of halls) {
      const R = rng(1000 + h.index * 7919), hx = h.x, hz = h.z, hi = h.index;
      push('shell', hx, 0, hz, 0, -1, hi);
      // conveyors and the cars on them
      for (const lz of LINES_Z) {
        for (let k = 0; k < CONV_N; k++) push('conv', hx - 28 + CONV_L * (k + 0.5), 0, hz + lz, 0, -1, hi);
        for (let k = 0; k < CARS_PER_LINE; k++) {
          const col = CAR_COLS[Math.floor(R() * CAR_COLS.length)];
          cars.push(hx - 28, hz + lz, (k * 56) / CARS_PER_LINE + R() * 0.8, 0.9 + R() * 0.2);
          push('car', hx - 28 + (k * 56) / CARS_PER_LINE, CAR_Y, hz + lz, 0, col, hi);
          addBox(lod1, hx - 28 + (k * 56) / CARS_PER_LINE + 2.1, CAR_Y + 0.6, hz + lz, 4.2, 1.2, 1.8, 0, col);
        }
        addBox(lod1, hx, 0.55, hz + lz, 56, 1.1, 2.4, 0, C.grey);
      }
      // robots: 8 per line, alternating sides, facing the line
      LINES_Z.forEach((lz, li) => {
        for (let k = 0; k < 8; k++) {
          const north = k % 2 === 0, x = -24 + k * 6.6 + (li % 2) * 1.5, z = lz + (north ? -3.2 : 3.2);
          const yaw = north ? HALF : -HALF;
          robots.push(hx + x, hz + z, yaw, R() * 6.28, 0.7 + R() * 0.5);
          push('rBase', hx + x, 0, hz + z, yaw, -1, hi); push('rUpper', 0, 0, 0, 0, -1, hi); push('rFore', 0, 0, 0, 0, -1, hi);
          addBox(lod1, hx + x, 1.9, hz + z, 1.1, 3.8, 1.1, 0, C.white);
        }
      });
      // AGVs on the perimeter loop
      for (let k = 0; k < 6; k++) { agvs.push(hx, hz, (k * AGV_PER) / 6, 2.6 + R() * 0.6); push('agv', hx, 0, hz, 0, -1, hi); }
      // lights, trays
      for (const z of [-12, -4, 4, 12]) { for (let x = -27; x <= 27; x += 6) push('light', hx + x, 10.3, hz + z, 0, -1, hi); addBox(lod1, hx, 10.4, hz + z, 56, 0.2, 0.5, 0, C.white); }
      for (const z of [-3, 5]) for (let x = -27; x <= 27; x += 6) push('tray', hx + x, 9.2, hz + z, 0, -1, hi);
      // racks with pallets along the back wall
      for (let r = 0; r < 6; r++) {
        const rx = -25 + r * 10;
        push('rack', hx + rx, 0, hz - 16.2, 0, -1, hi);
        addBox(lod1, hx + rx, 2.5, hz - 16.2, 8, 5, 1.4, 0, C.mid);
        for (const y of [0.05, 1.6, 3.1]) for (const bx of [-3, -1, 1, 3]) push('pallet', hx + rx + bx, y, hz - 16.2, 0, LOAD_COLS[Math.floor(R() * 4)], hi);
      }
      // workers between the lines
      const WZ = [-11.2, -3, 5, 13];
      for (let k = 0; k < 12; k++) push('worker', hx - 26 + R() * 52, 0.27, hz + WZ[k % 4] + (R() - 0.5) * 0.8, R() * 6.28, -1, hi);
      // shell in LOD1: floor, walls, low front wall, roof trusses
      addBox(lod1, hx, 0.125, hz, 64.6, 0.25, 36.6, 0, C.paper);
      addBox(lod1, hx, 6, hz - 17.75, 64, 12, 0.5, 0, C.line);
      addBox(lod1, hx - 31.75, 6, hz, 0.5, 12, 36, 0, C.line); addBox(lod1, hx + 31.75, 6, hz, 0.5, 12, 36, 0, C.line);
      addBox(lod1, hx, 0.7, hz + 17.8, 64, 1.4, 0.4, 0, C.line);
      addBox(lod1, hx, 12, hz + 17.8, 64.4, 0.6, 0.6, 0, C.mid);
      for (let x = -28; x <= 28; x += 8) addBox(lod1, hx + x, 12.8, hz, 0.4, 1.6, 36, 0, C.grey);
      // outdoor props owned by this hall: its road segment in front, its parking lot to the east (west too for column 0)
      const roadZ = hz + 30;
      for (let x = -40; x <= 40; x += 6) {
        if (Math.abs(hx + x) < 8) continue; // spine road at x = 0
        for (const side of [-7, 7]) {
          push('tree', hx + x, 0, roadZ + side, R() * 6.28, -1, hi);
          push('shrub', hx + x + 3, 0, roadZ + side, 0, -1, hi);
          addBox(lod1, hx + x, 2.6, roadZ + side, 2.2, 4.4, 2.2, 0, C.mid);
        }
      }
      for (let x = -36; x <= 36; x += 14) { push('lamp', hx + x, 0, roadZ - 5, HALF, -1, hi); push('lamp', hx + x + 7, 0, roadZ + 5, -HALF, -1, hi); }
      const lots = [];
      if (h.col < 7 && Math.abs(hx + 43) > 1) lots.push(hx + 43);
      if (h.col === 0) lots.push(hx - 43);
      for (const gx of lots) for (const sx of [-4.5, 4.5]) for (let k = 0; k < 13; k++) {
        const z = hz - 15.6 + k * 2.6, col = PCAR_COLS[Math.floor(R() * PCAR_COLS.length)];
        push('pcar', gx + sx, 0, z, sx < 0 ? 0 : Math.PI, col, hi);
        addBox(lod1, gx + sx, 0.75, z, 3.8, 1.3, 1.7, 0, col);
      }
    }
    // chunk sphere from the hall positions (props reach 37 units in front, lots 48 units to the side)
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const h of halls) { x0 = Math.min(x0, h.x - 50); x1 = Math.max(x1, h.x + 50); z0 = Math.min(z0, h.z - 20); z1 = Math.max(z1, h.z + 39); }
    const center = new THREE.Vector3((x0 + x1) / 2, 6, (z0 + z1) / 2);
    const sphere = new THREE.Sphere(center, Math.hypot((x1 - x0) / 2, 10, (z1 - z0) / 2) + 6);
    const box3 = new THREE.Box3(new THREE.Vector3(x0, 0, z0), new THREE.Vector3(x1, 16, z1));

    const group = new THREE.Group(); group.name = 'campus-chunk-' + row;
    const meshes = {}, hallOf = {};
    for (const t of TYPES) {
      const a = L[t], n = a.length / 6;
      if (!n) continue;
      const im = new THREE.InstancedMesh(geo[t], t === 'light' ? matLight : matV, n);
      im.name = 'campus-' + t + '-' + row;
      const ho = new Int16Array(n);
      for (let i = 0; i < n; i++) {
        const o = i * 6;
        _e.set(0, a[o + 3], 0, 'YZX'); _q.setFromEuler(_e); _p.set(a[o], a[o + 1], a[o + 2]);
        im.setMatrixAt(i, _m.compose(_p, _q, _s));
        if (COLORED.has(t)) im.setColorAt(i, _c.setHex(a[o + 4] >= 0 ? a[o + 4] : C.white));
        ho[i] = a[o + 5];
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      if (t === 'rBase' || t === 'car' || t === 'agv' || t === 'rUpper' || t === 'rFore') im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.boundingSphere = sphere.clone(); // chunk-level frustum culling
      im.matrixAutoUpdate = false; im.updateMatrix();
      group.add(im); meshes[t] = im; hallOf[t] = ho; S.registry[t].push(im);
    }
    const lodMesh = new THREE.Mesh(batchGeo(lod1), matV);
    lodMesh.name = 'campus-lod1-' + row; lodMesh.matrixAutoUpdate = false; lodMesh.updateMatrix();
    lodMesh.visible = false;
    S.root.add(group); S.root.add(lodMesh);
    const ch = {
      row, halls, group, lodMesh, meshes, hallOf, sphere, box3, mode: 0,
      robots: new Float32Array(robots), cars: new Float32Array(cars), agvs: new Float32Array(agvs),
      nRobots: robots.length / 5, nCars: cars.length / 4, nAgvs: agvs.length / 4, lod1Boxes: lod1.v / 24,
    };
    poseChunk(ch, 0);
    return ch;
  }

  function buildGround(id) {
    const b = boundsFor(id), halls = hallsFor(id), g = boxBatch();
    const zTop = -150, zBot = b.z0 - 30;
    addBox(g, (b.x0 + b.x1) / 2, -0.2, (zTop + zBot) / 2, b.x1 - b.x0 + 40, 0.4, zTop - zBot, 0, C.paper);
    addBox(g, 0, 0.05, (zTop + zBot + 20) / 2, 10, 0.1, zTop - zBot - 20, 0, C.line); // spine road north from the plant
    for (let z = zTop - 6; z > zBot + 16; z -= 8) addBox(g, 0, 0.12, z, 0.3, 0.04, 3, 0, C.white);
    const rows = new Map();
    for (const h of halls) { const r = rows.get(h.row) || { z: h.z, x0: Infinity, x1: -Infinity }; r.x0 = Math.min(r.x0, h.x - 43); r.x1 = Math.max(r.x1, h.x + 43); rows.set(h.row, r); }
    for (const r of rows.values()) {
      const rz = r.z + 30;
      addBox(g, (r.x0 + r.x1) / 2, 0.05, rz, r.x1 - r.x0, 0.1, 8, 0, C.line);
      for (let x = r.x0 + 3; x < r.x1 - 3; x += 8) if (Math.abs(x) > 6) addBox(g, x, 0.12, rz, 3, 0.04, 0.3, 0, C.white);
    }
    for (const h of halls) { // parking lot pads and the hall apron
      if (h.col < 7 && Math.abs(h.x + 43) > 1) addBox(g, h.x + 43, 0.03, h.z, 18, 0.06, 36, 0, C.line);
      if (h.col === 0) addBox(g, h.x - 43, 0.03, h.z, 18, 0.06, 36, 0, C.line);
    }
    const m = new THREE.Mesh(batchGeo(g), matV);
    m.name = 'campus-ground'; m.matrixAutoUpdate = false; m.updateMatrix();
    return m;
  }

  // ---------- animation (no allocations) ----------
  function poseChunk(ch, t) {
    const mb = ch.meshes.rBase, mu = ch.meshes.rUpper, mf = ch.meshes.rFore;
    const r = ch.robots;
    for (let i = 0; i < ch.nRobots; i++) {
      const o = i * 5, x = r[o], z = r[o + 1], yaw0 = r[o + 2], ph = r[o + 3], sp = r[o + 4];
      const w = t * sp + ph;
      const yaw = yaw0 + 0.55 * Math.sin(w), p1 = 0.55 + 0.3 * Math.sin(w * 1.3 + 0.7), p2 = 1.05 + 0.35 * Math.sin(w * 1.7 + 1.9);
      _e.set(0, yaw, 0, 'YZX'); _q.setFromEuler(_e); _p.set(x, 0, z); mb.setMatrixAt(i, _m.compose(_p, _q, _s));
      _e.set(0, yaw, p1, 'YZX'); _q.setFromEuler(_e); _p.set(x, SH, z); mu.setMatrixAt(i, _m.compose(_p, _q, _s));
      const cy = Math.cos(yaw), sy = Math.sin(yaw), sp1 = Math.sin(p1);
      _p.set(x - sp1 * cy * L1, SH + Math.cos(p1) * L1, z + sp1 * sy * L1);
      _e.set(0, yaw, p1 + p2, 'YZX'); _q.setFromEuler(_e); mf.setMatrixAt(i, _m.compose(_p, _q, _s));
    }
    mb.instanceMatrix.needsUpdate = mu.instanceMatrix.needsUpdate = mf.instanceMatrix.needsUpdate = true;
    const mc = ch.meshes.car, c = ch.cars;
    for (let i = 0; i < ch.nCars; i++) {
      const o = i * 4, u = (c[o + 2] + t * c[o + 3]) % 56;
      mc.setMatrixAt(i, _m.makeTranslation(c[o] + u, CAR_Y, c[o + 1]));
    }
    mc.instanceMatrix.needsUpdate = true;
    const ma = ch.meshes.agv, a = ch.agvs;
    for (let i = 0; i < ch.nAgvs; i++) {
      const o = i * 4; let s = (a[o + 2] + t * a[o + 3]) % AGV_PER, x, z, ry;
      if (s < AGV_W) { x = -AGV_W / 2 + s; z = AGV_Z0; ry = 0; }
      else if ((s -= AGV_W) < AGV_D) { x = AGV_W / 2; z = AGV_Z0 + s; ry = -HALF; }
      else if ((s -= AGV_D) < AGV_W) { x = AGV_W / 2 - s; z = AGV_Z0 + AGV_D; ry = Math.PI; }
      else { s -= AGV_W; x = -AGV_W / 2; z = AGV_Z0 + AGV_D - s; ry = HALF; }
      _e.set(0, ry, 0, 'YZX'); _q.setFromEuler(_e); _p.set(a[o] + x, 0.27, a[o + 1] + z);
      ma.setMatrixAt(i, _m.compose(_p, _q, _s));
    }
    ma.instanceMatrix.needsUpdate = true;
  }

  function updateFrustum() {
    api.camera.updateMatrixWorld();
    _pv.multiplyMatrices(api.camera.projectionMatrix, api.camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_pv);
  }

  // ---------- LOD (per chunk, by camera distance to the chunk box; <= 5 Hz) ----------
  function evalLod() {
    S.lastLod = performance.now();
    if (S.naive) return false;
    const cam = api.camera.position, near0 = LOD_NEAR[S.level] || 300;
    let changed = false;
    for (const ch of S.chunks) {
      const d = ch.box3.distanceToPoint(cam);
      const near = ch.mode === 0 ? d < near0 + LOD_HYST : d < near0 - LOD_HYST;
      const mode = near ? 0 : 1;
      if (mode !== ch.mode) { ch.mode = mode; changed = true; }
      ch.group.visible = mode === 0; ch.lodMesh.visible = mode === 1;
    }
    return changed;
  }
  function onChange() {
    if (S.disposed || !S.chunks.length) return;
    const now = performance.now(), wait = 200 - (now - S.lastLod);
    if (wait <= 0) { if (evalLod()) api.invalidate(); return; }
    if (!S.lodTimer) S.lodTimer = setTimeout(() => { S.lodTimer = 0; if (!S.disposed && evalLod()) api.invalidate(); }, wait);
  }
  if (api.controls && api.controls.addEventListener) api.controls.addEventListener('change', onChange);

  // ---------- naive comparison: one THREE.Mesh per object ----------
  function buildNaive() {
    disposeNaive();
    const grp = new THREE.Group(); grp.name = 'campus-naive';
    const nLevel = hallsFor(S.level).length;
    let count = 0, capped = nLevel > NAIVE_HALLS;
    outer: for (const ch of S.chunks) {
      for (const t of TYPES) {
        const im = ch.meshes[t], ho = ch.hallOf[t];
        if (!im) continue;
        for (let i = 0; i < im.count; i++) {
          if (ho[i] >= NAIVE_HALLS) continue;
          if (count >= NAIVE_CAP) { capped = true; break outer; }
          const m = new THREE.Mesh(im.geometry, im.material);
          m.matrixAutoUpdate = false; im.getMatrixAt(i, m.matrix); m.matrixWorldNeedsUpdate = true;
          grp.add(m); count++;
        }
      }
    }
    for (const ch of S.chunks) { ch.group.visible = false; ch.lodMesh.visible = false; }
    S.root.add(grp);
    S.naiveGroup = grp; S.naiveMeshes = count; S.naiveCapped = capped;
  }
  function disposeNaive() {
    if (!S.naiveGroup) return;
    S.naiveGroup.removeFromParent(); S.naiveGroup.clear(); // geometry and material are shared: nothing to dispose
    S.naiveGroup = null; S.naiveMeshes = 0; S.naiveCapped = false;
  }

  // ---------- level lifecycle ----------
  function clearCampus() {
    disposeNaive();
    for (const ch of S.chunks) {
      for (const t in ch.meshes) { const im = ch.meshes[t]; im.dispose(); const reg = S.registry[t], k = reg.indexOf(im); if (k >= 0) reg.splice(k, 1); }
      ch.lodMesh.geometry.dispose();
    }
    S.chunks = [];
    if (S.ground) { S.ground.geometry.dispose(); S.ground = null; }
    if (S.root) { S.root.removeFromParent(); S.root.clear(); S.root = null; }
  }
  function setLevel(id) {
    if (!LEVELS.some((l) => l.id === id)) id = 'plant';
    clearCampus();
    S.level = id;
    applyView(id);
    const halls = hallsFor(id);
    if (halls.length) {
      S.root = new THREE.Group(); S.root.name = 'campus';
      S.ground = buildGround(id); S.root.add(S.ground);
      const rows = new Map();
      for (const h of halls) { if (!rows.has(h.row)) rows.set(h.row, []); rows.get(h.row).push(h); }
      for (const [row, hs] of rows) S.chunks.push(buildChunk(row, hs));
      api.scene.add(S.root);
      S.chunks.forEach((ch) => { ch.mode = -1; });
      evalLod();
      if (S.naive) buildNaive();
    }
    api.invalidate();
  }
  function setNaive(b) {
    S.naive = !!b;
    if (S.naive && S.chunks.length) buildNaive();
    else { disposeNaive(); if (S.chunks.length) { S.chunks.forEach((ch) => { ch.mode = -1; }); evalLod(); } }
    api.invalidate();
  }

  // ---------- optional asset swap: Tony's detailed parts, fitted to the stand-in's box ----------
  const SWAP = { hallShell: 'shell', carBody: 'car', agv: 'agv', conveyor: 'conv', cableTray: 'tray', light: 'light', rack: 'rack', worker: 'worker' };
  function fitTo(g, ref) {
    g.computeBoundingBox(); if (!ref.boundingBox) ref.computeBoundingBox();
    const a = g.boundingBox, r = ref.boundingBox, sa = new THREE.Vector3(), sr = new THREE.Vector3();
    a.getSize(sa); r.getSize(sr);
    const s = Math.max(sr.x, sr.y, sr.z) / Math.max(1e-6, sa.x, sa.y, sa.z);
    if (!isFinite(s) || s <= 0) return null;
    g.scale(s, s, s); g.computeBoundingBox();
    const b = g.boundingBox;
    g.translate((r.min.x + r.max.x) / 2 - (b.min.x + b.max.x) / 2, r.min.y - b.min.y, (r.min.z + r.max.z) / 2 - (b.min.z + b.max.z) / 2);
    if (!g.attributes.color) { const n = g.attributes.position.count; g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3)); }
    if (!g.attributes.normal) g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
  import('../assets/campus/index.js').then((mod) => {
    if (S.disposed || !mod || typeof mod.campusParts !== 'function') return;
    const parts = mod.campusParts(THREE, api.mergeGeometries);
    let swapped = 0;
    for (const k in SWAP) {
      const src = parts && parts[k] && (parts[k].lod0 || parts[k]);
      if (!src || !src.isBufferGeometry || !src.attributes.position) continue;
      const t = SWAP[k], g = fitTo(src.clone(), geo[t]);
      if (!g) continue;
      const old = geo[t]; geo[t] = g;
      for (const im of S.registry[t]) im.geometry = g;
      if (S.naiveGroup) S.naiveGroup.children.forEach((m) => { if (m.geometry === old) m.geometry = g; });
      old.dispose(); swapped++;
    }
    if (swapped) api.invalidate();
  }).catch(() => { /* no asset pack: keep the stand-ins */ });

  // ---------- public handle ----------
  let animT = 0;
  const handle = {
    name: 'campus',
    setLevel,
    level: () => S.level,
    setNaive,
    update(now, dt) {
      if (S.disposed || S.naive || !S.chunks.length) return;
      if (now - S.lastLod > 200 && evalLod()) api.invalidate();
      if (api.reduced()) return;
      animT += Math.min(dt, 0.1);
      let frustumReady = false;
      for (const ch of S.chunks) {
        if (ch.mode !== 0) continue;
        if (!frustumReady) { updateFrustum(); frustumReady = true; }
        if (!_frustum.intersectsSphere(ch.sphere)) continue;
        poseChunk(ch, animT);
      }
    },
    info() {
      updateFrustum();
      const byType = {};
      let instances = 0, chunksLOD0 = 0, chunksLOD1 = 0, chunksInView = 0, drawCalls = S.ground ? 1 : 0, lod1Boxes = 0;
      for (const k in BY_TYPE) byType[k] = 0;
      for (const ch of S.chunks) {
        const inView = _frustum.intersectsSphere(ch.sphere);
        if (inView) chunksInView++;
        if (ch.mode === 0) chunksLOD0++; else chunksLOD1++;
        lod1Boxes += ch.lod1Boxes;
        for (const t in ch.meshes) instances += ch.meshes[t].count;
        for (const k in BY_TYPE) for (const t of BY_TYPE[k]) if (ch.meshes[t]) byType[k] += ch.meshes[t].count;
        if (!S.naive && inView) drawCalls += ch.mode === 0 ? Object.keys(ch.meshes).length : 1;
      }
      if (S.naive) drawCalls += S.naiveMeshes; // upper bound: one call per object (before per-object culling)
      const halls = S.chunks.reduce((n, ch) => n + ch.halls.length, 0);
      return {
        level: S.level, halls, instances, byType, chunks: S.chunks.length, chunksLOD0, chunksLOD1, chunksInView,
        lod1Boxes, drawCalls, naive: S.naive, naiveCapped: S.naiveCapped, naiveMeshes: S.naiveMeshes,
      };
    },
    dispose() {
      if (S.disposed) return;
      clearCampus();
      S.disposed = true;
      if (S.lodTimer) clearTimeout(S.lodTimer); S.lodTimer = 0;
      if (api.controls && api.controls.removeEventListener) api.controls.removeEventListener('change', onChange);
      applyView('plant');
      for (const t of TYPES) geo[t].dispose();
      UB.dispose(); matLight.dispose();
    },
  };
  setLevel('plant');
  return handle;
}
