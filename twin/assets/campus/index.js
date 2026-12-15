// twin/assets/campus/index.js: campus asset modules for the QKD factory twin (owned by tony-claude).
// Every builder has the signature  fn(THREE, mergeGeometries, lod = 0)  and returns
//   { geometry, material: 'vertexColors', lod, triangles, height }
// geometry: ONE merged, non-indexed BufferGeometry (position, normal, color). Use a single shared
// MeshLambertMaterial({ vertexColors: true }) for all of them and an InstancedMesh per asset + LOD.
// lod 0 = near (< ~2k tris), lod 1 = far (< 300 tris). y up, +z front, same scale as twin/stations.js.
// No imports of 'three' here: pass THREE and mergeGeometries in, as with stations.js.
export { robotArm } from './robot-arm.js';
export { agvCart } from './agv.js';
export { carOnCarrier } from './car-carrier.js';
export { conveyorSegment } from './conveyor-segment.js';
export { cableTray } from './cable-tray.js';
export { ceilingLight } from './ceiling-light.js';
export { storageRack } from './storage-rack.js';
export { workerFigure } from './worker.js';
export { hallShell } from './hall-shell.js';

import { robotArm } from './robot-arm.js';
import { agvCart } from './agv.js';
import { carOnCarrier } from './car-carrier.js';
import { conveyorSegment } from './conveyor-segment.js';
import { cableTray } from './cable-tray.js';
import { ceilingLight } from './ceiling-light.js';
import { storageRack } from './storage-rack.js';
import { workerFigure } from './worker.js';
import { hallShell } from './hall-shell.js';

export const CAMPUS_ASSETS = { robotArm, agvCart, carOnCarrier, conveyorSegment, cableTray, ceilingLight, storageRack, workerFigure, hallShell };

// Convenience: build both LODs of every asset once. Returns { name: [lod0, lod1] }.
export function buildAllCampusAssets(THREE, mergeGeometries) {
  const out = {};
  for (const [name, fn] of Object.entries(CAMPUS_ASSETS)) out[name] = [fn(THREE, mergeGeometries, 0), fn(THREE, mergeGeometries, 1)];
  return out;
}

// campusParts: the shape twin/extras/campus.js asks for (board, 11:57).
// Returns { robotArm:{lod0,lod1}, agv, carBody, conveyor, cableTray, light, rack, worker, hallShell },
// each lod a BufferGeometry with position/normal/color. Every part is moved so its lowest point
// sits at y = 0 (origin = ground centre of its footprint); x/z origins are unchanged.
// The hall shell is resized to 64 (x) x 36 (z) x 12 high to match the campus layout.
const PART_MAP = {
  robotArm: robotArm, agv: agvCart, carBody: carOnCarrier, conveyor: conveyorSegment,
  cableTray: cableTray, light: ceilingLight, rack: storageRack, worker: workerFigure, hallShell: hallShell,
};
// Shape each part like the stand-in campus.js swaps it for, because campus.js fits by the largest
// dimension only: AGV long axis on x (it drives along +x at yaw 0), conveyor 1.4 long on x (instances
// sit 1.4 apart, so a longer piece would overlap and flicker), short light pendant, 6 m tray, 8 m rack.
const ADAPT = {
  hallShell: (g) => g.scale(64 / 60, 1, 36 / 40),
  agv: (g) => g.rotateY(Math.PI / 2),
  conveyor: (g) => g.scale(1.4 / 4.0, 1, 2.4 / 2.8),
  light: (g) => g.scale(1, 0.25, 1),
  cableTray: (g) => g.scale(1.5, 1, 1),
  rack: (g) => g.scale(8 / 6.3, 1, 1),
};
// Parts campus.js places in the hundreds per hall (120 conveyor pieces, 40 lights, 20 tray runs) use
// the light build for both LODs: 84 / 52 / 100 tris instead of 324 / 144 / 216, close to the stand-ins.
const DENSE = new Set(['conveyor', 'light', 'cableTray']);
export function campusParts(THREE, mergeGeometries) {
  const out = {};
  for (const [key, fn] of Object.entries(PART_MAP)) {
    const pair = {};
    for (const lod of [0, 1]) {
      const g = fn(THREE, mergeGeometries, DENSE.has(key) ? 1 : lod).geometry;
      ADAPT[key]?.(g);
      g.computeBoundingBox();
      const minY = g.boundingBox.min.y;
      if (Math.abs(minY) > 1e-6) g.translate(0, -minY, 0);
      g.computeBoundingBox();
      g.computeBoundingSphere();
      pair['lod' + lod] = g;
    }
    if (key === 'hallShell') {
      // extra far LOD (24 tris) for the full campus view: a closed block, same footprint
      const g = fn(THREE, mergeGeometries, 2).geometry;
      g.scale(64 / 60, 1, 36 / 40);
      g.computeBoundingBox(); g.translate(0, -g.boundingBox.min.y, 0);
      g.computeBoundingBox(); g.computeBoundingSphere();
      pair.lod2 = g;
    }
    out[key] = pair;
  }
  return out;
}
