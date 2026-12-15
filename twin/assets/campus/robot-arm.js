// robot-arm.js: 6-axis industrial robot arm in a neutral rest pose (campus asset, tony-claude).
// Static geometry; the build Claude can instance it. ~6 tall, white/steel with a cobalt band.
import { asset } from './_kit.js';

function build(h, lod) {
  const P = h.P, s = lod ? 4 : 10, s2 = lod ? 4 : 8;
  // floor plinth + base
  h.box(2.2, 0.3, 2.2, 0, 0, 0, P.steel);
  h.cyl(0.85, 0.95, 0.7, 0, 0.3, 0, P.ink, s);
  // turret
  h.cyl(0.7, 0.75, 0.9, 0, 1.0, 0, P.white, s);
  if (!lod) h.cyl(0.72, 0.72, 0.15, 0, 1.55, 0, P.q, s);    // cobalt band
  // shoulder housing (axis along x)
  h.box(1.2, 0.9, 1.0, 0, 1.9, 0, P.white);
  h.hcyl(0.5, 1.4, 0, 2.4, 0, P.steel, 'x', s2);
  // upper arm: shoulder (0,2.4,0) -> elbow (0,4.6,0.9)
  const sh = [0, 2.4, 0], el = [0, 5.5, 1.0], wr = [0, 5.2, 3.2];
  h.beam(sh, el, 0.65, P.white);
  if (!lod) h.beam([0, 3.6, 0.38], [0, 4.0, 0.51], 0.7, P.q); // cobalt band
  h.hcyl(0.42, 1.0, el[0], el[1], el[2], P.steel, 'x', s2);   // elbow
  // forearm: elbow -> wrist
  h.beam(el, wr, 0.5, P.white);
  if (!lod) h.cyl(0.35, 0.35, 0.5, 0, 5.25, 1.6, P.trim, s2); // forearm motor
  // wrist + tool flange
  h.sphere(0.32, wr[0], wr[1], wr[2], P.steel, s2);
  h.beam(wr, [0, 4.5, 3.3], 0.3, P.steel);
  h.cyl(0.22, 0.22, 0.12, 0, 4.38, 3.3, P.ink, s2);          // flange
  if (!lod) {
    // simple gripper fingers + cable loom
    h.box(0.08, 0.35, 0.2, -0.12, 4.05, 3.3, P.ink);
    h.box(0.08, 0.35, 0.2, 0.12, 4.05, 3.3, P.ink);
    h.pipe([-0.5, 1.9, -0.4], [-0.45, 5.2, 0.7], 0.07, P.ink, 4);
    h.pipe([-0.45, 5.2, 0.7], [-0.3, 5.3, 2.6], 0.06, P.ink, 4);
  }
}

export function robotArm(THREE, mergeGeometries, lod = 0) { return asset(build, THREE, mergeGeometries, lod); }
