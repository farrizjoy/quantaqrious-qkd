// worker.js: low-poly standing factory worker (~1.8 tall). Owned by tony-claude.
// Steel trousers, white shirt, cobalt hard hat. Faces +z.
import { asset } from './_kit.js';

function build(h, lod) {
  const P = h.P, s = lod ? 4 : 8, SKIN = P.wall2;
  // shoes
  for (const x of [-0.11, 0.11]) h.box(0.12, 0.08, 0.26, x, 0, 0.04, P.ink);
  // legs
  for (const x of [-0.11, 0.11]) h.cyl(0.07, 0.08, 0.82, x, 0.08, 0, P.steel, s);
  // hips
  h.box(0.36, 0.16, 0.2, 0, 0.84, 0, P.steel);
  // torso (slightly tapered) + belt
  h.cyl(0.19, 0.16, 0.56, 0, 0.98, 0, P.white, s);
  if (!lod) h.cyl(0.165, 0.165, 0.05, 0, 0.98, 0, P.ink, s);
  // arms (upper + lower) hanging, slightly forward
  for (const sx of [-1, 1]) {
    h.beam([sx * 0.23, 1.48, 0], [sx * 0.27, 1.16, 0.03], lod ? 0.1 : 0.09, P.white);
    if (!lod) {
      h.beam([sx * 0.27, 1.16, 0.03], [sx * 0.26, 0.9, 0.08], 0.08, P.white);
      h.sphere(0.05, sx * 0.26, 0.86, 0.09, SKIN, 6);
    }
  }
  // shoulders
  h.box(0.46, 0.1, 0.22, 0, 1.44, 0, P.white);
  // neck + head
  h.cyl(0.05, 0.05, 0.08, 0, 1.54, 0, SKIN, s);
  h.sphere(0.11, 0, 1.68, 0, SKIN, s);
  // hard hat: dome + brim
  h.sphere(0.125, 0, 1.73, 0, P.q, s);
  if (!lod) h.cyl(0.155, 0.155, 0.02, 0, 1.72, 0.01, P.q, s);
  // ID badge
  if (!lod) h.box(0.07, 0.09, 0.02, 0.08, 1.3, 0.17, P.q);
}

export function workerFigure(THREE, mergeGeometries, lod = 0) { return asset(build, THREE, mergeGeometries, lod); }
