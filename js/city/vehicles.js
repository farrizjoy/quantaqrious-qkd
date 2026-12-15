// js/city/vehicles.js: low-poly Chennai street vehicles for city.html traffic (owned by tony-claude).
// vehicleGeometries(THREE) -> { car, auto, bus, bike, truck }
// Each: one non-indexed BufferGeometry with position, normal, color. Metres, nose along +x,
// wheels touching y = 0, centred on x/z. Under 300 triangles each. Use with
// MeshLambertMaterial({ vertexColors: true }) and InstancedMesh (one draw call per type).
// Colours stay off the cobalt (QKD) and vermilion (Eve) palette so traffic never reads as the network.

const C = {
  white: 0xf3f5fa, silver: 0xc9ced8, grey: 0x8a90a0, dark: 0x3a3f4b, ink: 0x111318,
  glass: 0x2c3442, tyre: 0x1b1d22, light: 0xfff3c4, tail: 0x8a2a2a,
  autoY: 0xf2c230, autoG: 0x2f7d4f, bus: 0x5f8f6f, busBand: 0xe9e2c8, truck: 0x6a5a48, load: 0xb59a6a,
  skin: 0x8d5a3c, shirt: 0x5b6170,
};

export function vehicleGeometries(THREE) {
  function maker() {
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
  }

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
