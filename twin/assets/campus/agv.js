// agv.js: low flat autonomous guided vehicle (campus asset, tony-claude). ~2.4 x 1.6 x 0.5, front +z.
import { asset } from './_kit.js';

function build(h, lod) {
  const P = h.P, s = lod ? 4 : 8;
  const L = 2.4, W = 1.6;            // L along z (front +z), W along x
  // chassis + deck
  h.box(W, 0.32, L, 0, 0.1, 0, P.steel);
  h.box(W - 0.1, 0.06, L - 0.1, 0, 0.42, 0, P.wall2);       // load deck
  h.box(W + 0.02, 0.06, L * 0.9, 0, 0.3, 0, P.q);           // cobalt side stripe
  // wheels: 4 corner casters (axis along x)
  for (const x of [-W / 2 + 0.15, W / 2 - 0.15]) for (const z of [-L / 2 + 0.3, L / 2 - 0.3]) h.hcyl(0.13, 0.12, x, 0.13, z, P.ink, 'x', s);
  // bumpers front/back
  h.box(W, 0.14, 0.1, 0, 0.12, L / 2 + 0.05, P.ink);
  h.box(W, 0.14, 0.1, 0, 0.12, -L / 2 - 0.05, P.ink);
  // lidar puck + status light
  h.cyl(0.14, 0.16, 0.14, 0, 0.48, L / 2 - 0.25, P.ink, s);
  h.box(0.25, 0.06, 0.12, -W / 2 + 0.25, 0.48, -L / 2 + 0.2, P.ok);
  if (!lod) {
    h.cyl(0.11, 0.11, 0.05, 0, 0.62, L / 2 - 0.25, P.q, s);  // lidar window ring
    h.box(0.5, 0.05, 0.02, 0, 0.22, L / 2 + 0.11, P.ok);      // front light bar
    h.box(0.5, 0.05, 0.02, 0, 0.22, -L / 2 - 0.11, P.trim);   // rear light bar
    h.box(0.2, 0.2, 0.2, W / 2 - 0.25, 0.48, -L / 2 + 0.25, P.trim); // e-stop housing
    h.cyl(0.07, 0.07, 0.06, W / 2 - 0.25, 0.68, -L / 2 + 0.25, P.ok, 6); // e-stop cap (green = running)
  }
}

export function agvCart(THREE, mergeGeometries, lod = 0) { return asset(build, THREE, mergeGeometries, lod); }
