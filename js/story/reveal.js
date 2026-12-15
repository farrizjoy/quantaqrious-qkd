/* reveal.js: scroll behaviour for the story page (index.html).
 * - [data-reveal] elements fade and slide up when they enter the screen,
 *   staggered within each section.
 * - Top bar progress line and the section dot that is current.
 * - Sets data-active="1" on each .demo and [data-hero3d] while at least 25%
 *   of it (or 25% of the viewport) is visible, removes it otherwise, and
 *   fires a "demo:active" event ({detail: {active}}) on the element.
 * - prefers-reduced-motion: no transforms, everything visible at once.
 * Plain script, no build step. Exposes window.StoryReveal.
 */
(function () {
  'use strict';
  const doc = document.documentElement;
  const reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (reduced) doc.classList.add('rm');
  const hasIO = typeof window.IntersectionObserver === 'function';

  function init() {
    /* ---- reveals ---- */
    const items = Array.prototype.slice.call(document.querySelectorAll('[data-reveal]'));
    // stagger: index within the nearest section
    const counts = new Map();
    items.forEach(function (el) {
      const sec = el.closest('[data-sec]') || document.body;
      const i = counts.get(sec) || 0;
      counts.set(sec, i + 1);
      el.style.setProperty('--rd', Math.min(i * 0.09, 0.6).toFixed(2) + 's');
    });
    if (reduced || !hasIO) {
      items.forEach(function (el) { el.classList.add('in'); });
    } else {
      const ro = new IntersectionObserver(function (es) {
        es.forEach(function (e) {
          if (e.isIntersecting) { e.target.classList.add('in'); ro.unobserve(e.target); }
        });
      }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
      items.forEach(function (el) { ro.observe(el); });
      // safety: anything already above the fold or missed gets shown
      setTimeout(function () {
        items.forEach(function (el) {
          const r = el.getBoundingClientRect();
          if (r.bottom < 0) el.classList.add('in');
        });
      }, 1500);
    }

    /* ---- demo activity ---- */
    const hosts = Array.prototype.slice.call(document.querySelectorAll('.demo, [data-hero3d]'));
    function setActive(el, on) {
      const was = el.getAttribute('data-active') === '1';
      if (on === was) return;
      if (on) el.setAttribute('data-active', '1'); else el.removeAttribute('data-active');
      try { el.dispatchEvent(new CustomEvent('demo:active', { detail: { active: on } })); } catch (err) { /* old browsers */ }
    }
    if (hasIO) {
      const th = []; for (let i = 0; i <= 20; i++) th.push(i / 20);
      const ao = new IntersectionObserver(function (es) {
        const vh = window.innerHeight || 800;
        es.forEach(function (e) {
          const visH = e.intersectionRect ? e.intersectionRect.height : 0;
          const on = e.isIntersecting && (e.intersectionRatio >= 0.25 || visH >= 0.25 * vh);
          setActive(e.target, on);
        });
      }, { threshold: th });
      hosts.forEach(function (el) { ao.observe(el); });
    } else {
      hosts.forEach(function (el) { setActive(el, true); });
    }

    /* ---- progress line + current section dot ---- */
    const bar = document.getElementById('progress');
    const dots = Array.prototype.slice.call(document.querySelectorAll('.dots a'));
    const secs = dots.map(function (a) { return document.querySelector(a.getAttribute('href')); });
    let queued = false;
    function update() {
      queued = false;
      const max = doc.scrollHeight - window.innerHeight;
      const y = window.scrollY || doc.scrollTop || 0;
      if (bar) bar.style.transform = 'scaleX(' + (max > 0 ? Math.min(1, Math.max(0, y / max)) : 0) + ')';
      const mid = (window.innerHeight || 800) * 0.45;
      let cur = -1;
      secs.forEach(function (s, i) { if (s && s.getBoundingClientRect().top <= mid) cur = i; });
      dots.forEach(function (a, i) { if (i === cur) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
    }
    function onScroll() { if (!queued) { queued = true; requestAnimationFrame(update); } }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    update();
  }

  window.StoryReveal = { reduced: reduced };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
