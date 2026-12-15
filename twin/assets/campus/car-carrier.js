// car-carrier.js: car body on a conveyor skid/carrier (campus asset, tony-claude). Car ~4.6 long along x.
import { asset } from './_kit.js';

function build(h, lod) {
  const P = h.P, s = lod ? 4 : 8;
  // carrier / skid: two runners on x, cross members, four support posts
  h.box(5.2, 0.18, 0.25, 0, 0, -0.9, P.steel);
  h.box(5.2, 0.18, 0.25, 0, 0, 0.9, P.steel);
  for (const x of lod ? [-2, 2] : [-2.3, -0.8, 0.8, 2.3]) h.box(0.25, 0.14, 2.05, x, 0.18, 0, P.ink);
  for (const x of [-1.6, 1.6]) for (const z of [-0.75, 0.75]) h.box(0.18, 0.35, 0.18, x, 0.32, z, P.trim);
  // car body
  const y0 = 0.67;
  h.box(4.6, 0.75, 1.9, 0, y0, 0, P.white);                 // lower body
  h.box(2.3, 0.6, 1.75, -0.25, y0 + 0.75, 0, P.white);      // cabin
  h.box(2.32, 0.4, 1.77, -0.25, y0 + 0.85, 0, P.glass);     // glass band
  if (!lod) {
    h.box(0.9, 0.2, 1.8, 1.55, y0 + 0.75, 0, P.wall2);       // bonnet slope hint
    h.box(0.12, 0.25, 1.6, 2.32, y0 + 0.3, 0, P.trim);      // front grille
    h.box(0.12, 0.2, 1.6, -2.32, y0 + 0.35, 0, P.trim);     // rear panel
    h.box(4.62, 0.06, 1.92, 0, y0 + 0.4, 0, P.wall2);        // shoulder line
  }
  // wheels (axis along z)
  for (const x of [-1.5, 1.5]) for (const z of [-0.88, 0.88]) {
    h.hcyl(0.38, 0.25, x, y0, z, P.ink, 'z', s);
    if (!lod) h.hcyl(0.2, 0.27, x, y0, z, P.trim, 'z', 6);
  }
}

export function carOnCarrier(THREE, mergeGeometries, lod = 0) { return asset(build, THREE, mergeGeometries, lod); }
