// cable-tray.js: one 4 m ladder cable tray with a cobalt fibre bundle (tiles along x). Simulation visual only.
// ORIGIN AT THE TRAY BOTTOM: tray occupies y 0..0.15, hanger rods rise to y +1.5. x -2..2, z -0.3..0.3.
import { asset } from './_kit.js';

function build(h, lod) {
  const P = h.P, L = 4, W = 0.6, T = 0.15;
  for (const s of [-1, 1]) h.box(L, T, 0.04, 0, 0, s * (W / 2 - 0.02), P.trim);   // side rails
  const rungs = lod ? 2 : 8;
  for (let i = 0; i < rungs; i++) h.box(0.05, 0.03, W - 0.04, -L / 2 + (i + 0.5) * (L / rungs), 0, 0, P.steel);
  // fibre bundle: cobalt main run plus thinner companions
  h.hcyl(0.06, L, 0, 0.09, -0.06, P.q, 'x', lod ? 4 : 6);
  if (!lod) {
    h.hcyl(0.035, L, 0, 0.07, 0.08, P.q, 'x', 5);
    h.hcyl(0.03, L, 0, 0.065, 0.17, P.steel, 'x', 4);
  }
  // trapeze hanger at x = -1.6: rods up to y 1.5 and a strut under the tray
  h.box(0.08, 0.05, W + 0.16, -1.6, -0.05, 0, P.steel);
  for (const s of [-1, 1]) h.box(0.03, 1.55, 0.03, -1.6, -0.05, s * (W / 2 + 0.05), P.steel);
}

export function cableTray(THREE, mergeGeometries, lod = 0) { return asset(build, THREE, mergeGeometries, lod); }
