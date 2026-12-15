// flythrough.js: a guided camera tour of the plant (simulation), soft contact shadows, a small lighting nudge.
// Tour: overview -> Control Room -> L0 -> Body Shop -> L1 -> Final Assembly -> L3 -> Paint Shop -> L2 -> overview.
// Button "Fly-through" next to Pause, key F toggles, Esc / button / drag stops. Reduced motion: steps with focus() every 3 s.
// Adds 2 draw calls (station shadows, fibre trench halo), one weak fill light, no shadow maps.
export function install(api) {
  const { THREE, scene, camera, controls, twin } = api;
  const DUR = 25000, STEP_MS = 3000;
  const hasDoc = typeof document !== 'undefined' && document;
  const stById = {};
  for (const s of api.stations || []) stById[s.id] = s;
  const linkById = {};
  for (const l of api.links || []) linkById[l.id] = l;
  const added = [];
  const disposables = [];

  // ---------- soft shadow texture (one DataTexture, white with a gaussian alpha) ----------
  const TS = 64, data = new Uint8Array(TS * TS * 4);
  for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
    const dx = (x + 0.5) / TS * 2 - 1, dy = (y + 0.5) / TS * 2 - 1, r = Math.sqrt(dx * dx + dy * dy);
    const a = r >= 1 ? 0 : Math.pow(1 - r * r, 2);
    const i = (y * TS + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = 255; data[i + 3] = Math.round(a * 255);
  }
  const tex = new THREE.DataTexture(data, TS, TS, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  tex.needsUpdate = true; disposables.push(tex);
  const shadowMat = (op) => {
    const m = new THREE.MeshBasicMaterial({ color: 0x111318, map: tex, transparent: true, opacity: op, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: true });
    disposables.push(m); return m;
  };

  // station contact shadows: one merged mesh of 4 quads, offset away from the sun (sun is upper-left: shadow falls +x, -z)
  {
    const pos = [], uv = [], idx = [];
    const W = 60, D = 46, OX = 7, OZ = -6, Y = 0.07;
    for (const s of api.stations || []) {
      const cx = s.pos.x + OX, cz = s.pos.z + OZ, b = pos.length / 3;
      pos.push(cx - W / 2, Y, cz + D / 2, cx + W / 2, Y, cz + D / 2, cx + W / 2, Y, cz - D / 2, cx - W / 2, Y, cz - D / 2);
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    if (pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx); g.computeBoundingSphere(); disposables.push(g);
      const m = new THREE.Mesh(g, shadowMat(0.18));
      m.renderOrder = -1; m.matrixAutoUpdate = false; m.updateMatrix(); m.name = 'flythrough-station-shadows';
      scene.add(m); added.push(m);
    }
  }
  // fibre trench halo: a flat ribbon along each fibre, darker in the middle (u fixed at 0.5, v across)
  {
    const pos = [], uv = [], idx = [];
    const HW = 3.2, Y = 0.09, p = new THREE.Vector3(), t = new THREE.Vector3();
    for (const l of api.links || []) {
      if (!l.curve) continue;
      const n = Math.max(8, Math.ceil(l.curve.getLength() / 4));
      const b0 = pos.length / 3;
      for (let k = 0; k <= n; k++) {
        const u = k / n;
        l.curve.getPointAt(u, p); l.curve.getTangentAt(u, t);
        t.y = 0; if (t.lengthSq() < 1e-6) t.set(1, 0, 0); t.normalize();
        const sx = -t.z * HW, sz = t.x * HW;
        pos.push(p.x + sx, Y, p.z + sz, p.x - sx, Y, p.z - sz);
        uv.push(0.5, 0, 0.5, 1);
        if (k < n) { const b = b0 + k * 2; idx.push(b, b + 1, b + 3, b, b + 3, b + 2); }
      }
    }
    if (pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx); g.computeBoundingSphere(); disposables.push(g);
      const mat = shadowMat(0.1); mat.side = THREE.DoubleSide;
      const m = new THREE.Mesh(g, mat);
      m.renderOrder = -1; m.matrixAutoUpdate = false; m.updateMatrix(); m.name = 'flythrough-trench-halo';
      scene.add(m); added.push(m);
    }
  }

  // ---------- lighting nudge: a little more contrast, plus one weak fill from the opposite side ----------
  const lightRestore = [];
  let hemiDone = false, sunDone = false;
  for (const o of scene.children) {
    if (o.isHemisphereLight && !hemiDone) { lightRestore.push([o, o.intensity]); o.intensity = Math.min(o.intensity, 1.8); hemiDone = true; }
    else if (o.isDirectionalLight && !sunDone) { lightRestore.push([o, o.intensity]); o.intensity = Math.max(o.intensity, 2.0); sunDone = true; }
  }
  const fill = new THREE.DirectionalLight(0xffffff, 0.3);
  fill.position.set(140, 120, -160); fill.name = 'flythrough-fill';
  scene.add(fill); added.push(fill);

  // ---------- tour definition ----------
  const pct = (q) => (q == null || !isFinite(q) ? 'no key yet' : 'QBER ' + (q * 100).toFixed(1) + '%');
  const rateTxt = (r) => {
    if (!r || !isFinite(r.secret)) return '';
    const s = r.secret;
    return s >= 1e6 ? (s / 1e6).toFixed(1) + ' Mb/s key' : s >= 1e3 ? (s / 1e3).toFixed(1) + ' kb/s key' : Math.round(s) + ' b/s key';
  };
  const word = (st) => (api.STATUS_WORD && api.STATUS_WORD[st]) || st || 'idle';
  function linkCaption(id) {
    const l = linkById[id]; if (!l) return id;
    const s = l.state || {};
    let t = 'Fibre ' + id + ' · ' + pct(s.qber) + ' · ' + word(s.status);
    if (l.eve) t += ' · Eve on this fibre, key discarded';
    else { const r = rateTxt(s.rate); if (r && s.status !== 'aborted') t += ' · ' + r; }
    return t;
  }
  const inRoute = (id) => !!(linkById[id] && linkById[id].inRoute);
  function stationCaption(id) {
    switch (id) {
      case 'control': {
        const via = inRoute('L0') ? 'via Body Shop' : inRoute('L2') ? 'via Paint Shop' : 'no secure route yet';
        return 'Control Room · sends production commands · route ' + via;
      }
      case 'body': return 'Body Shop · trusted relay: decrypts with the L0 key, re-encrypts with the L1 key' + (inRoute('L0') ? ' · in use' : '');
      case 'paint': return 'Paint Shop · trusted relay: decrypts with the L2 key, re-encrypts with the L3 key' + (inRoute('L2') ? ' · in use' : '');
      case 'final': {
        const keyed = ['L1', 'L3'].filter((x) => linkById[x] && linkById[x].state && linkById[x].state.status === 'ok').length;
        return 'Final Assembly · receives the commands · ' + keyed + ' of 2 incoming fibres secure';
      }
      default: return 'Factory overview · 4 QKD fibres, 2 trusted relays · simulation';
    }
  }
  const caption = (stop) => (stop.kind === 'link' ? linkCaption(stop.id) : stop.kind === 'station' ? stationCaption(stop.id) : stationCaption(null));

  // stops for reduced motion (one per place), keyframes for the smooth tour (fibres get two)
  const STOPS = [
    { kind: 'station', id: 'control' }, { kind: 'link', id: 'L0' }, { kind: 'station', id: 'body' }, { kind: 'link', id: 'L1' },
    { kind: 'station', id: 'final' }, { kind: 'link', id: 'L3' }, { kind: 'station', id: 'paint' }, { kind: 'link', id: 'L2' },
  ];
  const OVER = { kind: 'over', id: null };
  // [stop, u along the fibre (null for stations)]: L3 and L2 are flown backwards (final -> paint -> control)
  const KEYS = [[OVER, null], [STOPS[0], null], [STOPS[1], 0.3], [STOPS[1], 0.72], [STOPS[2], null], [STOPS[3], 0.3], [STOPS[3], 0.72],
    [STOPS[4], null], [STOPS[5], 0.72], [STOPS[5], 0.3], [STOPS[6], null], [STOPS[7], 0.72], [STOPS[7], 0.3], [OVER, null]];

  function keyframe(stop, u, outPos, outTgt) {
    if (stop.kind === 'station' && stById[stop.id]) {
      const s = stById[stop.id];
      outTgt.set(s.pos.x, Math.min(10, (s.height || 12) * 0.4), s.pos.z);
      outPos.set(s.pos.x + s.pos.x * 0.16, 46, s.pos.z + 70 + s.pos.z * 0.2);
    } else if (stop.kind === 'link' && linkById[stop.id] && linkById[stop.id].curve) {
      const c = linkById[stop.id].curve;
      c.getPointAt(u, outTgt); outTgt.y = 4;
      outPos.set(outTgt.x + outTgt.x * 0.1, 38, outTgt.z + 58 + outTgt.z * 0.15);
    } else {
      outPos.copy(api.homePos ? api.homePos() : api.HOME.pos); outTgt.copy(api.HOME.target);
    }
  }

  // ---------- caption chip and button ----------
  const stage = hasDoc && document.getElementById ? document.getElementById('stage') : null;
  let chip = null;
  if (stage && document.createElement) {
    chip = document.createElement('div');
    chip.setAttribute('role', 'status'); chip.setAttribute('aria-live', 'polite');
    chip.style.cssText = 'position:absolute;left:50%;bottom:20px;transform:translateX(-50%);z-index:4;max-width:min(560px,calc(100% - 24px));' +
      'background:#ffffff;border:1px solid #e3e6ee;border-radius:99px;padding:8px 16px;font:500 13.5px Inter,system-ui,sans-serif;' +
      'color:#111318;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none;display:none;';
    stage.appendChild(chip);
  }
  const pauseBtn = hasDoc && document.getElementById ? document.getElementById('pause') : null;
  let btn = null;
  if (pauseBtn && pauseBtn.parentNode && document.createElement) {
    btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'btn ghost'; btn.id = 'flythrough';
    btn.textContent = 'Fly-through'; btn.title = 'Guided camera tour (key F)';
    btn.setAttribute('aria-pressed', 'false');
    pauseBtn.parentNode.insertBefore(btn, pauseBtn.nextSibling);
  }
  let lastCap = '';
  function showCaption(text) {
    if (!chip) return;
    if (text === lastCap) return;
    lastCap = text; chip.textContent = text; chip.style.display = text ? 'block' : 'none';
  }
  function setPressed(on) { if (btn) { btn.setAttribute('aria-pressed', on ? 'true' : 'false'); btn.textContent = on ? 'Stop tour' : 'Fly-through'; } }

  // ---------- tour runtime ----------
  const posPts = KEYS.map(() => new THREE.Vector3()), tgtPts = KEYS.map(() => new THREE.Vector3());
  const posCurve = new THREE.CatmullRomCurve3(posPts, false, 'centripetal');
  const tgtCurve = new THREE.CatmullRomCurve3(tgtPts, false, 'centripetal');
  const _p = new THREE.Vector3(), _t = new THREE.Vector3();
  const run = { on: false, mode: '', t0: 0, lastTick: 0, keyIdx: -1, timer: 0, step: 0 };
  const now0 = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  function frame(now) {
    if (!run.on || run.mode !== 'fly') return false;
    if (!run.t0) run.t0 = now;
    run.lastTick = now;
    const u = Math.min(1, (now - run.t0) / DUR);
    const e = u * u * (3 - 2 * u) * 0.25 + u * 0.75; // gentle ease at both ends, steady in the middle
    posCurve.getPoint(e, _p); tgtCurve.getPoint(e, _t);
    camera.position.copy(_p); controls.target.copy(_t);
    const k = Math.round(e * (KEYS.length - 1));
    if (k !== run.keyIdx) { run.keyIdx = k; showCaption(k === KEYS.length - 1 ? 'Back to the overview · simulation' : caption(KEYS[k][0])); }
    if (u >= 1) { finish(true); return false; }
    return true;
  }
  function reducedStep() {
    if (!run.on) return;
    if (run.step >= STOPS.length) { finish(true); return; }
    const s = STOPS[run.step++];
    run.keyIdx = run.step;
    try { twin.focus(s.kind === 'link' ? s.id : s.id); } catch (e) { /* ignore */ }
    showCaption(caption(s));
  }
  function start() {
    if (run.on) return;
    run.on = true; run.keyIdx = -1; run.t0 = 0; run.step = 0; lastCap = '';
    setPressed(true);
    if (api.reduced && api.reduced()) {
      run.mode = 'step';
      reducedStep();
      run.timer = setInterval(reducedStep, STEP_MS);
      return;
    }
    run.mode = 'fly';
    for (let i = 0; i < KEYS.length; i++) keyframe(KEYS[i][0], KEYS[i][1], posPts[i], tgtPts[i]);
    posPts[0].copy(camera.position); tgtPts[0].copy(controls.target); // start from wherever the camera is now
    run.lastTick = now0();
    twin.animateCamera(frame);
  }
  // goHome: true when the tour ends or the user stops it with the button / Esc; false when a drag took over
  function finish(goHome) {
    if (!run.on) return;
    const wasFly = run.mode === 'fly';
    run.on = false; run.mode = '';
    if (run.timer) { clearInterval(run.timer); run.timer = 0; }
    if (wasFly) { try { twin.stopCamera(); } catch (e) { /* ignore */ } }
    setPressed(false); showCaption('');
    if (goHome) { try { twin.focus(null); } catch (e) { /* ignore */ } }
    if (api.invalidate) api.invalidate();
  }
  const stop = () => finish(true);
  const toggle = () => (run.on ? stop() : start());

  // listeners
  const onBtn = () => toggle();
  if (btn) btn.addEventListener('click', onBtn);
  const onKey = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tg = e.target || {}, tag = tg.tagName || '';
    if ((tag === 'INPUT' && tg.type !== 'range') || tag === 'TEXTAREA' || tg.isContentEditable) return;
    if (e.key === 'f' || e.key === 'F') { e.preventDefault(); toggle(); }
    else if (e.key === 'Escape' && run.on) stop();
  };
  if (hasDoc && document.addEventListener) document.addEventListener('keydown', onKey);
  // scene.js cancels animateCamera on any drag; follow that and reset the button (camera stays where the user put it)
  const onDrag = () => { if (run.on) finish(false); };
  if (controls && controls.addEventListener) controls.addEventListener('start', onDrag);

  return {
    name: 'flythrough',
    start, stop,
    update(now) {
      // watchdog: if something else took the camera animation over, end the tour quietly
      if (run.on && run.mode === 'fly' && run.t0 && now - run.lastTick > 600) finish(false);
    },
    onLinkState() {
      if (!run.on || run.keyIdx < 0) return;
      const s = run.mode === 'fly' ? (run.keyIdx === KEYS.length - 1 ? null : KEYS[run.keyIdx][0]) : STOPS[run.keyIdx - 1];
      if (s) showCaption(caption(s));
    },
    dispose() {
      finish(false);
      if (btn) { btn.removeEventListener('click', onBtn); btn.remove && btn.remove(); btn = null; }
      if (chip) { chip.remove && chip.remove(); chip = null; }
      if (hasDoc && document.removeEventListener) document.removeEventListener('keydown', onKey);
      if (controls && controls.removeEventListener) controls.removeEventListener('start', onDrag);
      for (const o of added) scene.remove(o);
      for (const d of disposables) { try { d.dispose(); } catch (e) { /* ignore */ } }
      for (const [l, i] of lightRestore) l.intensity = i;
      if (api.invalidate) api.invalidate();
    },
  };
}
