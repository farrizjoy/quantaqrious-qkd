// storage-rack.js: pallet racking bay (simulation visual). Owned by tony-claude.
// ~6 long (x) x 1.2 deep (z) x 5 tall, 3 load levels with pallets and boxes. One cobalt beam level.
import { asset } from './_kit.js';

function build(h, lod) {
  const P = h.P, L = 6, D = 1.2, H = 5, t = 0.1;
  const levels = [0.15, 1.75, 3.35];
  // uprights (4 corners + mid pair) with base plates
  for (const x of (lod ? [-L / 2, L / 2] : [-L / 2, 0, L / 2])) for (const z of [-D / 2, D / 2]) {
    h.box(t, H, t, x, 0, z, P.steel);
    if (!lod) h.box(0.22, 0.04, 0.22, x, 0, z, P.ink);
  }
  // side bracing on the end frames (diagonals)
  if (!lod) for (const x of [-L / 2, L / 2]) {
    for (let i = 0; i < 4; i++) {
      const y0 = 0.3 + i * 1.15, y1 = y0 + 1.15;
      h.beam([x, y0, -D / 2], [x, y1, D / 2], 0.04, P.trim);
    }
  }
  // load beams front and back at each level (+ top tie)
  const beamYs = levels.map((y) => y + 0.0).concat([H - 0.12]);
  beamYs.forEach((y, i) => {
    const col = i === 1 ? P.q : P.steel;
    for (const z of [-D / 2, D / 2]) h.box(L + t, 0.12, 0.08, 0, y, z, col);
  });
  // decks (wire deck) at each level except ground
  if (!lod) for (const y of levels.slice(1)) h.box(L - 0.1, 0.03, D - 0.1, 0, y + 0.12, 0, P.trim);
  // pallets + loads: 2 bays (x -1.5 and +1.5), each 1.2 x 1.0 footprint
  const loads = [
    [P.wall2, 1.0], [P.white, 0.8], [P.slab, 1.1], [P.wall2, 0.7], [P.white, 1.0], [P.slab, 0.9],
  ];
  let k = 0;
  for (const y of levels) {
    for (const bx of [-1.5, 1.5]) {
      const [col, lh] = loads[k++ % loads.length];
      const py = y === levels[0] ? 0 : y + 0.15;
      h.box(1.2, 0.14, 1.0, bx, py, 0, P.trim); // pallet
      if (lod) { h.box(1.1, lh, 0.95, bx, py + 0.14, 0, col); continue; }
      // stack of 4 cartons on the pallet
      for (let ix = 0; ix < 2; ix++) for (let iz = 0; iz < 2; iz++)
        h.box(0.52, lh, 0.44, bx - 0.28 + ix * 0.56, py + 0.14, -0.24 + iz * 0.48, (ix + iz) % 2 ? col : P.wall);
      h.box(0.3, 0.12, 0.02, bx, py + 0.14 + lh * 0.5, 0.49, P.q); // label
    }
  }
  // floor-level protector at the front uprights
  if (!lod) for (const x of [-L / 2, L / 2]) h.box(0.3, 0.4, 0.3, x, 0, D / 2 + 0.2, P.ink);
}

export function storageRack(THREE, mergeGeometries, lod = 0) { return asset(build, THREE, mergeGeometries, lod); }
