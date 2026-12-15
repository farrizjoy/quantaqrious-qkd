// campus-layout.js: deterministic layout for the scaled-up campus (simulation visual).
// Shared by campus.js (buildings, machines) and campusnet.js (QKD fibre network).
// The original plant sits inside the fence |x| < 204, |z| < 146. The campus grows north (negative z).

export const LEVELS = [
  { id: 'plant', label: 'Plant only', halls: 0 },
  { id: 'one', label: '1 hall', halls: 1 },
  { id: 'ten', label: '10 halls', halls: 10 },
  { id: 'full', label: 'Full campus (64 halls)', halls: 64 },
];
export const HALL = { w: 64, d: 36, h: 12 };            // hall footprint (x by z) and wall height
const COLS = 8, SX = 86, SZ = 60, Z0 = -215;             // grid columns, pitch, first row centre z

/** Halls for a level: [{ index, id, x, z, w, d, h, row, col }] filled row by row from the plant outwards. */
export function hallsFor(levelId) {
  const L = LEVELS.find((l) => l.id === levelId) || LEVELS[0];
  const out = [];
  for (let i = 0; i < L.halls; i++) {
    const row = Math.floor(i / COLS), col = i % COLS;
    // centre each row: columns run -3.5 .. 3.5 pitches
    out.push({ index: i, id: 'H' + (i + 1), x: (col - (COLS - 1) / 2) * SX, z: Z0 - row * SZ, w: HALL.w, d: HALL.d, h: HALL.h, row, col });
  }
  return out;
}

/** Trusted relay nodes: one at the west end of each hall row, plus one at the plant's north gate. */
export function relaysFor(levelId) {
  const halls = hallsFor(levelId);
  if (!halls.length) return [];
  const rows = [...new Set(halls.map((h) => h.row))];
  const out = [{ id: 'RG', x: 0, z: -170, kind: 'gate' }];
  for (const r of rows) out.push({ id: 'R' + (r + 1), x: -((COLS - 1) / 2) * SX - 62, z: Z0 - r * SZ, kind: 'row', row: r });
  return out;
}

/**
 * Fibre links: each hall connects to its west neighbour (the first hall in a row to the row relay),
 * row relays chain north-south, and the first row relay connects to the plant gate relay (RG),
 * which connects to the Body Shop (0, -95) of the original plant. lengthKm is the straight-line
 * distance at 1 world unit = 10 m (scene units are metres x 0.1 for the campus scale).
 */
export function linksFor(levelId) {
  const halls = hallsFor(levelId), relays = relaysFor(levelId);
  if (!halls.length) return [];
  const node = {};
  for (const h of halls) node[h.id] = { x: h.x - h.w / 2 - 2, z: h.z };
  for (const r of relays) node[r.id] = { x: r.x, z: r.z };
  node.BODY = { x: 0, z: -118 };
  const out = [];
  const add = (a, b) => {
    const A = node[a], B = node[b];
    out.push({ index: out.length, id: 'C' + (out.length + 1), from: a, to: b, a: { x: A.x, z: A.z }, b: { x: B.x, z: B.z }, lengthKm: Math.max(0.1, Math.hypot(A.x - B.x, A.z - B.z) * 0.01) });
  };
  add('BODY', 'RG');
  const rowsSeen = new Set();
  for (const h of halls) {
    if (!rowsSeen.has(h.row)) { rowsSeen.add(h.row); add('R' + (h.row + 1), h.id); }
    else add(halls[h.index - 1].id, h.id);
  }
  const rowIds = relays.filter((r) => r.kind === 'row').map((r) => r.id);
  add('RG', rowIds[0]);
  for (let i = 1; i < rowIds.length; i++) add(rowIds[i - 1], rowIds[i]);
  return out;
}

/** Bounding box of everything for a level (for camera framing and fog): { x0, x1, z0, z1 }. */
export function boundsFor(levelId) {
  const halls = hallsFor(levelId);
  let x0 = -210, x1 = 210, z0 = -150, z1 = 150;
  for (const h of halls) { x0 = Math.min(x0, h.x - h.w / 2 - 70); x1 = Math.max(x1, h.x + h.w / 2 + 10); z0 = Math.min(z0, h.z - h.d / 2 - 10); }
  return { x0, x1, z0, z1 };
}
