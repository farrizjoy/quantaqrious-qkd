// layers.js: optional extra OpenStreetMap layers for the same central Chennai bbox (results/osm/, fetched by
// antigravity). Every file is optional: a missing or malformed file is skipped quietly.
// water.json, green.json (polygons/lines), power.json (lines + points), poi.json (typed points), labels.json (names).
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const firstArray = (j) => Array.isArray(j) ? j : [].concat(...Object.values(j || {}).filter(Array.isArray));
const isPair = (q) => Array.isArray(q) && q.length >= 2 && typeof q[0] === 'number';
const ptOf = (f) => isPair(f.p) ? f.p : (typeof f.x === 'number' ? [f.x, f.y] : (Array.isArray(f.p) && isPair(f.p[0]) && f.p.length === 1 ? f.p[0] : null));
const lineOf = (f) => (Array.isArray(f.p) && isPair(f.p[0]) && f.p.length > 1 ? f.p : null);

export async function loadLayers(api) {
  const { THREE, scene, invalidate, camera, controls } = api;
  const get = async (n) => { try { const r = await fetch('results/osm/' + n + '.json', { cache: 'no-store' }); if (!r.ok) return null; return firstArray(await r.json()); } catch (_) { return null; } };
  const made = [];
  const groups = {};
  function polyMesh(feats, color, y) {
    const pos = [];
    for (const f of feats) {
      const p = lineOf(f); if (!p || p.length < 4) continue;
      const q = p.slice(); if (q[0][0] === q[q.length - 1][0] && q[0][1] === q[q.length - 1][1]) q.pop(); else continue;
      let tris; try { tris = THREE.ShapeUtils.triangulateShape(q.map((v) => new THREE.Vector2(v[0], v[1])), []); } catch (_) { continue; }
      for (const [i, j, k] of tris) pos.push(q[i][0], y, -q[i][1], q[j][0], y, -q[j][1], q[k][0], y, -q[k][1]);
    }
    if (!pos.length) return null;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 }));
  }
  function lineMesh(feats, color, y, openOnly) {
    const pos = [];
    for (const f of feats) {
      const p = lineOf(f); if (!p) continue;
      const closed = p.length > 3 && p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1];
      if (openOnly && closed) continue;
      for (let i = 0; i + 1 < p.length; i++) pos.push(p[i][0], y, -p[i][1], p[i + 1][0], y, -p[i + 1][1]);
    }
    if (!pos.length) return null;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color }));
  }
  function add(name, objs, count) {
    const grp = new THREE.Group(); objs.filter(Boolean).forEach((o) => grp.add(o));
    if (!grp.children.length) return; scene.add(grp); groups[name] = grp; made.push(name + ' ' + fmt(count)); toggle(name, grp);
  }
  function toggle(name, grp) {
    const box = document.getElementById('layer-toggles'); if (!box) return;
    const b = document.createElement('button'); b.className = 'on'; b.textContent = name;
    b.onclick = () => { grp.visible = !grp.visible; b.classList.toggle('on', grp.visible); invalidate(); };
    box.append(b); box.hidden = false;
  }

  const [water, green, power, poi, labels] = await Promise.all(['water', 'green', 'power', 'poi', 'labels'].map(get));
  if (water && water.length) add('Water', [polyMesh(water, 0xa9c4f0, 0.3), lineMesh(water, 0x6f95db, 0.4, true)], water.length);
  if (green && green.length) add('Parks', [polyMesh(green, 0xcfe8d4, 0.2), lineMesh(green, 0x9cc9a6, 0.25, true)], green.length);
  if (power && power.length) {
    const pts = power.map(ptOf).filter(Boolean);
    const objs = [lineMesh(power, 0xe0a100, 30, false)];
    if (pts.length) {
      const geo = new THREE.CylinderGeometry(3, 5, 30, 5); geo.translate(0, 15, 0);
      const im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0xe0a100 }), pts.length);
      const m = new THREE.Matrix4(); pts.forEach((p, i) => im.setMatrixAt(i, m.makeTranslation(p[0], 0, -p[1]))); objs.push(im);
    }
    add('Power grid', objs, power.length);
  }
  if (poi && poi.length) {
    const COL = { hospital: 0xc62828, school: 0x1f45d6, station: 0x7a3fd1, bus_stop: 0x12804b, police: 0x111318, fire_station: 0xd9401e, mast: 0xe0a100 };
    const pts = poi.map((f) => ({ p: ptOf(f), t: f.type || f.t || f.k || 'other' })).filter((x) => x.p);
    if (pts.length) {
      const geo = new THREE.OctahedronGeometry(9); geo.translate(0, 26, 0);
      const im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0xffffff }), pts.length);
      const m = new THREE.Matrix4(), c = new THREE.Color();
      pts.forEach((x, i) => { im.setMatrixAt(i, m.makeTranslation(x.p[0], 0, -x.p[1])); im.setColorAt(i, c.setHex(COL[x.t] || 0x5b6170)); });
      add('Places', [im], pts.length);
    }
  }
  if (labels && labels.length) {
    const L = labels.map((f) => ({ p: ptOf(f) || (lineOf(f) && lineOf(f)[Math.floor(lineOf(f).length / 2)]), n: f.name || f.n || f.label })).filter((x) => x.p && x.n).slice(0, 400);
    const grp = [];
    for (const x of L) {
      const cv = document.createElement('canvas'); const ctx = cv.getContext('2d'); if (!ctx || !ctx.measureText) break;
      ctx.font = '600 28px Inter, sans-serif'; const w = Math.ceil(ctx.measureText(String(x.n)).width) + 16; cv.width = w; cv.height = 40;
      ctx.font = '600 28px Inter, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(0, 0, w, 40); ctx.fillStyle = '#111318'; ctx.fillText(String(x.n), 8, 29);
      const tex = new THREE.CanvasTexture(cv); const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
      sp.position.set(x.p[0], 40, -x.p[1]); sp.scale.set(w * 0.9, 36, 1); grp.push(sp);
    }
    if (grp.length) {
      add('Labels', grp, grp.length);
      const lg = groups.Labels, near = () => camera.position.distanceTo(controls.target) < 1800;
      lg.visible = near(); controls.addEventListener('change', () => { const v = near(); if (lg.userData.on !== false && lg.visible !== v) lg.visible = v; });
    }
  }
  invalidate();
  window.__layers = made;
  return made;
}
