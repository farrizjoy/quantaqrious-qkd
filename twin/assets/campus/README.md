# twin/assets/campus: campus asset modules (simulation visuals)

![All nine assets, LOD0 and LOD1](preview.png)

Owned by tony-claude. Low-poly, instancing-ready geometry for scaling the 3D twin up to a full campus. No protocol maths here.

**API.** Every builder is `fn(THREE, mergeGeometries, lod = 0)` and returns `{ geometry, material: 'vertexColors', lod, triangles, height }`.
- `geometry`: one merged, non-indexed `BufferGeometry` with `position`, `normal`, `color`.
- Material key `vertexColors`: one shared `MeshLambertMaterial({ vertexColors: true })` covers every asset.
- Put one `InstancedMesh` per asset per LOD, and swap LOD0 to LOD1 by distance.
- `index.js` re-exports all of them, plus `CAMPUS_ASSETS` and `buildAllCampusAssets(THREE, mergeGeometries)`, which returns `{ name: [lod0, lod1] }`.
- Like `twin/stations.js`, nothing imports `three`, so pass `THREE` and `mergeGeometries` in.
- Axes: y up, +z front, origin at ground centre unless the table says otherwise. Same scale as stations.js (a car is about 4.6 long).

| Export | File | LOD0 tris | LOD1 tris | Size (x × y × z) | Origin / notes |
|---|---|---|---|---|---|
| `robotArm` | robot-arm.js | 424 | 164 | 2.2 × 5.9 × 4.6 | 6-axis arm, rest pose reaching to +z |
| `agvCart` | agv.js | 324 | 152 | 1.6 × 0.7 × 2.6 | drives along ±z; lidar, status light |
| `carOnCarrier` | car-carrier.js | 428 | 196 | 5.2 × 2.0 × 2.0 | car along x on a skid; sits on conveyor top |
| `conveyorSegment` | conveyor-segment.js | 324 | 84 | 4.0 × 1.2 × 2.8 | tiles every 4 along x; belt top y = 1.0 |
| `cableTray` | cable-tray.js | 216 | 100 | 4.0 × 1.5 × 0.8 | tiles every 4 along x; **origin at tray bottom**, hanger rods up to +1.5 |
| `ceilingLight` | ceiling-light.js | 144 | 52 | 1.6 × 1.2 × 0.3 | **origin at ceiling mount**, hangs down to y ≈ −1.2 |
| `storageRack` | storage-rack.js | 816 | 288 | 6.3 × 5.0 × 1.7 | pallet racking bay, 3 levels |
| `workerFigure` | worker.js | 468 | 184 | 0.7 × 1.9 × 0.4 | standing, faces +z |
| `hallShell` | hall-shell.js | 1,668 | 108 | 60 × 14.5 × 40 | cutaway hall, open trusses every 6 m, roof strip at the back only |

All are within the budget of 2,000 triangles at LOD0 and 300 at LOD1. Palette from CLAUDE.md; vermilion is not used, since it is kept for Eve.

Check: `node <probe> twin/assets/campus/index.js` prints the counts above (any small script that imports the module with three.module.min.js and BufferGeometryUtils.js).

## campusParts (for twin/extras/campus.js)
`campusParts(THREE, mergeGeometries)` returns `{ robotArm, agv, carBody, conveyor, cableTray, light, rack, worker, hallShell }`,
each `{ lod0, lod1 }` BufferGeometry with position/normal/color, lowest point at y = 0, x/z origin at footprint centre.
The hall shell is scaled to 64 x 36 (walls 12 high, trusses to 14.4). hallShell also has `lod2`, a 24-triangle closed block for the full 64-hall view. campusParts shapes each part like the stand-in in twin/extras/campus.js (which fits by largest dimension): AGV long axis on x, conveyor 1.4 x 2.4 (instances sit 1.4 apart), short light pendant, 6 m tray, 8 m rack. Sizes from campusParts (x x y x z, m): robotArm 2.2x5.9x4.6, agv 2.6x0.7x1.6, carBody 5.2x2.0x2.0, conveyor 1.4x1.2x2.4, cableTray 6.0x1.5x0.8, light 1.6x0.3x0.3, rack 8.0x5.0x1.7, worker 0.7x1.9x0.4, hallShell 64x14.4x36. The plain builders (robotArm(), agvCart() ...) are unchanged.

Conveyor, light and cable tray come out of campusParts at their light build for both LODs (84 / 52 / 100 tris), because campus.js places them by the hundred in each hall.

![campusParts placed the way campus.js places them: conveyor at 1.4 m pitch, cars at belt height, AGVs facing travel](fit-preview.png)
