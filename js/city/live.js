// live.js: two free, keyless live feeds for the Chennai city page.
// 1) Open-Meteo current weather for Chennai (api.open-meteo.com, refreshed every 60 s) drives ONE
//    free-space optical (FSO) QKD link between two rooftops. Rain and cloud raise its loss, its QBER
//    and lower its key rate. Fibre links are underground and are not affected by weather.
//    Rain attenuation: Carbonneaux model for FSO, a_rain = 1.076 * R^0.67 dB/km (R in mm/h).
//    Clear air 0.5 dB/km, plus an assumed cloud/haze term of 0.03 dB/km per % cloud cover (simulation assumption).
// 2) Wikimedia EventStreams recentchange (stream.wikimedia.org, server-sent events) as "live key demand":
//    every real edit event spends 256 bits from the network's key buffer, which the BB84 links refill.
// If a feed fails, the page falls back to a static model and says "offline". Everything else is a simulation.
const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const h2 = (q) => (q <= 0 || q >= 1 ? 0 : -q * Math.log2(q) - (1 - q) * Math.log2(1 - q));

export function startLive(api) {
  const { THREE, scene, Q, invalidate, ll } = api;
  // ---- FSO rooftop link: Egmore area to Anna Salai area (about 2 km)
  const a = ll(13.0745, 80.2600), b = ll(13.0590, 80.2640), H = 70;
  const km = Math.hypot(b.x - a.x, b.y - a.y) / 1000;
  const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(a.x, H, -a.y), new THREE.Vector3(b.x, H, -b.y)]);
  const beamMat = new THREE.LineDashedMaterial({ color: 0x1f45d6, dashSize: 30, gapSize: 18 });
  const beam = new THREE.Line(g, beamMat); beam.computeLineDistances(); scene.add(beam);
  const mastGeo = new THREE.CylinderGeometry(6, 6, H, 6); mastGeo.translate(0, H / 2, 0);
  const masts = new THREE.InstancedMesh(mastGeo, new THREE.MeshLambertMaterial({ color: 0x1f45d6 }), 2);
  const m = new THREE.Matrix4();
  masts.setMatrixAt(0, m.makeTranslation(a.x, 0, -a.y)); masts.setMatrixAt(1, m.makeTranslation(b.x, 0, -b.y)); scene.add(masts);

  let wx = null, wxAt = null, seed = 77;
  const fso = { lossDb: 0, qber: 0, rate: 0, measured: 0 };
  function model() {
    const R = wx ? wx.precipitation : 0, cloud = wx ? wx.cloud_cover : 20;
    const perKm = 0.5 + 1.076 * Math.pow(Math.max(0, R), 0.67) + 0.03 * cloud;
    fso.lossDb = perKm * km + 3; // + 3 dB fixed geometric / pointing loss (assumption)
    const eta = Math.pow(10, -fso.lossDb / 10);
    const s = eta * 0.5 * 0.2, bg = 2e-4; // mean photon 0.5, detector 0.2, daylight background per pulse (assumptions)
    fso.qber = (0.01 * s + 0.5 * bg) / (s + bg);
    fso.rate = 1e8 * (s + bg) * 0.5 * Math.max(0, 1 - 2 * h2(fso.qber)); // 100 MHz source, half the bases match
    const run = Q.bb84({ n: 512, noise: fso.qber, seed: seed++ });
    fso.measured = run.qber;
    beamMat.color.setHex(fso.qber > 0.11 ? 0xc62828 : fso.qber > 0.07 ? 0xd99a1e : 0x1f45d6);
    $('l-fso').textContent = fso.lossDb.toFixed(1) + ' dB, QBER ' + (fso.measured * 100).toFixed(1) + '%';
    $('l-fso').className = fso.qber > 0.11 ? 'bad' : 'ok';
    $('l-fsor').textContent = fso.rate > 0 ? fmt(fso.rate) + ' bit/s' : 'aborted';
    invalidate();
  }
  async function pullWeather() {
    try {
      const u = 'https://api.open-meteo.com/v1/forecast?latitude=13.0625&longitude=80.255&current=temperature_2m,relative_humidity_2m,precipitation,cloud_cover&timezone=Asia%2FKolkata';
      const r = await fetch(u, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status);
      const j = await r.json(); wx = j.current; wxAt = new Date();
      $('l-wx').textContent = wx.temperature_2m + ' °C, ' + wx.relative_humidity_2m + '% RH, rain ' + wx.precipitation + ' mm, cloud ' + wx.cloud_cover + '%';
      setLive('wx', true);
    } catch (_) { wx = null; $('l-wx').textContent = 'offline, using clear-sky model'; setLive('wx', false); }
    model();
  }
  // ---- Wikimedia live demand against the network key buffer
  let buffer = 0, spent = 0, events = 0, starved = 0; const evTimes = [];
  api.onKey = (bits) => { buffer = Math.min(5e6, buffer + bits); };
  function demand() {
    events++; evTimes.push(performance.now());
    if (buffer >= 256) { buffer -= 256; spent += 256; } else starved++;
  }
  let es = null;
  function openStream() {
    try {
      es = new EventSource('https://stream.wikimedia.org/v2/stream/recentchange');
      es.onopen = () => setLive('wm', true);
      es.onmessage = demand;
      es.onerror = () => { setLive('wm', false); };
    } catch (_) { setLive('wm', false); }
  }
  const up = { wx: false, wm: false };
  function setLive(k, ok) {
    up[k] = ok;
    const any = up.wx || up.wm;
    $('l-badge').textContent = any ? 'LIVE' : 'offline';
    $('l-badge').className = any ? 'live on' : 'live';
  }
  setInterval(() => {
    const now = performance.now(); while (evTimes.length && now - evTimes[0] > 10000) evTimes.shift();
    $('l-ev').textContent = up.wm ? (evTimes.length / 10).toFixed(1) + ' edits/s' : 'offline';
    $('l-buf').textContent = fmt(buffer) + ' bits';
    $('l-sp').textContent = fmt(spent) + ' bits (' + fmt(events) + ' requests' + (starved ? ', ' + fmt(starved) + ' waited' : '') + ')';
    $('l-at').textContent = (wxAt ? 'weather ' + wxAt.toLocaleTimeString('en-GB') : 'weather offline') + ' · ' + new Date().toLocaleTimeString('en-GB');
  }, 1000);
  $('live').hidden = false;
  pullWeather(); setInterval(pullWeather, 60000);
  openStream();
  document.addEventListener('visibilitychange', () => { if (document.hidden && es) { es.close(); es = null; setLive('wm', false); } else if (!document.hidden && !es) openStream(); });
}
