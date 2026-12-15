/* chart.js — a small canvas chart: series of points with optional error bars,
 * dashed theory lines and horizontal reference lines. Global `Chart`. */
(function () {
  'use strict';
  function setup(canvas) {
    const dpr = window.devicePixelRatio || 1, r = canvas.getBoundingClientRect();
    canvas.width = Math.max(300, r.width) * dpr; canvas.height = Math.max(180, r.height) * dpr;
    const ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w: Math.max(300, r.width), h: Math.max(180, r.height) };
  }
  /** opts.progress (0..1, default 1): animation phase; points and bars grow from the x axis, left to right.
   *  opts: {x:[min,max], y:[min,max], xlabel, ylabel, xfmt, yfmt, series:[{color, points:[{x,y,err}], theory:[{x,y}], label}], hlines:[{y,label,color}], bars:[{label,value}]} */
  function draw(canvas, o) {
    const { ctx, w, h } = setup(canvas);
    const m = { l: 54, r: 14, t: 14, b: 42 };
    const X = (v) => m.l + (v - o.x[0]) / (o.x[1] - o.x[0]) * (w - m.l - m.r);
    const Y = (v) => h - m.b - (v - o.y[0]) / (o.y[1] - o.y[0]) * (h - m.t - m.b);
    ctx.clearRect(0, 0, w, h);
    const prog = o.progress == null ? 1 : Math.max(0, Math.min(1, o.progress));
    const grow = (xf) => { const u = Math.max(0, Math.min(1, (prog - xf * 0.6) / 0.4)); return 1 - Math.pow(1 - u, 3); };
    ctx.font = '11px "JetBrains Mono", monospace'; ctx.fillStyle = '#8a90a0'; ctx.strokeStyle = '#e3e6ee'; ctx.lineWidth = 1;
    const yt = o.yticks || 5, xt = o.xticks || 5;
    for (let i = 0; i <= yt; i++) {
      const v = o.y[0] + (o.y[1] - o.y[0]) * i / yt, y = Y(v);
      ctx.beginPath(); ctx.moveTo(m.l, y); ctx.lineTo(w - m.r, y); ctx.stroke();
      ctx.textAlign = 'right'; ctx.fillText((o.yfmt || String)(v), m.l - 6, y + 4);
    }
    if (o.bars) {
      const n = o.bars.length, bw = (w - m.l - m.r) / n;
      o.bars.forEach((b, i) => {
        ctx.fillStyle = b.color || '#1f45d6'; const y = Y(o.y[0] + (b.value - o.y[0]) * grow(i / n));
        ctx.fillRect(m.l + i * bw + 2, y, bw - 4, Y(o.y[0]) - y);
        ctx.fillStyle = '#8a90a0'; ctx.textAlign = 'center'; ctx.fillText(b.label, m.l + i * bw + bw / 2, h - m.b + 14);
      });
    } else {
      for (let i = 0; i <= xt; i++) {
        const v = o.x[0] + (o.x[1] - o.x[0]) * i / xt, x = X(v);
        ctx.textAlign = 'center'; ctx.fillText((o.xfmt || String)(v), x, h - m.b + 16);
      }
    }
    ctx.fillStyle = '#5b6170'; ctx.font = '12px Inter, sans-serif'; ctx.textAlign = 'center';
    if (o.xlabel) ctx.fillText(o.xlabel, m.l + (w - m.l - m.r) / 2, h - 6);
    if (o.ylabel) { ctx.save(); ctx.translate(13, m.t + (h - m.t - m.b) / 2); ctx.rotate(-Math.PI / 2); ctx.fillText(o.ylabel, 0, 0); ctx.restore(); }
    (o.hlines || []).forEach((l) => {
      ctx.strokeStyle = l.color || '#8a90a0'; ctx.setLineDash([2, 3]); ctx.beginPath(); ctx.moveTo(m.l, Y(l.y)); ctx.lineTo(w - m.r, Y(l.y)); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = l.color || '#8a90a0'; ctx.textAlign = 'right'; ctx.font = '11px Inter, sans-serif'; ctx.fillText(l.label, w - m.r - 4, Y(l.y) - 4);
    });
    (o.series || []).forEach((s) => {
      ctx.strokeStyle = s.color; ctx.fillStyle = s.color; ctx.lineWidth = 1.5;
      if (s.theory) { ctx.setLineDash([6, 4]); ctx.beginPath(); s.theory.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y)))); ctx.stroke(); ctx.setLineDash([]); }
      s.points.forEach((p) => {
        const g = grow((p.x - o.x[0]) / (o.x[1] - o.x[0])); if (g <= 0) return;
        const py = o.y[0] + (p.y - o.y[0]) * g, pe = (p.err || 0) * g;
        ctx.globalAlpha = Math.min(1, g * 1.5);
        if (pe) { ctx.beginPath(); ctx.moveTo(X(p.x), Y(py - pe)); ctx.lineTo(X(p.x), Y(py + pe)); ctx.stroke(); }
        ctx.beginPath(); ctx.arc(X(p.x), Y(py), 3.2, 0, 7); ctx.fill();
        ctx.globalAlpha = 1;
      });
    });
  }
  window.Chart = { draw };
})();
