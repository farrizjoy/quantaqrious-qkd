// hall-shell.js: empty factory hall shell, 60 (x) x 40 (z) x 12 high, cutaway. Owned by tony-claude.
// Back wall + side walls full height, low front wall, open roof trusses across x every ~6 m with
// purlins, solid light roof strip over the back only, so the inside stays visible from above-front.
import { asset } from './_kit.js';

function build(h, lod) {
  const P = h.P, W = 60, D = 40, H = 12, T = 0.5;
  if (lod >= 2) {
    // LOD2: far impostor for the full 64-hall view, a closed block with a darker roof band
    h.box(W, H, D, 0, 0, 0, P.wall);
    h.box(W + 0.2, 0.3, D * 0.4, 0, H, -D * 0.2, P.wall2);
    return;
  }
  // floor slab
  h.box(W, 0.3, D, 0, 0, 0, P.slab);
  // walls
  h.box(W, H, T, 0, 0, -D / 2 + T / 2, P.wall);                 // back
  h.box(T, H, D, -W / 2 + T / 2, 0, 0, P.wall);                 // left
  h.box(T, H, D, W / 2 - T / 2, 0, 0, P.wall);                  // right
  h.box(W, 1.5, T, 0, 0, D / 2 - T / 2, P.wall2);               // low front wall
  if (lod) {
    // LOD1: three trusses as boxes + back roof strip
    for (const x of [-W / 4, 0, W / 4]) h.box(0.6, 1.2, D, x, H, 0, P.trim);
    h.box(W, 0.4, 8, 0, H, -D / 2 + 4, P.wall2);
    return;
  }
  // window band on back wall and side walls
  h.box(W - 4, 1.6, 0.12, 0, 8.4, -D / 2 + T + 0.02, P.glass);
  for (const s of [-1, 1]) h.box(0.12, 1.6, D - 6, s * (W / 2 - T - 0.02), 8.4, -1, P.glass);
  // wall pilasters (columns) on back wall and sides
  for (let x = -W / 2 + 6; x <= W / 2 - 6 + 0.01; x += 6) h.box(0.6, H, 0.6, x, 0, -D / 2 + T + 0.3, P.trim);
  for (const s of [-1, 1]) for (let z = -D / 2 + 8; z <= D / 2 - 0.5; z += 8) h.box(0.6, H, 0.6, s * (W / 2 - T - 0.3), 0, z, P.trim);
  // front corner + mid columns carrying the front eaves beam
  for (const x of [-W / 2 + 0.4, -W / 4, 0, W / 4, W / 2 - 0.4]) h.box(0.6, H, 0.6, x, 0, D / 2 - 0.4, P.trim);
  h.box(W, 0.7, 0.6, 0, H - 0.7, D / 2 - 0.4, P.trim);           // front eaves beam
  // big door opening frame in the front wall (gap illusion: dark threshold)
  h.box(8, 0.05, 1.2, 0, 0.3, D / 2 - 0.6, P.ink);
  // roof trusses across x every 6 m: top chord (slight pitch), bottom chord, verticals + diagonals
  const rise = 2.2;
  for (let x = -W / 2 + 6; x <= W / 2 - 6 + 0.01; x += 6) {
    const z0 = -D / 2 + T, z1 = D / 2 - 0.4, zm = 0;
    h.beam([x, H, z0], [x, H, z1], 0.3, P.steel);                    // bottom chord
    h.beam([x, H, z0], [x, H + rise, zm], 0.3, P.steel);             // top chords
    h.beam([x, H + rise, zm], [x, H, z1], 0.3, P.steel);
    for (let i = 1; i <= 3; i++) {                                   // web members
      const f = i / 4;
      const za = z0 + (zm - z0) * f, zb = zm + (z1 - zm) * f;
      h.beam([x, H, za], [x, H + rise * f, za], 0.14, P.trim);
      h.beam([x, H, zb], [x, H + rise * (1 - f), zb], 0.14, P.trim);
    }
    h.beam([x, H, z0 + (zm - z0) * 0.5], [x, H + rise * 0.75, z0 + (zm - z0) * 0.75], 0.12, P.trim);
    h.beam([x, H, zm + (z1 - zm) * 0.5], [x, H + rise * 0.75, zm + (z1 - zm) * 0.25], 0.12, P.trim);
  }
  // purlins along x at the ridge and mid-slopes
  for (const [z, y] of [[0, H + rise], [-D / 4, H + rise / 2], [D / 4, H + rise / 2], [-D / 2 + T, H], [D / 2 - 0.4, H]])
    h.box(W, 0.25, 0.25, 0, y, z, P.steel);
  // light roof strip over the back only (rises with the slope: a flat sheet near the back wall)
  h.box(W, 0.25, 9, 0, H + 0.4, -D / 2 + 4.5 + T, P.wall2);
  // roof skylight strip on it
  h.box(W - 6, 0.12, 2, 0, H + 0.65, -D / 2 + 5, P.glass);
  // rain gutter on the back eaves
  h.box(W, 0.4, 0.5, 0, H - 0.2, -D / 2 - 0.1, P.trim);
}

export function hallShell(THREE, mergeGeometries, lod = 0) { return asset(build, THREE, mergeGeometries, lod); }
