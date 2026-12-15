// twin/extras/machines.js: moving factory machines (decorative, simulation only).
// Body Shop: two articulated welding robots on a weld cycle over the car-body jig, with spark flicker.
// Paint Shop: two spray robots sweeping in the booths. Conveyors: moving slats + car bodies in the
// Body Shop and along Final Assembly (main line slats + a feeder line with bodies).
// Honest tie to the QKD simulation: production runs only while a secure route exists from Control Room
// to Final Assembly. With no route the plant goes to HOLD: robots ease to rest, conveyors stop and an
// amber beacon blinks on every roof. With a route the beacons are steady green.
// Performance: 9 draw calls (one baked static mesh + 8 InstancedMeshes), no lights, no shadows,
// no allocations inside update().
export function install(api) {
  const THREE = api.THREE, P = api.P, box = api.box, cyl = api.cyl;
  const C = { white: 0xffffff, line: 0xe3e6ee, mid: 0xc9ced9, grey: 0x8a90a0, ink2: 0x5b6170, cobalt: 0x1f45d6 };
  const AMBER = 0xb7791f, GREEN = 0x12804b, DIM = 0xc9ced9;
  const st = Object.fromEntries(api.stations.map((s) => [s.id, s.pos]));
  const geos = [], mats = [], objs = [];
  const HALF = Math.PI / 2;

  // ---------- robot geometry (pivot at the joint, arm segment along +y) ----------
  const SH = 2.2, L1 = 4.0, L2 = 3.6, LT = 1.3; // shoulder height on turret, upper arm, forearm, tool
  const gTurret = api.bake([
    P(cyl(0.95, 1.6, 10, 1.05), C.ink2, 0, 0.8, 0),
    P(box(1.6, 1.1, 1.4), C.mid, 0, SH - 0.15, 0),
    P(cyl(0.35, 0.5, 8), C.grey, -0.9, SH, 0, 0, 0, HALF),
  ]);
  const gUpper = api.bake([
    P(cyl(0.55, 1.1, 10), C.grey, 0, 0, 0, HALF, 0, 0),
    P(box(0.75, L1, 0.6), C.white, 0, L1 / 2, 0),
    P(box(0.78, 0.35, 0.63), C.cobalt, 0, L1 * 0.62, 0),
  ]);
  const gFore = api.bake([
    P(cyl(0.45, 0.9, 10), C.grey, 0, 0, 0, HALF, 0, 0),
    P(box(0.5, L2, 0.5), C.line, 0, L2 / 2, 0),
    P(box(0.7, 0.8, 0.7), C.mid, 0, -0.35, 0),
  ]);
  const gTool = api.bake([
    P(cyl(0.3, 0.6, 8), C.ink2, 0, 0, 0, HALF, 0, 0),
    P(box(0.32, LT * 0.75, 0.32), C.ink2, 0, LT * 0.38, 0),
    P(box(0.7, 0.18, 0.2), C.grey, 0.2, LT * 0.78, 0),
    P(box(0.14, 0.25, 0.14), C.ink2, 0, LT - 0.12, 0),
  ]);

  // robots: base (world), tool angle from vertical, cycle segments [x,y,z,dur,weld] in station-local coords
  const robots = [];
  function robot(sid, bx, bz, ta, rest, segs, phase, welder) {
    const o = st[sid];
    const r = {
      x: o.x + bx, y: 0.6, z: o.z + bz, ta, welder, phase,
      rest: new THREE.Vector3(o.x + rest[0], rest[1], o.z + rest[2]),
      pts: segs.map((s) => new THREE.Vector3(o.x + s[0], s[1], o.z + s[2])),
      dur: segs.map((s) => s[3]), weld: segs.map((s) => !!s[4]), total: 0, t: phase, tipX: 0, tipY: 0, tipZ: 0, welding: false,
    };
    r.total = r.dur.reduce((a, b) => a + b, 0);
    robots.push(r);
  }
  // Body Shop, behind the car-body jig (car centre at local z 4.5), reaching to sill and roof-rail seams
  for (const s of [-1, 1]) {
    robot('body', s * 3.5, -2.2, Math.PI - 0.5, [s * 3.5, 5.0, 0.4], [
      [s * 4.0, 2.6, 2.1, 1.2], [s * 1.0, 2.6, 2.1, 1.6, 1],
      [s * 3.0, 5.1, 3.0, 1.2], [s * 0.8, 5.1, 3.0, 1.4, 1],
      [s * 3.5, 5.5, 0.2, 1.0], [s * 3.5, 5.5, 0.2, 0.6],
    ], s < 0 ? 0 : 3.4, true);
  }
  // Paint Shop: middle booth (car on skid) and right booth (door panel), spray sweeps
  robot('paint', 4.4, -4.4, Math.PI - 0.6, [4.4, 5.2, -5.2], [
    [2.6, 4.6, -8.3, 1.0], [-1.0, 4.6, -8.3, 1.8], [-1.0, 3.0, -6.0, 0.9], [3.0, 3.0, -6.0, 1.8], [3.0, 4.6, -7.2, 0.8],
  ], 0.7, false);
  robot('paint', 16.9, -4.4, HALF + 0.2, [16.9, 5.0, -5.4], [
    [11.6, 3.5, -6.8, 1.0], [13.5, 3.5, -6.8, 1.3], [13.5, 2.9, -6.8, 0.5], [11.6, 2.9, -6.8, 1.3], [11.6, 2.3, -6.8, 0.5], [13.5, 2.3, -6.8, 1.3],
  ], 1.9, false);
  const NR = robots.length;

  // ---------- conveyors ----------
  // slat lanes: world start x, length, y, z, slat width (z), count
  const lanes = [];
  const lane = (sid, x0, len, y, z, w, n) => { const o = st[sid]; lanes.push({ x0: o.x + x0, len, y, z: o.z + z, w, n }); };
  lane('body', -15, 8.8, 0.5, 4.5, 3.0, 7);
  lane('body', 6.2, 8.8, 0.5, 4.5, 3.0, 7);
  lane('final', -17, 34, 1.82, 2, 2.8, 24);
  const FZ = 9; // Final Assembly feeder line (front half of the hall)
  lane('final', -17, 34, 1.02, FZ, 2.6, 24);
  const NS = lanes.reduce((a, l) => a + l.n, 0);
  // carriers (car bodies on skids): lane start, length, y, z, count
  const cLanes = [];
  const cLane = (sid, x0, len, y, z, n) => { const o = st[sid]; cLanes.push({ x0: o.x + x0, len, y, z: o.z + z, n }); };
  cLane('body', -16.5, 8.0, 0.55, 4.5, 1);
  cLane('body', 8.5, 8.0, 0.55, 4.5, 1);
  cLane('final', -17.5, 35, 1.04, FZ, 4);
  const NC = cLanes.reduce((a, l) => a + l.n, 0);
  const gSlat = api.bake([P(box(1, 0.05, 1), C.grey, 0, 0, 0)]);
  const gCar = api.bake([
    P(box(5.0, 0.25, 2.4), C.ink2, 0, 0.125, 0),
    P(box(4.6, 0.9, 2.2), C.white, 0, 0.7, 0),
    P(box(2.4, 0.75, 1.9), C.line, -0.2, 1.52, 0),
    P(box(2.3, 0.45, 1.95), C.ink2, -0.2, 1.55, 0),
    P(box(0.2, 0.5, 2.25), C.mid, 2.2, 0.7, 0),
  ]);

  // ---------- beacons (one per station roof) ----------
  const beaconAt = [['control', 15.5, 7.8, -9, 0.8], ['body', 18.5, 12.6, -0.6, 3.2], ['paint', 18, 15.5, -1, 1.0], ['final', 18, 8.7, -9, 0.8]]
    .filter((b) => st[b[0]]).map(([id, x, y, z, mast]) => ({ x: st[id].x + x, y: y + mast, z: st[id].z + z, mast, by: y }));
  const gLamp = new THREE.CylinderGeometry(0.42, 0.48, 0.75, 10);
  const gSpark = new THREE.OctahedronGeometry(0.16, 0);

  // ---------- static bits, baked into one mesh ----------
  const parts = [];
  for (const r of robots) {
    parts.push(P(box(2.6, 0.3, 2.6), C.mid, r.x, 0.45, r.z));
    parts.push(P(box(2.0, 0.05, 2.0), C.cobalt, r.x, 0.61, r.z));
  }
  for (const r of robots.filter((x) => x.welder)) parts.push(P(box(1.4, 2.6, 1.1), C.grey, r.x + (r.x > st.body.x ? 2.2 : -2.2), 1.6, r.z - 1.0)); // controller
  {
    const o = st.final;
    for (const s of [-1, 1]) parts.push(P(box(34, 0.22, 0.22), C.grey, o.x, 0.9, o.z + FZ + s * 1.45));
    parts.push(P(box(34, 0.1, 2.8), C.ink2, o.x, 0.94, o.z + FZ));
    for (let i = 0; i < 8; i++) for (const s of [-1, 1]) parts.push(P(box(0.25, 0.65, 0.25), C.grey, o.x - 16 + i * (32 / 7), 0.55, o.z + FZ + s * 1.45));
    parts.push(P(box(0.05, 0.03, 0.35), C.mid, o.x, 0.315, o.z + FZ + 2.4)); // marker
    parts.push(P(box(36, 0.03, 0.3), C.mid, o.x, 0.315, o.z + FZ + 2.6)); // walkway line
  }
  for (const b of beaconAt) {
    parts.push(P(cyl(0.12, b.mast, 6), C.ink2, b.x, b.by + b.mast / 2, b.z));
    parts.push(P(cyl(0.55, 0.2, 10), C.ink2, b.x, b.y - 0.1, b.z));
  }
  const gStatic = api.bake(parts);
  geos.push(gTurret, gUpper, gFore, gTool, gSlat, gCar, gLamp, gSpark, gStatic);

  const addMesh = (m) => { m.frustumCulled = false; m.matrixAutoUpdate = false; m.updateMatrix(); api.scene.add(m); objs.push(m); return m; };
  addMesh(new THREE.Mesh(gStatic, api.matV));
  const inst = (g, mat, n) => {
    const m = new THREE.InstancedMesh(g, mat, n);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    return addMesh(m);
  };
  const imTurret = inst(gTurret, api.matV, NR), imUpper = inst(gUpper, api.matV, NR), imFore = inst(gFore, api.matV, NR), imTool = inst(gTool, api.matV, NR);
  const imSlat = inst(gSlat, api.matV, NS), imCar = inst(gCar, api.matV, NC);
  const matSpark = new THREE.MeshBasicMaterial({ color: 0xffffff }), matLamp = new THREE.MeshBasicMaterial({ color: 0xffffff });
  mats.push(matSpark, matLamp);
  const SPK = 4, NW = robots.filter((r) => r.welder).length;
  const imSpark = inst(gSpark, matSpark, Math.max(1, NW * SPK));
  const imLamp = inst(gLamp, matLamp, Math.max(1, beaconAt.length));

  // ---------- preallocated scratch ----------
  const mT = new THREE.Matrix4(), mU = new THREE.Matrix4(), mF = new THREE.Matrix4(), mW = new THREE.Matrix4(), mA = new THREE.Matrix4(), mB = new THREE.Matrix4();
  const vTip = new THREE.Vector3(), vA = new THREE.Vector3(), vS = new THREE.Vector3(), vP = new THREE.Vector3(), q0 = new THREE.Quaternion(), col = new THREE.Color();
  const cAmber = new THREE.Color(AMBER), cGreen = new THREE.Color(GREEN), cDim = new THREE.Color(DIM), cWhite = new THREE.Color(0xffffff);
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  // two-link IK in the robot's vertical plane, tool held at a fixed angle from vertical; writes 4 instance matrices
  function pose(r, k, tx, ty, tz) {
    const dx = tx - r.x, dz = tz - r.z, yaw = Math.atan2(-dz, dx), horiz = Math.hypot(dx, dz);
    const wr = horiz - LT * Math.sin(r.ta), wy = ty - LT * Math.cos(r.ta) - (r.y + SH);
    const d = clamp(Math.hypot(wr, wy), 0.6, L1 + L2 - 0.05);
    const phi = Math.atan2(wr, wy);
    const beta = Math.acos(clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1));
    const gam = Math.acos(clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1));
    const a1 = phi - beta, a2 = Math.PI - gam, a3 = r.ta - a1 - a2;
    mT.makeTranslation(r.x, r.y, r.z).multiply(mA.makeRotationY(yaw));
    imTurret.setMatrixAt(k, mT);
    mU.copy(mT).multiply(mA.makeTranslation(0, SH, 0)).multiply(mB.makeRotationZ(-a1));
    imUpper.setMatrixAt(k, mU);
    mF.copy(mU).multiply(mA.makeTranslation(0, L1, 0)).multiply(mB.makeRotationZ(-a2));
    imFore.setMatrixAt(k, mF);
    mW.copy(mF).multiply(mA.makeTranslation(0, L2, 0)).multiply(mB.makeRotationZ(-a3));
    imTool.setMatrixAt(k, mW);
    vTip.set(0, LT, 0).applyMatrix4(mW);
    r.tipX = vTip.x; r.tipY = vTip.y; r.tipZ = vTip.z;
  }
  // cycle target at time t (seconds into the cycle) -> vA; returns whether that segment is a weld pass
  function cycleTarget(r) {
    let t = r.t % r.total, i = 0;
    while (i < r.dur.length - 1 && t >= r.dur[i]) { t -= r.dur[i]; i++; }
    const a = r.pts[(i + r.pts.length - 1) % r.pts.length], b = r.pts[i], u = clamp(t / r.dur[i], 0, 1);
    vA.copy(a).lerp(b, r.weld[i] ? u : ease(u));
    return r.weld[i] && u > 0.04 && u < 0.96;
  }

  // ---------- state ----------
  let hold = false, hb = 0, off = 0; // hb: 0 running .. 1 at rest
  const holdNow = () => !api.links.some((l) => l.inRoute);

  function writeRobots() {
    const e = ease(hb);
    for (let k = 0; k < NR; k++) {
      const r = robots[k];
      const w = cycleTarget(r);
      vA.lerp(r.rest, e);
      r.welding = w && hb < 0.05;
      pose(r, k, vA.x, vA.y, vA.z);
    }
    imTurret.instanceMatrix.needsUpdate = imUpper.instanceMatrix.needsUpdate = imFore.instanceMatrix.needsUpdate = imTool.instanceMatrix.needsUpdate = true;
  }
  function writeConveyors() {
    let k = 0;
    for (const l of lanes) {
      const sp = l.len / l.n;
      for (let i = 0; i < l.n; i++) {
        const x = l.x0 + (((i * sp + off) % l.len) + l.len) % l.len;
        mA.makeScale(0.3, 1, l.w); mA.setPosition(x, l.y, l.z);
        imSlat.setMatrixAt(k++, mA);
      }
    }
    imSlat.instanceMatrix.needsUpdate = true;
    k = 0;
    for (const l of cLanes) {
      const sp = l.len / l.n;
      for (let i = 0; i < l.n; i++) {
        const u = (((i * sp + off * 0.8) % l.len) + l.len) % l.len;
        const s = Math.max(0.001, Math.min(1, u / 0.9, (l.len - u) / 0.9));
        vP.set(l.x0 + u, l.y, l.z); vS.set(s, s, s);
        mA.compose(vP, q0, vS);
        imCar.setMatrixAt(k++, mA);
      }
    }
    imCar.instanceMatrix.needsUpdate = true;
  }
  function writeSparks(now) {
    let k = 0;
    for (const r of robots) {
      if (!r.welder) continue;
      for (let j = 0; j < SPK; j++) {
        let s = 0.001;
        if (r.welding) {
          const n = Math.sin(now * 0.037 * (j + 1) + j * 1.7 + r.x) * 0.5 + 0.5;
          s = j === 0 ? 0.9 + 0.6 * n : 0.35 + 0.9 * n;
          vP.set(r.tipX + (j ? Math.sin(now * 0.011 * j + j) * 0.35 : 0), r.tipY - (j ? n * 0.4 : 0), r.tipZ + (j ? Math.cos(now * 0.013 * j + 2 * j) * 0.35 : 0));
        } else vP.set(r.tipX, r.tipY, r.tipZ);
        vS.set(s, s, s);
        mA.compose(vP, q0, vS);
        imSpark.setMatrixAt(k, mA);
        imSpark.setColorAt(k, j === 0 ? cWhite : cAmber);
        k++;
      }
    }
    imSpark.instanceMatrix.needsUpdate = true;
    if (imSpark.instanceColor) imSpark.instanceColor.needsUpdate = true;
  }
  function writeBeacons(now) {
    let on = true;
    if (hold && api.ambient() && !api.reduced()) on = Math.floor(now / 450) % 2 === 0;
    col.copy(hold ? (on ? cAmber : cDim) : cGreen);
    for (let k = 0; k < beaconAt.length; k++) {
      const b = beaconAt[k];
      mA.makeTranslation(b.x, b.y + 0.375, b.z);
      imLamp.setMatrixAt(k, mA);
      imLamp.setColorAt(k, col);
    }
    imLamp.instanceMatrix.needsUpdate = true;
    if (imLamp.instanceColor) imLamp.instanceColor.needsUpdate = true;
  }
  function writeAll(now) { writeRobots(); writeConveyors(); writeSparks(now); writeBeacons(now); }

  // initial: reduced motion or hold -> rest pose; otherwise a working pose
  hold = holdNow();
  hb = hold || api.reduced() ? 1 : 0;
  writeAll(0);
  api.invalidate();

  return {
    name: 'machines',
    update(now, dt) {
      if (api.reduced()) return;
      const d = clamp(dt || 0, 0, 0.1);
      hb = clamp(hb + (hold ? d : -d) / 1.2, 0, 1); // ease into / out of HOLD over ~1.2 s
      const run = 1 - hb;
      if (run > 0) {
        for (let k = 0; k < NR; k++) robots[k].t += d * run;
        off += 1.4 * d * run;
        if (off > 1e6) off = 0;
      }
      writeAll(now);
    },
    onLinkState() {
      const h = holdNow();
      if (h === hold) return;
      hold = h;
      // no animation loop for us (reduced motion or ambient off): snap to the new state
      if (api.reduced() || !api.ambient()) { hb = api.reduced() || hold ? 1 : 0; writeAll(0); }
      else writeBeacons(0);
      api.invalidate();
    },
    get hold() { return hold; },
    dispose() {
      for (const o of objs) { api.scene.remove(o); if (o.isInstancedMesh && o.dispose) o.dispose(); }
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      objs.length = 0;
    },
  };
}
