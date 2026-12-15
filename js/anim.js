/* anim.js — motion styles for the demonstrator (injected so css/style.css stays untouched).
   All movement lives inside @media (prefers-reduced-motion: no-preference); without it the
   page shows the final state. The JS side (timelines) is in app.js: window.QQAnim. */
(function () {
  'use strict';
  if (typeof document === 'undefined' || document.getElementById('anim-css')) return;
  const css = `
/* ---- static pieces (always on) ---- */
.explain details.more, #b-verdict details.more, .steps details.more { margin: 4px 0 0; font-size: 13.5px; color: var(--ink-2, #5b6170); }
.explain details.more summary, #b-verdict details.more summary, .steps details.more summary { font-weight: 500; font-size: 12.5px; color: var(--q, #1f45d6); display: inline-block; list-style: none; }
details.more summary::-webkit-details-marker { display: none; }
details.more summary::before { content: '+ '; font-family: var(--mono, monospace); }
details.more[open] summary::before { content: '− '; }
#e91-stats details.more { margin: 4px 0 0; font-size: 13px; } #e91-stats details.more summary { font-size: 12.5px; color: var(--q, #1f45d6); list-style: none; cursor: pointer; }
#b-verdict details.more { display: inline-block; margin-left: 10px; vertical-align: middle; }
.qmeter .qm-top { display: flex; align-items: baseline; gap: 10px; }
.qmeter .qm-top b { display: inline; font: 600 22px var(--mono, monospace); }
.qmeter .qm-bar { position: relative; height: 16px; background: #fff; border: 1px solid var(--line, #e3e6ee); border-radius: 99px; margin: 8px 0 4px; }
.qmeter .qm-fill { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 99px; background: var(--q, #1f45d6); }
.qmeter .qm-mark { position: absolute; top: -5px; bottom: -5px; width: 2px; margin-left: -1px; background: var(--ink, #111318); }
.qmeter .qm-mark span { position: absolute; top: 22px; left: 0; transform: translateX(-50%); font: 600 11px var(--mono, monospace); color: var(--ink, #111318); white-space: nowrap; }
.qmeter .qm-scale { margin-top: 2px; min-height: 16px; display: flex; justify-content: space-between; font: 11px var(--mono, monospace); color: var(--ink-3, #8a90a0); }
.keymerge .km { position: relative; overflow: hidden; margin-top: 4px; }
.keymerge .km-k { background: var(--q-wash, #e8edfc); color: var(--q, #1f45d6); font-weight: 600; }
.keymerge .km-a, .keymerge .km-b { display: none; }
.keymerge.nokey b { display: block; font: 600 22px var(--mono, monospace); }
.keybits.one { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; word-break: normal; }
.keybits.msg { color: var(--ink, #111318); font-weight: 600; }
.steps > li .lead { display: block; }
svg.net .badge text { font: 600 11px var(--mono, monospace); }
svg.net .lbl { font: 600 13px var(--body, sans-serif); }

/* ---- motion ---- */
@media (prefers-reduced-motion: no-preference) {
  @keyframes qqIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
  @keyframes qqCell { from { opacity: 0; } to { opacity: 1; } }
  @keyframes qqDrop { 0% { opacity: 1; } 40% { opacity: 1; background: var(--zone, #f3f5fa); } 100% { opacity: .35; } }
  @keyframes qqErr { 0%, 30% { background: var(--eve, #d9401e); color: #fff; } 100% { background: var(--eve-wash, #fbe9e4); } }
  @keyframes qqBit { from { opacity: 0; transform: translateY(-8px); } to { opacity: 1; transform: none; } }
  @keyframes qqX { 0%, 40% { background: var(--eve, #d9401e); color: #fff; } 100% { background: transparent; } }
  @keyframes qqPop { 0% { transform: scale(.85); } 60% { transform: scale(1.08); } 100% { transform: none; } }
  @keyframes qqFromL { from { transform: translateX(-35%); opacity: 1; } 70% { opacity: 1; } to { transform: none; opacity: 0; } }
  @keyframes qqFromR { from { transform: translateX(35%); opacity: 1; } 70% { opacity: 1; } to { transform: none; opacity: 0; } }
  @keyframes qqKey { 0%, 55% { opacity: 0; } 75% { opacity: 1; background: var(--q, #1f45d6); color: #fff; } 100% { opacity: 1; } }
  @keyframes qqShake { 0%, 100% { transform: none; } 20% { transform: translateX(-6px); } 40% { transform: translateX(5px); } 60% { transform: translateX(-3px); } 80% { transform: translateX(2px); } }
  @keyframes qqGrow { from { width: 0; } }
  .fx-in { display: inline-block; animation: qqIn .35s ease-out both; }
  .flow li.fx-pop { animation: qqPop .4s ease-out both; }
  table.qt .rv { animation: qqCell .35s ease-out both; animation-delay: var(--d, 0ms); }
  table.qt tr.fx-drop td { animation: qqDrop .9s ease-out both; animation-delay: var(--d, 0ms); }
  table.qt tr.fx-err td { animation: qqErr 1.3s ease-out both; animation-delay: var(--d, 0ms); }
  .keybits .kb { display: inline-block; animation: qqBit .3s ease-out both; animation-delay: var(--d, 0ms); }
  .keybits .fx-x { animation: qqX 1.4s ease-out both; animation-delay: .3s; }
  .keymerge.play .km-a, .keymerge.play .km-b { display: block; position: absolute; left: 0; right: 0; top: 0; }
  .keymerge.play .km-a { animation: qqFromL 1.4s cubic-bezier(.2,.7,.2,1) both; color: var(--q, #1f45d6); }
  .keymerge.play .km-b { animation: qqFromR 1.4s cubic-bezier(.2,.7,.2,1) both; color: var(--q, #1f45d6); }
  .keymerge.play .km-k { animation: qqKey 1.9s ease-out both; }
  .keymerge.nokey.play { animation: qqShake .5s ease-out both; animation-delay: .1s; }
  .gauge.fx-grow .fill { animation: qqGrow 1.2s cubic-bezier(.2,.7,.2,1) both; }
  .steps > li.wait { opacity: 0; transform: translateY(8px); }
  .steps > li.shown { transition: opacity .45s ease-out, transform .45s ease-out; }
  .steps > li.shown::before { animation: qqPop .4s ease-out both; }
}
`;
  const s = document.createElement('style');
  s.id = 'anim-css';
  s.textContent = css;
  (document.head || document.documentElement).appendChild(s);
})();
