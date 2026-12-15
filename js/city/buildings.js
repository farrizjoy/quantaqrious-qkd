// Detailed building kit for city.html (simulation visual only).
// makeBuildingKit(THREE) -> { material, near, detail(list) }
// detail(list) returns ONE merged non-indexed BufferGeometry (position, normal, color, uv)
// in world coordinates: X = x (east), Y = up, Z = -y (north).
// Every building gets: windowed walls (one bay per 3.2 m, one floor per 3 m or h/levels),
// a ground-floor plinth or shopfront band, and a roof picked from a hash of its first vertex
// (so it never flickers): pitched/gabled/hip, flat with parapet + water tank / stair room,
// tall-building crown + machine room + antenna, temple tiers, church spire, mosque dome.

export function makeBuildingKit(THREE) {
  // ---------- window texture (skipped in headless runs) ----------
  let map = null;
  try {
    if (typeof document !== 'undefined' && document.createElement) {
      const cv = document.createElement('canvas');
      cv.width = 64; cv.height = 64;
      const g = cv.getContext && cv.getContext('2d');
      if (g && typeof g.fillRect === 'function') {
        g.fillStyle = '#ffffff'; g.fillRect(0, 0, 64, 64);          // wall (top rows stay solid: roof UVs sample there)
        g.fillStyle = '#d6d6d6'; g.fillRect(0, 61, 64, 3);           // floor slab line
        g.fillStyle = '#e9e9e9'; g.fillRect(10, 45, 44, 3);          // sill
        g.fillStyle = '#4f5d6e'; g.fillRect(13, 17, 38, 28);         // window
        g.fillStyle = '#7d8ea3'; g.fillRect(15, 19, 16, 11);         // sky reflection
        g.fillStyle = '#c9cdd3'; g.fillRect(31, 17, 2, 28); g.fillRect(13, 30, 38, 2); // mullions
        g.fillStyle = '#bfbfbf'; g.fillRect(11, 14, 42, 3);          // lintel / sunshade
        map = new THREE.CanvasTexture(cv);
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        map.anisotropy = 4;
        if (THREE.SRGBColorSpace) map.colorSpace = THREE.SRGBColorSpace;
      }
    }
  } catch (e) { map = null; }
  const material = map ? new THREE.MeshLambertMaterial({ vertexColors: true, map }) : new THREE.MeshLambertMaterial({ vertexColors: true });

  // plain (window-free) UV spot
  const PU = 0.04, PV = 0.97;

  // ---------- colours ----------
  const C = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
  const PASTEL = [0xf1e4c8, 0xf3e3a1, 0xcfe5d2, 0xcfdff2, 0xf2cdbd, 0xddd3ee, 0xf4f4f2, 0xdadde3].map(C);
  const GLASS = [0xa9bdd6, 0x8fa6c4].map(C);
  const SCHOOL = C(0xe8cf8f), HOSP = C(0xf5f5f5), IND = C(0xc9c9cf), TRIM = C(0xfaf3dc);
  const CONCRETE = [0xe6e3dc, 0xd9d6ce, 0xeeeae2].map(C);
  const TERRACOTTA = [0xb5523b, 0xa4472f, 0xc0634a].map(C);
  const GREYTILE = [0x7d7f86, 0x6a6c72].map(C);
  const PLINTH = C(0x77726b);
  const SHOP = [0x3c4a5a, 0x5a3c35, 0x34504a, 0x4b4560].map(C);
  const TANK = [C(0x1d1f22), C(0x2c5aa0), C(0x202a36)];
  const SAFFRON = [0xd98c2b, 0xe0a53c, 0xc9782a, 0xedc06a].map(C);
  const GOLD = C(0xe8b84a), DOME = C(0xeef0e8), SPIRE = C(0xb8b2a8), METAL = C(0x8c9098), DARK = C(0x55585e);
  const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

  function parseColour(s) {
    if (typeof s !== 'string' || !s) return null;
    try {
      const c = new THREE.Color(-1, -1, -1);
      const t = s.trim().toLowerCase().replace(/\s+/g, '');
      if (/^#?[0-9a-f]{6}$/.test(t) || /^#?[0-9a-f]{3}$/.test(t)) c.setStyle(t[0] === '#' ? t : '#' + t);
      else if (THREE.Color.NAMES && THREE.Color.NAMES[t] !== undefined) c.setHex(THREE.Color.NAMES[t]);
      else return null;
      if (c.r < 0) return null;
      return [c.r, c.g, c.b];
    } catch (e) { return null; }
  }

  // ---------- hash ----------
  function hash(x, y, salt) {
    let h = (Math.round(x * 10) * 73856093) ^ (Math.round(y * 10) * 19349663) ^ (salt * 83492791);
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }

  // ---------- geometry buffers (per detail call) ----------
  let P, N, Col, U;
  function tri(ax, ay, az, bx, by, bz, cx, cy, cz, col, ua, va, ub, vb, uc, vc, wantUp) {
    // inputs in world coords
    let ux = bx - ax, uy = by - ay, uz = bz - az, wx = cx - ax, wy = cy - ay, wz = cz - az;
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const l = Math.hypot(nx, ny, nz); if (!(l > 1e-9)) return;
    nx /= l; ny /= l; nz /= l;
    if (wantUp && ny < 0) { // flip
      let t;
      t = bx; bx = cx; cx = t; t = by; by = cy; cy = t; t = bz; bz = cz; cz = t;
      t = ub; ub = uc; uc = t; t = vb; vb = vc; vc = t;
      nx = -nx; ny = -ny; nz = -nz;
    }
    P.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    N.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    Col.push(col[0], col[1], col[2], col[0], col[1], col[2], col[0], col[1], col[2]);
    U.push(ua, va, ub, vb, uc, vc);
  }
  // 2D (x,y) helpers -> world
  function triFlat(a, b, c, z, col, up) { // horizontal triangle, plain UV
    tri(a[0], z, -a[1], b[0], z, -b[1], c[0], z, -c[1], col, PU, PV, PU, PV, PU, PV, up !== false);
  }
  // vertical quad along a->b (CCW polygon edge -> outward normal), z0..z1
  function wall(a, b, z0, z1, col, u0, u1, v0, v1) {
    const ax = a[0], az = -a[1], bx = b[0], bz = -b[1];
    tri(ax, z0, az, bx, z0, bz, bx, z1, bz, col, u0, v0, u1, v0, u1, v1);
    tri(ax, z0, az, bx, z1, bz, ax, z1, az, col, u0, v0, u1, v1, u0, v1);
  }
  function plainWall(a, b, z0, z1, col) { wall(a, b, z0, z1, col, PU, PU, PV, PV); }
  // horizontal polygon cap (CCW pts) via triangulation
  function cap(pts, z, col) {
    if (pts.length === 3) { triFlat(pts[0], pts[1], pts[2], z, col); return; }
    if (pts.length === 4) { triFlat(pts[0], pts[1], pts[2], z, col); triFlat(pts[0], pts[2], pts[3], z, col); return; }
    let faces = null;
    try {
      const v2 = pts.map((q) => new THREE.Vector2(q[0], q[1]));
      faces = THREE.ShapeUtils.triangulateShape(v2, []);
    } catch (e) { faces = null; }
    if (faces && faces.length) { for (const f of faces) triFlat(pts[f[0]], pts[f[1]], pts[f[2]], z, col); return; }
    const c = centroid(pts);
    for (let i = 0; i < pts.length; i++) triFlat(c, pts[i], pts[(i + 1) % pts.length], z, col);
  }
  // closed prism of a CCW polygon (walls + top), optional bottom-less
  function prism(pts, z0, z1, col, topCol, windows) {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if (windows) {
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        wall(a, b, z0, z1, col, 0, Math.max(1, Math.round(len / 3.2)), 0, Math.max(1, Math.round((z1 - z0) / 3)));
      } else plainWall(a, b, z0, z1, col);
    }
    cap(pts, z1, topCol || col);
  }
  // pyramid from CCW polygon to apex
  function pyramid(pts, z0, apex, apexZ, col) {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      tri(a[0], z0, -a[1], b[0], z0, -b[1], apex[0], apexZ, -apex[1], col, PU, PV, PU, PV, PU, PV, true);
    }
  }
  function ngon(cx, cy, r, n, rot) {
    const out = [];
    for (let i = 0; i < n; i++) { const a = rot + (i / n) * Math.PI * 2; out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
    return out; // CCW
  }
  function rect(cx, cy, w, d, ang) {
    const c = Math.cos(ang), s = Math.sin(ang), hw = w / 2, hd = d / 2;
    return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
  }
  function dome(cx, cy, z0, r, col, seg) {
    const rings = 4;
    for (let k = 0; k < rings; k++) {
      const p0 = (k / rings) * Math.PI / 2, p1 = ((k + 1) / rings) * Math.PI / 2;
      const r0 = r * Math.cos(p0), r1 = r * Math.cos(p1), h0 = z0 + r * Math.sin(p0), h1 = z0 + r * Math.sin(p1);
      for (let i = 0; i < seg; i++) {
        const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
        const A = [cx + r0 * Math.cos(a0), cy + r0 * Math.sin(a0)], B = [cx + r0 * Math.cos(a1), cy + r0 * Math.sin(a1)];
        const Cc = [cx + r1 * Math.cos(a1), cy + r1 * Math.sin(a1)], D = [cx + r1 * Math.cos(a0), cy + r1 * Math.sin(a0)];
        tri(A[0], h0, -A[1], B[0], h0, -B[1], Cc[0], h1, -Cc[1], col, PU, PV, PU, PV, PU, PV);
        if (k < rings - 1) tri(A[0], h0, -A[1], Cc[0], h1, -Cc[1], D[0], h1, -D[1], col, PU, PV, PU, PV, PU, PV);
      }
    }
  }

  // ---------- polygon utils ----------
  function signedArea(p) { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; } return a / 2; }
  function centroid(p) {
    let a = 0, cx = 0, cy = 0;
    for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length]; const f = q[0] * r[1] - r[0] * q[1]; a += f; cx += (q[0] + r[0]) * f; cy += (q[1] + r[1]) * f; }
    if (Math.abs(a) < 1e-9) { let sx = 0, sy = 0; for (const q of p) { sx += q[0]; sy += q[1]; } return [sx / p.length, sy / p.length]; }
    return [cx / (3 * a), cy / (3 * a)];
  }
  function inside(pt, p) {
    let c = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const a = p[i], b = p[j];
      if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }
  function distToEdges(pt, p) {
    let m = Infinity;
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length], dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
      let t = L > 0 ? ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t));
      m = Math.min(m, Math.hypot(pt[0] - a[0] - t * dx, pt[1] - a[1] - t * dy));
    }
    return m;
  }
  // miter inset of a CCW polygon by d (inward)
  function inset(p, d) {
    const n = p.length, out = [];
    for (let i = 0; i < n; i++) {
      const a = p[(i - 1 + n) % n], b = p[i], c = p[(i + 1) % n];
      let e1x = b[0] - a[0], e1y = b[1] - a[1], e2x = c[0] - b[0], e2y = c[1] - b[1];
      const l1 = Math.hypot(e1x, e1y) || 1, l2 = Math.hypot(e2x, e2y) || 1;
      // inward normals for CCW: (-ey, ex)
      const n1x = -e1y / l1, n1y = e1x / l1, n2x = -e2y / l2, n2y = e2x / l2;
      let mx = n1x + n2x, my = n1y + n2y; const ml = Math.hypot(mx, my);
      if (ml < 1e-6) { mx = n1x; my = n1y; } else { mx /= ml; my /= ml; }
      const cosT = mx * n1x + my * n1y; let k = d / Math.max(cosT, 0.35);
      k = Math.min(k, d * 2.5);
      out.push([b[0] + mx * k, b[1] + my * k]);
    }
    return out;
  }
  function scaleAbout(p, c, s) { return p.map((q) => [c[0] + (q[0] - c[0]) * s, c[1] + (q[1] - c[1]) * s]); }
  function dominantAngle(p) {
    let best = 0, ang = 0;
    for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > best) { best = l; ang = Math.atan2(b[1] - a[1], b[0] - a[0]); } }
    return ang;
  }

  // ---------- one building ----------
  function building(b) {
    const raw = b.p;
    if (!raw || raw.length < 3) return;
    let p = [];
    for (const q of raw) {
      if (!q || !isFinite(q[0]) || !isFinite(q[1])) return;
      const last = p[p.length - 1];
      if (!last || Math.abs(last[0] - q[0]) > 0.05 || Math.abs(last[1] - q[1]) > 0.05) p.push([q[0], q[1]]);
    }
    if (p.length > 1 && Math.abs(p[0][0] - p[p.length - 1][0]) < 0.05 && Math.abs(p[0][1] - p[p.length - 1][1]) < 0.05) p.pop();
    if (p.length < 3) return;
    let A = signedArea(p);
    if (Math.abs(A) < 1) return;
    if (A < 0) { p.reverse(); A = -A; }
    const area = A;
    const t = b.t || 'yes';
    const h = Math.max(3, +b.h || 6);
    const lv = +b.l > 0 ? +b.l : 0;
    const fh = lv ? Math.max(2.4, Math.min(6, h / lv)) : 3.0;
    const x0 = raw[0][0], y0 = raw[0][1];
    const r1 = hash(x0, y0, 1), r2 = hash(x0, y0, 2), r3 = hash(x0, y0, 3), r4 = hash(x0, y0, 4), r5 = hash(x0, y0, 5);
    const cen = centroid(p);
    const cIn = inside(cen, p);
    const room = cIn ? distToEdges(cen, p) : 0; // free radius around centroid

    // wall colour
    let wc;
    const commercial = t === 'commercial' || t === 'office' || t === 'retail';
    if (t === 'school' || t === 'college' || t === 'university' || t === 'kindergarten') wc = SCHOOL;
    else if (t === 'hospital') wc = HOSP;
    else if (t === 'industrial' || t === 'warehouse' || t === 'train_station') wc = IND;
    else if (commercial || (h >= 25 && r2 < 0.55)) wc = GLASS[r2 < 0.5 ? 0 : 1];
    else if (t === 'temple') wc = SAFFRON[3];
    else wc = PASTEL[Math.floor(r2 * PASTEL.length) % PASTEL.length];
    const own = parseColour(b.c); if (own) wc = own;
    const jit = 0.94 + r5 * 0.1; wc = mul(wc, jit);

    // roof kind
    const r = (b.r || '').toLowerCase();
    let roof;
    if (t === 'temple') roof = 'temple';
    else if (t === 'church' || t === 'cathedral' || t === 'chapel') roof = r2 < 0.5 ? 'spire' : 'dome';
    else if (t === 'mosque') roof = 'dome';
    else if (r === 'gabled' || r === 'saltbox' || r === 'gambrel') roof = 'gable';
    else if (r === 'hipped' || r === 'pyramidal' || r === 'half-hipped') roof = 'hip';
    else if (r === 'dome' || r === 'onion') roof = 'dome';
    else if (r === 'flat') roof = 'flat';
    else if (t === 'house' || (h <= 7 && area < 180 && t !== 'construction' && r1 < 0.75)) roof = p.length === 4 && r3 < 0.6 ? 'gable' : 'hip';
    else roof = 'flat';
    if (roof === 'gable' && p.length !== 4) roof = 'hip';
    if (t === 'roof') roof = 'canopy';

    // ---- walls: ground band + upper floors ----
    const shop = commercial || ((t === 'yes' || t === 'retail' || t === 'apartments') && h >= 6 && r4 < 0.35);
    const gh = t === 'roof' ? 0 : shop ? Math.min(3.5, h * 0.45) : Math.min(1, h * 0.2);
    const shopCol = SHOP[Math.floor(r3 * SHOP.length) % SHOP.length];
    const wallTop = h;
    for (let i = 0; i < p.length; i++) {
      const a = p[i], c = p[(i + 1) % p.length];
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const bays = len >= 2 ? Math.max(1, Math.round(len / 3.2)) : 0;
      if (t === 'roof') { plainWall(a, c, h - 0.4, h, CONCRETE[0]); continue; }
      if (gh > 0) {
        if (shop && bays) wall(a, c, 0, gh, shopCol, 0, bays, 0.08, 0.95); // big shop windows
        else plainWall(a, c, 0, gh, PLINTH);
      }
      if (bays) wall(a, c, gh, wallTop, wc, 0, bays, gh / fh, wallTop / fh);
      else plainWall(a, c, gh, wallTop, wc);
    }
    if (t === 'roof') { // open canopy: slab + a few posts
      cap(p, h, CONCRETE[1]);
      const n = Math.min(p.length, 6);
      for (let i = 0; i < n; i++) { const q = p[i]; prism(rect(q[0] + (cen[0] - q[0]) * 0.06, q[1] + (cen[1] - q[1]) * 0.06, 0.3, 0.3, 0), 0, h - 0.4, DARK); }
      return;
    }

    // ---- roofs ----
    const roofTileCol = r3 < 0.7 ? TERRACOTTA[Math.floor(r4 * 3) % 3] : GREYTILE[Math.floor(r4 * 2) % 2];
    const rise = Math.max(1.5, Math.min(3, Math.sqrt(area) * 0.22));
    if (roof === 'hip') {
      cap(p, h, roofTileCol);
      pyramid(p, h, cIn ? cen : centroid(p), h + rise, roofTileCol);
      return;
    }
    if (roof === 'gable') {
      // ridge along the longer pair of opposite edges
      const [a, b2, c, d] = p;
      const lab = Math.hypot(b2[0] - a[0], b2[1] - a[1]) + Math.hypot(d[0] - c[0], d[1] - c[1]);
      const lbc = Math.hypot(c[0] - b2[0], c[1] - b2[1]) + Math.hypot(a[0] - d[0], a[1] - d[1]);
      const q = lab >= lbc ? [a, b2, c, d] : [b2, c, d, a]; // q0q1 and q2q3 are long sides
      const m1 = [(q[1][0] + q[2][0]) / 2, (q[1][1] + q[2][1]) / 2], m2 = [(q[3][0] + q[0][0]) / 2, (q[3][1] + q[0][1]) / 2];
      const top = h + rise;
      const W = (x) => [x[0], -x[1]];
      const [q0, q1, q2, q3] = q.map(W), M1 = W(m1), M2 = W(m2);
      // slopes
      tri(q0[0], h, q0[1], q1[0], h, q1[1], M1[0], top, M1[1], roofTileCol, PU, PV, PU, PV, PU, PV, true);
      tri(q0[0], h, q0[1], M1[0], top, M1[1], M2[0], top, M2[1], roofTileCol, PU, PV, PU, PV, PU, PV, true);
      tri(q2[0], h, q2[1], q3[0], h, q3[1], M2[0], top, M2[1], roofTileCol, PU, PV, PU, PV, PU, PV, true);
      tri(q2[0], h, q2[1], M2[0], top, M2[1], M1[0], top, M1[1], roofTileCol, PU, PV, PU, PV, PU, PV, true);
      // gable ends (vertical, outward = same winding as walls)
      tri(q1[0], h, q1[1], q2[0], h, q2[1], M1[0], top, M1[1], wc, PU, PV, PU, PV, PU, PV);
      tri(q3[0], h, q3[1], q0[0], h, q0[1], M2[0], top, M2[1], wc, PU, PV, PU, PV, PU, PV);
      // ridge cap
      const ang = Math.atan2(m2[1] - m1[1], m2[0] - m1[0]), L = Math.hypot(m2[0] - m1[0], m2[1] - m1[1]);
      prism(rect((m1[0] + m2[0]) / 2, (m1[1] + m2[1]) / 2, L, 0.25, ang), top - 0.05, top + 0.12, mul(roofTileCol, 0.75));
      return;
    }

    // flat-type roofs: parapet ring + roof slab
    const roofCol = CONCRETE[Math.floor(r5 * 3) % 3];
    const ph = h >= 25 ? 1.2 : 0.9;
    const pin = area > 25 ? inset(p, 0.4) : null;
    if (pin) {
      const pt = h + ph;
      const parCol = mul(wc, 1.03);
      for (let i = 0; i < p.length; i++) {
        const a = p[i], c = p[(i + 1) % p.length], ai = pin[i], ci = pin[(i + 1) % p.length];
        plainWall(a, c, h, pt, parCol);           // outer face
        plainWall(ci, ai, h, pt, roofCol);        // inner face (reversed -> faces inward)
        triFlat(a, c, ci, pt, TRIM); triFlat(a, ci, ai, pt, TRIM); // coping
      }
      cap(pin, h, roofCol);
    } else cap(p, h, roofCol);

    if (roof === 'temple') {
      const s0 = Math.max(2.5, Math.min(14, (room || Math.sqrt(area) * 0.35) * 1.3));
      const ang = dominantAngle(p);
      let z = h, s = s0;
      for (let k = 0; k < 4; k++) {
        const th = s0 * 0.32;
        prism(rect(cen[0], cen[1], s, s, ang), z, z + th, SAFFRON[k % 3], SAFFRON[(k + 1) % 3]);
        z += th; s *= 0.74;
      }
      pyramid(rect(cen[0], cen[1], s, s, ang), z, cen, z + s * 1.1, GOLD);       // shikhara cap
      prism(ngon(cen[0], cen[1], Math.max(0.12, s * 0.12), 6, 0), z + s * 1.1 - 0.1, z + s * 1.1 + s * 0.5, GOLD); // kalasam
      return;
    }
    if (roof === 'spire') {
      const s = Math.max(2, Math.min(7, (room || Math.sqrt(area) * 0.3) * 1.2));
      const ang = dominantAngle(p);
      prism(rect(cen[0], cen[1], s, s, ang), h, h + s * 1.2, wc, roofCol, true); // tower
      pyramid(rect(cen[0], cen[1], s, s, ang), h + s * 1.2, cen, h + s * 4, SPIRE);
      prism(rect(cen[0], cen[1], 0.15, 0.15, ang), h + s * 4 - 0.2, h + s * 4 + 1.6, METAL); // cross post
      return;
    }
    if (roof === 'dome') {
      const rad = Math.max(1.5, Math.min(12, (room || Math.sqrt(area) * 0.3) * 0.9));
      prism(ngon(cen[0], cen[1], rad, 8, 0), h, h + rad * 0.35, wc, roofCol);   // drum
      dome(cen[0], cen[1], h + rad * 0.35, rad, t === 'mosque' ? (r3 < 0.5 ? DOME : C(0x4c8a6a)) : DOME, 8);
      prism(ngon(cen[0], cen[1], 0.12, 4, 0), h + rad * 1.3, h + rad * 1.3 + 1.5, GOLD);
      if (t === 'mosque') { // corner minaret
        const q = pin ? pin[0] : p[0];
        const mx = q[0] + (cen[0] - q[0]) * 0.08, my = q[1] + (cen[1] - q[1]) * 0.08;
        prism(ngon(mx, my, 0.9, 8, 0), h, h + Math.max(8, h * 0.8), DOME);
        pyramid(ngon(mx, my, 1.0, 8, 0), h + Math.max(8, h * 0.8), [mx, my], h + Math.max(8, h * 0.8) + 2.5, GOLD);
      }
      return;
    }

    // ---- flat roof extras ----
    const ang = dominantAngle(p);
    if (h >= 25) {
      // setback crown on a share, machine room + antenna
      if (cIn && r1 < 0.5 && room > 6) {
        const crown = scaleAbout(p, cen, 0.72);
        let ok = true; for (const q of crown) if (!inside(q, p)) { ok = false; break; }
        if (ok) prism(crown, h, h + Math.min(6, h * 0.1), wc, roofCol, true);
      }
      const top = h + (cIn && r1 < 0.5 && room > 6 ? Math.min(6, h * 0.1) : 0);
      if (cIn && room > 2.5) {
        const s = Math.min(8, room * 0.8);
        prism(rect(cen[0], cen[1], s, s * 0.7, ang), top, top + 3.2, CONCRETE[1], CONCRETE[0]);
        prism(rect(cen[0] + s * 0.25, cen[1], 0.18, 0.18, 0), top + 3.2, top + 3.2 + 6 + r4 * 6, METAL);
        prism(rect(cen[0] - s * 0.2, cen[1] + s * 0.1, 1.6, 1.0, ang), top + 3.2, top + 4.0, DARK); // AC units
      }
      return;
    }
    if (!cIn || room < 1.6) return;
    // Chennai rooftop: stair-head room, black/blue water tank(s), dish
    const wantStair = h >= 9 && room >= 2.6 && r3 < 0.6;
    const wantTank = r4 < 0.75;
    let tx = cen[0], ty = cen[1];
    if (wantStair) {
      const s = Math.min(2.5, room * 0.9);
      const sx = cen[0] - Math.cos(ang) * s * 0.3, sy = cen[1] - Math.sin(ang) * s * 0.3;
      prism(rect(sx, sy, s, s, ang), h, h + 2.5, wc, roofCol, false);
      // door
      const d = rect(sx, sy, s, s, ang); const a = d[0], c = d[1];
      const f0 = [a[0] + (c[0] - a[0]) * 0.35, a[1] + (c[1] - a[1]) * 0.35], f1 = [a[0] + (c[0] - a[0]) * 0.75, a[1] + (c[1] - a[1]) * 0.75];
      const off = [Math.sin(ang) * 0.03, -Math.cos(ang) * 0.03];
      plainWall([f0[0] + off[0], f0[1] + off[1]], [f1[0] + off[0], f1[1] + off[1]], h, h + 2.0, DARK);
      if (wantTank) { // tank sits on the stair room (very Chennai)
        prism(ngon(sx, sy, Math.min(0.9, s * 0.38), 8, r1), h + 2.5, h + 3.7, TANK[Math.floor(r5 * 3) % 3], mul(TANK[0], 1.2));
      }
      tx = cen[0] + Math.cos(ang) * s * 0.7; ty = cen[1] + Math.sin(ang) * s * 0.7;
      if (r5 < 0.3 && inside([tx, ty], p)) prism(ngon(tx, ty, 0.35, 6, 0), h, h + 0.9, METAL); // dish post
    } else if (wantTank) {
      const rad = Math.min(1, room * 0.6);
      prism(rect(cen[0], cen[1], rad * 2.2, rad * 2.2, ang), h, h + 0.8, CONCRETE[1]);       // tank stand
      prism(ngon(cen[0], cen[1], rad, r2 < 0.5 ? 8 : 6, r1), h + 0.8, h + 2.0, TANK[Math.floor(r5 * 3) % 3], mul(TANK[0], 1.2));
    }
  }

  function detail(list) {
    P = []; N = []; Col = []; U = [];
    for (const b of list || []) {
      const mark = P.length, mu = U.length;
      try { building(b); } catch (e) { P.length = mark; N.length = mark; Col.length = mark; U.length = mu; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(Col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    P = N = Col = U = null;
    return g;
  }

  return { material, near: 900, detail };
}
