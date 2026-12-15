// twin/extras/screens.js: screens for the QKD factory twin (simulation).
// 1. Control Room video wall: per-link QBER bar with the 11% abort line, QBER, status word, key pool bits,
//    secret key rate, Eve tag, and the current secure route.
// 2. Final Assembly andon board: are commands arriving over a secure route, plus total secret bits distilled.
// 3. Three desk monitors in the control room that mirror the video wall texture (no extra canvas).
// Every number shown comes from the link state the twin passes in; nothing is invented.
// Canvases redraw only on link state changes, at most 5 times a second. 5 draw calls, no lights, no shadows.

export function install(api) {
  const THREE = api.THREE;
  const HEAD = `"Space Grotesk", ${api.FONT}`, BODY = api.FONT, MONO = '"JetBrains Mono", ui-monospace, monospace';
  const C = {
    face: '#111318', row: '#1a1d25', track: '#2a2e38', text: '#ffffff', soft: '#c9ced9', dim: '#8a90a0',
    cobalt: '#1f45d6', eve: '#d9401e', good: '#12804b', bad: '#c62828', warn: '#b7791f', idle: '#5b6170',
  };
  const STATUS_CSS = { ok: C.good, warn: C.warn, aborted: C.bad, idle: C.idle };
  const STATION_SHORT = { control: 'Control', body: 'Body Shop', paint: 'Paint Shop', final: 'Final Assembly' };
  const MIN_MS = 200, QBER_SCALE = 20, ABORT = 11;

  const objects = [], geos = [], mats = [], texs = [];
  const stationById = Object.fromEntries(api.stations.map((s) => [s.id, s]));
  const ctrl = stationById.control, fin = stationById.final;

  // ---------- canvases ----------
  const WALL_W = 1024, WALL_H = 440, AND_W = 512, AND_H = 256;
  const wall = api.labelTexture(WALL_W, WALL_H); texs.push(wall.tex);
  const andon = api.labelTexture(AND_W, AND_H); texs.push(andon.tex);
  const wallMat = new THREE.MeshBasicMaterial({ map: wall.tex, toneMapped: false });
  const andonMat = new THREE.MeshBasicMaterial({ map: andon.tex, toneMapped: false });
  mats.push(wallMat, andonMat);

  // ---------- 1. video wall (behind the control room, west of its label) ----------
  const SW = 28, SH = SW * WALL_H / WALL_W, TILT = -0.28, YAW = 0.3, BOTTOM = 11.5;
  const cy = BOTTOM + SH / 2;
  const wallGroup = new THREE.Group();
  wallGroup.position.set(ctrl.pos.x - 25, 0, ctrl.pos.z - 15.5);
  wallGroup.rotation.y = YAW;
  {
    const g = new THREE.PlaneGeometry(SW, SH); geos.push(g);
    const screen = new THREE.Mesh(g, wallMat);
    screen.position.set(0, cy, 0); screen.rotation.x = TILT;
    wallGroup.add(screen);
    // bezel sits just behind the screen along its tilted normal; two legs and a foot beam carry it
    const ny = Math.sin(-TILT), nz = Math.cos(-TILT), back = 0.35;
    const frameGeo = api.bake([
      api.P(api.box(SW + 0.9, SH + 0.9, 0.5), api.COL.ink, 0, cy - back * ny, -back * nz, TILT),
      api.P(api.box(0.7, cy, 0.7), api.COL.grey, -SW * 0.36, cy / 2, -0.95),
      api.P(api.box(0.7, cy, 0.7), api.COL.grey, SW * 0.36, cy / 2, -0.95),
      api.P(api.box(SW * 0.72, 0.5, 0.5), api.COL.grey, 0, 3, -0.95),
      api.P(api.box(2.2, 0.3, 2.2), api.COL.ink2, -SW * 0.36, 0.15, -0.95),
      api.P(api.box(2.2, 0.3, 2.2), api.COL.ink2, SW * 0.36, 0.15, -0.95),
    ]);
    geos.push(frameGeo);
    wallGroup.add(new THREE.Mesh(frameGeo, api.matV));
  }
  api.scene.add(wallGroup); objects.push(wallGroup);

  // ---------- 3. desk monitors mirror the wall (middle: whole wall, left: top half, right: bottom half) ----------
  {
    const parts = [];
    const regions = [[0.5, 1], [0, 1], [0, 0.5]]; // v ranges for i = -1, 0, 1
    for (let i = -1; i <= 1; i++) {
      const a = i * -0.25, g = new THREE.PlaneGeometry(2.45, 1.25);
      const [v0, v1] = regions[i + 1], uv = g.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setY(k, uv.getY(k) > 0.5 ? v1 : v0);
      g.rotateY(a);
      const off = 0.07;
      g.translate(ctrl.pos.x + 2 + i * 3.6 + i * 0.03 + Math.sin(a) * off, 4.1, ctrl.pos.z + 2.32 + Math.cos(a) * off);
      parts.push(g);
    }
    if (api.mergeGeometries) {
      const m = api.mergeGeometries(parts, false); parts.forEach((g) => g.dispose());
      geos.push(m); const mesh = new THREE.Mesh(m, wallMat); api.scene.add(mesh); objects.push(mesh);
    } else {
      for (const g of parts) { geos.push(g); const mesh = new THREE.Mesh(g, wallMat); api.scene.add(mesh); objects.push(mesh); }
    }
  }

  // ---------- 2. andon board at the front right of Final Assembly ----------
  const AW = 11, AH = AW * AND_H / AND_W, AB = 9.6, ATILT = -0.3;
  const andonGroup = new THREE.Group();
  andonGroup.position.set(fin.pos.x + 12.5, 0, fin.pos.z + 17);
  andonGroup.rotation.y = -0.25;
  {
    const acy = AB + AH / 2;
    const g = new THREE.PlaneGeometry(AW, AH); geos.push(g);
    const screen = new THREE.Mesh(g, andonMat);
    screen.position.set(0, acy, 0); screen.rotation.x = ATILT;
    andonGroup.add(screen);
    const ny = Math.sin(-ATILT), nz = Math.cos(-ATILT), back = 0.3;
    const frameGeo = api.bake([
      api.P(api.box(AW + 0.7, AH + 0.7, 0.45), api.COL.ink, 0, acy - back * ny, -back * nz, ATILT),
      api.P(api.box(0.5, acy, 0.5), api.COL.grey, -AW * 0.38, acy / 2, -0.8),
      api.P(api.box(0.5, acy, 0.5), api.COL.grey, AW * 0.38, acy / 2, -0.8),
      api.P(api.box(1.6, 0.3, 1.6), api.COL.ink2, -AW * 0.38, 0.15, -0.8),
      api.P(api.box(1.6, 0.3, 1.6), api.COL.ink2, AW * 0.38, 0.15, -0.8),
    ]);
    geos.push(frameGeo);
    andonGroup.add(new THREE.Mesh(frameGeo, api.matV));
  }
  api.scene.add(andonGroup); objects.push(andonGroup);

  // ---------- formatting (all inputs come from link state) ----------
  function pct(q) {
    if (q === null || q === undefined || !isFinite(q)) return null;
    return q > 1 ? q : q * 100; // fraction or percent, same as the gauges
  }
  function fmtRate(r) {
    if (r === null || r === undefined || !isFinite(r)) return '–';
    const units = [[1e9, 'Gbit/s'], [1e6, 'Mbit/s'], [1e3, 'kbit/s']];
    for (const [d, u] of units) if (Math.abs(r) >= d) { const v = r / d; return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${u}`; }
    return `${Math.round(r)} bit/s`;
  }
  const fmtBits = (b) => (b === null || b === undefined || !isFinite(b) ? '–' : `${Math.round(b).toLocaleString('en-US')} b`);
  function route() {
    const L = api.links, on = (i) => !!(L[i] && L[i].inRoute);
    const body = on(0) && on(1), paint = on(2) && on(3);
    if (body && paint) return 'via Body Shop + Paint Shop';
    if (body) return 'via Body Shop';
    if (paint) return 'via Paint Shop';
    return null;
  }
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function pill(ctx, text, x, y, h, bg, font, align = 'left') {
    ctx.font = font;
    const w = ctx.measureText(text).width + h * 0.9, x0 = align === 'right' ? x - w : x;
    ctx.fillStyle = bg; rr(ctx, x0, y, w, h, h / 2); ctx.fill();
    ctx.fillStyle = C.text; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, x0 + w / 2, y + h / 2 + 1);
    return w;
  }

  // ---------- wall drawing ----------
  function drawWall() {
    const ctx = wall.ctx, W = WALL_W, H = WALL_H;
    ctx.fillStyle = C.face; ctx.fillRect(0, 0, W, H);
    const via = route();
    // header
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.font = `600 24px ${HEAD}`; ctx.fillStyle = C.soft; ctx.fillText('SECURE ROUTE', 28, 40);
    const hw = ctx.measureText('SECURE ROUTE').width;
    pill(ctx, via ? via : 'NONE: commands on hold', 28 + hw + 16, 20, 40, via ? C.good : C.warn, `600 24px ${HEAD}`);
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.font = `500 20px ${BODY}`; ctx.fillStyle = C.dim;
    ctx.fillText('Simulation', W - 28, 40);
    // column headings
    const X = { id: 28, name: 90, bar: 390, barW: 230, q: 690, st: 720, key: 900, rate: 996 };
    ctx.font = `500 17px ${BODY}`; ctx.fillStyle = C.dim; ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left'; ctx.fillText('Link', X.id, 96); ctx.fillText(`QBER (abort ${ABORT}%)`, X.bar, 96); ctx.fillText('Status', X.st, 96);
    ctx.textAlign = 'right'; ctx.fillText('Key pool', X.key, 96); ctx.fillText('Secret rate', X.rate, 96);
    // rows
    const top = 108, rowH = 74, gap = 6;
    for (let i = 0; i < 4; i++) {
      const L = api.links[i]; if (!L) continue;
      const s = L.state || {}, y = top + i * (rowH + gap), mid = y + rowH / 2;
      const status = s.status || 'idle', eve = !!(L.eve || s.eve), q = pct(s.qber);
      ctx.fillStyle = C.row; rr(ctx, 16, y, W - 32, rowH, 10); ctx.fill();
      if (L.inRoute) { ctx.fillStyle = C.cobalt; ctx.fillRect(16, y + 8, 6, rowH - 16); }
      ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      ctx.font = `700 26px ${MONO}`; ctx.fillStyle = C.text; ctx.fillText(L.id, X.id, mid);
      ctx.font = `500 23px ${BODY}`; ctx.fillStyle = C.text;
      const name = `${STATION_SHORT[L.from] || L.from} → ${STATION_SHORT[L.to] || L.to}`;
      ctx.fillText(name, X.name, mid - 12);
      ctx.font = `500 16px ${BODY}`; ctx.fillStyle = C.dim;
      ctx.fillText(L.inRoute ? `${L.lengthKm} km · in route` : `${L.lengthKm} km`, X.name, mid + 16);
      if (eve) pill(ctx, 'EVE', X.bar - 14, mid - 15, 30, C.eve, `700 17px ${HEAD}`, 'right');
      // QBER bar, 0 to 20 %, with the 11 % abort line
      const by = mid - 7, bh = 14, col = eve ? C.eve : (STATUS_CSS[status] || C.idle);
      ctx.fillStyle = C.track; rr(ctx, X.bar, by, X.barW, bh, 7); ctx.fill();
      if (q !== null) { ctx.fillStyle = col; rr(ctx, X.bar, by, Math.max(bh, Math.min(1, q / QBER_SCALE) * X.barW), bh, 7); ctx.fill(); }
      const tx = X.bar + (ABORT / QBER_SCALE) * X.barW;
      ctx.fillStyle = C.text; ctx.fillRect(tx - 1.5, by - 9, 3, bh + 18);
      ctx.textAlign = 'right'; ctx.font = `600 24px ${MONO}`; ctx.fillStyle = C.text;
      ctx.fillText(q === null ? '–' : `${q.toFixed(1)}%`, X.q, mid);
      pill(ctx, api.STATUS_WORD[status] || status, X.st, mid - 16, 32, STATUS_CSS[status] || C.idle, `600 19px ${HEAD}`);
      ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.font = `500 21px ${MONO}`; ctx.fillStyle = C.soft;
      ctx.fillText(fmtBits(s.keyBits), X.key, mid);
      ctx.fillStyle = C.text; ctx.fillText(fmtRate(s.rate ? s.rate.secret : null), X.rate, mid);
    }
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.font = `500 16px ${BODY}`; ctx.fillStyle = C.dim;
    ctx.fillText('QKD link monitor · simulation · values from the twin’s modelled links', 28, H - 12);
    wall.tex.needsUpdate = true;
  }

  // ---------- andon drawing ----------
  function drawAndon() {
    const ctx = andon.ctx, W = AND_W, H = AND_H;
    ctx.fillStyle = C.face; ctx.fillRect(0, 0, W, H);
    const via = route();
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = `600 22px ${HEAD}`; ctx.fillStyle = C.soft;
    ctx.fillText('FINAL ASSEMBLY · COMMANDS', 22, 30);
    ctx.textAlign = 'right'; ctx.font = `500 16px ${BODY}`; ctx.fillStyle = C.dim; ctx.fillText('Simulation', W - 22, 30);
    pill(ctx, via ? 'RECEIVING' : 'HOLD', 22, 54, 50, via ? C.good : C.warn, `700 30px ${HEAD}`);
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = `500 20px ${BODY}`; ctx.fillStyle = C.text;
    ctx.fillText(via ? `secure route ${via}` : 'no secure key route', 22, 128);
    let total = 0, any = false;
    for (const L of api.links) { const r = L.state && L.state.rate; if (r && isFinite(r.secretTotal)) { total += r.secretTotal; any = true; } }
    ctx.font = `500 16px ${BODY}`; ctx.fillStyle = C.dim; ctx.fillText('Secret key bits distilled, all links', 22, 172);
    ctx.font = `600 38px ${MONO}`; ctx.fillStyle = C.text; ctx.textBaseline = 'alphabetic';
    ctx.fillText(any ? fmtBits(total) : '–', 22, 226);
    andon.tex.needsUpdate = true;
  }

  // ---------- throttled redraw ----------
  let last = -1e9, pending = false, timer = 0, disposed = false;
  const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  function flush() {
    if (timer) { clearTimeout(timer); timer = 0; }
    pending = false;
    if (disposed) return;
    last = nowMs();
    drawWall(); drawAndon();
    api.invalidate();
  }
  function request() {
    if (disposed) return;
    const t = nowMs();
    if (t - last >= MIN_MS) { flush(); return; }
    if (!pending) { pending = true; timer = setTimeout(flush, MIN_MS - (t - last)); }
  }
  flush();

  return {
    name: 'screens',
    update() { if (pending && nowMs() - last >= MIN_MS) flush(); },
    onLinkState() { request(); },
    dispose() {
      disposed = true;
      if (timer) { clearTimeout(timer); timer = 0; }
      for (const o of objects) api.scene.remove(o);
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      for (const t of texs) t.dispose();
      objects.length = geos.length = mats.length = texs.length = 0;
    },
  };
}
