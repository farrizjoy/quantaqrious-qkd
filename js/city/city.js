// city.js: central Chennai from real OpenStreetMap data (results/osm/, fetched by antigravity),
// with a simulated QKD fibre network on the major roads. Every link runs real BB84 batches
// (QKD.bb84 from js/qkd.js). Map data © OpenStreetMap contributors, ODbL.
// Optimisations: buildings merged per 500 m tile (1 draw call per tile), 2-level LOD per tile
// (full footprints near, bounding boxes far), three.js frustum culling per tile, render on demand,
// DPR capped at 1.5, roads and rail merged into one LineSegments per class.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { mergeGeometries } from 'three/addons/BufferGeometryUtils.js';

const $ = (id) => document.getElementById(id);
const status = (t) => { const s = $('status'); if (t == null) { s.hidden = true; s.style.display = 'none'; } else { s.hidden = false; s.style.display = ''; s.textContent = t; } };
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const TILE = 500, LOD_FAR = 2600;
const M_LON = 111320 * Math.cos(13.0625 * Math.PI / 180), M_LAT = 110950;

async function getJSON(u) { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); }

async function boot() {
  let meta, B, R, RL;
  try {
    [meta, B, R, RL] = await Promise.all(['meta', 'buildings', 'roads', 'rail'].map((n) => getJSON('results/osm/' + n + '.json?v=0805')));
  } catch (e) {
    status('Map data is loading or not available yet. This page only draws real OpenStreetMap data, so nothing is shown until it arrives.');
    return;
  }
  const canvasTest = document.createElement('canvas');
  if (!(canvasTest.getContext('webgl2') || canvasTest.getContext('webgl'))) {
    status('The 3D city needs WebGL, which this browser does not offer. ' + fmt(B.buildings.length) + ' real buildings are in the data.');
    return;
  }
  status('Building ' + fmt(B.buildings.length) + ' real buildings…');
  await new Promise((r) => setTimeout(r, 30));
  const t0 = performance.now();

  // ---- renderer, scene, camera
  const stage = $('stage');
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
  renderer.setSize(innerWidth, innerHeight);
  renderer.info.autoReset = false;
  stage.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xbcd3ea); // daytime sky
  scene.fog = new THREE.Fog(0xbcd3ea, 6000, 14000);
  const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 5, 30000);
  camera.position.set(1200, 2600, 3600);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(600, 0, 600);
  controls.maxPolarAngle = Math.PI * 0.47;
  controls.minDistance = 80; controls.maxDistance = 14000;
  controls.update();
  const hemi = new THREE.HemisphereLight(0xe8f0ff, 0x6b6a55, 1.5); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(-0.5, 1, 0.35); scene.add(sun);

  // ground
  const [s, w, n, e] = meta.bbox;
  const gw = (e - w) * M_LON, gh = (n - s) * M_LAT;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(gw + 400, gh + 400), new THREE.MeshLambertMaterial({ color: 0x8a8768 })); // dusty urban ground with a little green
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.5; scene.add(ground);

  const TYPE = { residential: 0xe8dcc8, house: 0xe8dcc8, apartments: 0xdfd0b6, commercial: 0xc9d4f4, retail: 0xc9d4f4, office: 0xb8c6f0, industrial: 0xd4cbd8, warehouse: 0xd4cbd8, school: 0xcfe3d4, university: 0xcfe3d4, college: 0xcfe3d4, hospital: 0xf2cfcf, religious: 0xf0e0b0, temple: 0xf0e0b0, church: 0xf0e0b0, mosque: 0xf0e0b0, government: 0xd8dde8, train_station: 0xd9cdf2 };
  let typed = 0;
  function tint(b, h) { const t = b.t && TYPE[b.t]; if (t) { typed++; tmp.setHex(t).lerp(colB, Math.min(0.5, (h - 3) / 80)); } else tmp.copy(colA).lerp(colB, Math.min(1, (h - 3) / 40)); }
  // ---- buildings, bucketed into tiles
  const tiles = new Map();
  const colA = new THREE.Color(0xdde2ec), colB = new THREE.Color(0x9fb0e6), tmp = new THREE.Color();
  let triTotal = 0;
  for (const b of B.buildings) {
    const p = b.p; if (!p || p.length < 4) continue;
    let cx = 0, cy = 0; for (const q of p) { cx += q[0]; cy += q[1]; } cx /= p.length; cy /= p.length;
    const key = Math.floor(cx / TILE) + ',' + Math.floor(cy / TILE);
    let t = tiles.get(key); if (!t) tiles.set(key, t = { list: [], cx: (Math.floor(cx / TILE) + 0.5) * TILE, cy: (Math.floor(cy / TILE) + 0.5) * TILE });
    t.list.push(b);
  }
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  // optional detailed-building kit (js/city/buildings.js): roofs, windows, floors near the camera
  let kit = null;
  try { const m = await import('./buildings.js?v=0805'); kit = m.makeBuildingKit(THREE); } catch (e) { console.warn('detailed buildings off', e); kit = null; }
  let detailTris = 0;
  let drawableTiles = 0;
  for (const t of tiles.values()) {
    const full = [], box = [];
    for (const b of t.list) { full.push(prism(b)); box.push(boxOf(b)); }
    const gFull = concat(full), gBox = concat(box);
    triTotal += gFull.getAttribute('position').count / 3;
    const lod = new THREE.LOD();
    let gDet = null;
    if (kit) { try { gDet = kit.detail(t.list); } catch (e) { console.warn('detail tile failed', e); gDet = null; } }
    if (gDet) { detailTris += gDet.getAttribute('position').count / 3; lod.addLevel(new THREE.Mesh(gDet, kit.material), 0); lod.addLevel(new THREE.Mesh(gFull, mat), kit.near || 900); }
    else lod.addLevel(new THREE.Mesh(gFull, mat), 0);
    lod.addLevel(new THREE.Mesh(gBox, mat), LOD_FAR);
    lod.position.set(0, 0, 0);
    // LOD distance is measured from the object's position, so place it at the tile centre
    for (const lv of lod.levels) { lv.object.geometry.translate(-t.cx, 0, t.cy); lv.object.geometry.computeBoundingSphere(); }
    lod.position.set(t.cx, 0, -t.cy);
    scene.add(lod); drawableTiles++;
  }

  function prism(b) {
    const h = Math.max(3, b.h || 6), p = b.p.slice();
    if (p[0][0] === p[p.length - 1][0] && p[0][1] === p[p.length - 1][1]) p.pop();
    tint(b, h);
    const pos = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i], c = p[(i + 1) % p.length];
      pos.push(a[0], 0, -a[1], c[0], 0, -c[1], c[0], h, -c[1], a[0], 0, -a[1], c[0], h, -c[1], a[0], h, -a[1]);
    }
    const v2 = p.map((q) => new THREE.Vector2(q[0], q[1]));
    let tris = [];
    try { tris = THREE.ShapeUtils.triangulateShape(v2, []); } catch (_) { tris = []; }
    for (const [i, j, k] of tris) pos.push(p[i][0], h, -p[i][1], p[k][0], h, -p[k][1], p[j][0], h, -p[j][1]);
    return pack(pos);
  }
  function boxOf(b) {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const q of b.p) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
    const h = Math.max(3, b.h || 6);
    tint(b, h);
    const g = new THREE.BoxGeometry(x1 - x0, h, y1 - y0, 1, 1, 1).toNonIndexed();
    g.deleteAttribute('uv');
    g.translate((x0 + x1) / 2, h / 2, -(y0 + y1) / 2);
    const c = new Float32Array(g.getAttribute('position').count * 3);
    for (let i = 0; i < c.length; i += 3) { c[i] = tmp.r; c[i + 1] = tmp.g; c[i + 2] = tmp.b; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return g;
  }
  function pack(pos) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const c = new Float32Array(pos.length);
    for (let i = 0; i < c.length; i += 3) { c[i] = tmp.r; c[i + 1] = tmp.g; c[i + 2] = tmp.b; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.computeVertexNormals();
    return g;
  }
  function concat(list) {
    const g = mergeGeometries(list, false);
    for (const x of list) x.dispose();
    return g;
  }

  // ---- roads and rail
  const ROADCOL = { trunk: 0x8a90a0, primary: 0x8a90a0, secondary: 0xa6acba, tertiary: 0xbfc4d0, residential: 0xd3d8e2 };
  const byKind = {};
  for (const r of R.roads) (byKind[r.k] = byKind[r.k] || []).push(r.p);
  let roads3dOk = false;
  try {
    const rm = await import('./roads3d.js?v=0805');
    const sig = await fetch('results/osm/signals.json?v=0805').then((r) => r.ok ? r.json() : { signals: [] }).catch(() => ({ signals: [] }));
    const roads3d = rm.buildRoads(THREE, R.roads, sig.signals || []);
    scene.add(roads3d); roads3dOk = true; window.__roads3d = roads3d.userData.stats;
  } catch (e) { console.warn('3d roads off', e); }
  for (const k in byKind) { const ls = lines(byKind[k], ROADCOL[k] || 0xd3d8e2, 0.6); if (roads3dOk) ls.visible = false; scene.add(ls); }
  // real rail networks from OSM: Chennai Metro (subway) and suburban/MRTS rail, each its own colour
  const metro = RL.rail.filter((r) => r.k === 'subway'), sub = RL.rail.filter((r) => r.k !== 'subway');
  scene.add(lines(sub.map((r) => r.p), 0x5b6170, 1.2));
  scene.add(lines(metro.map((r) => r.p), 0x7a3fd1, 2.0));
  { const tube = []; for (const r of metro) for (let i = 0; i + 1 < r.p.length; i++) { const a = r.p[i], b = r.p[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; const g = new THREE.BoxGeometry(l, 5, 9); g.rotateY(Math.atan2(dy, dx)); g.translate((a[0] + b[0]) / 2, 3, -(a[1] + b[1]) / 2); g.deleteAttribute('uv'); tube.push(g); }
    if (tube.length) scene.add(new THREE.Mesh(mergeGeometries(tube), new THREE.MeshLambertMaterial({ color: 0x7a3fd1 }))); }
  window.__railCounts = { metro: metro.length, suburban: sub.length };
  function lines(polys, color, y) {
    const pos = [];
    for (const p of polys) for (let i = 0; i + 1 < p.length; i++) pos.push(p[i][0], y, -p[i][1], p[i + 1][0], y, -p[i + 1][1]);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color }));
  }

  // ---- QKD network on major roads: nodes = snapped way endpoints, contract degree-2 nodes
  const net = buildNetwork(R.roads.filter((r) => r.k === 'primary' || r.k === 'secondary' || r.k === 'trunk'));
  const netGroup = new THREE.Group(); scene.add(netGroup);
  const COL_OK = new THREE.Color(0x1f45d6), COL_WARN = new THREE.Color(0xd99a1e), COL_BAD = new THREE.Color(0xc62828), COL_EVE = new THREE.Color(0xd9401e), COL_ROUTE = new THREE.Color(0x12804b);
  // all fibres in one LineSegments with per-vertex colour
  const fpos = [], fseg = [];
  net.links.forEach((L, li) => { for (let i = 0; i + 1 < L.pts.length; i++) { fpos.push(L.pts[i][0], 4, -L.pts[i][1], L.pts[i + 1][0], 4, -L.pts[i + 1][1]); fseg.push(li); } });
  const fg = new THREE.BufferGeometry();
  fg.setAttribute('position', new THREE.Float32BufferAttribute(fpos, 3));
  const fcol = new Float32Array(fpos.length); fg.setAttribute('color', new THREE.BufferAttribute(fcol, 3));
  const fibres = new THREE.LineSegments(fg, new THREE.LineBasicMaterial({ vertexColors: true }));
  netGroup.add(fibres);
  // relays: one InstancedMesh
  const relayGeo = new THREE.CylinderGeometry(14, 14, 40, 8); relayGeo.translate(0, 20, 0);
  const relays = new THREE.InstancedMesh(relayGeo, new THREE.MeshLambertMaterial({ color: 0x1f45d6 }), net.nodes.length);
  const mtx = new THREE.Matrix4();
  net.nodes.forEach((nd, i) => { mtx.makeTranslation(nd.x, 0, -nd.y); relays.setMatrixAt(i, mtx); });
  netGroup.add(relays);
  // route tube (rebuilt on reroute)
  let routeMesh = null;
  const routeMat = new THREE.MeshBasicMaterial({ color: 0x12804b });

  // endpoints: Egmore and Mylapore, snapped to nearest relay
  const ll = (lat, lon) => ({ x: (lon - (w + e) / 2) * M_LON, y: (lat - (s + n) / 2) * M_LAT });
  const A = nearest(ll(13.0732, 80.2609)), Z = nearest(ll(13.0339, 80.2676));
  function nearest(p) { let bi = 0, bd = 1e18; net.nodes.forEach((nd, i) => { const d = (nd.x - p.x) ** 2 + (nd.y - p.y) ** 2; if (nd.deg > 0 && d < bd) { bd = d; bi = i; } }); return bi; }
  const endMarks = new THREE.InstancedMesh(new THREE.ConeGeometry(40, 120, 12).translate(0, 60, 0), new THREE.MeshLambertMaterial({ color: 0x12804b }), 2);
  [A, Z].forEach((ni, k) => { mtx.makeTranslation(net.nodes[ni].x, 40, -net.nodes[ni].y); endMarks.setMatrixAt(k, mtx); });
  netGroup.add(endMarks);

  // ---- live BB84 on every link, in batches
  const Q = window.QKD;
  const liveApi = { onKey() {} };
  const L = net.links;
  const st = L.map((x) => ({ qber: 0, state: 'ok', eve: false, sent: 0, sifted: 0, km: x.len / 1000 }));
  let photons = 0, cursor = 0, seed = 2026, route = [];
  const BATCH = 256, PER_TICK = Math.min(160, Math.max(12, Math.ceil(L.length / 12)));
  function runLink(i) {
      const s2 = st[i];
      const noise = Math.min(0.08, 0.008 + 0.0015 * s2.km); // simple per-km optical error in this simulation
      const r = Q.bb84({ n: BATCH, eve: s2.eve ? 1 : 0, noise, seed: seed++ });
      photons += BATCH; s2.sent += BATCH; s2.sifted += r.sifted;
      s2.qber = s2.qber ? 0.6 * s2.qber + 0.4 * r.qber : r.qber;
      s2.state = s2.qber > 0.11 ? 'abort' : s2.qber > 0.07 ? 'warn' : 'ok';
      if (s2.state !== 'abort' && r.qber < 0.11) { const q = r.qber, h = q > 0 ? -q * Math.log2(q) - (1 - q) * Math.log2(1 - q) : 0; liveApi.onKey(Math.max(0, r.sifted * 0.75 * (1 - 2 * h))); }
  }
  function tick() {
    st.forEach((s2, i) => { if (s2.eve) runLink(i); }); // tapped fibres are checked every tick
    for (let k = 0; k < PER_TICK && L.length; k++) runLink(cursor++ % L.length);
    paint(); reroute(); readNet(); invalidate();
  }
  function paint() {
    let v = 0;
    for (let si = 0; si < fseg.length; si++) {
      const s2 = st[fseg[si]], onRoute = routeSet.has(fseg[si]);
      const c = s2.eve ? COL_EVE : s2.state === 'abort' ? COL_BAD : s2.state === 'warn' ? COL_WARN : onRoute ? COL_ROUTE : COL_OK;
      for (let k = 0; k < 2; k++) { fcol[v++] = c.r; fcol[v++] = c.g; fcol[v++] = c.b; }
    }
    fg.getAttribute('color').needsUpdate = true;
  }
  let routeSet = new Set(), routeKey = '';
  function reroute() {
    // Dijkstra over links that are not aborted
    const N = net.nodes.length, dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), done = new Uint8Array(N);
    dist[A] = 0;
    for (;;) {
      let u = -1, bd = Infinity; for (let i = 0; i < N; i++) if (!done[i] && dist[i] < bd) { bd = dist[i]; u = i; }
      if (u < 0 || u === Z) break; done[u] = 1;
      for (const li of net.adj[u]) { if (st[li].state === 'abort' || st[li].eve) continue; const l = L[li], v2 = l.a === u ? l.b : l.a, d = dist[u] + l.len; if (d < dist[v2]) { dist[v2] = d; prev[v2] = li; } }
    }
    const path = []; let km = 0;
    if (isFinite(dist[Z])) { let u = Z; while (u !== A) { const li = prev[u]; path.push(li); km += L[li].len; u = L[li].a === u ? L[li].b : L[li].a; } }
    route = path; routeSet = new Set(path);
    const key = path.join(',');
    $('n-rt').textContent = path.length ? path.length + ' hops, ' + (km / 1000).toFixed(1) + ' km' : 'no secure route';
    $('n-rt').className = path.length ? 'ok' : 'bad';
    if (key === routeKey) return; routeKey = key;
    if (routeMesh) { netGroup.remove(routeMesh); routeMesh.geometry.dispose(); routeMesh = null; }
    if (!path.length) return;
    const parts = [];
    for (const li of path) { const p = L[li].pts; for (let i = 0; i + 1 < p.length; i++) parts.push(seg(p[i], p[i + 1])); }
    routeMesh = new THREE.Mesh(mergeGeometries(parts), routeMat); netGroup.add(routeMesh);
    for (const g of parts) g.dispose();
  }
  function seg(a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
    const g = new THREE.BoxGeometry(len, 6, 10);
    g.rotateY(Math.atan2(dy, dx)); g.translate((a[0] + b[0]) / 2, 9, -(a[1] + b[1]) / 2);
    g.deleteAttribute('uv'); g.deleteAttribute('normal');
    return g;
  }
  function readNet() {
    let ok = 0, ab = 0; for (const s2 of st) { if (s2.state === 'abort') ab++; else ok++; }
    $('n-p').textContent = fmt(photons); $('n-ok').textContent = fmt(ok); $('n-ab').textContent = fmt(ab);
  }

  // ---- click a fibre to place Eve
  const ray = new THREE.Raycaster(); ray.params.Line.threshold = 30;
  const mouse = new THREE.Vector2(); let downAt = null;
  renderer.domElement.addEventListener('pointerdown', (ev) => { downAt = [ev.clientX, ev.clientY]; });
  renderer.domElement.addEventListener('pointerup', (ev) => {
    if (!downAt || Math.hypot(ev.clientX - downAt[0], ev.clientY - downAt[1]) > 5) return;
    mouse.set(ev.clientX / innerWidth * 2 - 1, -ev.clientY / innerHeight * 2 + 1);
    ray.setFromCamera(mouse, camera);
    ray.params.Line.threshold = Math.max(15, camera.position.distanceTo(controls.target) / 120);
    const hit = ray.intersectObject(fibres)[0];
    if (!hit) return;
    const li = fseg[Math.floor(hit.index / 2)];
    st[li].eve = !st[li].eve; st[li].qber = 0;
    $('n-msg').textContent = st[li].eve ? 'Eve is on a ' + st[li].km.toFixed(1) + ' km fibre. Watch its QBER climb past 11% and the route move.' : 'Eve removed from that fibre.';
    tick();
  });
  $('b-clear').onclick = () => { st.forEach((s2) => { s2.eve = false; s2.qber = 0; }); tick(); };
  $('b-net').onclick = (ev) => { netGroup.visible = !netGroup.visible; ev.target.classList.toggle('on', netGroup.visible); ev.target.textContent = netGroup.visible ? 'Fibres on' : 'Fibres off'; invalidate(); };

  // ---- render on demand + measured readout
  let need = true; const frames = []; let trafficApi = null;
  function invalidate() { need = true; }
  controls.addEventListener('change', invalidate);
  addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); invalidate(); });
  function loop(now) {
    requestAnimationFrame(loop);
    if (document.hidden || !need) return;
    need = false;
    renderer.info.reset();
    renderer.render(scene, camera);
    frames.push(now); while (frames.length && now - frames[0] > 1000) frames.shift();
    $('r-dc').textContent = fmt(renderer.info.render.calls);
    $('r-td').textContent = fmt(renderer.info.render.triangles);
    if (frames.length > 5) $('r-fps').textContent = fmt(frames.length);
  }
  const buildMs = performance.now() - t0;
  $('r-b').textContent = fmt(B.buildings.length);
  $('r-r').textContent = fmt(R.roads.length) + ' / ' + fmt(RL.rail.length);
  $('r-t').textContent = fmt(triTotal + detailTris) + (detailTris ? ' (' + fmt(detailTris) + ' detailed)' : '');
  $('r-bt').textContent = (buildMs / 1000).toFixed(1) + ' s';
  $('n-r').textContent = fmt(net.nodes.filter((x) => x.deg > 0).length);
  $('n-l').textContent = fmt(L.length);
  window.__city = { tiles: drawableTiles, triTotal, nodes: net.nodes.length, links: L.length, buildMs, renderer, st };
  status(null);
  ['readout', 'net', 'qaoa'].forEach((id) => { $(id).hidden = false; });
  tick(); setInterval(tick, 300);
  requestAnimationFrame(loop);
  loadQaoa();
  import('./traffic.js?v=0805').then((m) => { trafficApi = m.startTraffic({ THREE, scene, invalidate, roads: R.roads, net, camera, controls, renderer, ll }); }).catch((e) => console.warn('traffic off', e));
  import('./layers.js?v=0805').then((m) => m.loadLayers({ THREE, scene, invalidate, camera, controls })).catch((e) => console.warn('extra layers off', e));
  import('./live.js?v=0805').then((m) => { Object.assign(liveApi, { THREE, scene, Q, invalidate, ll, hemi, sun, camera, controls, renderer, bbox: meta.bbox }); m.startLive(liveApi); }).catch((e) => console.warn('live feeds off', e));
}

function buildNetwork(ways) {
  const SNAP = 25, key = (p) => Math.round(p[0] / SNAP) + ',' + Math.round(p[1] / SNAP);
  const ids = new Map(), nodes = [], edges = [];
  const id = (p) => { const k = key(p); let i = ids.get(k); if (i == null) { i = nodes.length; ids.set(k, i); nodes.push({ x: p[0], y: p[1], deg: 0 }); } return i; };
  // also split ways at shared interior vertices (OSM junctions)
  const count = new Map();
  for (const w of ways) for (const p of w.p) { const k = key(p); count.set(k, (count.get(k) || 0) + 1); }
  for (const w of ways) {
    let start = 0;
    for (let i = 1; i < w.p.length; i++) {
      if (i === w.p.length - 1 || count.get(key(w.p[i])) > 1) {
        const pts = w.p.slice(start, i + 1); edges.push({ a: id(pts[0]), b: id(pts[pts.length - 1]), pts }); start = i;
      }
    }
  }
  const len = (pts) => { let s = 0; for (let i = 0; i + 1 < pts.length; i++) s += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); return s; };
  // contract degree-2 nodes into longer fibres
  let E = edges.filter((x) => x.a !== x.b);
  const adjOf = () => { const adj = nodes.map(() => []); E.forEach((x, i) => { adj[x.a].push(i); adj[x.b].push(i); }); return adj; };
  let adj = adjOf(), dead = new Uint8Array(E.length);
  for (let v = 0; v < nodes.length; v++) {
    const inc = adj[v].filter((i) => !dead[i]);
    if (inc.length !== 2) continue;
    const [i, j] = inc, a = E[i], b = E[j];
    const pa = a.b === v ? a.pts : a.pts.slice().reverse(); const ua = a.a === v ? a.b : a.a;
    const pb = b.a === v ? b.pts : b.pts.slice().reverse(); const ub = b.a === v ? b.b : b.a;
    if (ua === ub) continue;
    const m = { a: ua, b: ub, pts: pa.concat(pb.slice(1)) };
    dead[i] = dead[j] = 1; E.push(m); dead = growTo(dead, E.length);
    adj[ua] = adj[ua].filter((k) => k !== i && k !== j).concat(E.length - 1);
    adj[ub] = adj[ub].filter((k) => k !== i && k !== j).concat(E.length - 1);
    adj[v] = [];
  }
  E = E.filter((_, i) => !dead[i]).filter((x) => x.a !== x.b);
  // drop very short stubs under 40 m that end in a dead end
  // keep the largest connected component
  adj = adjOf();
  const comp = new Int32Array(nodes.length).fill(-1); let best = -1, bestSize = 0, c = 0;
  for (let s0 = 0; s0 < nodes.length; s0++) {
    if (comp[s0] >= 0 || !adj[s0].length) continue;
    const stack = [s0]; comp[s0] = c; let size = 0;
    while (stack.length) { const u = stack.pop(); size++; for (const i of adj[u]) { const v = E[i].a === u ? E[i].b : E[i].a; if (comp[v] < 0) { comp[v] = c; stack.push(v); } } }
    if (size > bestSize) { bestSize = size; best = c; } c++;
  }
  E = E.filter((x) => comp[x.a] === best);
  // reindex nodes
  const map = new Map(), N2 = [];
  const ni = (i) => { if (!map.has(i)) { map.set(i, N2.length); N2.push({ x: nodes[i].x, y: nodes[i].y, deg: 0 }); } return map.get(i); };
  const links = E.map((x) => { const l = { a: ni(x.a), b: ni(x.b), pts: x.pts, len: len(x.pts) }; N2[l.a].deg++; N2[l.b].deg++; return l; });
  const adj2 = N2.map(() => []); links.forEach((l, i) => { adj2[l.a].push(i); adj2[l.b].push(i); });
  return { nodes: N2, links, adj: adj2 };
}
function growTo(arr, n) { if (arr.length >= n) return arr; const a = new Uint8Array(n * 2); a.set(arr); return a; }

async function loadQaoa() {
  const body = $('q-body');
  try {
    const q = await getJSON('results/quantum_opt/qaoa.json');
    const bf = q.brute_force || {};
    body.innerHTML = '';
    const add = (t, b) => { const d = document.createElement('div'); d.className = 'row'; const s = document.createElement('span'); s.textContent = t; const v = document.createElement('b'); v.textContent = b; d.append(s, v); body.append(d); };
    add('Candidate junctions', String(q.graph && q.graph.n_nodes));
    add('Qubits', String(q.qubit_count));
    add('QAOA best pick', String(q.best_bitstring));
    add('Exact (brute force) pick', String(bf.best_bitstring));
    add('Approximation ratio', Number(q.approximation_ratio).toFixed(3));
    const note = document.createElement('p'); note.className = 'muted'; note.textContent = String(q.no_speedup_note || 'No quantum speedup is claimed.'); body.append(note);
  } catch (_) { body.textContent = 'The QAOA results are not available.'; }
}

boot().catch((e) => { console.error(e); status('The city view could not start: ' + e.message); });
