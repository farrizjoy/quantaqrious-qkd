// ceiling-light.js: industrial linear LED high-bay fixture on a pendant rod. Simulation visual only.
// ORIGIN AT THE CEILING MOUNT POINT; the fixture hangs DOWN to about y -1.2. Fixture runs along x.
import { asset } from './_kit.js';

function build(h, lod) {
  const P = h.P;
  h.box(0.3, 0.05, 0.3, 0, -0.05, 0, P.steel);                    // ceiling plate
  h.cyl(0.025, 0.025, 0.85, 0, -0.9, 0, P.steel, lod ? 4 : 6);    // pendant rod (y -0.9..-0.05)
  h.box(1.6, 0.14, 0.32, 0, -1.04, 0, P.white);                   // housing
  h.box(1.5, 0.03, 0.26, 0, -1.07, 0, P.glass);                   // diffuser
  if (!lod) {
    h.box(1.62, 0.05, 0.12, 0, -0.9, 0, P.trim);                  // top spine
    h.box(0.4, 0.08, 0.2, 0, -0.85, 0, P.steel);                  // driver box
    for (const s of [-1, 1]) h.box(0.03, 0.18, 0.34, s * 0.81, -1.12, 0, P.trim); // end caps
    for (const s of [-1, 1]) h.box(1.55, 0.06, 0.02, 0, -1.16, s * 0.15, P.trim); // reflector lips
    h.box(1.45, 0.012, 0.2, 0, -1.085, 0, P.white);               // LED strip glow
  }
}

export function ceilingLight(THREE, mergeGeometries, lod = 0) { return asset(build, THREE, mergeGeometries, lod); }
