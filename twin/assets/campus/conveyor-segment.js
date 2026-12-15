// conveyor-segment.js: one 4 m roller-belt conveyor module (tiles along x). Simulation visual only.
// Origin at ground centre, x -2..2, z about -1.4..1.4, belt top at y ~1.0. Material key 'vertexColors'.
import { asset } from './_kit.js';

function build(h, lod) {
  const P = h.P, L = 4, W = 2.8, TOP = 1.0;
  // belt surface and side frames
  h.box(L, 0.08, W - 0.3, 0, TOP - 0.08, 0, P.ink);
  for (const s of [-1, 1]) {
    h.box(L, 0.3, 0.15, 0, TOP - 0.3, s * (W / 2 - 0.08), P.steel);        // side frame
    h.box(L, 0.12, 0.08, 0, TOP + 0.08, s * (W / 2 - 0.04), P.trim);       // guard rail
  }
  if (!lod) {
    for (let i = 0; i < 2; i++) for (const s of [-1, 1]) h.box(0.08, 0.2, 0.08, -1 + i * 2, TOP, s * (W / 2 - 0.04), P.trim); // rail posts
    // rollers visible under the belt edge
    for (let i = 0; i < 4; i++) h.hcyl(0.07, W - 0.35, -1.5 + i, TOP - 0.16, 0, P.trim, 'z', 6);
    h.box(L, 0.06, 0.2, 0, 0.25, 0, P.steel);                               // floor stretcher
  }
  // legs: one pair at x = -1.8 (the next module's legs sit at its own -1.8, so tiling keeps 4 m spacing)
  const legX = lod ? [-1.8] : [-1.8, 0.2];
  for (const x of legX) for (const s of [-1, 1]) {
    h.box(0.12, TOP - 0.3, 0.12, x, 0, s * (W / 2 - 0.15), P.steel);
    if (!lod) h.box(0.3, 0.05, 0.3, x, 0, s * (W / 2 - 0.15), P.ink);      // foot
  }
  if (!lod) h.box(0.12, 0.08, W - 0.3, -1.8, 0.4, 0, P.steel);              // cross brace
}

export function conveyorSegment(THREE, mergeGeometries, lod = 0) { return asset(build, THREE, mergeGeometries, lod); }
