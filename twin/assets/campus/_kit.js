// _kit.js: shared low-poly geometry helpers for twin/assets/campus (owned by tony-claude).
// No imports: THREE is passed in. Every helper bakes a per-vertex 'color' attribute,
// so every asset uses ONE material key: 'vertexColors' (MeshLambertMaterial({ vertexColors: true })).
// Units: 1 = 1 m-ish (same scale as twin/stations.js). y up, origin at ground centre.

export const P = {
  wall: 0xf3f5fa, wall2: 0xe3e6ee, trim: 0x8a90a0, steel: 0x5b6170, ink: 0x111318,
  slab: 0xd5d9e3, glass: 0xe8edfc, white: 0xffffff,
  q: 0x1f45d6, qw: 0xe8edfc, eve: 0xd9401e, evew: 0xfbe9e4, ok: 0x12804b,
};

export function kit(THREE) {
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

// Merge a kit's parts into one non-indexed BufferGeometry with position/normal/color.
export function finish(h, mergeGeometries) {
  const g = mergeGeometries(h.parts, false);
  for (const p of h.parts) p.dispose();
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
}

// Standard asset result: { geometry, material, lod, triangles, height }
export function asset(build, THREE, mergeGeometries, lod = 0) {
  const h = kit(THREE);
  const L = lod >= 2 ? 2 : lod ? 1 : 0;  // 2 = optional far impostor (hall shell only); others treat it as 1
  build(h, L);
  const geometry = finish(h, mergeGeometries);
  const bb = geometry.boundingBox;
  return { geometry, material: 'vertexColors', lod: L, triangles: geometry.attributes.position.count / 3, height: bb.max.y - bb.min.y };
}
