// roads3d.js: OSM roads as real-width asphalt with lane markings, medians, footpaths and zebra crossings.
// Widths match the lanes that traffic.js drives on (3.5 m lanes, 3.0 m on residential, +1.2 m median on trunk/primary).
// Input coords: x = metres east, y = metres north. Scene: X = x, Y = up, Z = -y.
// Everything is merged into 4 meshes (asphalt, junctions, concrete, markings). Simulation scenery, not survey data.

const LW = { trunk: 3.5, primary: 3.5, secondary: 3.5, tertiary: 3.5, residential: 3.0 };
const MAJOR = { trunk: 1, primary: 1, secondary: 1 };
const MEDIAN = { trunk: 1, primary: 1 };
const FOOT = { trunk: 1.8, primary: 1.8, secondary: 1.8, tertiary: 1.0 };
const ACOL = { trunk: 0x3a3d42, primary: 0x3a3d42, secondary: 0x46494f, tertiary: 0x55585e, residential: 0x6b6d70 };
const H_ASPH = 0.05, H_JUNC = 0.06, H_MARK = 0.08, H_FOOT = 0.12;
const GRID = 6, LINE_W = 0.15;

// carriageway dimensions of one OSM way (exported so tests and traffic can agree)
export function wayDims(r) {
  const k = LW[r.k] ? r.k : 'residential';
  const lw = LW[k];
  let perDir = MAJOR[k] ? 2 : 1;
  const n = +r.n;
  if (n) perDir = Math.max(1, Math.min(3, Math.round(r.o ? n : n / 2)));
  const med = MEDIAN[k] ? 1.2 : 0;
  return { k, lw, perDir, med, half: perDir * lw + med / 2, foot: FOOT[k] || 0, oneway: !!r.o };
}

function makeBuf() { return { p: [], c: [] }; }

// horizontal triangle in (x, north) coords, always wound to face up
function tri(B, h, ax, ay, bx, by, cx, cy, col) {
  if ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax) < 0) { const tx = bx, ty = by; bx = cx; by = cy; cx = tx; cy = ty; }
  B.p.push(ax, h, -ay, bx, h, -by, cx, h, -cy);
  B.c.push(col[0], col[1], col[2], col[0], col[1], col[2], col[0], col[1], col[2]);
}
function quad(B, h, ax, ay, bx, by, cx, cy, dx, dy, col) { tri(B, h, ax, ay, bx, by, cx, cy, col); tri(B, h, ax, ay, cx, cy, dx, dy, col); }
// vertical face between two ground points
function vquad(B, ax, ay, bx, by, h0, h1, col) {
  B.p.push(ax, h0, -ay, bx, h0, -by, bx, h1, -by, ax, h0, -ay, bx, h1, -by, ax, h1, -ay);
  for (let i = 0; i < 6; i++) B.c.push(col[0], col[1], col[2]);
}

function cleanPts(p) {
  const out = [];
  for (const q of p) {
    const x = +q[0], y = +q[1];
    if (!isFinite(x) || !isFinite(y)) continue;
    const l = out[out.length - 1];
    if (l && Math.abs(l[0] - x) < 0.01 && Math.abs(l[1] - y) < 0.01) continue;
    out.push([x, y]);
  }
  return out;
}
function cumLen(P) { const c = [0]; for (let i = 1; i < P.length; i++) c.push(c[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); return c; }
function segAt(cum, s) { let lo = 0, hi = cum.length - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (cum[m] <= s) lo = m; else hi = m - 1; } return lo; }
function pointAt(P, cum, s) {
  const i = segAt(cum, s), l = cum[i + 1] - cum[i] || 1, t = Math.max(0, Math.min(1, (s - cum[i]) / l));
  const dx = P[i + 1][0] - P[i][0], dy = P[i + 1][1] - P[i][1];
  return { x: P[i][0] + dx * t, y: P[i][1] + dy * t, tx: dx / l, ty: dy / l };
}
// sub-polyline between arc lengths s0 < s1
function slice(P, cum, s0, s1) {
  const a = pointAt(P, cum, s0), out = [[a.x, a.y]];
  for (let i = segAt(cum, s0) + 1; i < P.length && cum[i] < s1; i++) if (cum[i] > s0 + 0.01) out.push(P[i]);
  const b = pointAt(P, cum, s1);
  const l = out[out.length - 1];
  if (Math.abs(l[0] - b.x) > 0.01 || Math.abs(l[1] - b.y) > 0.01) out.push([b.x, b.y]);
  return out;
}

// ribbon between left offsets dL > dR along polyline P; mitred joins, mitre capped at 2x, bevel beyond
function strip(B, h, P, dL, dR, col) {
  const n = P.length; if (n < 2) return;
  const nx = new Float64Array(n - 1), ny = new Float64Array(n - 1);
  for (let i = 0; i < n - 1; i++) { const dx = P[i + 1][0] - P[i][0], dy = P[i + 1][1] - P[i][1], l = Math.hypot(dx, dy) || 1; nx[i] = -dy / l; ny[i] = dx / l; }
  const mx = new Float64Array(n), my = new Float64Array(n), bev = new Uint8Array(n);
  for (let v = 1; v < n - 1; v++) {
    const ax = nx[v - 1] + nx[v], ay = ny[v - 1] + ny[v], ml2 = ax * ax + ay * ay;
    if (ml2 < 1) { bev[v] = 1; continue; } // cos(half-angle) < 0.5: mitre longer than 2x
    mx[v] = ax * 2 / ml2; my[v] = ay * 2 / ml2;
  }
  for (let i = 0; i < n - 1; i++) {
    const a = P[i], b = P[i + 1];
    const sx = (i === 0 || bev[i]) ? nx[i] : mx[i], sy = (i === 0 || bev[i]) ? ny[i] : my[i];
    const ex = (i + 1 === n - 1 || bev[i + 1]) ? nx[i] : mx[i + 1], ey = (i + 1 === n - 1 || bev[i + 1]) ? ny[i] : my[i + 1];
    quad(B, h, a[0] + sx * dL, a[1] + sy * dL, b[0] + ex * dL, b[1] + ey * dL, b[0] + ex * dR, b[1] + ey * dR, a[0] + sx * dR, a[1] + sy * dR, col);
    if (i + 1 < n - 1 && bev[i + 1]) {
      const n1x = nx[i], n1y = ny[i], n2x = nx[i + 1], n2y = ny[i + 1];
      quad(B, h, b[0] + n1x * dL, b[1] + n1y * dL, b[0] + n2x * dL, b[1] + n2y * dL, b[0] + n2x * dR, b[1] + n2y * dR, b[0] + n1x * dR, b[1] + n1y * dR, col);
    }
  }
}
// kerb face along offset d of polyline P (per-segment normals; tiny gaps at bends are invisible)
function kerb(B, P, d, h0, h1, col) {
  for (let i = 0; i + 1 < P.length; i++) {
    const a = P[i], b = P[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, ox = -dy / l * d, oy = dx / l * d;
    vquad(B, a[0] + ox, a[1] + oy, b[0] + ox, b[1] + oy, h0, h1, col);
  }
}
// oriented rectangle: centre c, unit dir t, half-length along t, half-width across
function rect(B, h, cx, cy, tx, ty, hl, hw, col) {
  const nx = -ty, ny = tx;
  quad(B, h, cx - tx * hl - nx * hw, cy - ty * hl - ny * hw, cx + tx * hl - nx * hw, cy + ty * hl - ny * hw,
    cx + tx * hl + nx * hw, cy + ty * hl + ny * hw, cx - tx * hl + nx * hw, cy - ty * hl + ny * hw, col);
}

export function buildRoads(THREE, roads, signals) {
  const t0 = (typeof performance !== 'undefined' ? performance : Date).now();
  const group = new THREE.Group(); group.name = 'roads3d';
  const lin = (hex, f = 1) => { const c = new THREE.Color(hex); return [c.r * f, c.g * f, c.b * f]; };
  const WHITE = lin(0xf2f2ee), CENTRE = lin(0xe8e2c8), FOOTC = lin(0xcfcabd), KERBC = lin(0xa9a598), MEDC = lin(0xbfbcb2);
  const MEDK = lin(0xd9b21e), MEDB = lin(0x222222);
  const asph = makeBuf(), junc = makeBuf(), conc = makeBuf(), mark = makeBuf();
  roads = Array.isArray(roads) ? roads : []; signals = Array.isArray(signals) ? signals : [];

  // ---- pass 0: clean ways, count degree at snapped vertices
  const key = (x, y) => (Math.round(x / GRID) + 50000) * 100000 + (Math.round(y / GRID) + 50000);
  const W = [], J = new Map();
  for (let wi = 0; wi < roads.length; wi++) {
    try {
      const r = roads[wi]; if (!r || !Array.isArray(r.p)) continue;
      const P = cleanPts(r.p); if (P.length < 2) continue;
      const d = wayDims(r), cum = cumLen(P), L = cum[cum.length - 1]; if (!(L > 0.5)) continue;
      const keys = P.map((q) => key(q[0], q[1]));
      for (let v = 0; v < P.length; v++) {
        let j = J.get(keys[v]);
        if (!j) { j = { x: P[v][0], y: P[v][1], deg: 0, R: 0, k: d.k, sig: false }; J.set(keys[v], j); }
        j.deg += (v === 0 || v === P.length - 1) ? 1 : 2;
        if (d.half > j.R) { j.R = d.half; j.k = d.k; }
      }
      W.push({ r, P, d, cum, L, keys, wi });
    } catch (e) { /* skip bad way */ }
  }
  const juncs = [];
  for (const j of J.values()) if (j.deg >= 3) juncs.push(j);
  for (const s of signals) {
    const sx = +s.x, sy = +s.y; if (!isFinite(sx) || !isFinite(sy)) continue;
    for (const j of juncs) if (Math.abs(j.x - sx) < 20 && Math.abs(j.y - sy) < 20 && Math.hypot(j.x - sx, j.y - sy) < 20) j.sig = true;
  }

  // ---- junction discs
  for (const j of juncs) {
    const col = lin(ACOL[j.k] || ACOL.residential), R = j.R, S = 12;
    for (let i = 0; i < S; i++) {
      const a0 = i / S * Math.PI * 2, a1 = (i + 1) / S * Math.PI * 2;
      tri(junc, H_JUNC, j.x, j.y, j.x + Math.cos(a0) * R, j.y + Math.sin(a0) * R, j.x + Math.cos(a1) * R, j.y + Math.sin(a1) * R, col);
    }
  }

  // ---- pass 1: per way
  let metres = 0;
  for (const w of W) {
    try {
      const { P, d, cum, L, keys } = w, { half, lw, perDir, med, foot, oneway, k } = d;
      metres += L;
      const jit = 0.94 + ((Math.imul(w.wi + 1, 2654435761) >>> 0) % 1000) / 1000 * 0.12;
      strip(asph, H_ASPH, P, half, -half, lin(ACOL[k], jit));

      // intervals between junction vertices, with trims for concrete and markings
      const cuts = [{ s: 0, j: null }];
      for (let v = 0; v < P.length; v++) { const j = J.get(keys[v]); if (j && j.deg >= 3) { if (v === 0) cuts[0].j = j; else cuts.push({ s: cum[v], j }); } }
      if (cuts[cuts.length - 1].s < L - 0.01) cuts.push({ s: L, j: null });
      const doMarks = !(k === 'residential' && L < 40);
      for (let c = 0; c + 1 < cuts.length; c++) {
        const A = cuts[c], Bc = cuts[c + 1];
        const fA = A.j ? A.j.R + 0.3 : 0, fB = Bc.j ? Bc.j.R + 0.3 : 0;
        const mT = (j) => j ? (j.sig ? j.R + 8 : Math.max(8, j.R + 1)) : 0;
        const medT = (j) => j ? (j.sig ? j.R + 5.5 : j.R + 0.3) : 0;
        // footpaths with kerb step
        if (foot > 0 && Bc.s - fB - (A.s + fA) > 1) {
          const sub = slice(P, cum, A.s + fA, Bc.s - fB);
          strip(conc, H_FOOT, sub, half + foot, half, FOOTC);
          strip(conc, H_FOOT, sub, -half, -half - foot, FOOTC);
          kerb(conc, sub, half, H_ASPH, H_FOOT, KERBC); kerb(conc, sub, -half, H_ASPH, H_FOOT, KERBC);
        }
        // raised median on two-way trunk/primary, painted ends
        if (med && !oneway) {
          const a = A.s + medT(A.j), b = Bc.s - medT(Bc.j);
          if (b - a > 2) {
            const sub = slice(P, cum, a, b);
            strip(conc, H_FOOT + 0.06, sub, med / 2, -med / 2, MEDC);
            kerb(conc, sub, med / 2, H_ASPH, H_FOOT + 0.06, KERBC); kerb(conc, sub, -med / 2, H_ASPH, H_FOOT + 0.06, KERBC);
            for (const [s0, s1] of [[a, Math.min(b, a + 1.6)], [Math.max(a, b - 1.6), b]]) {
              for (let s = s0, z = 0; s < s1 - 0.05; s += 0.4, z++) strip(conc, H_FOOT + 0.065, slice(P, cum, s, Math.min(s1, s + 0.4)), med / 2, -med / 2, z % 2 ? MEDB : MEDK);
            }
          }
        }
        // lane markings
        if (!doMarks) continue;
        const a = A.s + mT(A.j), b = Bc.s - mT(Bc.j);
        if (b - a < 2) continue;
        const sub = slice(P, cum, a, b);
        const solid = (off, col) => strip(mark, H_MARK, sub, off + LINE_W / 2, off - LINE_W / 2, col);
        let dashes = null;
        const dashed = (off, col) => {
          if (!dashes) { dashes = []; for (let s = a + 1.5; s + 3 <= b; s += 9) dashes.push(slice(P, cum, s, s + 3)); }
          for (const q of dashes) strip(mark, H_MARK, q, off + LINE_W / 2, off - LINE_W / 2, col);
        };
        for (const side of [1, -1]) for (let i = 1; i < perDir; i++) dashed(side * (med / 2 + i * lw), WHITE);
        if (oneway) dashed(0, WHITE);
        else if (!med) { if (MAJOR[k]) { solid(0.15, CENTRE); solid(-0.15, CENTRE); } else dashed(0, CENTRE); }
        if (MAJOR[k]) { solid(half - 0.6, WHITE); solid(-(half - 0.6), WHITE); }
      }
    } catch (e) { /* never throw */ }
  }

  // ---- zebra crossings and stop lines at signals
  let zebras = 0;
  for (const s of signals) {
    try {
      const sx = +s.x, sy = +s.y; if (!isFinite(sx) || !isFinite(sy)) continue;
      const cand = [];
      for (const w of W) {
        const P = w.P; let best = 1e9, bs = 0;
        for (let i = 0; i + 1 < P.length; i++) {
          const ax = P[i][0], ay = P[i][1], bx = P[i + 1][0], by = P[i + 1][1];
          if (Math.min(ax, bx) > sx + 20 || Math.max(ax, bx) < sx - 20 || Math.min(ay, by) > sy + 20 || Math.max(ay, by) < sy - 20) continue;
          const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((sx - ax) * dx + (sy - ay) * dy) / l2));
          const dd = Math.hypot(ax + dx * t - sx, ay + dy * t - sy);
          if (dd < best) { best = dd; bs = w.cum[i] + t * Math.sqrt(l2); }
        }
        if (best < 20) cand.push({ w, s0: bs });
      }
      if (!cand.length) continue;
      if (cand.some((c) => c.w.d.k !== 'residential')) for (let i = cand.length - 1; i >= 0; i--) if (cand[i].w.d.k === 'residential') cand.splice(i, 1);
      let Rall = 0; for (const c of cand) Rall = Math.max(Rall, c.w.d.half);
      for (const { w, s0 } of cand) {
        const { half, med, oneway } = w.d;
        for (const dir of [-1, 1]) {
          const sc = s0 + dir * (Rall + 3);
          if (sc - 2 < 0 || sc + 2 > w.L) continue;
          const p = pointAt(w.P, w.cum, sc), nx = -p.ty, ny = p.tx;
          for (let off = -half + 0.5; off <= half - 0.49; off += 1.0) {
            if (med && !oneway && Math.abs(off) < med / 2 + 0.2) continue;
            rect(mark, H_MARK, p.x + nx * off, p.y + ny * off, p.tx, p.ty, 2, 0.25, WHITE);
          }
          zebras++;
          // stop line for traffic approaching the signal (drives on the left)
          if (oneway && dir === 1) continue;
          const sl = sc + dir * 3.5; if (sl < 0 || sl > w.L) continue;
          const q = pointAt(w.P, w.cum, sl), qnx = -q.ty, qny = q.tx;
          let o0, o1;
          if (oneway) { o0 = -half; o1 = half; } else if (dir === -1) { o0 = med / 2; o1 = half; } else { o0 = -half; o1 = -med / 2; }
          const mid = (o0 + o1) / 2;
          rect(mark, H_MARK, q.x + qnx * mid, q.y + qny * mid, q.tx, q.ty, 0.15, (o1 - o0) / 2, WHITE);
        }
      }
    } catch (e) { /* never throw */ }
  }

  // ---- meshes
  let tris = 0, draws = 0;
  const add = (B, name, off) => {
    if (!B.p.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(B.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(B.c, 3));
    g.computeVertexNormals(); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -off, polygonOffsetUnits: -off }));
    m.name = name; m.matrixAutoUpdate = false; m.updateMatrix(); m.receiveShadow = true;
    group.add(m); tris += B.p.length / 9; draws++;
  };
  add(asph, 'asphalt', 1); add(junc, 'junctions', 2); add(conc, 'footpaths+medians', 3); add(mark, 'markings', 4);
  group.userData.stats = { ways: W.length, junctions: juncs.length, zebras, triangles: tris, drawCalls: draws, kmAsphalt: +(metres / 1000).toFixed(1),
    ms: Math.round((typeof performance !== 'undefined' ? performance : Date).now() - t0) };
  return group;
}
