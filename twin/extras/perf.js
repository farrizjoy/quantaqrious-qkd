// twin/extras/perf.js: optimisation readout + scale presets for the campus (simulation visual).
// Every number on the card is measured (renderer.info via twin.stats()) or a real counter from the
// 'campus' / 'campusnet' extras. Those extras are looked up lazily and every call is guarded,
// so this card works (with dashes) when they are missing.
import { LEVELS, boundsFor } from './campus-layout.js';

const fmt = (n) => (typeof n === 'number' && isFinite(n) ? Math.round(n).toLocaleString('en-US') : '–');

export function install(api) {
  const doc = typeof document !== 'undefined' ? document : null;
  const twin = api.twin || {};
  const extra = (name) => { try { return typeof twin.extra === 'function' ? twin.extra(name) : null; } catch (e) { return null; } };
  const call = (x, fn, ...a) => { try { return x && typeof x[fn] === 'function' ? x[fn](...a) : undefined; } catch (e) { console.warn('[perf]', fn, e); return undefined; } };
  const stats = () => { try { return (typeof twin.stats === 'function' && twin.stats()) || {}; } catch (e) { return {}; } };

  let level = call(extra('campus'), 'level') || 'plant';
  let naive = false, timer = 0, buildT = 0, disposed = false;

  // ---------- DOM (all guarded: the harness has a fake document with no real elements) ----------
  const el = (tag, cls, text) => {
    if (!doc || typeof doc.createElement !== 'function') return null;
    const e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const add = (p, c) => { if (p && c && typeof p.appendChild === 'function') p.appendChild(c); return c; };
  const on = (e, ev, fn) => { if (e && typeof e.addEventListener === 'function') e.addEventListener(ev, fn); };
  const attr = (e, k, v) => { if (e && typeof e.setAttribute === 'function') e.setAttribute(k, v); };
  const setText = (e, t) => { if (e && e.textContent !== t) e.textContent = t; };
  const toggle = (e, c, b) => { if (e && e.classList) e.classList.toggle(c, !!b); };

  const card = el('section', 'pf-card');
  attr(card, 'aria-label', 'Optimisation readout (simulation)');

  const head = add(card, el('div', 'pf-head'));
  add(head, el('h2', 'pf-title', 'Optimisation'));
  const building = add(head, el('span', 'pf-building', 'Building…'));
  if (building) building.hidden = true;
  const more = add(head, el('button', 'pf-more', 'details'));
  if (more) { more.type = 'button'; attr(more, 'aria-expanded', 'false'); }
  on(more, 'click', () => { const open = !(card.classList && card.classList.contains('pf-open')); toggle(card, 'pf-open', open); attr(more, 'aria-expanded', String(open)); setText(more, open ? 'less' : 'details'); });

  // collapse to one line (button or O key), remembered in localStorage
  const mini = add(head, el('button', 'pf-more pf-mini', '–'));
  if (mini) { mini.type = 'button'; mini.title = 'Collapse (O)'; attr(mini, 'aria-label', 'Collapse or expand the readout'); }
  const setMini = (v) => { toggle(card, 'pf-collapsed', v); setText(mini, v ? '+' : '–'); try { localStorage.setItem('qq-perf-min', v ? '1' : '0'); } catch (e) { /* private mode */ } };
  on(mini, 'click', () => setMini(!(card.classList && card.classList.contains('pf-collapsed'))));
  try { if (localStorage.getItem('qq-perf-min') === '1') setTimeout(() => setMini(true), 0); } catch (e) { /* ignore */ }
  // compact strip (visible only on narrow screens)
  const grow = add(card, el('button', 'btn pf-grow', 'Grow to full campus (64 halls) →'));
  if (grow) grow.type = 'button';
  on(grow, 'click', () => choose(level === 'full' ? 'plant' : 'full'));
  const strip = add(card, el('p', 'pf-strip'));

  const body = add(card, el('div', 'pf-body'));

  // scale presets
  const seg = add(body, el('div', 'pf-seg'));
  attr(seg, 'role', 'group'); attr(seg, 'aria-label', 'Scale (Shift+1 to 4)');
  const segBtns = LEVELS.map((L, i) => {
    const b = add(seg, el('button', 'pf-segb', L.label));
    if (b) { b.type = 'button'; b.title = `Shift+${i + 1}`; }
    on(b, 'click', () => choose(L.id));
    return b;
  });

  // big numbers
  const big = add(body, el('div', 'pf-big'));
  const bigCell = (label) => { const c = add(big, el('div', 'pf-cell')); const v = add(c, el('b', 'pf-num', '–')); add(c, el('span', 'pf-lab', label)); return v; };
  const vFps = bigCell('fps (measured)');
  const vCalls = bigCell('draw calls (measured)');
  const vTris = bigCell('triangles (measured)');

  const dl = add(body, el('dl', 'pf-dl'));
  const row = (label) => { add(dl, el('dt', null, label)); return add(dl, el('dd', 'pf-mono', '–')); };
  const vObj = row('objects (instances)');
  const vLod = row('LOD');
  const vCull = row('culling');
  const vDpr = row('pixel ratio');
  const vMode = row('render mode');

  const vEquiv = add(body, el('p', 'pf-equiv'));
  const vNaiveWarn = add(body, el('p', 'pf-warn'));
  if (vNaiveWarn) vNaiveWarn.hidden = true;
  const vQkd = add(body, el('p', 'pf-qkd'));

  const naiveBtn = add(body, el('button', 'btn ghost pf-naive', 'Naive vs optimised: optimised'));
  if (naiveBtn) { naiveBtn.type = 'button'; attr(naiveBtn, 'aria-pressed', 'false'); naiveBtn.title = 'N'; }
  on(naiveBtn, 'click', () => setNaive(!naive));

  add(body, el('p', 'pf-note', 'Simulation. Shift+1–4 scale · N naive. Numbers refresh every 0.5 s.'));

  const stage = doc && typeof doc.getElementById === 'function' ? doc.getElementById('stage') : null;
  const host = (stage && stage.parentNode) || (doc && doc.body) || null;
  add(host, card);

  // ---------- actions ----------
  function markLevel() {
    if (grow) grow.textContent = level === 'full' ? '← Back to the plant' : 'Grow to full campus (64 halls) →';
    LEVELS.forEach((L, i) => { const b = segBtns[i]; toggle(b, 'on', L.id === level); attr(b, 'aria-pressed', String(L.id === level)); });
  }

  function frame(id) {
    const cam = api.camera, ctl = api.controls, THREE = api.THREE;
    if (!cam || !ctl || !THREE || !ctl.target) return;
    let b; try { b = boundsFor(id); } catch (e) { return; }
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    const span = Math.max(b.x1 - b.x0, (b.z1 - b.z0) * 1.15);
    const tanH = Math.tan(THREE.MathUtils.degToRad((cam.fov || 40) / 2)) * Math.min(1.6, Math.max(0.5, cam.aspect || 1.6));
    const dist = Math.max(220, (span / 2) / tanH * 1.05);
    if (typeof ctl.maxDistance === 'number' && ctl.maxDistance < dist * 1.25) ctl.maxDistance = dist * 1.25;
    // above and behind (south, +z) the bounds centre, looking north over the campus
    const p1 = new THREE.Vector3(cx, dist * 0.72, cz + dist * 0.62), q1 = new THREE.Vector3(cx, 0, cz);
    const p0 = cam.position.clone(), q0 = ctl.target.clone();
    const reduced = typeof api.reduced === 'function' && api.reduced();
    if (reduced || typeof twin.animateCamera !== 'function') {
      cam.position.copy(p1); ctl.target.copy(q1); call(ctl, 'update'); call(api, 'invalidate'); return;
    }
    let t0 = -1; const dur = 1200;
    twin.animateCamera((now) => {
      if (t0 < 0) t0 = now;
      const t = Math.min(1, (now - t0) / dur), e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      cam.position.lerpVectors(p0, p1, e); ctl.target.lerpVectors(q0, q1, e);
      return t < 1;
    });
  }

  function choose(id) {
    if (!LEVELS.some((L) => L.id === id)) return;
    level = id; markLevel();
    if (building) building.hidden = false;
    clearTimeout(buildT);
    // let "Building…" paint before the (synchronous) rebuild
    buildT = setTimeout(() => {
      if (disposed) return;
      call(extra('campus'), 'setLevel', id);
      call(extra('campusnet'), 'setLevel', id);
      frame(id);
      call(api, 'invalidate');
      buildT = setTimeout(() => { if (building) building.hidden = true; refresh(); }, 350);
    }, 30);
  }

  function setNaive(b) {
    naive = !!b;
    call(extra('campus'), 'setNaive', naive);
    attr(naiveBtn, 'aria-pressed', String(naive));
    toggle(naiveBtn, 'on', naive);
    setText(naiveBtn, naive ? 'Naive vs optimised: naive' : 'Naive vs optimised: optimised');
    call(api, 'invalidate');
    refresh();
  }

  // ---------- readout ----------
  function refresh() {
    if (disposed) return;
    const s = stats();
    const ci = call(extra('campus'), 'info') || null;
    const ni = call(extra('campusnet'), 'info') || null;
    if (ci && ci.level && ci.level !== level && !(building && !building.hidden)) { level = ci.level; markLevel(); }
    if (ci && typeof ci.naive === 'boolean' && ci.naive !== naive) { naive = ci.naive; attr(naiveBtn, 'aria-pressed', String(naive)); toggle(naiveBtn, 'on', naive); setText(naiveBtn, naive ? 'Naive vs optimised: naive' : 'Naive vs optimised: optimised'); }

    const fps = typeof s.fps === 'number' ? s.fps : null;
    setText(vFps, fps == null ? '–' : String(fps));
    setText(vCalls, fmt(s.calls));
    setText(vTris, fmt(s.triangles));

    const inst = ci && typeof ci.instances === 'number' ? ci.instances : null;
    const plant = typeof s.objects === 'number' ? s.objects : null;
    setText(vObj, inst != null && plant != null ? `${fmt(inst + plant)} (${fmt(inst)} instanced + ${fmt(plant)} plant meshes)` : plant != null ? `${fmt(plant)} plant meshes` : '–');
    setText(vLod, ci && typeof ci.chunksLOD0 === 'number' ? `near chunks ${ci.chunksLOD0} · far ${ci.chunksLOD1 ?? '–'}` : '–');
    setText(vCull, ci && typeof ci.chunks === 'number' ? `in view ${ci.chunksInView ?? '–'} of ${ci.chunks} chunks` : '–');

    let dpr = null; try { dpr = api.renderer && typeof api.renderer.getPixelRatio === 'function' ? api.renderer.getPixelRatio() : null; } catch (e) { dpr = null; }
    const dev = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    setText(vDpr, dpr == null ? '–' : `${+dpr.toFixed(2)}${dev > dpr + 0.01 ? ` (device ${+dev.toFixed(2)}, capped 1.5)` : ' (capped 1.5)'}`);
    setText(vMode, fps === 0 ? 'on demand · idle: 0 fps, nothing to draw' : 'on demand');

    setText(vEquiv, inst != null ? `Unbatched equivalent: ${fmt(inst)} draw calls (one per object; an equivalent, not a measurement)` : '');

    const nOn = !!(ci ? ci.naive : naive);
    if (vNaiveWarn) {
      vNaiveWarn.hidden = !nOn;
      setText(vNaiveWarn, nOn ? `NAIVE: one draw call per object${ci && ci.naiveCapped ? ' (first 10 halls only)' : ''}${ci && typeof ci.naiveMeshes === 'number' ? ` · ${fmt(ci.naiveMeshes)} meshes` : ''}` : '');
    }
    toggle(card, 'pf-naive-on', nOn);

    setText(vQkd, ni && typeof ni.links === 'number'
      ? `QKD: ${fmt(ni.links)} links · ${fmt(ni.aborted)} aborted · ${fmt(ni.eve)} with Eve · ${fmt(ni.qubits)} qubits simulated`
      : 'QKD: campus network not loaded');

    setText(strip, `${fps == null ? '–' : fps} fps · ${fmt(s.calls)} calls · ${fmt(s.triangles)} tris${inst != null ? ` · ${fmt(inst)} objects` : ''}${nOn ? ' · NAIVE' : ''}`);

    // keep clear of the station info card when it is open (both sit top-right)
    const info = doc && typeof doc.getElementById === 'function' ? doc.getElementById('card') : null;
    toggle(card, 'pf-shift', !!(info && !info.hidden));
  }

  // ---------- keyboard: Shift+1..4 levels, N naive ----------
  const onKey = (e) => {
    const t = e.target, tag = t && t.tagName ? String(t.tagName).toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const m = /^Digit([1-4])$/.exec(e.code || '');
    if (e.shiftKey && m) { const L = LEVELS[+m[1] - 1]; if (L) { choose(L.id); e.preventDefault(); } return; }
    if (!e.shiftKey && (e.key === 'n' || e.key === 'N')) { setNaive(!naive); e.preventDefault(); }
    if (!e.shiftKey && (e.key === 'o' || e.key === 'O')) { setMini(!(card.classList && card.classList.contains('pf-collapsed'))); e.preventDefault(); }
  };
  if (doc && typeof doc.addEventListener === 'function') doc.addEventListener('keydown', onKey);

  markLevel();
  refresh();
  timer = setInterval(() => { if (doc && doc.hidden) return; refresh(); }, 500);

  return {
    name: 'perf',
    update() { /* readout is timer-driven so it also runs while the scene idles */ },
    dispose() {
      disposed = true;
      clearInterval(timer); clearTimeout(buildT);
      if (doc && typeof doc.removeEventListener === 'function') doc.removeEventListener('keydown', onKey);
      if (card && card.parentNode && typeof card.parentNode.removeChild === 'function') card.parentNode.removeChild(card);
    },
  };
}
