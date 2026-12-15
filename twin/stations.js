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
  // static extras: roof plant with fans, wall cabinets, floor cable trench, printer and lockers
  h.box(5, 1.8, 3.2, 3, H + 0.8, -11.2, P.trim);
  for (const fx of [1.8, 4.2]) { h.cyl(0.9, 0.9, 0.25, fx, H + 2.6, -11.2, P.steel, 10); h.box(0.25, 0.3, 1.6, fx, H + 2.85, -11.2, P.ink); }
  h.box(30, 0.9, 0.9, 0, H + 0.8, -13.2, P.wall2);             // parapet duct
  h.box(28, 0.12, 1.2, 0, 0.71, -4.0, P.trim);                 // floor cable trench cover
  for (let i = 0; i < 3; i++) h.box(1.8, 2.4, 0.6, -15.6, 0.7, 4 - i * 2.2, P.wall2); // lockers on the left wall
  h.box(1.6, 1.1, 1.0, 14.6, 0.7, 4, P.steel);                 // printer / UPS
  h.box(1.2, 0.3, 0.5, 14.6, 1.8, 4, P.ink);
  h.box(0.4, 2.2, 3.2, 16.3, 2.4, -1.5, P.ink);                // wall network cabinet
  h.box(0.08, 0.3, 2.6, 16.08, 3.9, -1.5, P.q);
  h.box(9, 0.15, 3.6, -9, 0.71, -6.2, P.qw);                   // cobalt-wash zone under the QKD bench
  // entrance canopy and step
  h.box(6, 0.3, 3, -10, H - 1.5, 11, P.trim);
  h.box(6, 0.3, 2, -10, 0.3, 10.2, P.wall2);
}

// Body Shop: sawtooth-roof hall (cutaway), car-body jig in a fenced weld cell (robots animated by extras),
// trusted relay rack by the door, cobalt fibre entry on each side wall.
function buildBody(h) {
  const P = h.P, F = 0.3; // floor top
  // floor slab and floor markings
  h.box(40, F, 30, 0, 0, 0, P.slab);
  h.box(38, 0.03, 0.35, 0, F, 10.6, P.trim);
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

  // car-body jig at the cell centre (car at z = 4.5); robots are animated by twin/extras/machines.js
  const JZ = 4.5;
  h.box(12, 0.8, 5, 0, F, JZ, P.steel);
  for (const x of [-4.5, 4.5]) for (const z of [-1.6, 1.6]) h.box(0.5, 0.8, 0.5, x, F + 0.8, JZ + z, P.ink);
  // white car shell (body in white)
  h.box(10, 1.6, 4.2, 0, F + 1.6, JZ, P.white);
  h.box(5.4, 1.4, 3.8, -0.5, F + 3.2, JZ, P.white);
  h.box(5.0, 1.0, 3.9, -0.5, F + 3.4, JZ, P.glass);
  for (const x of [-3.3, 3.3]) for (const z of [-2.15, 2.15]) h.hcyl(0.7, 0.2, x, F + 1.7, JZ + z, P.ink, 'z', 8);
  // robot base plates (static floor plinths under the animated robots)
  for (const s of [-1, 1]) h.box(2.6, 0.3, 2.6, s * 3.5, F, -2.2, P.trim);

  // conveyor frames under both slat lanes (x 6.2..15 each side, z 3..6); frame top at y 0.42
  for (const s of [-1, 1]) {
    const cx = s * 10.6, L = 8.8;
    h.box(L, 0.12, 0.25, cx, 0.3, 3, P.steel);      // side rails
    h.box(L, 0.12, 0.25, cx, 0.3, 6, P.steel);
    for (let i = 0; i <= 4; i++) {
      const x = cx - L / 2 + 0.3 + i * (L - 0.6) / 4;
      h.box(0.2, 0.1, 3.2, x, 0.3, 4.5, P.trim);     // cross members
    }
    h.box(0.5, 0.42, 3.4, s * 15.2, 0, 4.5, P.ink);   // end stop
    h.box(0.6, 0.12, 3.0, s * 15.6, 0.3, 4.5, P.ok);  // end marker
    h.box(1.2, 1.4, 1.0, s * 15.5, F, 7.2, P.steel);  // drive motor box beside the lane
    h.box(0.6, 0.2, 0.05, s * 15.5, F + 1.0, 7.71, P.q);
  }

  // safety fence round the robot cell, gaps for the conveyors and a gate at the front
  const FH = 2.2, rail = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(len / 2.2));
    for (const y of [F + 0.6, F + FH - 0.1]) h.beam([x0, y, z0], [x1, y, z1], 0.1, P.trim);
    for (let i = 0; i <= n; i++) h.box(0.16, FH, 0.16, x0 + (x1 - x0) * i / n, F, z0 + (z1 - z0) * i / n, P.trim);
    h.box(Math.abs(x1 - x0) || 0.04, FH - 0.9, Math.abs(z1 - z0) || 0.04, (x0 + x1) / 2, F + 0.65, (z0 + z1) / 2, P.wall2); // mesh panel
  };
  rail(-6, -6, 6, -6);
  rail(-6, -6, -6, 2.4); rail(6, -6, 6, 2.4);
  rail(-6, 6.6, -6, 9); rail(6, 6.6, 6, 9);
  rail(-6, 9, -1.4, 9); rail(1.4, 9, 6, 9);
  h.box(2.6, 0.08, 0.08, 0, F + FH - 0.1, 9, P.ok);             // gate header (green = cell safe)
  h.box(0.5, 0.5, 0.3, 1.6, F + 1.3, 9.2, P.ink);               // gate interlock box

  // controller cabinets behind the cell, clear of the robots' reach
  for (const s of [-1, 1]) {
    h.box(1.8, 3.2, 1.4, s * 3.5, F, -8.2, P.steel);
    h.box(1.2, 0.5, 0.1, s * 3.5, F + 2.2, -7.47, P.ink);
    h.box(0.3, 0.3, 0.1, s * 3.5 + 0.5, F + 2.9, -7.47, P.ok);
    h.box(0.4, 0.15, 6.4, s * 3.5, F, -4.6, P.ink);              // floor cable duct to the robot base
  }
  // weld wire drums and a gas cylinder pair near each cabinet
  for (const s of [-1, 1]) {
    h.cyl(0.6, 0.6, 1.0, s * 6.2, F, -8.4, P.trim, 8);
    h.cyl(0.25, 0.25, 2.4, s * 7.6, F, -8.6, P.steel, 6);
    h.cyl(0.25, 0.25, 2.4, s * 8.2, F, -8.6, P.steel, 6);
  }

  // cable trays along the back wall, with drops to the cabinets
  h.box(36, 0.15, 0.9, 0, 7.6, -13.8, P.steel);
  h.box(36, 0.35, 0.08, 0, 7.6, -13.35, P.trim);
  for (let x = -16; x <= 16; x += 4) h.box(0.12, 0.6, 0.9, x, 7.75, -13.8, P.trim);
  for (const s of [-1, 1]) h.pipe([s * 3.5, 7.6, -13.4], [s * 3.5, F + 3.2, -8.2], 0.1, P.ink, 5);

  // tool rack and parts bins along the left wall
  h.box(0.6, 3.2, 6, -18.9, F, -9, P.steel);
  for (let i = 0; i < 3; i++) h.box(0.9, 0.08, 5.8, -18.6, F + 0.9 + i * 0.9, -9, P.trim);
  for (let i = 0; i < 3; i++) for (let k = 0; k < 4; k++) h.box(0.7, 0.4, 1.1, -18.4, F + 0.98 + i * 0.9, -11.2 + k * 1.45, k % 2 ? P.q : P.wall2);
  for (let k = 0; k < 3; k++) h.box(1.6, 1.0, 1.2, 16.8, F, -11 + k * 1.6, P.trim);   // parts carts on the right
  for (let k = 0; k < 3; k++) h.box(1.4, 0.15, 1.0, 16.8, F + 1.0, -11 + k * 1.6, P.steel);

  // floor markings: walkway lines and hatched zones by the lanes
  h.box(0.25, 0.03, 30, -17, F, 0, P.ok);
  h.box(0.25, 0.03, 30, 17, F, 0, P.ok);
  for (let i = 0; i < 6; i++) h.box(0.3, 0.03, 1.6, -1.25 + i * 0.5, F, 11.2, P.ink, 0.6);

  // roof plant on a steel deck along the front sawtooth ridge (two air handlers with roof fans)
  const RY = H + 3.6;
  h.box(30, 0.2, 3.2, 0, RY, -1.2, P.steel);                     // deck on the ridge line
  for (const x of [-14, -5, 5, 14]) h.box(0.3, 3.0, 0.3, x, H + 0.6, -0.2, P.steel); // deck legs at the eaves beam
  for (const s of [-1, 1]) {
    h.box(5, 1.8, 2.6, s * 9, RY + 0.2, -1.2, P.trim);
    h.box(4.6, 0.12, 2.7, s * 9, RY + 1.9, -1.2, P.steel);
    h.cyl(0.9, 0.9, 0.5, s * 9 - 1.3, RY + 2.0, -1.2, P.steel, 8);
    h.cyl(0.9, 0.9, 0.5, s * 9 + 1.3, RY + 2.0, -1.2, P.steel, 8);
    h.pipe([s * 6.5, RY + 1.0, -1.2], [s * 3, RY + 1.0, -1.2], 0.35, P.trim, 8); // duct stub
  }

  // trusted relay rack by the door, facing the front
  const RX = -7.5, RZ = 12.3;
  const rackTop = h.rack(RX, RZ, 0, 6, 'relay');

  // cobalt fibre entry on each side wall at y ≈ 6 (scene terminal z = 6), tray across to the rack
  for (const s of [-1, 1]) {
    const ez = 6;
    h.box(0.8, 7, 0.8, s * 19.7, 0, ez, P.trim);                 // wall post carrying the entry
    h.box(0.6, 1.3, 1.3, s * 20.3, 5.4, ez, P.q);
    h.pipe([s * 20.6, 6.05, ez], [s * 22.2, 6.05, ez], 0.2, P.q, 6);
    h.box(0.4, 1.0, 1.0, s * 19.1, 5.55, ez, P.q);
    h.pipe([s * 19.1, 6.55, ez], [s * 19.1, 9.2, ez], 0.12, P.q, 5);
    h.pipe([s * 19.1, 9.2, ez], [s * 19.1, 9.2, RZ], 0.12, P.q, 5);
    h.pipe([s * 19.1, 9.2, RZ], [RX, 9.2, RZ], 0.12, P.q, 5);
  }
  h.pipe([RX, 9.2, RZ], [RX, F + rackTop, RZ], 0.12, P.q, 5);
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
    const zBack = bz - bd / 2, zFront = bz + bd / 2, zSide = -5.6; // side walls stop at z -5.6: robot bays stay open
    const sd = zSide - zBack, sc = (zSide + zBack) / 2;
    h.box(bw, bh, 0.3, bx, 0.3, zBack, P.wall2);
    h.box(0.3, bh, sd, bx - bw / 2, 0.3, sc, P.wall2);
    h.box(0.3, bh, sd, bx + bw / 2, 0.3, sc, P.wall2);
    h.box(bw, 0.6, sd, bx, 0.3 + bh, sc, P.trim);             // booth ceiling / plenum (back part)
    h.box(bw, 0.4, 0.4, bx, 0.3 + bh, zFront, P.trim);        // front head beam
    h.box(bw - 0.6, 3.2, 0.15, bx, 0.3 + bh - 3.2, zFront, P.glass); // glass upper front, open below
    h.box(bw, 0.9, 0.35, bx, 0.3, zFront, P.trim);            // sill
    for (const dx of [-bw / 2, 0, bw / 2]) if (dx || i !== 1) h.box(0.3, bh, 0.35, bx + dx, 0.3, zFront, P.trim);
    // light strips: two under the plenum, a vertical bar on each side wall
    for (const dx of [-2.5, 2.5]) h.box(0.5, 0.12, sd - 1, bx + dx, 0.18 + bh, sc, P.white);
    for (const s2 of [-1, 1]) h.box(0.12, 4.5, 0.5, bx + s2 * (bw / 2 - 0.2), 2.6, zBack + 2.5, P.white);
    // grated floor in the booth
    h.box(bw - 0.6, 0.06, bd - 0.6, bx, 0.3, bz, P.wall2);
    for (let k = -1; k <= 1; k++) h.box(bw - 0.8, 0.04, 0.12, bx, 0.36, bz + k * 3, P.trim);
    // extraction plenum box on top + duct up into the roof main
    h.box(4, 1.6, 4, bx, 0.9 + bh, bz - 1, P.steel);
    h.pipe([bx, 2.5 + bh, bz - 1], [bx, H, bz - 1], 1.0, P.trim, 8);
    h.cyl(1.2, 1.2, 0.25, bx, 2.6 + bh, bz - 1, P.steel, 8);   // flange
    // supply air box on the side of the plenum
    h.box(1.6, 1.2, 2.4, bx + 3.6, 0.9 + bh, bz - 3, P.wall);
    if (i === 1) {
      // car shell inside the middle booth (on a skid); robot sprays its +z flank
      h.box(7, 0.4, 3, bx, 0.3, bz, P.steel);
      h.box(7, 1.4, 2.8, bx, 0.9, bz, P.white);
      h.box(3.6, 1.2, 2.6, bx - 0.4, 2.3, bz, P.white);
      h.box(3.0, 0.9, 2.65, bx - 0.4, 2.45, bz, P.glass);
      for (const [wx, wz] of [[-2.4, -1.45], [2.4, -1.45], [-2.4, 1.45], [2.4, 1.45]]) h.hcyl(0.6, 0.4, bx + wx, 0.9, bz + wz, P.ink, 'z', 8);
    } else {
      // skid with a door panel hanging from a hook frame
      const pz = i === 2 ? -7.4 : bz;                         // right booth: panel faces the robot (sprays at z -6.8)
      h.box(6, 0.4, 2.6, bx, 0.3, bz, P.steel);
      h.box(1.8, 1.4, 0.15, bx, 2.2, pz, P.white);
      h.box(1.6, 0.5, 0.17, bx, 2.95, pz, P.glass);             // window opening
      h.pipe([bx, 3.6, pz], [bx, bh, pz], 0.06, P.ink, 6);
      h.box(3, 0.15, 0.15, bx, bh - 0.2, pz, P.steel);
    }
  });
  // paint robot pedestals are animated by the scene (twin/extras/machines.js); keep their bays clear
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
  // ---- extra static detail ----
  // duct flanges along the roof main and a bend down to the AHU
  for (let x = -16; x <= 16; x += 6.4) h.hcyl(1.6, 0.35, x, H + 1.9, -9.5, P.steel, 'x', 8);
  h.pipe([7, H + 1.9, -8.1], [7, H + 1.9, -6.5], 0.9, P.trim, 8);
  // AHU louvres and a second fan deck with guard rail
  for (let k = 0; k < 4; k++) h.box(5.6, 0.12, 0.1, 7, H + 0.9 + k * 0.4, -2.45, P.steel);
  h.box(7, 1.2, 4, -8, H + 0.5, -4.5, P.wall2);
  for (const dx of [-2, 0, 2]) { h.cyl(0.85, 0.85, 0.25, -8 + dx, H + 1.7, -4.5, P.ink, 8); h.cyl(0.2, 0.2, 0.3, -8 + dx, H + 1.8, -4.5, P.steel, 6); }
  for (const x of [-12, -4]) h.box(0.12, 1.1, 0.12, x, H + 0.5, -1.6, P.trim);
  h.box(8, 0.1, 0.1, -8, H + 1.5, -1.6, P.trim);
  // cable tray along the back wall feeding the booths, with drops
  h.box(W - 2, 0.2, 0.8, 0, 11.2, zb + 1.2, P.steel);
  for (const x of [-18, -6, 6, 18]) h.box(0.12, 0.8, 0.12, x, 11.4, zb + 1.2, P.trim);
  for (const x of [-12.5, 0, 12.5]) h.pipe([x + 4.5, 11.2, zb + 1.2], [x + 4.5, 9.4, zb + 1.2], 0.08, P.ink, 5);
  // paint mixing room (front left) with drums on pallets
  h.box(9, 4.5, 6, -13, 0.3, 6.5, P.wall);
  h.box(9.2, 0.3, 6.2, -13, 4.8, 6.5, P.trim);
  h.box(2, 3, 0.1, -11, 0.3, 9.55, P.steel);                 // door
  h.box(3, 1.2, 0.1, -15, 2, 9.55, P.glass);                 // window
  h.box(1.4, 1, 1, -10, 4.8, 5, P.steel);                    // extract fan
  for (const [px, pz] of [[-6.5, 4.5], [-6.5, 7.5]]) {
    h.box(2.6, 0.3, 2.6, px, 0.3, pz, P.trim);
    for (const [dx, dz] of [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]]) {
      h.cyl(0.5, 0.5, 1.4, px + dx, 0.6, pz + dz, dx < 0 ? P.steel : P.wall2, 8);
      h.cyl(0.52, 0.52, 0.08, px + dx, 1.5, pz + dz, P.ink, 8);
    }
  }
  // floor markings: walkway edges, hatched strip in front of the booths, door threshold
  for (const x of [-2, 2]) h.box(0.2, 0.06, D / 2 - 1, x, 0.3, D / 4, P.trim);
  h.box(36, 0.06, 0.25, 0, 0.3, -1.8, P.trim);
  for (let x = -16.5; x <= 16.5; x += 3) h.box(0.9, 0.06, 0.25, x, 0.3, -1.3, P.steel, 0.6);
  // safety rails either side of the door, and round the relay pad
  for (const x of [-6.6, 6.6]) {
    for (const z of [11, 12.8, 14.4]) h.box(0.15, 1.2, 0.15, x, 0.3, z, P.trim);
    for (const y of [0.9, 1.5]) h.box(0.1, 0.1, 3.6, x, y, 12.7, P.trim);
  }
  for (const x of [0.6, 6.2]) h.box(0.15, 1.2, 0.15, x, 0.3, 7.6, P.trim);
  for (const y of [0.9, 1.5]) h.box(5.6, 0.1, 0.1, 3.4, y, 7.6, P.trim);
}

// Final Assembly: long cutaway hall. Static only: the main conveyor frame (slats animated by
// extras/machines.js at y 1.82, z 2), a feeder conveyor frame (bodies animated at y 1.02, z 9),
// car shells resting on the main line, gantries, tool carts, parts racks, cable trays, roof plant,
// and the QKD receiver (rack + optical bench with two detectors).
function buildFinal(h) {
  const P = h.P;
  const W = 40, D = 30, H = 8, t = 0.5;
  // floor slab + walkway markings
  h.box(W, 0.3, D, 0, 0, 0, P.slab);
  h.box(36, 0.02, 0.25, 0, 0.3, 5.0, P.trim);              // walkway between the two lines
  h.box(36, 0.02, 0.25, 0, 0.3, 6.6, P.trim);
  h.box(36, 0.02, 0.25, 0, 0.3, 12.0, P.trim);             // front walkway
  for (let i = 0; i < 9; i++) h.box(1.6, 0.02, 1.2, -16 + i * 4, 0.3, 5.8, P.wall);
  // back wall full height, side walls stepping down toward the front
  h.box(W, H, t, 0, 0.3, -D / 2 + t / 2, P.wall);
  h.box(W, 0.4, t + 0.1, 0, H + 0.3, -D / 2 + t / 2, P.trim);
  h.box(36, 1.2, 0.1, 0, 5.2, -D / 2 + t + 0.05, P.glass);  // clerestory window band
  for (const sx of [-1, 1]) {
    const x = sx * (W / 2 - t / 2);
    h.box(t, H, D * 0.45, x, 0.3, -D / 2 + D * 0.225, P.wall);
    h.box(t, 3, D * 0.55, x, 0.3, D / 2 - D * 0.275, P.wall2);
    h.box(t + 0.1, 0.3, D, x, H + 0.3, 0, P.trim);
  }
  // low front wall with an opening in the middle
  h.box(14, 1.5, t, -W / 2 + 7, 0.3, D / 2 - t / 2, P.wall2);
  h.box(14, 1.5, t, W / 2 - 7, 0.3, D / 2 - t / 2, P.wall2);
  // roof over back strip only, plus open trusses toward the front
  h.box(W, 0.4, 7, 0, H + 0.3, -D / 2 + 3.5, P.wall2);
  for (let i = 0; i < 5; i++) {
    const x = -W / 2 + 2 + i * 9;
    h.box(0.4, H, 0.4, x, 0.3, D / 2 - 0.4, P.trim);
    h.beam([x, H + 0.5, -D / 2 + 7], [x, H + 0.5, D / 2 - 0.3], 0.35, P.trim);
    h.beam([x, H + 0.5, 0], [x, H - 1.2, D / 2 - 0.3], 0.2, P.trim);
  }
  h.beam([-W / 2, H + 0.5, D / 2 - 0.3], [W / 2, H + 0.5, D / 2 - 0.3], 0.35, P.trim);
  // roof plant on the back strip: two air handlers, ducts, a fan stack
  for (const x of [-10, 4]) {
    h.box(6, 1.8, 3.2, x, H + 0.7, -12.3, P.trim);
    h.cyl(0.9, 0.9, 0.3, x - 1.4, H + 2.5, -12.3, P.steel, 10);
    h.cyl(0.9, 0.9, 0.3, x + 1.4, H + 2.5, -12.3, P.steel, 10);
  }
  h.hcyl(0.55, 8, 0, H + 1.4, -9.6, P.wall2, 'x', 8);
  h.cyl(0.6, 0.7, 2.6, 13, H + 0.7, -12.5, P.steel, 8);
  h.box(1.6, 0.1, 1.6, 13, H + 3.3, -12.5, P.trim);

  // main conveyor frame along x at z = 2 (slats are animated on top at y 1.82)
  const cz = 2, top = 1.75, cl = 34, cw = 2.8;
  for (let i = 0; i < 9; i++) {
    const x = -cl / 2 + 0.5 + i * (cl - 1) / 8;
    for (const s of [-1, 1]) h.box(0.25, top - 0.55, 0.25, x, 0.3, cz + s * (cw / 2 - 0.1), P.steel);
    h.box(0.2, 0.2, cw, x, 0.7, cz, P.steel);               // cross brace
  }
  for (const s of [-1, 1]) {
    h.box(cl, 0.35, 0.18, 0, top - 0.35, cz + s * (cw / 2 + 0.05), P.steel); // side rails
    h.box(cl, 0.6, 0.06, 0, top, cz + s * (cw / 2 + 0.16), P.trim);         // guard lip
  }
  h.box(cl, 0.1, cw - 0.1, 0, top - 0.15, cz, P.ink);        // bed under the slats
  for (const x of [-cl / 2 - 0.6, cl / 2 + 0.6]) h.box(1.2, top - 0.3, cw + 0.4, x, 0.3, cz, P.steel); // drive housings
  h.box(1.0, 0.6, 0.6, cl / 2 + 0.6, top - 0.1, cz - 1.8, P.ink);
  // car shells resting on the main line slats
  const car = (x, done) => {
    const y = 1.85;
    h.box(4.6, 0.25, 2.3, x, y, cz, P.steel);                // skid
    h.box(4.6, 0.9, 2.2, x, y + 0.25, cz, done ? P.wall : P.wall2);
    h.box(2.4, 0.75, 1.9, x - 0.2, y + 1.15, cz, done ? P.wall2 : P.trim);
    h.box(2.3, 0.5, 1.95, x - 0.2, y + 1.25, cz, P.glass);
    for (const wx of [-1.5, 1.5]) for (const wz of [-1.1, 1.1]) h.hcyl(0.42, 0.3, x + wx, y + 0.5, cz + wz, P.ink, 'z', 8);
  };
  car(-11, false); car(0, false); car(11, true);

  // feeder conveyor frame at z = 9 (car bodies on skids are animated on top at y 1.02); band above kept clear
  const fz = 9, ft = 0.95, fw = 2.6;
  for (let i = 0; i < 9; i++) {
    const x = -cl / 2 + 0.5 + i * (cl - 1) / 8;
    for (const s of [-1, 1]) h.box(0.22, ft - 0.45, 0.22, x, 0.3, fz + s * (fw / 2 - 0.1), P.steel);
  }
  for (const s of [-1, 1]) h.box(cl, 0.3, 0.16, 0, ft - 0.3, fz + s * (fw / 2 + 0.04), P.steel);
  h.box(cl, 0.08, fw - 0.1, 0, ft - 0.12, fz, P.ink);
  for (const x of [-cl / 2 - 0.5, cl / 2 + 0.5]) h.box(1.0, ft - 0.3, fw + 0.3, x, 0.3, fz, P.steel);
  // safety rails along the walkways (low, outside the feeder band)
  for (const z of [4.4, 11.3]) {
    for (let i = 0; i < 7; i++) h.box(0.12, 1.1, 0.12, -15 + i * 5, 0.3, z, P.trim);
    h.box(30, 0.1, 0.1, 0, 1.4, z, P.trim);
    h.box(30, 0.08, 0.08, 0, 0.85, z, P.trim);
  }

  // two overhead gantries over the main line
  for (const gx of [-6, 6]) {
    for (const z of [cz - 3.0, cz + 2.9]) h.box(0.45, 6.2, 0.45, gx, 0.3, z, P.steel);
    h.box(0.6, 0.6, 6.6, gx, 6.5, cz, P.steel);
    h.box(1.2, 0.8, 1.2, gx, 5.7, cz, P.ink);
    h.box(0.2, 1.2, 0.2, gx, 4.5, cz, P.trim);
    h.box(1.4, 0.2, 0.3, gx, 4.4, cz, P.trim);
  }

  // tool carts and parts racks behind the main line (z -2.5 .. -6)
  for (const x of [-15, -2.5, 9.5]) {
    h.box(2.0, 0.1, 1.2, x, 0.6, -3.4, P.steel);
    h.box(2.0, 0.12, 1.2, x, 1.5, -3.4, P.trim);
    for (const dx of [-0.9, 0.9]) for (const dz of [-0.5, 0.5]) h.box(0.1, 1.2, 0.1, x + dx, 0.3, -3.4 + dz, P.steel);
    h.box(0.6, 0.35, 0.5, x - 0.4, 1.62, -3.4, P.q);         // tool case
    h.box(0.5, 0.25, 0.4, x + 0.5, 1.62, -3.3, P.ink);
  }
  for (const x of [-4, 3]) {                                  // parts racks (3 shelves with bins)
    for (const dx of [-1.6, 1.6]) h.box(0.15, 3.6, 0.15, x + dx, 0.3, -6.2, P.steel);
    for (let k = 0; k < 3; k++) {
      h.box(3.4, 0.1, 1.2, x, 0.9 + k * 1.1, -6.2, P.trim);
      for (let b = 0; b < 3; b++) h.box(0.9, 0.45, 0.9, x - 1.1 + b * 1.1, 1.0 + k * 1.1, -6.2, b === 1 ? P.wall : P.wall2);
    }
  }

  // QKD receiver: rack + optical bench with two detectors, back-left corner
  const rx = -14, rz = -11;
  h.rack(rx, rz, 0, 6, 'receiver');
  const bx = -9.5, bz = -11.5;
  h.box(5, 1.1, 2.2, bx, 0.3, bz, P.steel);
  h.box(5.3, 0.2, 2.5, bx, 1.4, bz, P.ink);
  h.box(0.9, 0.9, 0.9, bx - 1.8, 1.6, bz, P.q);
  for (const dz of [-0.6, 0.6]) {
    const dx = bx + 1.6;
    h.cyl(0.4, 0.4, 1.3, dx, 1.6, bz + dz, P.q, 8);
    h.cyl(0.25, 0.25, 0.3, dx, 2.9, bz + dz, P.ok, 6);
    h.pipe([bx - 1.35, 2.05, bz], [dx - 0.4, 2.05, bz + dz], 0.08, P.q);
  }
  h.pipe([rx + 1.2, 2.5, rz + 0.3], [bx - 2.25, 2.05, bz], 0.1, P.q);

  // cable trays along the back wall: a steel power tray and the cobalt fibre run
  h.box(38, 0.15, 0.8, 0, 6.6, -14.1, P.steel);
  for (let i = 0; i < 6; i++) h.box(0.1, 0.8, 0.1, -17.5 + i * 7, 6.7, -14.4, P.steel);
  h.box(38, 0.15, 0.6, 0, 5.6, -14.2, P.steel);
  // fibre entry points on both side walls (two links arrive: via Body Shop and via Paint Shop)
  for (const sx of [-1, 1]) {
    const x = sx * (W / 2 + 0.35);
    h.box(0.6, 1.2, 1.2, x, 5.4, -9, P.q);
    h.pipe([x, 6.0, -9], [x + sx * 1.8, 6.0, -9], 0.12, P.q);
    h.pipe([sx * (W / 2 - 0.6), 6.0, -9], [sx * (W / 2 - 0.6), 5.75, -14.0], 0.1, P.q);
  }
  h.pipe([-W / 2 + 0.6, 5.75, -14.0], [W / 2 - 0.6, 5.75, -14.0], 0.1, P.q);
  h.pipe([rx + 1.2, 5.75, -14.0], [rx + 1.2, 3.0, rz], 0.1, P.q);

  // line-end control desk, back right (out of the feeder band)
  h.box(3, 1.1, 1.4, 15, 0.3, -6, P.steel);
  h.box(1.6, 1.0, 0.15, 15, 1.4, -6.5, P.ink);
  h.box(1.4, 0.8, 0.05, 15, 1.5, -6.4, P.q);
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
