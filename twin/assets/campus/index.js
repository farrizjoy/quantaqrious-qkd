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
