// Factory network study (simulation): 4 links x 30 runs per setting, 4,000 photons per link.
// Each run: BB84 -> 25% sample QBER -> abort above 11% -> Cascade-style correction -> Toeplitz hashing.
// Writes results/factory_network.csv (raw, one row per run and link) and results/factory_summary.csv.
// Usage: node sim/factory_study.js
const fs = require('fs'), path = require('path');
const QKD = require('../js/qkd.js');
const SETTINGS = [[0, 0], [0.02, 0], [0.05, 0], [0.08, 0], [0.02, 0.3], [0.02, 1]];
const RUNS = 30, N = 4000, LINKS = ['L0 Control-Body', 'L1 Body-Final', 'L2 Control-Paint', 'L3 Paint-Final'];
const raw = ['noise,eve,run,link,sifted,sample_qber,aborted,final_bits,keys_match'];
const sum = ['noise,eve,runs_x_links,aborted,final_bits_mean,final_bits_std,keys_match_of_not_aborted'];
let seed = 2026;
for (const [noise, eve] of SETTINGS) {
  const finals = []; let ab = 0, match = 0, kept = 0;
  for (let r = 0; r < RUNS; r++) for (let l = 0; l < LINKS.length; l++) {
    const run = QKD.bb84({ n: N, eve, noise, seed: seed++ });
    const d = QKD.distill(run, { sample: 0.25, threshold: 0.11, seed: seed++ });
    const fin = d.aborted ? 0 : d.finalLength;
    const ok = d.aborted ? '' : (d.match === undefined ? (d.aliceFinal && d.bobFinal ? d.aliceFinal.join('') === d.bobFinal.join('') : '') : d.match);
    if (d.aborted) ab++; else { kept++; finals.push(fin); if (ok === true) match++; }
    raw.push([noise, eve, r, LINKS[l], run.sifted, d.estimate.qber.toFixed(4), d.aborted, fin, ok].join(','));
  }
  const ms = finals.length ? QKD.meanStd(finals) : { mean: 0, std: 0 };
  sum.push([noise, eve, RUNS * LINKS.length, ab, (ms.mean || 0).toFixed(1), (ms.std || 0).toFixed(1), `${match}/${kept}`].join(','));
}
const out = path.join(__dirname, '..', 'results');
fs.writeFileSync(path.join(out, 'factory_network.csv'), raw.join('\n') + '\n');
fs.writeFileSync(path.join(out, 'factory_summary.csv'), sum.join('\n') + '\n');
console.log(sum.join('\n'));
