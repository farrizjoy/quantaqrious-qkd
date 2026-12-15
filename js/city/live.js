// live.js: free, keyless live feeds for the Chennai city page, drawn into the 3D scene.
// 1) Open-Meteo forecast API, current values for Chennai (every 60 s): temperature, humidity, wind,
//    pressure, rain, cloud, visibility, UV, day/night. 2) Open-Meteo air-quality API: PM2.5, PM10, US AQI.
//    These drive rain particles, a drifting cloud layer, distance fog, an AQI haze tint, wind streaks and
//    sun position / day-night lighting, plus ONE free-space optical (FSO) QKD link between two rooftops.
//    FSO loss per km = clear air 0.5 dB + rain (Carbonneaux: 1.076 R^0.67) + fog/haze from visibility
//    (Kim model, 1550 nm) + an assumed 0.01 dB per ug/m3 of PM2.5 (simulation assumption). Fibre is not affected.
// 3) Wikimedia EventStreams recentchange as live key demand: each real edit spends 256 key bits.
// If a feed fails, the page shows "offline" and keeps the static visuals. Everything else is a simulation.
const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const h2 = (q) => (q <= 0 || q >= 1 ? 0 : -q * Math.log2(q) - (1 - q) * Math.log2(1 - q));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const LAT = 13.0625, LON = 80.255;

export function startLive(api) {
  const { THREE, scene, Q, invalidate, ll, hemi, sun, camera, controls } = api;
  // ---------- FSO rooftop link (Egmore to Anna Salai, about 2 km)
  const a = ll(13.0745, 80.2600), b = ll(13.0590, 80.2640), H = 70;
  const km = Math.hypot(b.x - a.x, b.y - a.y) / 1000;
  const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(a.x, H, -a.y), new THREE.Vector3(b.x, H, -b.y)]);
  const beamMat = new THREE.LineDashedMaterial({ color: 0x1f45d6, dashSize: 30, gapSize: 18 });
  const beam = new THREE.Line(g, beamMat); beam.computeLineDistances(); scene.add(beam);
  const mastGeo = new THREE.CylinderGeometry(6, 6, H, 6); mastGeo.translate(0, H / 2, 0);
  const masts = new THREE.InstancedMesh(mastGeo, new THREE.MeshLambertMaterial({ color: 0x1f45d6 }), 2);
  const m4 = new THREE.Matrix4();
  masts.setMatrixAt(0, m4.makeTranslation(a.x, 0, -a.y)); masts.setMatrixAt(1, m4.makeTranslation(b.x, 0, -b.y)); scene.add(masts);

  // ---------- rain: one Points cloud around the view, count scaled by precipitation (capped)
  const RAIN_MAX = 6000, RBOX = 2600, RTOP = 900;
  const rpos = new Float32Array(RAIN_MAX * 3);
  for (let i = 0; i < RAIN_MAX; i++) { rpos[i * 3] = (Math.random() - 0.5) * RBOX * 2; rpos[i * 3 + 1] = Math.random() * RTOP; rpos[i * 3 + 2] = (Math.random() - 0.5) * RBOX * 2; }
  const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.BufferAttribute(rpos, 3)); rg.setDrawRange(0, 0);
  const rain = new THREE.Points(rg, new THREE.PointsMaterial({ color: 0x6f86c9, size: 3.2, transparent: true, opacity: 0.7, depthWrite: false }));
  rain.frustumCulled = false; scene.add(rain);
  // ---------- clouds: one InstancedMesh of flattened spheres, opacity by cloud cover, drifting with wind
  const CLOUDS = 48;
  const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false });
  const clouds = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), cloudMat, CLOUDS);
  const cl = []; for (let i = 0; i < CLOUDS; i++) cl.push({ x: (Math.random() - 0.5) * 9000, z: (Math.random() - 0.5) * 9000, s: 250 + Math.random() * 500, y: 1100 + Math.random() * 300 });
  clouds.frustumCulled = false; scene.add(clouds);
  // ---------- wind streaks: one LineSegments, moving in the real wind direction
  const STREAKS = 360, spos = new Float32Array(STREAKS * 6), sbase = [];
  for (let i = 0; i < STREAKS; i++) sbase.push({ x: (Math.random() - 0.5) * 7000, z: (Math.random() - 0.5) * 7000, y: 120 + Math.random() * 260, ph: Math.random() });
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(spos, 3));
  const streaks = new THREE.LineSegments(sg, new THREE.LineBasicMaterial({ color: 0x8aa0e0, transparent: true, opacity: 0.55 }));
  streaks.frustumCulled = false; scene.add(streaks);

  let wx = null, aq = null, wxAt = null, seed = 77;
  const fso = { lossDb: 0, qber: 0, rate: 0, measured: 0 };
  const bgDay = new THREE.Color(0xbcd3ea), bgNight = new THREE.Color(0x1a2033), haze = new THREE.Color(0xe6d9c0), tmpC = new THREE.Color();

  function kimDbPerKm(Vkm) {
    const V = clamp(Vkm, 0.05, 100), q = V > 50 ? 1.6 : V > 6 ? 1.3 : V > 1 ? 0.16 * V + 0.34 : V > 0.5 ? V - 0.5 : 0;
    return 4.343 * (3.91 / V) * Math.pow(1550 / 550, -q);
  }
  function model() {
    const R = wx ? wx.precipitation : 0, Vkm = wx && wx.visibility != null ? wx.visibility / 1000 : 20, pm = aq ? aq.pm2_5 : 30;
    const rainDb = 1.076 * Math.pow(Math.max(0, R), 0.67), fogDb = kimDbPerKm(Vkm), pmDb = 0.01 * pm;
    fso.lossDb = (0.5 + rainDb + fogDb + pmDb) * km + 3; // + 3 dB fixed geometric / pointing loss (assumption)
    const eta = Math.pow(10, -fso.lossDb / 10);
    const s = eta * 0.5 * 0.2, bg = wx && !wx.is_day ? 2e-5 : 2e-4; // mean photon 0.5, detector 0.2, sky background (assumptions)
    fso.qber = (0.01 * s + 0.5 * bg) / (s + bg);
    fso.rate = 1e8 * (s + bg) * 0.5 * Math.max(0, 1 - 2 * h2(fso.qber));
    fso.measured = Q.bb84({ n: 512, noise: fso.qber, seed: seed++ }).qber;
    beamMat.color.setHex(fso.qber > 0.11 ? 0xc62828 : fso.qber > 0.07 ? 0xd99a1e : 0x1f45d6);
    set('l-fso', fso.lossDb.toFixed(1) + ' dB · QBER ' + (fso.measured * 100).toFixed(1) + '%', fso.qber > 0.11 ? 'bad' : 'ok');
    set('l-fsor', fso.rate > 0 ? fmt(fso.rate) + ' bit/s' : 'aborted, too lossy');
    set('l-fsob', 'rain ' + (rainDb * km).toFixed(2) + ' · haze ' + (fogDb * km).toFixed(2) + ' · PM ' + (pmDb * km).toFixed(2) + ' dB');
    applyScene();
  }
  function set(id, t, cls) { const e = $(id); if (!e) return; e.textContent = t; if (cls) e.className = cls; }
  function gauge(id, v, max, txt) { const e = $(id); if (!e) return; e.querySelector('i').style.width = clamp(v / max * 100, 2, 100) + '%'; e.querySelector('b').textContent = txt; }

  // sun position from the real clock (simple NOAA-style approximation)
  function sunDir(d) {
    const rad = Math.PI / 180, doy = Math.floor((d - new Date(Date.UTC(d.getUTCFullYear(), 0, 0))) / 864e5);
    const decl = -23.44 * Math.cos(rad * 360 / 365 * (doy + 10));
    const utcH = d.getUTCHours() + d.getUTCMinutes() / 60, ha = (utcH + LON / 15 - 12) * 15;
    const el = Math.asin(Math.sin(LAT * rad) * Math.sin(decl * rad) + Math.cos(LAT * rad) * Math.cos(decl * rad) * Math.cos(ha * rad));
    const az = Math.atan2(-Math.sin(ha * rad), Math.tan(decl * rad) * Math.cos(LAT * rad) - Math.sin(LAT * rad) * Math.cos(ha * rad));
    return { el, az };
  }
  function applyScene() {
    const sd = sunDir(new Date()), day = wx ? !!wx.is_day : sd.el > 0;
    sun.position.set(Math.sin(sd.az) * Math.cos(sd.el), Math.max(0.05, Math.sin(sd.el)), -Math.cos(sd.az) * Math.cos(sd.el));
    sun.intensity = day ? 0.6 + 1.4 * Math.max(0, Math.sin(sd.el)) : 0.15;
    hemi.intensity = day ? 1.6 : 0.55;
    const aqi = aq ? aq.us_aqi : 0;
    tmpC.copy(day ? bgDay : bgNight).lerp(haze, day ? clamp(aqi / 250, 0, 0.6) : 0);
    scene.background.copy(tmpC); scene.fog.color.copy(tmpC);
    const V = wx && wx.visibility != null ? wx.visibility : 20000;
    scene.fog.far = clamp(V * 1.1, 2500, 20000); scene.fog.near = scene.fog.far * 0.3;
    rg.setDrawRange(0, Math.round(clamp((wx ? wx.precipitation : 0) / 8, 0, 1) * RAIN_MAX));
    cloudMat.opacity = 0.55 * clamp((wx ? wx.cloud_cover : 0) / 100, 0, 1);
    clouds.visible = cloudMat.opacity > 0.02;
    document.body.classList.toggle('night', !day);
    invalidate();
  }

  async function pullWeather() {
    try {
      const u = 'https://api.open-meteo.com/v1/forecast?latitude=' + LAT + '&longitude=' + LON + '&current=temperature_2m,relative_humidity_2m,precipitation,cloud_cover,wind_speed_10m,wind_direction_10m,surface_pressure,visibility,uv_index,is_day&timezone=Asia%2FKolkata';
      const r = await fetch(u, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status);
      wx = (await r.json()).current; wxAt = new Date();
      gauge('g-t', wx.temperature_2m - 15, 30, wx.temperature_2m.toFixed(1) + ' °C');
      gauge('g-h', wx.relative_humidity_2m, 100, wx.relative_humidity_2m + ' %');
      gauge('g-w', wx.wind_speed_10m, 50, wx.wind_speed_10m.toFixed(0) + ' km/h ' + compass(wx.wind_direction_10m));
      gauge('g-p', wx.surface_pressure - 990, 40, wx.surface_pressure.toFixed(0) + ' hPa');
      gauge('g-r', wx.precipitation, 10, wx.precipitation.toFixed(1) + ' mm');
      gauge('g-c', wx.cloud_cover, 100, wx.cloud_cover + ' %');
      gauge('g-v', (wx.visibility || 0) / 1000, 30, ((wx.visibility || 0) / 1000).toFixed(1) + ' km');
      gauge('g-u', wx.uv_index || 0, 11, (wx.uv_index || 0).toFixed(1) + (wx.is_day ? ' · day' : ' · night'));
      setLive('wx', true);
    } catch (_) { wx = null; setLive('wx', false); }
    model();
  }
  async function pullAir() {
    try {
      const u = 'https://air-quality-api.open-meteo.com/v1/air-quality?latitude=' + LAT + '&longitude=' + LON + '&current=pm2_5,pm10,us_aqi';
      const r = await fetch(u, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status);
      aq = (await r.json()).current;
      gauge('g-a', aq.us_aqi, 300, String(aq.us_aqi) + ' AQI');
      gauge('g-pm', aq.pm2_5, 150, aq.pm2_5.toFixed(0) + ' / ' + aq.pm10.toFixed(0) + ' µg/m³');
      setLive('aq', true);
    } catch (_) { aq = null; setLive('aq', false); }
    model();
  }
  const compass = (d) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((d % 360) + 360) % 360 / 45) % 8];

  // ---------- Wikimedia live demand against the network key buffer
  let buffer = 0, spent = 0, events = 0, starved = 0; const evTimes = [];
  api.onKey = (bits) => { buffer = Math.min(5e6, buffer + bits); };
  function demand() { events++; evTimes.push(performance.now()); if (buffer >= 256) { buffer -= 256; spent += 256; } else starved++; }
  let es = null;
  function openStream() {
    try {
      es = new EventSource('https://stream.wikimedia.org/v2/stream/recentchange');
      es.onopen = () => setLive('wm', true); es.onmessage = demand; es.onerror = () => setLive('wm', false);
    } catch (_) { setLive('wm', false); }
  }
  const up = { wx: false, aq: false, wm: false };
  function setLive(k, ok) {
    up[k] = ok; const any = up.wx || up.aq || up.wm;
    set('l-badge', any ? 'LIVE' : 'offline', any ? 'live on' : 'live');
    set('l-src', ['Open-Meteo weather', 'Open-Meteo air quality', 'Wikimedia EventStreams'].map((n, i) => n + (up[['wx', 'aq', 'wm'][i]] ? '' : ' (offline)')).join(' · '));
  }
  setInterval(() => {
    const now = performance.now(); while (evTimes.length && now - evTimes[0] > 10000) evTimes.shift();
    set('l-ev', up.wm ? (evTimes.length / 10).toFixed(1) + ' edits/s' : 'offline');
    set('l-buf', fmt(buffer) + ' bits');
    set('l-sp', fmt(spent) + ' bits · ' + fmt(events) + ' requests' + (starved ? ', ' + fmt(starved) + ' waited' : ''));
    set('l-at', (wxAt ? 'Weather at ' + wxAt.toLocaleTimeString('en-GB') : 'Weather offline') + ' · now ' + new Date().toLocaleTimeString('en-GB'));
    api.demandRate = evTimes.length / 10;
  }, 1000);

  // ---------- animation: 30 fps only while something moves and the tab is visible
  let last = performance.now();
  setInterval(() => {
    if (document.hidden) return;
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
    const cx = controls.target.x, cz = controls.target.z;
    const n = rg.drawRange.count;
    if (n > 0) {
      const fall = 900 * dt;
      for (let i = 0; i < n; i++) { const k = i * 3 + 1; rpos[k] -= fall; if (rpos[k] < 0) { rpos[k] += RTOP; rpos[k - 1] = cx + (Math.random() - 0.5) * RBOX * 2; rpos[k + 1] = cz + (Math.random() - 0.5) * RBOX * 2; } }
      rg.attributes.position.needsUpdate = true;
    }
    const ws = wx ? wx.wind_speed_10m : 8, wd = ((wx ? wx.wind_direction_10m : 225) + 180) * Math.PI / 180; // blows TOWARD
    const vx = Math.sin(wd) * ws * 6, vz = -Math.cos(wd) * ws * 6, len = 30 + ws * 4;
    for (let i = 0; i < STREAKS; i++) {
      const s0 = sbase[i]; s0.x += vx * dt; s0.z += vz * dt;
      if (Math.abs(s0.x - cx) > 3500) s0.x = cx - Math.sign(s0.x - cx) * 3500; if (Math.abs(s0.z - cz) > 3500) s0.z = cz - Math.sign(s0.z - cz) * 3500;
      const j = i * 6, ux = Math.sin(wd) * len, uz = -Math.cos(wd) * len;
      spos[j] = s0.x; spos[j + 1] = s0.y; spos[j + 2] = s0.z; spos[j + 3] = s0.x + ux; spos[j + 4] = s0.y; spos[j + 5] = s0.z + uz;
    }
    sg.attributes.position.needsUpdate = true;
    if (clouds.visible) {
      const q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
      for (let i = 0; i < CLOUDS; i++) { const c = cl[i]; c.x += vx * 0.4 * dt; c.z += vz * 0.4 * dt; if (Math.abs(c.x - cx) > 4500) c.x = cx - Math.sign(c.x - cx) * 4500; if (Math.abs(c.z - cz) > 4500) c.z = cz - Math.sign(c.z - cz) * 4500; clouds.setMatrixAt(i, m4.compose(p.set(c.x, c.y, c.z), q, sc.set(c.s, c.s * 0.22, c.s * 0.7))); }
      clouds.instanceMatrix.needsUpdate = true;
    }
    invalidate();
  }, 33);

  $('live').hidden = false; $('envpanel').hidden = false;
  const inDrawer = (() => { try { const c = $('live'); return !!(c && typeof c.closest === 'function' && c.closest('#drawer')); } catch (_) { return false; } })();
  if (!inDrawer) { const card = $('live'), btn = document.createElement('button'); btn.className = 'mini'; btn.title = 'Collapse (W)';
    const setMin = (v) => { card.classList.toggle('min', v); btn.textContent = v ? '+' : '–'; try { localStorage.setItem('qq-wx-min', v ? '1' : '0'); } catch (_) {} };
    btn.onclick = () => setMin(!card.classList.contains('min')); card.querySelector('h2').append(btn);
    document.addEventListener('keydown', (e) => { if ((e.key === 'w' || e.key === 'W') && !e.ctrlKey && !e.metaKey && !/INPUT|TEXTAREA/.test(e.target.tagName || '')) setMin(!card.classList.contains('min')); });
    let m0 = false; try { m0 = localStorage.getItem('qq-wx-min') === '1'; } catch (_) {} setMin(m0); }
  setLive('wx', false);
  applyScene();
  pullWeather(); pullAir(); setInterval(pullWeather, 60000); setInterval(pullAir, 300000);
  setInterval(applyScene, 60000); // sun moves with the clock
  openStream();
  document.addEventListener('visibilitychange', () => { if (document.hidden && es) { es.close(); es = null; setLive('wm', false); } else if (!document.hidden && !es) openStream(); });
}
