// Build data/sample-api.json (what the Apps Script doGet returns) from the demo season.
// Run: node tools/make-sample.js   — then preview the site with ?mock
const fs = require('node:fs');
const path = require('node:path');
const S = require('../js/scoring.js');
const D = require('../js/demo-season.js');
const bundle = S.siteBundle(D.data(), '2027 (demo)');
bundle.generated = '2027-04-30T08:00:00.000Z';   // stable output
const out = path.join(__dirname, '..', 'data', 'sample-api.json');
fs.writeFileSync(out, JSON.stringify(bundle, null, 1) + '\n');
const s = S.computeSeason(D.data());
console.log('wrote', path.relative(process.cwd(), out), '| cards', s.cards.length, '| problems', s.problems);
console.log('OOM top 3:', bundle.standings.oom.slice(0, 3).map(r => `${r.position}. ${r.name} ${r.logPoints}`).join('  '));
for (const g of bundle.games.filter(g => g.result)) console.log(g.id, g.course, '1st', g.result.first.join('/'), g.result.winReason, '| 2nd', g.result.second.join('/'), '| flags', g.result.flags);
