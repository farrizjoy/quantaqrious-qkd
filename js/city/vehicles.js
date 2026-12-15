// js/city/vehicles.js: low-poly Chennai street vehicles for city.html traffic (owned by tony-claude).
// vehicleGeometries(THREE) -> { car, auto, bus, bike, truck }  (simple, under 300 triangles each: the default)
// vehicleGeometriesNear(THREE) -> same keys, detailed (about 1,700 to 2,500 triangles) for close views
// vehicleGeometriesTiny(THREE) -> same keys, 24 to 36 triangles, for crowds at peak density
// vehicleLods(THREE) -> { car: { near, far, tiny }, ... } for a distance swap
// Each: one non-indexed BufferGeometry with position, normal, color. Metres, nose along +x,
// wheels touching y = 0, centred on x/z. Under 300 triangles each. Use with
// MeshLambertMaterial({ vertexColors: true }) and InstancedMesh (one draw call per type).
// Colours stay off the cobalt (QKD) and vermilion (Eve) palette so traffic never reads as the network.

export const C = {
  white: 0xf3f5fa, silver: 0xc9ced8, grey: 0x8a90a0, dark: 0x3a3f4b, ink: 0x111318,
  glass: 0x2c3442, tyre: 0x1b1d22, light: 0xfff3c4, tail: 0x8a2a2a,
  autoY: 0xf2c230, autoG: 0x2f7d4f, bus: 0x5f8f6f, busBand: 0xe9e2c8, truck: 0x6a5a48, load: 0xb59a6a,
  skin: 0x8d5a3c, shirt: 0x5b6170,
};

export function makeMaker(THREE) {
  return function maker() {
    const parts = [];
    const col = new THREE.Color();
    const add = (g, hex) => {
      if (g.index) g = g.toNonIndexed();
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
      col.setHex(hex);
      const n = g.attributes.position.count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = col.r; a[i * 3 + 1] = col.g; a[i * 3 + 2] = col.b; }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      parts.push(g);
    };
    return {
      // any THREE geometry, baked with one colour (non-indexed, colour attribute added)
      geo(g, hex) { add(g, hex); },
      // box: length l (x), height h (y), width w (z), bottom at y0
      box(l, h, w, x, y0, z, hex) { const g = new THREE.BoxGeometry(l, h, w); g.translate(x, y0 + h / 2, z); add(g, hex); },
      // wheel: axis along z, sits on the ground (centre y = r)
      wheel(r, t, x, z, seg = 6) { const g = new THREE.CylinderGeometry(r, r, t, seg, 1); g.rotateX(Math.PI / 2); g.translate(x, r, z); add(g, C.tyre); },
      // sloped prism (windscreen / bonnet wedge): along x from x0 to x1, height h0 at x0 to h1 at x1
      wedge(x0, x1, y0, h0, h1, w, hex) {
        const s = new THREE.Shape(); s.moveTo(x0, y0); s.lineTo(x1, y0); s.lineTo(x1, y0 + h1); s.lineTo(x0, y0 + h0); s.lineTo(x0, y0);
        const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false }); g.translate(0, 0, -w / 2); add(g, hex);
      },
      sphere(r, x, y, z, hex) { const g = new THREE.SphereGeometry(r, 6, 4); g.translate(x, y, z); add(g, hex); },
      beam(a, b, t, hex) {
        const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
        const g = new THREE.BoxGeometry(t, A.distanceTo(B), t);
        g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
        const m = A.add(B).multiplyScalar(0.5); g.translate(m.x, m.y, m.z); add(g, hex);
      },
      done() {
        let n = 0; for (const g of parts) n += g.attributes.position.count;
        const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), clr = new Float32Array(n * 3);
        let o = 0;
        for (const g of parts) {
          pos.set(g.attributes.position.array, o); nor.set(g.attributes.normal.array, o); clr.set(g.attributes.color.array, o);
          o += g.attributes.position.count * 3; g.dispose();
        }
        const out = new THREE.BufferGeometry();
        out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        out.setAttribute('color', new THREE.BufferAttribute(clr, 3));
        out.computeBoundingBox();
        const bb = out.boundingBox; // centre x/z, wheels on y = 0
        out.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
        out.computeBoundingBox(); out.computeBoundingSphere();
        return out;
      },
    };
  };
}

export function vehicleGeometries(THREE) {
  const maker = makeMaker(THREE);

  // car: hatchback ~4.2 x 1.5 x 1.7 m
  function car() {
    const m = maker(), L = 4.2, W = 1.7;
    m.box(L, 0.6, W, 0, 0.3, 0, C.white);                       // lower body
    m.wedge(-1.3, 1.1, 0.9, 0.55, 0.55, W * 0.92, C.white);      // cabin block
    m.wedge(1.1, 1.75, 0.9, 0.55, 0.05, W * 0.9, C.glass);       // windscreen + bonnet slope
    m.box(2.0, 0.42, W * 0.94, -0.15, 1.0, 0, C.glass);          // side windows band
    m.box(0.05, 0.12, W * 0.7, L / 2, 0.62, 0, C.light);         // headlights
    m.box(0.05, 0.12, W * 0.7, -L / 2, 0.66, 0, C.tail);         // tail lights
    for (const x of [1.3, -1.3]) for (const z of [0.75, -0.75]) m.wheel(0.32, 0.22, x, z);
    return m.done();
  }

  // auto rickshaw: ~2.6 x 1.3 x 1.8 m, yellow body, green canopy, 3 wheels
  function auto() {
    const m = maker(), W = 1.3;
    m.box(2.2, 0.35, W, -0.1, 0.25, 0, C.autoG);                 // floor / body
    m.wedge(0.7, 1.25, 0.6, 0.9, 0.35, 0.9, C.autoY);            // front cowl
    m.box(0.06, 0.6, 1.0, 0.72, 0.95, 0, C.glass);               // windscreen
    m.box(1.0, 0.5, W, -0.55, 0.6, 0, C.autoY);                  // rear seat box
    m.box(2.0, 0.12, W + 0.05, -0.15, 1.65, 0, C.autoG);         // canopy roof
    m.beam([0.7, 0.6, 0.6], [0.7, 1.65, 0.6], 0.05, C.ink);       // posts
    m.beam([0.7, 0.6, -0.6], [0.7, 1.65, -0.6], 0.05, C.ink);
    m.box(0.06, 0.95, W, -1.12, 0.65, 0, C.autoG);               // canopy back
    m.wheel(0.22, 0.14, 1.05, 0);                                 // front wheel
    m.wheel(0.22, 0.14, -0.75, 0.62); m.wheel(0.22, 0.14, -0.75, -0.62);
    return m.done();
  }

  // MTC city bus: ~11 x 2.5 x 3.1 m
  function bus() {
    const m = maker(), L = 11, W = 2.5;
    m.box(L, 2.4, W, 0, 0.55, 0, C.bus);                          // body
    m.box(L * 0.97, 0.75, W + 0.02, -0.1, 1.75, 0, C.glass);      // window band
    m.box(L, 0.18, W + 0.03, 0, 1.45, 0, C.busBand);              // cream stripe
    m.box(0.05, 1.05, W * 0.9, L / 2, 1.5, 0, C.glass);           // windscreen
    m.box(L * 0.8, 0.15, W * 0.7, 0, 2.95, 0, C.silver);          // roof unit
    m.box(0.05, 0.4, 1.0, L / 2 + 0.01, 2.5, 0, C.ink);           // route board
    m.box(0.05, 0.12, W * 0.8, L / 2, 0.75, 0, C.light);
    for (const x of [3.6, -3.0]) for (const z of [1.05, -1.05]) m.wheel(0.5, 0.3, x, z, 8);
    return m.done();
  }

  // motorbike with rider: ~1.8 x 0.7 x 1.6 m
  function bike() {
    const m = maker();
    m.wheel(0.3, 0.1, 0.65, 0, 8); m.wheel(0.3, 0.1, -0.65, 0, 8);
    m.box(0.9, 0.25, 0.25, -0.05, 0.45, 0, C.dark);               // engine / frame
    m.box(0.6, 0.18, 0.3, -0.3, 0.7, 0, C.ink);                    // seat
    m.box(0.35, 0.22, 0.28, 0.25, 0.68, 0, C.silver);              // tank
    m.beam([0.65, 0.3, 0], [0.45, 1.0, 0], 0.05, C.grey);          // fork
    m.box(0.06, 0.05, 0.65, 0.45, 1.0, 0, C.ink);                  // handlebar
    m.box(0.28, 0.6, 0.38, -0.3, 0.88, 0, C.shirt);                // rider torso
    m.sphere(0.13, -0.25, 1.62, 0, C.skin);                         // head
    m.box(0.35, 0.12, 0.12, 0.0, 1.25, 0.18, C.shirt);             // arms
    m.box(0.35, 0.12, 0.12, 0.0, 1.25, -0.18, C.shirt);
    m.box(0.4, 0.14, 0.14, -0.1, 0.68, 0.2, C.dark);               // legs
    m.box(0.4, 0.14, 0.14, -0.1, 0.68, -0.2, C.dark);
    return m.done();
  }

  // truck: ~7 x 2.4 x 3.0 m, cab + open load bed
  function truck() {
    const m = maker(), W = 2.3;
    m.box(1.8, 1.9, W, 2.6, 0.6, 0, C.truck);                     // cab
    m.box(0.05, 0.75, W * 0.85, 3.5, 1.55, 0, C.glass);           // windscreen
    m.box(1.82, 0.5, W + 0.02, 2.6, 1.5, 0, C.glass);             // side windows
    m.box(5.0, 0.25, W, -0.9, 0.7, 0, C.dark);                     // chassis bed
    m.box(5.0, 1.1, 0.08, -0.9, 0.95, W / 2, C.load);              // side boards
    m.box(5.0, 1.1, 0.08, -0.9, 0.95, -W / 2, C.load);
    m.box(0.08, 1.1, W, -3.38, 0.95, 0, C.load);                   // tail board
    m.box(4.6, 0.7, W * 0.85, -0.9, 0.95, 0, C.silver);            // cargo
    m.box(0.05, 0.12, W * 0.8, 3.51, 0.8, 0, C.light);
    for (const x of [2.6, -1.2, -2.4]) for (const z of [1.0, -1.0]) m.wheel(0.48, 0.3, x, z);
    return m.done();
  }

  return { car: car(), auto: auto(), bus: bus(), bike: bike(), truck: truck() };
}

// ---------------- detailed near versions (LOD 0), about 1,700 to 2,500 triangles each ----------------
// Same size, axes and origin as the simple versions above, so they swap 1:1 in an InstancedMesh LOD.
// Detailed low-poly Chennai hatchback (Swift-like 5-door), nose at +x.
function nearCar(m0, C, THREE) {
  // wrap the maker so every part is scaled slightly in x to hit the 4.2 m length
  const SX = 0.963;
  const m = {
    geo(g, hex) { g.scale(SX, 1, 1); m0.geo(g, hex); },
    box(l, h, w, x, y0, z, hex) { const g = new THREE.BoxGeometry(l, h, w); g.translate(x, y0 + h / 2, z); m.geo(g, hex); },
    beam(a, b, t, hex) {
      const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
      const g = new THREE.BoxGeometry(t, A.distanceTo(B), t);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
      const c = A.add(B).multiplyScalar(0.5); g.translate(c.x, c.y, c.z); m.geo(g, hex);
    },
  };
  const BODY = C.white, TRIM = C.ink, GLASS = C.glass, BW = 1.62;
  const ext = (pts, depth, z0, hex, curve) => {
    const s = new THREE.Shape(); s.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
    if (curve) curve(s);
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 6 });
    g.translate(0, 0, z0); m.geo(g, hex); return g;
  };
  const WX = 1.3, WR = 0.3, AR = 0.37;
  // lower body side silhouette with wheel arches
  {
    const s = new THREE.Shape();
    s.moveTo(-2.06, 0.25);
    s.lineTo(-WX - AR, 0.25); s.absarc(-WX, 0.3, AR, Math.PI, 0, true);
    s.lineTo(WX - AR, 0.25); s.absarc(WX, 0.3, AR, Math.PI, 0, true);
    [[2.02, 0.25], [2.1, 0.34], [2.12, 0.58], [2.06, 0.72], [1.85, 0.8], [1.3, 0.9], [0.95, 0.95],
     [-0.6, 0.97], [-1.85, 0.99], [-2.04, 0.93], [-2.1, 0.8], [-2.1, 0.36]].forEach(p => s.lineTo(p[0], p[1]));
    s.lineTo(-2.06, 0.25);
    const g = new THREE.ExtrudeGeometry(s, { depth: BW, bevelEnabled: false, curveSegments: 5 });
    g.translate(0, 0, -BW / 2); m.geo(g, BODY);
  }
  // greenhouse (cabin) narrower than body: tumblehome
  const GW = 1.42;
  const gh = [[0.98, 0.94], [0.12, 1.43], [-0.1, 1.49], [-1.45, 1.49], [-1.7, 1.45], [-1.98, 1.0], [-1.85, 0.97]];
  ext(gh, GW, -GW / 2, BODY);
  // shoulder fillers (wedge from body width to cabin width along belt)
  for (const sd of [1, -1]) m.box(2.75, 0.03, (BW - GW) / 2, -0.47, 0.95, sd * (GW / 2 + (BW - GW) / 4), BODY);
  // roof panel slightly darker + roof rails
  m.box(1.3, 0.02, GW - 0.12, -0.78, 1.49, 0, 0xe2e5ec);
  for (const sd of [1, -1]) m.box(1.45, 0.025, 0.04, -0.78, 1.49, sd * (GW / 2 - 0.05), C.dark);
  // side windows (front door, rear door, quarter) split by pillars
  const winF = [[0.86, 1.0], [0.18, 1.39], [-0.18, 1.42], [-0.22, 1.0]];
  const winR = [[-0.3, 1.0], [-0.27, 1.42], [-1.1, 1.42], [-1.18, 1.0]];
  const winQ = [[-1.27, 1.0], [-1.2, 1.41], [-1.55, 1.4], [-1.75, 1.0]];
  for (const sd of [1, -1]) for (const w of [winF, winR, winQ]) ext(w, 0.012, sd > 0 ? GW / 2 : -GW / 2 - 0.012, GLASS);
  // B/C pillars blacked (Swift style)
  for (const sd of [1, -1]) {
    m.box(0.07, 0.42, 0.014, -0.26, 1.0, sd * (GW / 2 + 0.008), TRIM);
    m.box(0.07, 0.41, 0.014, -1.22, 1.0, sd * (GW / 2 + 0.008), TRIM);
  }
  // windscreen and rear window: thin plates on the slopes
  const plate = (x0, y0, x1, y1, w, hex) => {
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy);
    const g = new THREE.BoxGeometry(len, 0.015, w);
    g.rotateZ(Math.atan2(dy, dx));
    const nx = -dy / len, ny = dx / len, sg = ny < 0 ? -1 : 1;
    g.translate((x0 + x1) / 2 + nx * sg * 0.01, (y0 + y1) / 2 + ny * sg * 0.01, 0); m.geo(g, hex);
  };
  plate(0.9, 0.99, 0.18, 1.4, GW - 0.12, GLASS);
  plate(-1.94, 1.07, -1.71, 1.42, GW - 0.16, GLASS);
  // rear spoiler & wiper
  m.box(0.22, 0.04, GW - 0.06, -1.62, 1.47, 0, BODY);
  m.beam([0.75, 1.08, 0.25], [0.5, 1.23, -0.15], 0.015, TRIM);
  m.beam([0.75, 1.08, -0.35], [0.5, 1.23, -0.65], 0.015, TRIM);
  // bonnet crease lines
  for (const sd of [1, -1]) m.beam([1.95, 0.79, sd * 0.42], [1.0, 0.955, sd * 0.38], 0.012, 0xdfe2ea);
  // front bumper, grille, lights
  m.box(0.14, 0.22, BW + 0.02, 2.06, 0.26, 0, BODY);
  m.box(0.04, 0.1, 1.1, 2.135, 0.29, 0, TRIM);                    // lower intake
  m.box(0.04, 0.14, 0.62, 2.125, 0.5, 0, TRIM);                   // hexagonal-ish grille
  m.box(0.045, 0.02, 0.58, 2.13, 0.56, 0, C.silver);              // grille chrome bar
  m.box(0.04, 0.03, 0.2, 2.13, 0.6, 0, C.silver);                 // badge
  for (const sd of [1, -1]) {
    // headlights wrap back
    m.box(0.12, 0.11, 0.38, 2.04, 0.62, sd * 0.56, C.light);
    m.box(0.3, 0.07, 0.02, 1.86, 0.66, sd * (BW / 2 + 0.005), C.light);
    m.box(0.05, 0.06, 0.12, 2.12, 0.32, sd * 0.68, 0xe8e4d0);      // fog lamps
    // tail lights wrap round
    m.box(0.05, 0.22, 0.26, -2.11, 0.75, sd * 0.66, C.tail);
    m.box(0.16, 0.2, 0.02, -2.03, 0.76, sd * (BW / 2 + 0.005), C.tail);
    m.box(0.051, 0.05, 0.1, -2.115, 0.8, sd * 0.6, 0xd8d8d8);    // reverse lamp
  }
  // rear bumper + reflectors, plates
  m.box(0.14, 0.22, BW + 0.02, -2.08, 0.26, 0, BODY);
  m.box(0.03, 0.06, 1.2, -2.155, 0.27, 0, TRIM);
  m.box(0.02, 0.12, 0.5, 2.165, 0.36, 0, 0xf4f2e6);              // front plate
  m.box(0.02, 0.13, 0.52, -2.17, 0.52, 0, 0xf4f2e6);             // rear plate
  m.box(0.03, 0.02, 0.6, -2.13, 0.69, 0, C.silver);              // hatch handle strip
  // sills, arch cladding, door lines, handles
  for (const sd of [1, -1]) {
    const z = sd * (BW / 2 + 0.004);
    m.box(1.82, 0.07, 0.03, 0, 0.25, sd * (BW / 2 + 0.01), C.dark);    // side skirt
    for (const x of [0.86, -0.25, -1.17]) m.box(0.012, 0.64, 0.012, x, 0.33, z, TRIM); // door shut lines
    m.box(2.03, 0.012, 0.012, -0.16, 0.97, z, TRIM);                    // belt line
    m.box(0.13, 0.03, 0.02, 0.45, 0.84, sd * (BW / 2 + 0.01), C.silver); // handles
    m.box(0.13, 0.03, 0.02, -0.72, 0.86, sd * (BW / 2 + 0.01), C.silver);
    m.box(0.07, 0.03, 0.012, 1.45, 0.78, z, 0xf0b040);                 // side indicator
    // mirrors
    m.box(0.12, 0.06, 0.06, 0.78, 0.98, sd * (GW / 2 + 0.04), C.dark);
    m.box(0.12, 0.11, 0.08, 0.76, 1.0, sd * (GW / 2 + 0.11), BODY);
    m.box(0.02, 0.08, 0.07, 0.69, 1.015, sd * (GW / 2 + 0.11), GLASS);
    // fuel flap
    if (sd < 0) m.box(0.14, 0.11, 0.01, -1.55, 0.74, z - 0.002, 0xe6e9ef);
  }
  // wheels: tyre, rim (outboard), hub; plus underbody
  m.box(3.6, 0.12, BW - 0.3, 0, 0.18, 0, C.dark);
  const TZ = 0.69, TT = 0.2;
  for (const x of [WX, -WX]) for (const sd of [1, -1]) {
    const z = sd * TZ;
    const t = new THREE.CylinderGeometry(WR, WR, TT, 12, 1); t.rotateX(Math.PI / 2); t.translate(x, WR, z); m.geo(t, C.tyre);
    const r = new THREE.CylinderGeometry(0.2, 0.2, 0.03, 10, 1); r.rotateX(Math.PI / 2); r.translate(x, WR, z + sd * (TT / 2 + 0.012)); m.geo(r, C.silver);
    const h = new THREE.CylinderGeometry(0.06, 0.07, 0.03, 6, 1); h.rotateX(Math.PI / 2); h.translate(x, WR, z + sd * (TT / 2 + 0.035)); m.geo(h, C.grey);
    for (let k = 0; k < 5; k++) {           // spokes
      const a = k * Math.PI * 2 / 5;
      m.beam([x + Math.cos(a) * 0.06, WR + Math.sin(a) * 0.06, z + sd * (TT / 2 + 0.03)],
             [x + Math.cos(a) * 0.18, WR + Math.sin(a) * 0.18, z + sd * (TT / 2 + 0.03)], 0.035, 0xb4bac6);
    }
  }
  // exhaust
  const ex = new THREE.CylinderGeometry(0.03, 0.03, 0.12, 6, 1); ex.rotateZ(Math.PI / 2); ex.translate(-2.12, 0.2, 0.45); m.geo(ex, C.grey);
}
// Detailed low-poly Chennai auto rickshaw (Bajaj RE style). Nose at +x, y up, z width.
function nearAuto(m, C, THREE) {
  const Y = C.autoY, G = C.autoG, K = C.ink, D = C.dark, S = C.silver;
  const SEAT = 0x2b2420, AMBER = 0xf5a623, CAN = 0x24613d;
  const ext = (shape, depth, opts = {}) => {
    const g = new THREE.ExtrudeGeometry(shape, Object.assign({ depth, bevelEnabled: false, curveSegments: 6 }, opts));
    return g;
  };

  // ---------- wheels: tyre + lighter hub + hub cap ----------
  const wheel = (x, z, r = 0.21, t = 0.13) => {
    m.wheel(r, t, x, z, 12);
    const hub = new THREE.CylinderGeometry(r * 0.55, r * 0.55, t + 0.02, 8, 1);
    hub.rotateX(Math.PI / 2); hub.translate(x, r, z); m.geo(hub, S);
    const cap = new THREE.CylinderGeometry(r * 0.2, r * 0.2, t + 0.05, 6, 1);
    cap.rotateX(Math.PI / 2); cap.translate(x, r, z); m.geo(cap, D);
  };
  const FX = 0.98, RX = -0.82, RZ = 0.54;
  wheel(FX, 0); wheel(RX, RZ); wheel(RX, -RZ);

  // ---------- chassis / floor ----------
  m.box(2.1, 0.07, 1.06, -0.18, 0.3, 0, D);                    // floor pan
  m.box(1.95, 0.16, 0.04, -0.22, 0.3, 0.55, G);                // green side skirts
  m.box(1.95, 0.16, 0.04, -0.22, 0.3, -0.55, G);
  m.box(0.55, 0.04, 0.14, 0.0, 0.32, 0.6, C.grey);             // driver foot steps
  m.box(0.55, 0.04, 0.14, 0.0, 0.32, -0.6, C.grey);
  const ex = new THREE.CylinderGeometry(0.035, 0.035, 0.45, 6, 1);   // exhaust
  ex.rotateZ(Math.PI / 2); ex.translate(-1.15, 0.2, 0.3); m.geo(ex, C.grey);

  // ---------- curved front cowl (extruded side profile, bevelled) ----------
  const cw = new THREE.Shape();
  cw.moveTo(0.55, 0.36);
  cw.lineTo(0.8, 0.36);
  cw.quadraticCurveTo(1.0, 0.52, 1.2, 0.45);                    // over front wheel
  cw.quadraticCurveTo(1.3, 0.62, 1.25, 0.86);                   // rounded nose
  cw.quadraticCurveTo(1.15, 1.02, 0.92, 1.04);                  // dash top
  cw.lineTo(0.62, 1.02);
  cw.lineTo(0.55, 0.36);
  const cowl = ext(cw, 0.86, { bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 2, curveSegments: 5 });
  cowl.translate(0, 0, -0.43); m.geo(cowl, Y);
  m.box(0.5, 0.12, 1.02, 0.78, 0.33, 0, G);                     // green lower band on cowl
  m.box(0.08, 0.05, 0.99, 0.6, 1.08, 0, D);                     // dashboard lip

  // headlight: chrome rim + lens, single, centred on nose
  const rim = new THREE.CylinderGeometry(0.09, 0.09, 0.05, 10, 1);
  rim.rotateZ(Math.PI / 2); rim.translate(1.27, 0.74, 0); m.geo(rim, S);
  const lens = new THREE.CylinderGeometry(0.07, 0.07, 0.03, 10, 1);
  lens.rotateZ(Math.PI / 2); lens.translate(1.3, 0.74, 0); m.geo(lens, C.light);
  m.box(0.04, 0.05, 0.08, 1.28, 0.86, 0.3, AMBER);              // indicators
  m.box(0.04, 0.05, 0.08, 1.28, 0.86, -0.3, AMBER);
  m.box(0.02, 0.1, 0.3, 1.27, 0.5, 0, C.white);                 // front number plate
  m.box(0.05, 0.04, 0.12, 1.24, 0.98, 0, K);                    // horn/badge
  m.box(0.03, 0.02, 0.5, 1.1, 1.02, 0, S);                      // chrome trim strip

  // front fork + mudguard over front wheel
  m.beam([FX, 0.21, 0.09], [0.86, 0.62, 0.09], 0.04, S);
  m.beam([FX, 0.21, -0.09], [0.86, 0.62, -0.09], 0.04, S);
  const mg = new THREE.Shape();
  mg.absarc(0, 0, 0.28, -0.15, Math.PI * 0.85, false);
  mg.absarc(0, 0, 0.25, Math.PI * 0.85, -0.15, true);
  const mud = ext(mg, 0.17, { curveSegments: 8 });
  mud.translate(FX, 0.21, -0.085); m.geo(mud, G);

  // ---------- windscreen with frame + wiper ----------
  const wsTop = [0.62, 1.52], wsBot = [0.66, 1.06];
  const glass = new THREE.BoxGeometry(0.025, 0.46, 0.9);
  glass.rotateZ(0.09); glass.translate(0.645, 1.29, 0); m.geo(glass, C.glass);
  const zf = 0.47;
  m.beam([wsBot[0], wsBot[1], zf], [wsTop[0], wsTop[1], zf], 0.04, K);
  m.beam([wsBot[0], wsBot[1], -zf], [wsTop[0], wsTop[1], -zf], 0.04, K);
  m.beam([wsTop[0], wsTop[1], zf], [wsTop[0], wsTop[1], -zf], 0.04, K);
  m.beam([wsBot[0], wsBot[1], zf], [wsBot[0], wsBot[1], -zf], 0.04, K);
  m.beam([0.672, 1.1, 0.05], [0.645, 1.36, -0.22], 0.015, K);    // wiper arm
  m.box(0.03, 0.03, 0.03, 0.672, 1.08, 0.05, K);                 // wiper pivot

  // ---------- rear body / passenger tub ----------
  m.box(0.95, 0.3, 1.24, -0.82, 0.36, 0, G);                     // green lower rear body
  const sp = new THREE.Shape();                                   // yellow side panel profile
  sp.moveTo(-1.3, 0.66); sp.lineTo(-0.42, 0.66);
  sp.quadraticCurveTo(-0.38, 0.9, -0.55, 0.95);
  sp.lineTo(-1.25, 0.98); sp.quadraticCurveTo(-1.32, 0.9, -1.3, 0.66);
  for (const s of [1, -1]) {
    const g = ext(sp, 0.04, { curveSegments: 4 }); g.translate(0, 0, s > 0 ? 0.58 : -0.62); m.geo(g, Y);
  }
  m.box(0.05, 0.32, 1.2, -1.28, 0.66, 0, Y);                     // rear panel
  m.box(0.04, 0.1, 0.16, -1.3, 0.78, 0.47, C.tail);             // tail lights
  m.box(0.04, 0.1, 0.16, -1.3, 0.78, -0.47, C.tail);
  m.box(0.02, 0.1, 0.3, -1.31, 0.52, 0, C.white);                // rear plate
  m.box(0.06, 0.06, 1.26, -1.29, 0.34, 0, D);                    // rear bumper

  // rear passenger bench
  m.box(0.55, 0.14, 1.1, -0.85, 0.66, 0, SEAT);                   // cushion
  const back = new THREE.BoxGeometry(0.1, 0.42, 1.1);
  back.rotateZ(0.18); back.translate(-1.13, 1.0, 0); m.geo(back, SEAT);
  m.box(0.5, 0.03, 0.04, -0.88, 0.82, 0.54, S);                   // grab rails
  m.box(0.5, 0.03, 0.04, -0.88, 0.82, -0.54, S);

  // driver seat + handlebar
  m.box(0.22, 0.28, 0.36, 0.18, 0.37, 0, G);                      // pedestal
  m.box(0.34, 0.1, 0.5, 0.18, 0.65, 0, SEAT);                     // seat
  m.box(0.08, 0.22, 0.46, -0.0, 0.73, 0, SEAT);                   // low backrest
  m.beam([0.62, 1.0, 0], [0.52, 1.14, 0], 0.04, D);               // steering column
  m.beam([0.5, 1.14, 0.34], [0.52, 1.14, -0.34], 0.03, S);        // handlebar
  m.box(0.05, 0.05, 0.1, 0.5, 1.12, 0.36, K);                     // grips
  m.box(0.05, 0.05, 0.1, 0.5, 1.12, -0.36, K);
  m.box(0.06, 0.08, 0.14, 0.55, 1.13, 0, D);                      // meter

  // ---------- canopy: half cylinder, flattened ----------
  const CL = 1.85, CX0 = -1.27, CR = 0.65, CY = 1.52;
  const can = new THREE.CylinderGeometry(CR, CR, CL, 14, 1, false, 0, Math.PI);
  can.rotateZ(Math.PI / 2); can.scale(1, 0.42, 1); can.translate(CX0 + CL / 2, CY, 0); m.geo(can, CAN);
  m.box(CL, 0.05, 1.3, CX0 + CL / 2, CY - 0.05, 0, CAN);           // canopy base band
  m.box(0.1, 0.05, 1.22, 0.62, CY - 0.07, 0, K);                  // front visor lip
  // canopy side rails
  m.beam([CX0, CY - 0.06, 0.66], [0.58, CY - 0.06, 0.66], 0.04, S);
  m.beam([CX0, CY - 0.06, -0.66], [0.58, CY - 0.06, -0.66], 0.04, S);
  // support posts
  for (const s of [1, -1]) {
    m.beam([0.6, 1.0, s * 0.45], [0.6, CY - 0.05, s * 0.62], 0.04, K);    // front posts
    m.beam([-0.42, 0.94, s * 0.6], [-0.42, CY - 0.05, s * 0.64], 0.04, K); // middle posts
    m.beam([-1.24, 0.96, s * 0.6], [-1.24, CY - 0.05, s * 0.64], 0.04, K); // rear posts
    m.beam([0.6, 1.25, s * 0.55], [0.8, 1.3, s * 0.64], 0.02, D);         // mirror stalk
    m.box(0.03, 0.09, 0.07, 0.8, 1.27, s * 0.66, S);                      // mirror
  }
  // rear canvas back + rear quarter flaps with small rear window
  m.box(0.04, 0.55, 1.26, -1.27, 0.97, 0, CAN);
  m.box(0.02, 0.16, 0.5, -1.295, 1.18, 0, C.glass);
  m.box(0.35, 0.5, 0.03, -1.08, 0.99, 0.645, CAN);
  m.box(0.35, 0.5, 0.03, -1.08, 0.99, -0.645, CAN);

  // ---------- driver figure ----------
  m.box(0.22, 0.42, 0.36, 0.18, 0.75, 0, C.shirt);                // torso
  m.sphere(0.11, 0.22, 1.3, 0, C.skin);                           // head
  m.box(0.12, 0.05, 0.24, 0.2, 1.39, 0, K);                       // hair
  for (const s of [1, -1]) {
    m.beam([0.22, 1.1, s * 0.2], [0.49, 1.13, s * 0.34], 0.07, C.shirt); // arms
    m.beam([0.28, 0.72, s * 0.11], [0.45, 0.42, s * 0.14], 0.09, D);     // legs
    m.box(0.12, 0.05, 0.08, 0.5, 0.37, s * 0.14, K);                     // feet
  }
}
// Chennai MTC city bus: ~11 x 3.1 x 2.5 m, nose at +x, doors on the left (z negative, kerb side).
function nearBus(m, C, THREE) {
  const L = 10.8, W = 2.34, hw = W / 2, X0 = -L / 2, X1 = L / 2;
  const yB = 0.42, yT = 3.0;                 // body bottom / roof
  const skirt = 0x3e5c48, frame = 0x2a2f2c, amber = 0xf2a33a, rubber = 0x1b1d1c, hubC = 0xc9ccc8;
  const fx = 3.55, rx = -3.05, R = 0.5;      // axles, wheel radius

  // ---- body shell: extruded side profile with wheel arches and rounded nose/tail ----
  const s = new THREE.Shape();
  const arch = (cx, r) => { // arch from x=cx+r back to cx-r, going over the wheel (profile drawn front->rear along bottom? no: rear->front)
    const n = 7;
    for (let i = 0; i <= n; i++) { const a = Math.PI - (i / n) * Math.PI; s.lineTo(cx + Math.cos(a) * r, yB + Math.sin(a) * (r + 0.08) * 0.95 + (i === 0 || i === n ? 0 : 0)); }
  };
  s.moveTo(X0 + 0.1, yB);
  arch(rx, 0.78);
  arch(fx, 0.62);
  s.lineTo(X1 - 0.18, yB);
  s.quadraticCurveTo(X1, yB, X1, yB + 0.35);
  s.lineTo(X1 - 0.02, 2.65);
  s.quadraticCurveTo(X1 - 0.06, yT, X1 - 0.4, yT);
  s.lineTo(X0 + 0.25, yT);
  s.quadraticCurveTo(X0, yT, X0, yT - 0.25);
  s.lineTo(X0, yB + 0.15);
  s.quadraticCurveTo(X0, yB, X0 + 0.1, yB);
  const body = new THREE.ExtrudeGeometry(s, { depth: W, bevelEnabled: false, curveSegments: 3 });
  body.translate(0, 0, -hw);
  m.geo(body, C.bus);

  // ---- livery: cream band and darker skirt on both sides, wrapping front/back ----
  const side = (z, l, h, x, y0, hex, d = 0.02) => m.box(l, h, d, x, y0, z, hex);
  for (const sg of [1, -1]) {
    const z = sg * (hw + 0.01);
    side(z, L - 0.3, 0.26, 0, 1.38, C.busBand);          // cream band below windows
    side(z, L - 0.4, 0.08, 0, 2.66, C.busBand);          // thin cream line above windows
    // skirt stripe, split around arches
    side(z, rx - 0.85 - (X0 + 0.15), 0.2, (X0 + 0.15 + rx - 0.85) / 2, 0.55, skirt);
    side(z, (fx - 0.7) - (rx + 0.85), 0.2, (fx - 0.7 + rx + 0.85) / 2, 0.55, skirt);
    side(z, (X1 - 0.2) - (fx + 0.7), 0.2, (X1 - 0.2 + fx + 0.7) / 2, 0.55, skirt);
    // rain gutter along roof edge
    side(sg * (hw + 0.02), L - 0.6, 0.05, -0.1, 2.93, frame, 0.04);
  }
  m.box(0.02, 0.26, W - 0.1, X1 + 0.005, 1.38, 0, C.busBand);
  m.box(0.02, 0.26, W - 0.1, X0 - 0.005, 1.38, 0, C.busBand);
  m.box(0.02, 0.2, W - 0.1, X0 - 0.005, 0.62, 0, skirt);

  // ---- side windows divided by pillars ----
  const wy0 = 1.74, wh = 0.84;
  const pane = (x, l, z) => {
    m.box(l + 0.08, wh + 0.08, 0.02, x, wy0 - 0.04, z, rubber);           // rubber frame
    m.box(l, wh, 0.02, x, wy0, z + Math.sign(z) * 0.012, C.glass);       // glass
    m.box(0.03, wh, 0.02, x, wy0, z + Math.sign(z) * 0.024, frame);      // sliding split
  };
  // right side (z+): driver side, continuous row
  { const z = hw + 0.012; const a = X0 + 0.45, b = X1 - 0.55, n = 10, pitch = (b - a) / n;
    for (let i = 0; i < n; i++) pane(a + pitch * (i + 0.5), pitch - 0.16, z); }
  // left side (z-): windows skipping the two doors
  const dF = [4.15, 5.0], dR = [-0.95, 0.05];        // door x ranges
  { const z = -(hw + 0.012);
    const seg = (a, b, n) => { const p = (b - a) / n; for (let i = 0; i < n; i++) pane(a + p * (i + 0.5), p - 0.16, z); };
    seg(X0 + 0.45, dR[0] - 0.12, 4); seg(dR[1] + 0.12, dF[0] - 0.12, 4); }
  // driver's side window, slightly lower, on the right just behind windscreen
  m.box(0.6, 0.95, 0.02, X1 - 0.5, 1.68, hw + 0.03, C.glass);

  // ---- passenger doors (left, z = -W/2) ----
  const door = ([a, b]) => {
    const z = -(hw + 0.03), cx = (a + b) / 2, l = b - a, h = 2.6 - yB;
    m.box(l + 0.1, h + 0.06, 0.03, cx, yB, z, frame);                     // door frame / surround
    for (const sg of [-1, 1]) {
      const px = cx + sg * l / 4, pl = l / 2 - 0.06, zz = z - 0.02;
      m.box(pl, h - 0.1, 0.02, px, yB + 0.05, zz, 0x55615a);              // leaf
      m.box(pl - 0.1, 1.05, 0.02, px, 1.4, zz - 0.012, C.glass);          // upper glass
      m.box(pl - 0.1, 0.55, 0.02, px, 0.65, zz - 0.012, C.glass);         // lower glass
      m.box(pl - 0.1, 0.06, 0.02, px, 1.28, zz - 0.02, C.silver);         // grab bar
    }
    m.box(0.04, h - 0.1, 0.02, cx, yB + 0.05, z - 0.045, rubber);          // centre seal
    m.box(l + 0.3, 0.12, 0.25, cx, 0.22, -(hw - 0.05), C.dark);           // step
    m.box(l + 0.1, 0.06, 0.12, cx, 2.66, -(hw + 0.06), frame);            // rain visor
  };
  door(dF); door(dR);

  // ---- front: split windscreen, route board, lights, bumper ----
  const fz = X1 + 0.005;
  m.box(0.03, 1.22, W - 0.12, fz, 1.42, 0, frame);                          // windscreen frame
  for (const sg of [1, -1]) m.box(0.03, 1.1, hw - 0.14, fz + 0.012, 1.48, sg * (hw - 0.06) / 2 + sg * 0.02, C.glass);
  m.box(0.04, 1.2, 0.08, fz + 0.02, 1.42, 0, frame);                        // centre pillar
  m.box(0.05, 0.3, W - 0.3, fz - 0.01, 2.66, 0, C.ink);                     // destination board
  m.box(0.03, 0.34, W - 0.22, fz - 0.02, 2.64, 0, frame);                   // board surround
  for (const sg of [1, -1]) {
    m.beam([fz + 0.04, 2.55, sg * 0.25], [fz + 0.06, 1.55, sg * 0.55], 0.03, rubber);  // wipers
    m.box(0.04, 0.16, 0.34, fz, 0.82, sg * 0.86, C.light);                  // headlight pair
    m.box(0.05, 0.2, 0.4, fz - 0.01, 0.8, sg * 0.86, frame);                // headlight bezel
    m.box(0.04, 0.12, 0.14, fz, 0.82, sg * 1.1, amber);                     // front indicator
    m.box(0.12, 0.08, 0.04, X1 - 0.35, 1.18, sg * (hw + 0.02), amber);      // side repeater
    m.sphere(0.06, fz + 0.02, 2.96, sg * (hw - 0.12), amber);               // roof marker
    // mirror on arm
    const zb = sg * (hw - 0.02), zo = sg * (hw + 0.08);
    m.beam([X1 - 0.08, 2.45, zb], [X1 + 0.13, 2.5, zo], 0.04, C.dark);
    m.beam([X1 + 0.13, 2.5, zo], [X1 + 0.13, 2.25, zo], 0.04, C.dark);
    m.box(0.06, 0.36, 0.1, X1 + 0.15, 1.95, zo, C.dark);
    m.box(0.02, 0.3, 0.08, X1 + 0.115, 1.98, zo, C.silver);
  }
  m.box(0.05, 0.3, 1.0, fz, 0.98, 0, frame);                               // grille
  for (let i = 0; i < 3; i++) m.box(0.02, 0.03, 0.95, fz + 0.03, 1.03 + i * 0.09, 0, C.grey);
  m.box(0.18, 0.28, W + 0.04, X1 + 0.02, 0.42, 0, C.dark);                 // front bumper
  m.box(0.03, 0.12, 0.5, X1 + 0.12, 0.5, 0, C.white);                       // number plate

  // ---- rear: window, tail lights, bumper, engine grille ----
  const bz = X0 - 0.005;
  m.box(0.03, 0.75, W - 0.4, bz, 1.88, 0, rubber);
  m.box(0.03, 0.65, W - 0.5, bz - 0.012, 1.93, 0, C.glass);
  m.box(0.04, 0.24, W - 0.5, bz, 2.68, 0, C.ink);                           // rear route board
  for (const sg of [1, -1]) {
    m.box(0.04, 0.42, 0.16, bz, 0.78, sg * (hw - 0.12), C.tail);
    m.box(0.04, 0.12, 0.16, bz, 1.22, sg * (hw - 0.12), amber);
    m.box(0.05, 0.62, 0.22, bz + 0.01, 0.74, sg * (hw - 0.12), frame);
  }
  for (let i = 0; i < 5; i++) m.box(0.03, 0.04, 1.2, bz - 0.01, 0.75 + i * 0.1, 0, rubber);  // engine louvres
  m.box(0.18, 0.28, W + 0.04, X0 - 0.02, 0.42, 0, C.dark);                 // rear bumper
  m.box(0.03, 0.12, 0.5, X0 - 0.12, 0.5, 0, C.white);

  // ---- roof: hatches, ribs ----
  for (const x of [2.6, -1.2]) {
    m.box(0.9, 0.06, 0.8, x, yT, 0, frame);
    m.wedge(x - 0.4, x + 0.4, yT + 0.06, 0.03, 0.06, 0.7, C.grey);
  }
  for (const x of [4.3, 0.7, -3.0, -4.6]) m.box(0.06, 0.03, W - 0.3, x, yT, 0, C.grey);

  // ---- wheels: front single, rear dual; tyre + lighter hub ----
  const hub = (x, z, r, sg) => {
    const g = new THREE.CylinderGeometry(r, r, 0.04, 8, 1); g.rotateX(Math.PI / 2); g.translate(x, R, z); m.geo(g, hubC);
    const c = new THREE.CylinderGeometry(0.08, 0.1, 0.06, 6, 1); c.rotateX(Math.PI / 2); c.translate(x, R, z + sg * 0.04); m.geo(c, C.grey);
  };
  for (const sg of [1, -1]) {
    const zf = sg * (hw - 0.17);
    m.wheel(R, 0.3, fx, zf, 10); hub(fx, zf + sg * 0.15, 0.27, sg);
    const zo = sg * (hw - 0.16), zi = sg * (hw - 0.45);
    m.wheel(R, 0.27, rx, zo, 10); m.wheel(R, 0.27, rx, zi, 10); hub(rx, zo + sg * 0.135, 0.29, sg);
  }
  m.box(7.4, 0.2, 0.9, (fx + rx) / 2, 0.35, 0, C.dark);                     // chassis rails
}
// Detailed low-poly Indian commuter motorbike (Splendor-style) with seated rider.
function nearBike(m, C, THREE) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const UP = V(0, 1, 0);
  const MAROON = 0x7a1a24, BLACK = 0x1a1a1c, CHROME = 0xc9ccd1, PANTS = 0x2b2e38, SHOE = 0x2a1d14, HELM = 0x202226;
  // cylinder / capsule between two points
  const rod = (a, b, r, hex, seg = 6, cap = false) => {
    const A = V(...a), B = V(...b), d = B.clone().sub(A), L = d.length();
    const g = cap ? new THREE.CapsuleGeometry(r, Math.max(L, 0.001), 1, seg) : new THREE.CylinderGeometry(r, r, L, seg, 1, r < 0.04);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
    const c = A.add(B).multiplyScalar(0.5); g.translate(c.x, c.y, c.z); m.geo(g, hex);
  };
  const ball = (r, x, y, z, hex, ws = 8, hs = 6) => { const g = new THREE.SphereGeometry(r, ws, hs); g.translate(x, y, z); m.geo(g, hex); };
  // arc (open cylinder segment) around z axis: theta pi = top, pi/2 = front (+x)
  const arc = (r, w, x, y, t0, tl, hex, seg = 8) => {
    const g = new THREE.CylinderGeometry(r, r, w, seg, 1, true, t0, tl); g.rotateX(Math.PI / 2); g.translate(x, y, 0); m.geo(g, hex);
  };

  const R = 0.3, FX = 0.63, RX = -0.63, WY = R;
  // ---------- wheels ----------
  for (const wx of [FX, RX]) {
    const t = new THREE.TorusGeometry(R - 0.045, 0.045, 5, 14); t.translate(wx, WY, 0); m.geo(t, C.tyre);       // tyre
    const rim = new THREE.TorusGeometry(R - 0.095, 0.012, 3, 12); rim.translate(wx, WY, 0); m.geo(rim, CHROME); // rim
    const hub = new THREE.CylinderGeometry(0.055, 0.055, 0.1, 8, 1); hub.rotateX(Math.PI / 2); hub.translate(wx, WY, 0); m.geo(hub, CHROME);
    for (let i = 0; i < 6; i++) {                                                                                // spokes
      const a = i * Math.PI / 3 + 0.2, rr = R - 0.1, zs = (i % 2 ? 0.035 : -0.035);
      m.beam([wx, WY, zs], [wx + Math.cos(a) * rr, WY + Math.sin(a) * rr, zs * 0.3], 0.008, C.silver);
    }
  }
  // drum brake disc on front
  { const d = new THREE.CylinderGeometry(0.09, 0.09, 0.02, 8, 1); d.rotateX(Math.PI / 2); d.translate(FX, WY, 0.06); m.geo(d, C.grey); }

  // ---------- front end ----------
  const HX = 0.46, HY = 0.86;                       // steering head
  for (const z of [0.075, -0.075]) {
    rod([FX, WY, z], [HX + 0.02, HY - 0.08, z], 0.018, CHROME, 6);           // fork tubes
    rod([FX + 0.02, WY + 0.04, z], [FX - 0.04, WY + 0.25, z], 0.026, BLACK, 6); // fork sliders/gaiters
  }
  m.box(0.08, 0.04, 0.2, HX + 0.02, HY - 0.08, 0, BLACK);                    // lower yoke
  arc(R + 0.04, 0.13, FX, WY, Math.PI * 0.55, Math.PI * 0.75, MAROON);       // front mudguard
  // headlight + cowl + visor
  { const h = new THREE.CylinderGeometry(0.085, 0.07, 0.1, 10, 1); h.rotateZ(-Math.PI / 2); h.translate(HX + 0.1, HY + 0.02, 0); m.geo(h, BLACK); }
  { const l = new THREE.CylinderGeometry(0.07, 0.07, 0.01, 10, 1); l.rotateZ(-Math.PI / 2); l.translate(HX + 0.155, HY + 0.02, 0); m.geo(l, C.light); }
  m.wedge(HX + 0.02, HX + 0.17, HY + 0.1, 0.07, 0.015, 0.16, MAROON);       // visor
  m.box(0.05, 0.05, 0.05, HX + 0.08, HY - 0.07, 0.11, 0xffa21a);             // indicators
  m.box(0.05, 0.05, 0.05, HX + 0.08, HY - 0.07, -0.11, 0xffa21a);
  m.box(0.06, 0.05, 0.12, HX + 0.02, HY + 0.1, 0, C.dark);                   // speedo pod
  // handlebar
  const BX = 0.42, BY = 0.99;
  rod([HX, HY + 0.08, 0], [BX, BY, 0], 0.016, CHROME, 6);
  rod([BX, BY, -0.27], [BX, BY, 0.27], 0.012, CHROME, 6);
  for (const s of [1, -1]) {
    rod([BX, BY, s * 0.24], [BX - 0.01, BY, s * 0.35], 0.02, BLACK, 6);         // grips
    m.beam([BX + 0.02, BY, s * 0.22], [BX + 0.08, BY - 0.01, s * 0.27], 0.012, C.grey); // levers
    m.beam([BX, BY, s * 0.2], [BX - 0.02, BY + 0.2, s * 0.25], 0.01, CHROME);    // mirror stalks
    const mr = new THREE.CylinderGeometry(0.045, 0.045, 0.015, 6, 1); mr.rotateZ(Math.PI / 2); mr.translate(BX - 0.02, BY + 0.22, s * 0.26); m.geo(mr, BLACK);
  }

  // ---------- frame / tank / seat ----------
  rod([HX, HY - 0.02, 0], [0.12, 0.42, 0], 0.025, BLACK, 6);                // down tube
  rod([HX, HY, 0], [-0.25, 0.72, 0], 0.022, BLACK, 6);                      // backbone
  // fuel tank: tapered, higher in front
  m.wedge(0.04, 0.44, 0.64, 0.16, 0.22, 0.27, MAROON);
  m.wedge(0.08, 0.40, 0.80, 0.03, 0.06, 0.2, MAROON);                       // rounded top
  m.box(0.22, 0.02, 0.275, 0.24, 0.72, 0, CHROME);                          // tank stripe / badge band
  { const c = new THREE.CylinderGeometry(0.03, 0.03, 0.02, 8, 1); c.translate(0.26, 0.875, 0); m.geo(c, CHROME); } // fuel cap
  m.box(0.08, 0.1, 0.28, 0.42, 0.66, 0, MAROON);                            // tank front knee guard
  // seat
  m.wedge(-0.58, 0.06, 0.7, 0.1, 0.12, 0.26, BLACK);
  m.wedge(-0.5, 0.0, 0.8, 0.03, 0.02, 0.22, 0x2a2a2e);
  m.box(0.04, 0.03, 0.3, -0.62, 0.78, 0, CHROME);                           // grab rail
  m.beam([-0.62, 0.79, 0.15], [-0.42, 0.75, 0.16], 0.02, CHROME);
  m.beam([-0.62, 0.79, -0.15], [-0.42, 0.75, -0.16], 0.02, CHROME);
  // side panels
  m.wedge(-0.4, 0.0, 0.5, 0.2, 0.15, 0.3, MAROON);
  m.box(0.16, 0.03, 0.305, -0.2, 0.6, 0, C.silver);                         // panel decal stripe
  // rear frame + swingarm + shocks
  for (const s of [1, -1]) {
    m.beam([0.0, 0.36, s * 0.1], [RX, WY, s * 0.09], 0.035, BLACK);         // swingarm
    rod([RX + 0.04, WY + 0.04, s * 0.13], [-0.5, 0.74, s * 0.13], 0.025, CHROME, 6); // shock
    rod([RX + 0.06, WY + 0.12, s * 0.13], [-0.52, 0.62, s * 0.13], 0.038, MAROON, 6); // shock spring cover
  }
  m.box(0.5, 0.025, 0.06, -0.33, 0.44, -0.12, BLACK);                       // chain guard
  // rear mudguard + tail
  arc(R + 0.04, 0.14, RX, WY, Math.PI * 0.88, Math.PI * 0.62, MAROON);
  m.wedge(-0.88, -0.56, 0.66, 0.05, 0.1, 0.22, MAROON);                     // tail cowl
  m.box(0.06, 0.06, 0.14, -0.89, 0.66, 0, C.tail);                          // tail light
  m.box(0.01, 0.12, 0.2, -0.97, 0.44, 0, C.white);                          // number plate
  m.box(0.04, 0.04, 0.04, -0.9, 0.62, 0.11, 0xffa21a);                      // rear indicators
  m.box(0.04, 0.04, 0.04, -0.9, 0.62, -0.11, 0xffa21a);

  // ---------- engine + exhaust ----------
  m.box(0.34, 0.24, 0.22, 0.12, 0.26, 0, 0x4a4c52);                         // crankcase
  m.box(0.2, 0.12, 0.3, 0.06, 0.28, 0, C.silver);                           // side covers
  rod([0.2, 0.46, 0], [0.33, 0.62, 0], 0.07, C.grey, 8);                    // inclined cylinder
  for (const t of [0.25, 0.5, 0.75]) {                                      // cooling fins
    const p = [0.2 + 0.13 * t, 0.46 + 0.16 * t, 0];
    const f = new THREE.CylinderGeometry(0.095, 0.095, 0.012, 6, 1);
    f.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, V(0.13, 0.16, 0).normalize())); f.translate(...p); m.geo(f, C.silver);
  }
  m.box(0.12, 0.1, 0.12, -0.12, 0.42, 0.04, C.dark);                        // carb/airbox
  rod([0.3, 0.48, 0.05], [0.2, 0.26, 0.15], 0.025, CHROME, 6);              // header pipe
  rod([0.2, 0.26, 0.15], [-0.35, 0.3, 0.17], 0.025, CHROME, 6);
  rod([-0.3, 0.3, 0.17], [-0.85, 0.42, 0.17], 0.048, CHROME, 8);            // muffler
  rod([-0.85, 0.42, 0.17], [-0.9, 0.43, 0.17], 0.03, C.dark, 8);            // tip
  for (const s of [1, -1]) rod([-0.02, 0.32, s * 0.1], [-0.02, 0.32, s * 0.22], 0.015, BLACK, 6); // footpegs
  m.beam([-0.02, 0.32, 0.1], [0.02, 0.06, 0.12], 0.02, C.grey);            // side stand (folded-ish)

  // ---------- rider ----------
  const hip = [-0.24, 0.88], sh = [-0.1, 1.36];
  // torso (shirt), leaning forward
  {
    const g = new THREE.BoxGeometry(0.22, 0.52, 0.36, 1, 1, 1);
    g.rotateZ(-Math.atan2(sh[0] - hip[0], sh[1] - hip[1]));
    g.translate((hip[0] + sh[0]) / 2, (hip[1] + sh[1]) / 2, 0); m.geo(g, C.shirt);
    m.box(0.2, 0.1, 0.34, hip[0] + 0.01, hip[1] - 0.06, 0, PANTS);          // hips/belt area
  }
  rod([sh[0] + 0.01, sh[1], 0], [sh[0] + 0.03, sh[1] + 0.1, 0], 0.045, C.skin, 6); // neck
  // helmet
  const HC = [sh[0] + 0.04, 1.555, 0];
  ball(0.145, HC[0], HC[1], 0, HELM, 10, 7);
  { // visor: front cap of slightly larger sphere
    const g = new THREE.SphereGeometry(0.15, 8, 4, -Math.PI * 0.32, Math.PI * 0.64, Math.PI * 0.38, Math.PI * 0.3);
    g.rotateY(Math.PI); g.translate(HC[0], HC[1], 0); m.geo(g, C.glass);
  }
  m.box(0.1, 0.02, 0.2, HC[0] + 0.07, HC[1] + 0.09, 0, HELM);              // peak
  for (const s of [1, -1]) {
    const S = [sh[0], sh[1] - 0.04, s * 0.18], E = [0.1, 1.12, s * 0.26], G = [BX - 0.01, BY + 0.01, s * 0.3];
    rod(S, E, 0.048, C.shirt, 6, true);                                     // upper arm
    rod(E, [G[0] - 0.04, G[1] + 0.01, G[2]], 0.04, C.skin, 6, true);        // forearm
    ball(0.042, G[0], G[1] + 0.01, G[2], C.skin, 6, 4);                     // hand
    m.box(0.05, 0.06, 0.06, E[0] - 0.01, E[1] - 0.03, E[2], C.shirt);      // sleeve cuff at elbow
    const Hp = [hip[0] + 0.02, hip[1] - 0.02, s * 0.11], K = [0.14, 0.82, s * 0.19], A = [0.0, 0.4, s * 0.2];
    rod(Hp, K, 0.068, PANTS, 6, true);                                      // thigh
    rod(K, A, 0.055, PANTS, 6, true);                                       // shin
    m.box(0.2, 0.08, 0.1, 0.04, 0.3, s * 0.2, SHOE);                         // shoe on peg
  }
}
// Tata LPT style Indian goods truck: boxy cab at +x, open wooden-sided load body behind.
function nearTruck(m, C, THREE) {
  const CAB = 0xd9c38a, CAB2 = 0xc4ab6e, TRIM = 0x8a7a55;
  const WOOD = C.load, WOOD2 = 0x9c8256, GROOVE = 0x4a3a28, CHAS = 0x2a2a2a;
  const RIM = 0xb8b8b0, HUB = 0xd8d8d0;
  // ---- chassis frame rails + cross members
  for (const z of [0.42, -0.42]) m.box(6.6, 0.22, 0.1, -0.1, 0.62, z, CHAS);
  for (const x of [2.9, 1.6, 0.3, -1.0, -2.3, -3.2]) m.box(0.1, 0.16, 0.84, x, 0.65, 0, CHAS);
  // axles
  m.box(0.14, 0.14, 1.75, 2.6, 0.43, 0, CHAS); m.box(0.16, 0.16, 1.85, -1.9, 0.42, 0, CHAS);
  m.box(0.4, 0.3, 0.5, -1.9, 0.35, 0, CHAS); // differential
  // leaf springs
  for (const z of [0.42, -0.42]) { m.box(1.1, 0.08, 0.09, 2.6, 0.53, z, 0x3a3a3a); m.box(1.3, 0.08, 0.09, -1.9, 0.53, z, 0x3a3a3a); }
  // ---- wheels: front single, rear dual
  const wheelSet = (x, z, t, side) => {
    m.wheel(0.5, t, x, z, 10);
    const g = new THREE.CylinderGeometry(0.28, 0.28, 0.04, 8, 1); g.rotateX(Math.PI / 2); g.translate(x, 0.5, z + side * (t / 2 + 0.01)); m.geo(g, RIM);
    const h = new THREE.CylinderGeometry(0.1, 0.12, 0.08, 6, 1); h.rotateX(Math.PI / 2); h.translate(x, 0.5, z + side * (t / 2 + 0.05)); m.geo(h, HUB);
  };
  for (const s of [1, -1]) {
    wheelSet(2.6, s * 0.92, 0.28, s);
    wheelSet(-1.9, s * 0.92, 0.24, s);
    m.wheel(0.5, 0.24, -1.9, s * 0.67, 10);
  }
  // ---- cab
  const cx0 = 1.6, cx1 = 3.42, cw = 2.2, cy0 = 0.75;
  m.box(cx1 - cx0, 0.75, cw, (cx0 + cx1) / 2, cy0, 0, CAB);            // lower cab
  m.box(cx1 - cx0 - 0.05, 0.85, cw, (cx0 + cx1) / 2 - 0.025, 1.5, 0, CAB); // upper cab
  m.box(cx1 - cx0 - 0.02, 0.1, cw + 0.02, (cx0 + cx1) / 2 - 0.02, 2.35, 0, CAB2); // roof
  m.box(0.4, 0.05, cw + 0.04, cx1 - 0.05, 2.43, 0, CAB2);              // roof visor
  m.box(cx1 - cx0 + 0.02, 0.08, cw + 0.02, (cx0 + cx1) / 2, 1.45, 0, TRIM); // waist band
  // windscreen in frame
  m.box(0.04, 0.82, cw - 0.12, cx1 - 0.03, 1.5, 0, C.dark);             // frame
  m.box(0.04, 0.7, 0.96, cx1 - 0.005, 1.56, 0.5, C.glass);
  m.box(0.04, 0.7, 0.96, cx1 - 0.005, 1.56, -0.5, C.glass);
  // wipers
  m.beam([cx1 + 0.02, 1.58, 0.15], [cx1 + 0.02, 1.98, 0.55], 0.02, C.ink);
  m.beam([cx1 + 0.02, 1.58, -0.75], [cx1 + 0.02, 1.98, -0.35], 0.02, C.ink);
  // grille
  m.box(0.04, 0.42, 1.2, cx1 + 0.01, 0.92, 0, C.dark);
  for (let i = 0; i < 5; i++) m.box(0.05, 0.03, 1.16, cx1 + 0.02, 0.96 + i * 0.075, 0, C.silver);
  m.box(0.05, 0.08, 0.5, cx1 + 0.02, 1.36, 0, C.silver); // badge
  // headlights round + housings
  for (const s of [1, -1]) {
    m.box(0.05, 0.3, 0.32, cx1 + 0.01, 0.98, s * 0.82, C.dark);
    const g = new THREE.CylinderGeometry(0.12, 0.12, 0.06, 10, 1); g.rotateZ(Math.PI / 2); g.translate(cx1 + 0.04, 1.13, s * 0.82); m.geo(g, C.light);
    m.box(0.04, 0.06, 0.14, cx1 + 0.03, 0.88, s * 0.82, 0xe8a030); // indicator
  }
  // front bumper
  m.box(0.16, 0.22, cw + 0.08, 3.46, 0.6, 0, C.dark);
  m.box(0.04, 0.05, cw + 0.06, 3.55, 0.7, 0, C.silver);
  // cab rear wall + back window
  m.box(0.04, 0.3, 0.7, cx0 - 0.01, 1.85, 0, C.glass);
  // doors, windows, handles, step
  for (const s of [1, -1]) {
    const zf = s * (cw / 2 + 0.005);
    m.box(0.9, 0.55, 0.02, 2.35, 1.62, zf, C.glass);                    // door window
    m.box(0.5, 0.45, 0.02, 3.05, 1.65, zf, C.glass);                    // quarter vent glass
    m.box(0.04, 0.65, 0.025, 2.86, 1.56, zf, C.dark);                   // pillar
    m.box(0.03, 1.55, 0.025, 1.85, 0.82, zf, GROOVE);                   // door gap rear
    m.box(0.03, 1.55, 0.025, 2.86, 0.82, zf, GROOVE);                   // door gap front
    m.box(0.18, 0.04, 0.04, 2.0, 1.35, s * (cw / 2 + 0.02), C.silver);  // handle
    m.box(0.12, 0.08, 0.025, 2.7, 1.1, zf, CAB2);                       // hinge plate
    m.box(0.6, 0.04, 0.25, 2.35, 0.55, s * (cw / 2 - 0.05), C.silver);  // step
    m.box(0.03, 0.2, 0.03, 2.1, 0.57, s * (cw / 2 - 0.02), C.dark);
    // mirror arm + mirror
    m.beam([3.2, 1.75, s * 1.07], [3.25, 1.8, s * 1.12], 0.03, C.ink);
    m.beam([3.25, 1.4, s * 1.12], [3.25, 2.15, s * 1.12], 0.03, C.ink);
    m.box(0.05, 0.38, 0.04, 3.25, 1.62, s * 1.125, C.ink);
    m.box(0.02, 0.32, 0.01, 3.28, 1.65, s * 1.13, C.silver);
    // front mudguard (wedge-ish arch)
    m.box(1.15, 0.06, 0.34, 2.6, 1.05, s * 0.92, CAB2);
    m.box(0.25, 0.06, 0.34, 2.0, 0.95, s * 0.92, CAB2);
    m.box(0.25, 0.06, 0.34, 3.2, 0.95, s * 0.92, CAB2);
  }
  // ---- load body
  const lx0 = -3.42, lx1 = 1.5, lw = 2.34, ly0 = 0.85, lh = 1.13;
  const lc = (lx0 + lx1) / 2, ll = lx1 - lx0;
  m.box(ll, 0.12, lw, lc, ly0, 0, WOOD2);                       // floor
  m.box(ll, 0.12, 0.1, lc, ly0 - 0.12, 0.6, CHAS);              // sub frame
  m.box(ll, 0.12, 0.1, lc, ly0 - 0.12, -0.6, CHAS);
  const top = ly0 + 0.12 + lh;
  const planks = 5, ph = lh / planks;
  for (const s of [1, -1]) {
    for (let i = 0; i < planks; i++) {
      m.box(ll - 0.1, ph - 0.02, 0.06, lc, ly0 + 0.12 + i * ph, s * (lw / 2 - 0.03), i % 2 ? WOOD : WOOD2);
      m.box(ll - 0.12, 0.02, 0.04, lc, ly0 + 0.12 + i * ph + ph - 0.02, s * (lw / 2 - 0.03), GROOVE);
    }
    for (const x of [-2.25, -1.0, 0.25]) m.box(0.08, lh, 0.08, x, ly0 + 0.12, s * (lw / 2 - 0.01), C.dark); // stanchions
    m.box(ll, 0.06, 0.1, lc, top - 0.02, s * (lw / 2 - 0.03), C.dark); // top rail
    for (const x of [-2.2, 0.6]) m.box(0.12, 0.05, 0.05, x, top - 0.45, s * (lw / 2 - 0.01), C.silver); // latches
  }
  // tail board + front headboard
  for (let i = 0; i < planks; i++) {
    m.box(0.06, ph - 0.02, lw - 0.1, lx0 + 0.03, ly0 + 0.12 + i * ph, 0, i % 2 ? WOOD : WOOD2);
    m.box(0.04, 0.02, lw - 0.12, lx0 + 0.005, ly0 + 0.12 + i * ph + ph - 0.02, 0, GROOVE);
    m.box(0.06, ph - 0.02, lw - 0.1, lx1 - 0.03, ly0 + 0.12 + i * ph, 0, i % 2 ? WOOD : WOOD2);
  }
  m.box(0.08, 0.3, lw - 0.1, lx1 - 0.03, top, 0, C.dark); // headboard extension (cab guard)
  // corner posts
  for (const x of [lx0 + 0.04, lx1 - 0.04]) for (const s of [1, -1]) m.box(0.1, lh + 0.06, 0.1, x, ly0 + 0.12, s * (lw / 2 - 0.04), C.dark);
  // tail-board hinges and lock bars
  for (const z of [-0.7, 0, 0.7]) m.box(0.04, 0.08, 0.14, lx0 - 0.01, ly0 + 0.2, z, C.silver);
  m.box(0.04, 0.06, lw - 0.3, lx0 - 0.01, top - 0.25, 0, C.ink);
  // tarp-covered cargo bump
  const tg = new THREE.CylinderGeometry(1.0, 1.0, 3.6, 8, 1, false, 0, Math.PI); tg.rotateZ(Math.PI / 2); tg.rotateX(-Math.PI / 2);
  tg.scale(1, 0.28, 1); tg.translate(-1.1, top - 0.02, 0); m.geo(tg, 0x667a52);
  for (const x of [-2.6, -1.1, 0.4]) m.box(0.04, 0.04, 2.04, x, top + 0.24, 0, C.ink); // ropes
  // ---- rear: tail lights, under-run guard, number plate, reflectors
  for (const s of [1, -1]) {
    m.box(0.06, 0.12, 0.26, lx0 - 0.03, 0.7, s * 0.9, C.tail);
    m.box(0.06, 0.12, 0.12, lx0 - 0.03, 0.7, s * 0.68, 0xe8a030);
    m.beam([lx0 + 0.1, 0.72, s * 0.5], [lx0 - 0.02, 0.4, s * 0.5], 0.06, CHAS);
  }
  m.box(0.08, 0.1, 2.1, lx0 - 0.02, 0.35, 0, C.dark);
  m.box(0.03, 0.18, 0.5, lx0 - 0.04, 0.55, 0, C.white);
  // rear mudguards + mud flaps
  for (const s of [1, -1]) {
    m.box(1.3, 0.05, 0.68, -1.9, ly0 - 0.05, s * 0.82, C.dark);
    m.box(0.03, 0.45, 0.6, -2.6, 0.25, s * 0.82, C.ink);
    m.box(0.03, 0.4, 0.3, 1.95, 0.4, s * 0.92, C.ink);
  }
  // fuel tank cylinder, battery box, toolbox, air tank
  const ft = new THREE.CylinderGeometry(0.24, 0.24, 1.0, 10, 1); ft.rotateZ(Math.PI / 2); ft.translate(0.6, 0.55, 0.78); m.geo(ft, C.silver);
  for (const x of [0.2, 1.0]) m.box(0.04, 0.5, 0.5, x, 0.3, 0.78, C.dark); // straps
  m.box(0.5, 0.4, 0.45, 0.7, 0.36, -0.75, C.dark);       // battery/toolbox
  m.box(0.08, 0.04, 0.3, 0.7, 0.62, -0.99, C.silver);
  const at = new THREE.CylinderGeometry(0.13, 0.13, 0.8, 8, 1); at.rotateZ(Math.PI / 2); at.translate(-0.7, 0.55, -0.65); m.geo(at, C.grey);
  // exhaust stack behind cab
  const ex = new THREE.CylinderGeometry(0.05, 0.05, 1.3, 6, 1); ex.translate(1.52, 1.35, -0.95); m.geo(ex, C.grey);
  // air intake snorkel
  m.box(0.14, 0.9, 0.14, 1.55, 1.4, 1.0, C.dark);
}

// vehicleGeometriesNear(THREE) -> { car, auto, bus, bike, truck }: detailed versions for close-up camera views.
export function vehicleGeometriesNear(THREE) {
  const maker = makeMaker(THREE);
  const one = (fn) => { const m = maker(); fn(m, C, THREE); return m.done(); };
  return { car: one(nearCar), auto: one(nearAuto), bus: one(nearBus), bike: one(nearBike), truck: one(nearTruck) };
}

// vehicleLods(THREE) -> { car: { near, far }, ... }: near = detailed, far = the simple version from vehicleGeometries.
export function vehicleLods(THREE) {
  const far = vehicleGeometries(THREE), near = vehicleGeometriesNear(THREE), tiny = vehicleGeometriesTiny(THREE), o = {};
  for (const k of Object.keys(far)) o[k] = { near: near[k], far: far[k], tiny: tiny[k] };
  return o;
}

// vehicleGeometriesTiny(THREE) -> same keys, 24 to 36 triangles each (2 or 3 boxes), same size and origin.
// For crowds: at 20,000+ vehicles the default (168 to 252 tris) costs about 4M drawn triangles;
// this costs about 0.5M. Use it beyond a few hundred metres from the camera, or for every vehicle at peak density.
export function vehicleGeometriesTiny(THREE) {
  const maker = makeMaker(THREE);
  const one = (fn) => { const m = maker(); fn(m); return m.done(); };
  return {
    car: one((m) => { m.box(4.2, 0.85, 1.7, 0, 0.0, 0, C.white); m.box(2.2, 0.6, 1.55, -0.2, 0.85, 0, C.glass); }),
    auto: one((m) => { m.box(2.5, 0.85, 1.3, 0, 0.0, 0, C.autoY); m.box(2.1, 0.9, 1.35, -0.15, 0.85, 0, C.autoG); }),
    bus: one((m) => { m.box(11, 1.75, 2.5, 0, 0.0, 0, C.bus); m.box(11, 0.8, 2.52, 0, 1.75, 0, C.glass); m.box(10.4, 0.55, 2.5, 0, 2.55, 0, C.busBand); }),
    bike: one((m) => { m.box(1.85, 0.75, 0.3, 0, 0.0, 0, C.dark); m.box(0.4, 0.95, 0.45, -0.25, 0.75, 0, C.shirt); }),
    truck: one((m) => { m.box(1.8, 2.5, 2.3, 2.6, 0.0, 0, C.truck); m.box(5.0, 1.0, 2.3, -0.9, 0.0, 0, C.dark); m.box(5.0, 1.0, 2.3, -0.9, 1.0, 0, C.load); }),
  };
}
