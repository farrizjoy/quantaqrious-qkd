// stations.js: 3D station models for the QKD factory twin. Owned by tony-claude.
// Simulation visual only: no protocol maths here. One merged BufferGeometry per
// station, with a per-vertex 'color' attribute (material: vertexColors: true).
// Origin at ground centre, y up, footprint about 40 x 30 (x by z), front faces +z.
// THREE and mergeGeometries are passed in so this file has no imports.

const P = {
  wall: 0xf3f5fa, wall2: 0xe3e6ee, trim: 0x8a90a0, steel: 0x5b6170, ink: 0x111318,
  slab: 0xd5d9e3, glass: 0xe8edfc, white: 0xffffff,
  q: 0x1f45d6, qw: 0xe8edfc, eve: 0xd9401e, evew: 0xfbe9e4, ok: 0x12804b,
};

function kit(THREE) {
  const parts = [];
  const c = new THREE.Color();
  const up = new THREE.Vector3(0, 1, 0);
  function push(g, hex) {
    if (g.index) g = g.toNonIndexed();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    c.setHex(hex);
    const n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    parts.push(g);
    return g;
  }
  const h = {
    P, THREE, parts,
    // box with its BOTTOM at y0, centred on x/z, optional yaw ry (radians)
    box(w, ht, d, x, y0, z, hex, ry = 0) {
      const g = new THREE.BoxGeometry(w, ht, d);
      if (ry) g.rotateY(ry);
      g.translate(x, y0 + ht / 2, z);
      return push(g, hex);
    },
    // vertical cylinder, bottom at y0
    cyl(rTop, rBot, ht, x, y0, z, hex, seg = 8) {
      const g = new THREE.CylinderGeometry(rTop, rBot, ht, seg, 1);
      g.translate(x, y0 + ht / 2, z);
      return push(g, hex);
    },
    // horizontal cylinder along x (axis='x') or z (axis='z'), centre at (x,y,z)
    hcyl(r, len, x, y, z, hex, axis = 'x', seg = 8) {
      const g = new THREE.CylinderGeometry(r, r, len, seg, 1);
      if (axis === 'x') g.rotateZ(Math.PI / 2); else g.rotateX(Math.PI / 2);
      g.translate(x, y, z);
      return push(g, hex);
    },
    sphere(r, x, y, z, hex, seg = 8) {
      const g = new THREE.SphereGeometry(r, seg, Math.max(4, seg >> 1));
      g.translate(x, y, z);
      return push(g, hex);
    },
    cone(r, ht, x, y0, z, hex, seg = 8) {
      const g = new THREE.ConeGeometry(r, ht, seg, 1);
      g.translate(x, y0 + ht / 2, z);
      return push(g, hex);
    },
    // square-section beam between two points [x,y,z]
    beam(a, b, t, hex) {
      const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
      const len = A.distanceTo(B);
      const g = new THREE.BoxGeometry(t, len, t);
      const q = new THREE.Quaternion().setFromUnitVectors(up, B.clone().sub(A).normalize());
      g.applyQuaternion(q);
      const m = A.add(B).multiplyScalar(0.5);
      g.translate(m.x, m.y, m.z);
      return push(g, hex);
    },
    // round pipe between two points
    pipe(a, b, r, hex, seg = 6) {
      const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
      const g = new THREE.CylinderGeometry(r, r, A.distanceTo(B), seg, 1);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, B.clone().sub(A).normalize()));
      const m = A.add(B).multiplyScalar(0.5);
      g.translate(m.x, m.y, m.z);
      return push(g, hex);
    },
    // gable roof prism along x: width w (x), depth d (z), eaves at y0, ridge rise r
    gable(w, d, rise, x, y0, z, hex) {
      const s = new THREE.Shape();
      s.moveTo(-d / 2, 0); s.lineTo(d / 2, 0); s.lineTo(0, rise); s.lineTo(-d / 2, 0);
      const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false });
      g.translate(0, 0, -w / 2); g.rotateY(Math.PI / 2); g.translate(x, y0, z);
      return push(g, hex);
    },
    // sawtooth (shed) roof teeth along x, each tooth spanning depth d in z
    sawtooth(w, d, n, rise, x, y0, z, hex, glassHex) {
      const tw = d / n;
      for (let i = 0; i < n; i++) {
        const z0 = z - d / 2 + i * tw;
        const s = new THREE.Shape();
        s.moveTo(0, 0); s.lineTo(tw, 0); s.lineTo(tw, rise); s.lineTo(0, 0);
        const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false });
        g.translate(0, 0, -w / 2); g.rotateY(-Math.PI / 2); g.translate(x, y0, z0);
        push(g, hex);
        if (glassHex != null) h.box(w * 0.96, rise * 0.8, 0.15, x, y0 + rise * 0.1, z0 + tw + 0.05, glassHex);
      }
    },
    // standard trusted-node / QKD rack: cabinet with cobalt modules and status LEDs
    rack(x, z, ry = 0, ht = 6, label = 'relay') {
      const w = 2.4, d = 1.6;
      const rot = (dx, dz) => [x + dx * Math.cos(ry) + dz * Math.sin(ry), z - dx * Math.sin(ry) + dz * Math.cos(ry)];
      h.box(w, ht, d, x, 0, z, P.ink, ry);
      for (let i = 0; i < 4; i++) {
        const [px, pz] = rot(0, d / 2 + 0.05);
        h.box(w * 0.82, 0.7, 0.12, px, 0.8 + i * 1.25, pz, i === 1 ? P.q : P.steel, ry);
        const [lx, lz] = rot(w * 0.3, d / 2 + 0.14);
        h.box(0.22, 0.22, 0.08, lx, 1.05 + i * 1.25, lz, i === 3 ? P.ok : P.q, ry);
      }
      const [tx, tz] = rot(0, 0);
      h.box(w * 1.05, 0.3, d * 1.05, tx, ht, tz, P.q, ry); // cobalt cap = QKD gear
      return ht + 0.3;
    },
    tris() { return parts.reduce((s, g) => s + g.attributes.position.count / 3, 0); },
  };
  return h;
}

// Control Room: low building, glass front, roof antenna, server rack with the
// QKD transmitter (cobalt box) and its laser. Two fibre exits (to Body Shop, Paint Shop).
function buildControl(h) {
  const P = h.P, W = 34, D = 22, H = 7;
  h.box(40, 0.3, 30, 0, 0, 0, P.slab);                       // site pad
  h.box(W, 0.4, D, 0, 0.3, -2, P.wall2);                     // floor
  h.box(W, H, 0.6, 0, 0.3, -13, P.wall);                     // back wall
  h.box(0.6, H, D, -W / 2, 0.3, -2, P.wall);                 // side walls
  h.box(0.6, H, D, W / 2, 0.3, -2, P.wall);
  // glass front: low sill, mullions, glazing bands (cutaway: glazing stops below roof)
  h.box(W, 1.0, 0.5, 0, 0.3, 9, P.wall2);
  for (let i = 0; i <= 8; i++) h.box(0.25, H - 1, 0.35, -W / 2 + i * (W / 8), 1.3, 9, P.trim);
  for (let i = 0; i < 8; i++) h.box(W / 8 - 0.35, 2.6, 0.08, -W / 2 + (i + 0.5) * (W / 8), 1.3, 9, P.glass);
  h.box(W, 0.35, 0.5, 0, H + 0.3 - 0.35, 9, P.trim);         // head beam
  // roof: back half solid, front half open frame so the desk and rack show
  h.box(W + 1, 0.5, 6, 0, H + 0.3, -10.6, P.wall2);
  for (let i = 0; i <= 4; i++) h.box(0.35, 0.4, 16.6, -W / 2 + i * (W / 4), H + 0.4, 0.7, P.trim);
  h.box(W + 1, 0.4, 0.4, 0, H + 0.4, 9, P.trim);
  // roof antenna mast + dish + small plant box
  h.box(4, 1.6, 3, 11, H + 0.8, -11, P.trim);
  h.cyl(0.18, 0.25, 7, -10, H + 0.8, -11, P.steel, 6);
  h.beam([-10, H + 6.5, -11], [-11.6, H + 7.6, -11], 0.12, P.steel);
  h.beam([-10, H + 5.2, -11], [-8.2, H + 6.1, -11], 0.12, P.steel);
  h.sphere(0.35, -10, H + 7.9, -11, P.q, 6);
  h.cone(1.3, 0.6, -6.5, H + 1.4, -11, P.wall, 10);
  h.cyl(0.15, 0.15, 0.6, -6.5, H + 0.8, -11, P.steel, 6);
  // operator desk with three screens and two chairs
  h.box(12, 0.25, 3, 2, 2.6, 3, P.wall2);
  h.box(0.4, 2.3, 2.6, -3.6, 0.7, 3, P.trim); h.box(0.4, 2.3, 2.6, 7.6, 0.7, 3, P.trim);
  for (let i = -1; i <= 1; i++) {
    h.box(3, 1.8, 0.2, 2 + i * 3.6, 3.2, 2.2, P.ink, i * -0.25);
    h.box(2.6, 1.4, 0.05, 2 + i * 3.6 + i * 0.03, 3.4, 2.32, P.q, i * -0.25);
  }
  for (const x of [0, 4]) { h.cyl(0.9, 0.9, 0.3, x, 1.7, 5.6, P.steel, 8); h.cyl(0.12, 0.12, 1.0, x, 0.7, 5.6, P.ink, 6); h.box(1.6, 1.5, 0.25, x, 2.0, 6.5, P.steel); }
  // server row along the back wall + the QKD transmitter rack
  for (let i = 0; i < 4; i++) h.box(2.4, 5.2, 1.8, 6 + i * 2.6, 0.7, -11, P.ink);
  for (let i = 0; i < 4; i++) for (let k = 0; k < 5; k++) h.box(2.0, 0.12, 0.05, 6 + i * 2.6, 1.3 + k * 0.85, -10.05, P.steel);
  h.rack(-9, -10.6, 0, 6.2);
  // QKD transmitter: cobalt box on an optical bench with a laser and fibre coupler
  h.box(6, 0.3, 2.6, -9, 2.6, -6.2, P.wall2);                // bench top
  h.box(0.3, 2.3, 2.2, -11.7, 0.7, -6.2, P.trim); h.box(0.3, 2.3, 2.2, -6.3, 0.7, -6.2, P.trim);
  h.box(2.6, 1.4, 1.8, -10.5, 2.9, -6.2, P.q);               // transmitter
  h.box(0.6, 0.3, 0.05, -10.5, 3.6, -5.27, P.ok);           // status window
  h.hcyl(0.35, 1.8, -8.2, 3.5, -6.2, P.ink, 'x', 8);         // laser head
  h.hcyl(0.16, 0.3, -7.15, 3.5, -6.2, P.q, 'x', 6);          // aperture
  h.cyl(0.3, 0.3, 0.5, -6.8, 2.9, -6.2, P.q, 6);             // fibre coupler
  // fibre: coupler -> cable tray -> two wall exits (left = Body Shop side, right = Paint Shop side)
  h.pipe([-6.8, 3.4, -6.2], [-6.8, 6.6, -6.2], 0.1, P.q);
  h.box(30, 0.2, 0.7, 0, 6.6, -6.2, P.steel);                // overhead tray
  h.pipe([-15, 6.8, -6.2], [15, 6.8, -6.2], 0.1, P.q);
  for (const s of [-1, 1]) {
    h.box(0.5, 1.4, 1.4, s * (W / 2 + 0.55), 5.8, -6.2, P.q); // wall entry box
    h.pipe([s * (W / 2 + 0.8), 6.4, -6.2], [s * 20, 6.4, -6.2], 0.14, P.q);
    h.pipe([s * 20, 6.4, -6.2], [s * 20, 0.3, -6.2], 0.14, P.q);
  }
  // entrance canopy and step
  h.box(6, 0.3, 3, -10, H - 1.5, 11, P.trim);
  h.box(6, 0.3, 2, -10, 0.3, 10.2, P.wall2);
}

// Body Shop: sawtooth-roof hall (cutaway), two welding robots on a car-body jig,
// trusted relay rack by the door, cobalt fibre entry on each side wall.
function buildBody(h) {
  const P = h.P, F = 0.3; // floor top
  // floor slab and floor markings
  h.box(40, F, 30, 0, 0, 0, P.slab);
  h.box(38, 0.03, 0.35, 0, F, 10.2, P.trim);
  h.box(38, 0.03, 0.35, 0, F, -6.2, P.trim);
  h.box(0.35, 0.03, 4, 0, F, 12.6, P.trim);

  // walls: back full height, sides full in back half, low + columns in front half
  const H = 12;
  h.box(40, H, 0.6, 0, 0, -14.7, P.wall);
  h.box(36, 1.6, 0.12, 0, 8, -14.35, P.glass); // window band
  for (const s of [-1, 1]) {
    h.box(0.6, H, 15, s * 19.7, 0, -7.5, P.wall);
    h.box(0.6, 4, 15, s * 19.7, 0, 7.5, P.wall2);
    h.box(0.8, H, 0.8, s * 19.7, 0, 7.5, P.trim);
    h.box(0.8, H, 0.8, s * 19.7, 0, 14.6, P.trim);
    h.box(0.7, 0.7, 15, s * 19.7, H - 0.7, 7.5, P.trim); // eaves beam
    // low front wall with door gap (x -4..4)
    h.box(15.6, 1.5, 0.6, s * 12, 0, 14.7, P.wall2);
    h.box(0.6, 7, 0.6, s * 4.2, 0, 14.7, P.trim); // door posts
  }
  h.box(9, 0.6, 0.6, 0, 7, 14.7, P.trim); // door lintel

  // back half roof: sawtooth with glazing, carried by a beam and columns at z = 0
  h.box(40, 0.6, 15, 0, H, -7.5, P.wall2);
  h.sawtooth(40, 15, 3, 3, 0, H + 0.6, -7.5, P.wall2, P.glass);
  h.box(40, 0.8, 0.8, 0, H - 0.8, 0, P.trim);
  for (const x of [-10, 10]) h.box(0.7, H - 0.8, 0.7, x, F, 0, P.trim);

  // front half roof: open steel trusses so the robots stay visible
  for (const z of [7.5, 14.6]) {
    h.beam([-19.7, H, z], [19.7, H, z], 0.45, P.steel);
    h.beam([-19.7, H, z], [0, H + 2.6, z], 0.4, P.steel);
    h.beam([0, H + 2.6, z], [19.7, H, z], 0.4, P.steel);
    h.beam([0, H, z], [0, H + 2.6, z], 0.3, P.steel);
  }
  h.beam([0, H + 2.6, 0.4], [0, H + 2.6, 14.6], 0.35, P.steel); // ridge purlin

  // car-body jig and conveyor rails
  const JZ = 4.5;
  h.box(30, 0.25, 0.3, 0, F, JZ - 1.6, P.steel);
  h.box(30, 0.25, 0.3, 0, F, JZ + 1.6, P.steel);
  h.box(12, 0.8, 5, 0, F, JZ, P.steel);
  for (const x of [-4.5, 4.5]) for (const z of [-1.6, 1.6]) h.box(0.5, 0.8, 0.5, x, F + 0.8, JZ + z, P.ink);
  // white car shell (body in white)
  h.box(10, 1.6, 4.2, 0, F + 1.6, JZ, P.white);
  h.box(5.4, 1.4, 3.8, -0.5, F + 3.2, JZ, P.white);
  h.box(5.0, 1.0, 3.9, -0.5, F + 3.4, JZ, P.glass);
  for (const x of [-3.3, 3.3]) for (const z of [-2.15, 2.15]) h.hcyl(0.7, 0.2, x, F + 1.7, JZ + z, P.ink, 'z', 8);

  // two welding robots facing the car
  for (const bx of [-8.5, 8.5]) {
    const s = bx < 0 ? 1 : -1, y0 = F;
    h.box(3.2, 0.3, 3.2, bx, y0, JZ, P.trim); // pad
    h.cyl(1.3, 1.5, 0.9, bx, y0 + 0.3, JZ, P.ink, 8);
    h.cyl(0.9, 1.1, 1.6, bx, y0 + 1.2, JZ, P.steel, 8);
    const sh = [bx, y0 + 3.2, JZ], el = [bx + s * 1.2, y0 + 8.0, JZ];
    const wr = [bx + s * 5.0, y0 + 6.8, JZ], tip = [bx + s * 6.0, y0 + 5.0, JZ];
    h.sphere(0.85, ...sh, P.steel, 8);
    h.beam(sh, el, 1.0, P.steel);
    h.sphere(0.65, ...el, P.ink, 8);
    h.beam(el, wr, 0.75, P.steel);
    h.sphere(0.45, ...wr, P.ink, 6);
    h.beam(wr, tip, 0.4, P.ink);
    h.sphere(0.22, ...tip, P.trim, 6);
    h.pipe([bx - s * 0.6, y0 + 2.6, JZ + 0.6], [el[0] - s * 0.3, el[1] - 0.4, JZ + 0.6], 0.12, P.ink, 5); // cable
    // controller cabinet behind each robot
    h.box(1.8, 3.2, 1.4, bx - s * 3.8, F, JZ - 3.5, P.steel);
    h.box(1.2, 0.5, 0.1, bx - s * 3.8, F + 2.2, JZ - 2.78, P.ink);
  }
  // safety fence in front of the cell
  h.box(26, 0.12, 0.12, 0, F + 1.3, 8.8, P.trim);
  h.box(26, 0.12, 0.12, 0, F + 0.6, 8.8, P.trim);
  for (let x = -13; x <= 13; x += 2.6) h.box(0.2, 1.5, 0.2, x, F, 8.8, P.trim);

  // trusted relay rack by the door, facing the front
  const RX = -7.5, RZ = 12.3;
  const rackTop = h.rack(RX, RZ, 0, 6, 'relay');

  // cobalt fibre entry on each side wall, cable tray up and across to the rack
  for (const s of [-1, 1]) {
    const ez = 10;
    h.box(0.6, 1.3, 1.3, s * 20.3, 2.4, ez, P.q);
    h.pipe([s * 20.6, 3.05, ez], [s * 22.2, 3.05, ez], 0.2, P.q, 6);
    h.box(0.4, 1.0, 1.0, s * 19.2, 2.55, ez, P.q);
    h.pipe([s * 19.2, 3.55, ez], [s * 19.2, 7.2, ez], 0.12, P.q, 5);
    h.pipe([s * 19.2, 7.2, ez], [RX, 7.2, RZ], 0.12, P.q, 5);
  }
  h.pipe([RX, 7.2, RZ], [RX, F + rackTop, RZ], 0.12, P.q, 5);
}

// Paint Shop: tall cutaway hall, three paint booths, roof ducts and stacks, trusted relay rack.
function buildPaint(h) {
  const P = h.P;
  const W = 40, D = 30, H = 15, T = 0.6;
  const zb = -D / 2, zf = D / 2;
  // floor slab
  h.box(W, 0.3, D, 0, 0, 0, P.slab);
  // back wall full height, side walls stepping down toward the front
  h.box(W, H, T, 0, 0, zb + T / 2, P.wall);
  h.box(T, H, D / 2, -W / 2 + T / 2, 0, -D / 4, P.wall);
  h.box(T, H, D / 2, W / 2 - T / 2, 0, -D / 4, P.wall);
  h.box(T, 4, D / 2, -W / 2 + T / 2, 0, D / 4, P.wall2);
  h.box(T, 4, D / 2, W / 2 - T / 2, 0, D / 4, P.wall2);
  // low front wall with a door gap in the middle
  h.box(14, 1.5, T, -13, 0, zf - T / 2, P.wall2);
  h.box(14, 1.5, T, 13, 0, zf - T / 2, P.wall2);
  // columns at the front corners and mid-span
  for (const x of [-W / 2 + 0.5, -6.5, 6.5, W / 2 - 0.5]) h.box(0.8, H, 0.8, x, 0, 0, P.trim);
  for (const x of [-W / 2 + 0.5, W / 2 - 0.5]) h.box(0.8, 4, 0.8, x, 0, zf - 0.4, P.trim);
  // solid roof over the back half, roof frame beams over the front half
  h.box(W, 0.5, D / 2, 0, H, -D / 4, P.wall2);
  h.box(W, 0.5, 0.5, 0, H, 0, P.trim);
  for (const x of [-W / 2 + 0.5, -6.5, 6.5, W / 2 - 0.5]) h.beam([x, H + 0.25, 0], [x, 4, zf - 0.4], 0.45, P.trim);
  // three paint booths in a row (back half), glass fronts with frames
  const bw = 11, bd = 11, bh = 8.5, bz = -D / 2 + 1.2 + bd / 2;
  [-12.5, 0, 12.5].forEach((bx, i) => {
    h.box(bw, bh, 0.3, bx, 0.3, bz - bd / 2, P.wall2);
    h.box(0.3, bh, bd, bx - bw / 2, 0.3, bz, P.wall2);
    h.box(0.3, bh, bd, bx + bw / 2, 0.3, bz, P.wall2);
    h.box(bw, 0.6, bd, bx, 0.3 + bh, bz, P.trim);            // booth ceiling / plenum
    h.box(bw - 0.6, 3.2, 0.15, bx, 0.3 + bh - 3.2, bz + bd / 2, P.glass); // glass upper front, open below so the car shows
    h.box(bw, 0.9, 0.35, bx, 0.3, bz + bd / 2, P.trim);       // sill
    for (const dx of [-bw / 2, 0, bw / 2]) h.box(0.3, bh, 0.35, bx + dx, 0.3, bz + bd / 2, P.trim);
    // extraction plenum box on top + duct up into the roof main
    h.box(4, 1.6, 4, bx, 0.9 + bh, bz - 1, P.steel);
    h.pipe([bx, 2.5 + bh, bz - 1], [bx, H, bz - 1], 1.0, P.trim, 8);
    // paint robot arm at each booth side
    h.cyl(0.6, 0.7, 1.2, bx - bw / 2 + 1.4, 0.3, bz + 1.5, P.steel, 8);
    h.beam([bx - bw / 2 + 1.4, 1.5, bz + 1.5], [bx - bw / 2 + 2.2, 5, bz + 0.8], 0.5, P.steel);
    h.beam([bx - bw / 2 + 2.2, 5, bz + 0.8], [bx - bw / 2 + 3.4, 3.8, bz], 0.4, P.steel);
    if (i === 1) {
      // car shell inside the middle booth (on a skid)
      h.box(7, 0.4, 3, bx, 0.3, bz, P.steel);
      h.box(7, 1.4, 2.8, bx, 0.9, bz, P.white);
      h.box(3.6, 1.2, 2.6, bx - 0.4, 2.3, bz, P.white);
      h.box(3.0, 0.9, 2.65, bx - 0.4, 2.45, bz, P.glass);
      for (const [wx, wz] of [[-2.4, -1.45], [2.4, -1.45], [-2.4, 1.45], [2.4, 1.45]]) h.hcyl(0.6, 0.4, bx + wx, 0.9, bz + wz, P.ink, 'z', 8);
    } else {
      // empty skid with a door panel hanging
      h.box(6, 0.4, 2.6, bx, 0.3, bz, P.steel);
      h.box(1.8, 1.4, 0.15, bx, 2.2, bz, P.white);
      h.pipe([bx, 2.9, bz], [bx, bh, bz], 0.06, P.ink, 6);
    }
  });
  // main roof duct running along x on the back half, dropping to each booth
  h.hcyl(1.4, W - 4, 0, H + 1.9, -9.5, P.trim, 'x', 8);
  for (const x of [-12.5, 0, 12.5]) h.pipe([x, H + 0.5, -9.5], [x, H + 1.9, -9.5], 1.0, P.trim, 8);
  for (const x of [-W / 2 + 2, W / 2 - 2]) h.cyl(1.6, 1.6, 0.5, x, H + 0.4, -9.5, P.steel, 8);
  // exhaust stacks on the roof (back half)
  for (const [x, z, r, ht] of [[-14, -12.5, 1.1, 9], [-8, -12.5, 0.9, 7], [14, -12.5, 1.1, 9]]) {
    h.cyl(r, r * 1.15, ht, x, H + 0.5, z, P.steel, 8);
    h.cyl(r * 1.3, r * 1.3, 0.5, x, H + 0.5 + ht, z, P.trim, 8);
    h.cyl(r * 1.25, r * 1.25, 0.35, x, H + 0.5 + ht * 0.6, z, P.trim, 8);
  }
  // air handling unit on the roof
  h.box(6, 2.4, 4, 7, H + 0.5, -4.5, P.wall2);
  for (const dx of [-1.5, 1.5]) h.cyl(1.1, 1.1, 0.3, 7 + dx, H + 2.9, -4.5, P.steel, 8);
  // trusted relay rack (QKD node) near the front, beside the door
  h.box(5, 0.3, 3.2, 3.5, 0, 9.5, P.qw);
  h.rack(2.2, 9.5, 0, 6);
  h.rack(4.8, 9.5, 0, 6);
  // fibre trays from the relay to each side wall, with cobalt entry boxes at x = +-20
  h.box(W - 2, 0.25, 0.6, 0, 7, 9.5, P.q);
  h.pipe([3.5, 6.3, 9.5], [3.5, 7, 9.5], 0.25, P.q, 6);
  for (const s of [-1, 1]) {
    const x = s * (W / 2);
    h.box(0.8, 1.6, 1.6, x + s * 0.4, 6.2, 9.5, P.q);
    h.pipe([x + s * 0.8, 7, 9.5], [x + s * 2.4, 7, 9.5], 0.3, P.q, 6);
  }
  // floor markings: walkway strip down the middle front
  h.box(4, 0.05, D / 2 - 1, 0, 0.3, D / 4, P.wall2);
}

// Final Assembly: long hall, conveyor line with car shells, gantries, QKD receiver (rack + 2 detectors).
function buildFinal(h) {
  const P = h.P;
  const W = 40, D = 30, H = 8, t = 0.5;
  // floor slab
  h.box(W, 0.3, D, 0, 0, 0, P.slab);
  // back wall full height, side walls stepping down toward the front
  h.box(W, H, t, 0, 0.3, -D / 2 + t / 2, P.wall);
  h.box(W, 0.4, t + 0.1, 0, H + 0.3, -D / 2 + t / 2, P.trim);
  for (const sx of [-1, 1]) {
    const x = sx * (W / 2 - t / 2);
    h.box(t, H, D * 0.45, x, 0.3, -D / 2 + D * 0.225, P.wall);
    h.box(t, 3, D * 0.55, x, 0.3, D / 2 - D * 0.275, P.wall2);
    h.box(t + 0.1, 0.3, D, x, H + 0.3 - 0.0, 0, P.trim, 0); // top cap line (frame)
  }
  // low front wall with an opening in the middle
  h.box(14, 1.5, t, -W / 2 + 7, 0.3, D / 2 - t / 2, P.wall2);
  h.box(14, 1.5, t, W / 2 - 7, 0.3, D / 2 - t / 2, P.wall2);
  // roof over back strip only, plus open trusses toward the front
  h.box(W, 0.4, 7, 0, H + 0.3, -D / 2 + 3.5, P.wall2);
  for (let i = 0; i < 5; i++) {
    const x = -W / 2 + 2 + i * 9;
    h.box(0.4, H, 0.4, x, 0.3, D / 2 - 0.4, P.trim); // front columns
    h.beam([x, H + 0.5, -D / 2 + 7], [x, H + 0.5, D / 2 - 0.3], 0.35, P.trim);
    h.beam([x, H + 0.5, 0], [x, H - 1.2, D / 2 - 0.3], 0.2, P.trim);
  }
  h.beam([-W / 2, H + 0.5, D / 2 - 0.3], [W / 2, H + 0.5, D / 2 - 0.3], 0.35, P.trim);

  // conveyor line along x at z = 2
  const cz = 2, cy = 1.4, cl = 34;
  for (let i = 0; i < 8; i++) {
    const x = -cl / 2 + 1 + i * (cl - 2) / 7;
    h.box(0.3, cy - 0.3, 0.3, x, 0.3, cz - 1.6, P.steel);
    h.box(0.3, cy - 0.3, 0.3, x, 0.3, cz + 1.6, P.steel);
  }
  h.box(cl, 0.25, 0.25, 0, cy, cz - 1.7, P.steel);
  h.box(cl, 0.25, 0.25, 0, cy, cz + 1.7, P.steel);
  for (let i = 0; i < 12; i++) h.hcyl(0.18, 3.2, -cl / 2 + 1.4 + i * 2.85, cy + 0.1, cz, P.trim, 'z', 6);
  h.box(cl, 0.12, 3.0, 0, cy + 0.28, cz, P.ink);

  // three car shells
  const car = (x, done) => {
    const y = cy + 0.4;
    h.box(4.6, 0.9, 2.2, x, y + 0.35, cz, done ? P.wall : P.wall2);
    h.box(2.4, 0.75, 1.9, x - 0.2, y + 1.25, cz, done ? P.wall2 : P.trim);
    h.box(2.3, 0.55, 1.95, x - 0.2, y + 1.35, cz, P.glass); // windows band
    for (const wx of [-1.5, 1.5]) for (const wz of [-1.1, 1.1]) h.hcyl(0.45, 0.35, x + wx, y + 0.45, cz + wz, P.ink, 'z', 8);
  };
  car(-11, false); car(0, false); car(11, true);

  // two overhead gantries over the line
  for (const gx of [-6, 6]) {
    for (const z of [cz - 3.2, cz + 3.2]) h.box(0.45, 6.2, 0.45, gx, 0.3, z, P.steel);
    h.box(0.6, 0.6, 7, gx, 6.5, cz, P.steel);
    h.box(1.2, 0.8, 1.2, gx, 5.7, cz, P.ink);
    h.box(0.2, 1.6, 0.2, gx, 4.1, cz, P.trim);
    h.box(1.4, 0.2, 0.3, gx, 4.0, cz, P.trim);
  }

  // QKD receiver: rack + optical bench with two detectors, back-left corner
  const rx = -14, rz = -11;
  h.rack(rx, rz, 0, 6, 'receiver');
  const bx = -9.5, bz = -11.5;
  h.box(5, 1.1, 2.2, bx, 0.3, bz, P.steel);          // bench legs/body
  h.box(5.3, 0.2, 2.5, bx, 1.4, bz, P.ink);          // bench top
  h.box(0.9, 0.9, 0.9, bx - 1.8, 1.6, bz, P.q);      // beam splitter / input optics
  for (const dz of [-0.6, 0.6]) {
    const dx = bx + 1.6;
    h.cyl(0.4, 0.4, 1.3, dx, 1.6, bz + dz, P.q, 8);  // detector housing
    h.cyl(0.25, 0.25, 0.3, dx, 2.9, bz + dz, P.ok, 6); // status cap
    h.pipe([bx - 1.35, 2.05, bz], [dx - 0.4, 2.05, bz + dz], 0.08, P.q);
  }
  h.pipe([rx + 1.2, 2.5, rz + 0.3], [bx - 2.25, 2.05, bz], 0.1, P.q); // rack -> bench fibre

  // fibre entry points on both side walls (two links arrive: via Body Shop and via Paint Shop)
  for (const sx of [-1, 1]) {
    const x = sx * (W / 2 + 0.35);
    h.box(0.6, 1.2, 1.2, x, 3.0, -9, P.q);
    h.pipe([x, 3.6, -9], [x + sx * 1.8, 3.6, -9], 0.12, P.q);
    h.pipe([sx * (W / 2 - 0.6), 3.6, -9], [sx * (W / 2 - 0.6), 3.6, -11.5], 0.1, P.q);
  }
  h.pipe([-W / 2 + 0.6, 3.6, -11.5], [rx - 1.2, 3.6, -11.5], 0.1, P.q);
  h.pipe([W / 2 - 0.6, 3.6, -11.5], [rx + 1.2, 3.6, -11.5], 0.1, P.q);
  h.pipe([rx + 1.2, 3.6, -11.5], [rx + 1.2, 3.6, rz], 0.1, P.q);

  // small control desk near the line end
  h.box(3, 1.1, 1.4, 15, 0.3, -6, P.steel);
  h.box(1.6, 1.0, 0.15, 15, 1.4, -6.5, P.ink);
}

// Eve: a clip-on fibre tap box with a hooded figure beside it, about 3 units tall.
// Centred at origin so the scene can drop it onto any link.
function buildEve(h) {
  const P = h.P;
  // clip-on tap box straddling the fibre (fibre runs along x at y≈0.6)
  h.box(1.6, 0.9, 1.0, 0, 0.15, 0, P.eve);
  h.box(1.8, 0.15, 1.15, 0, 1.05, 0, P.ink);
  h.box(0.3, 0.3, 0.05, 0.4, 0.6, 0.51, P.evew);             // indicator
  h.hcyl(0.18, 0.5, -1.05, 0.6, 0, P.ink, 'x', 6);           // clamp jaws
  h.hcyl(0.18, 0.5, 1.05, 0.6, 0, P.ink, 'x', 6);
  h.pipe([0, 1.2, 0], [0.6, 2.2, 0.7], 0.05, P.ink);         // pickup antenna
  h.sphere(0.12, 0.6, 2.25, 0.7, P.eve, 6);
  // hooded figure crouched behind the box
  const fx = 0, fz = -1.6;
  h.cyl(0.25, 0.25, 0.9, fx - 0.3, 0, fz, P.ink, 6);         // legs
  h.cyl(0.25, 0.25, 0.9, fx + 0.3, 0, fz, P.ink, 6);
  h.cyl(0.55, 0.75, 1.3, fx, 0.85, fz, P.eve, 8);            // coat
  h.sphere(0.42, fx, 2.45, fz, P.evew, 8);                   // face
  h.cone(0.6, 0.95, fx, 2.2, fz - 0.08, P.eve, 8);           // hood
  h.beam([fx + 0.5, 1.9, fz], [0.3, 1.2, -0.45], 0.2, P.eve); // arm to the box
  h.box(0.6, 0.4, 0.15, 0.25, 1.15, -0.55, P.ink);           // handheld reader
}

const BUILDERS = { control: buildControl, body: buildBody, paint: buildPaint, final: buildFinal, eve: buildEve };

export function stationGeometry(kind, THREE, mergeGeometries) {
  const build = BUILDERS[kind];
  if (!build || !THREE || !mergeGeometries) return null;
  const h = kit(THREE);
  build(h);
  const geometry = mergeGeometries(h.parts, false);
  for (const g of h.parts) g.dispose();
  if (!geometry) return null;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const bb = geometry.boundingBox;
  return { geometry, height: bb.max.y - bb.min.y };
}

export const STATION_KINDS = Object.keys(BUILDERS);
