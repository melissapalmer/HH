// Runs the real apps-script/*.gs code in Node against a tiny in-memory imitation of Google Sheets.
// Covers the read → recalc → write path and the web endpoints (doGet / doPost). Formatting calls are no-ops.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const A1 = s => { const m = /^([A-Z]+)(\d+)$/.exec(s); let c = 0; for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64; return [Number(m[2]), c]; };
const letters = n => { let s = ''; while (n) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };

function chain(target) {
  // any unknown method returns the object itself (setBackground, merge, setNote, …)
  return new Proxy(target, { get: (t, k) => (k in t ? t[k] : () => chain(t)) });
}

class FakeSheet {
  constructor(name) { this.name = name; this.cells = []; this.maxCols = 26; this.maxRows = 1000; }
  getName() { return this.name; }
  getLastRow() { for (let r = this.cells.length; r > 0; r--) if ((this.cells[r - 1] || []).some(v => v !== '' && v !== undefined && v !== null)) return r; return 0; }
  getLastColumn() { return Math.max(0, ...this.cells.map(r => { for (let c = (r || []).length; c > 0; c--) if (r[c - 1] !== '' && r[c - 1] !== undefined) return c; return 0; })); }
  getMaxColumns() { return this.maxCols; }
  getMaxRows() { return this.maxRows; }
  insertColumnsAfter(_, n) { this.maxCols += n; }
  insertRowsAfter(_, n) { this.maxRows += n; }
  get(r, c) { const v = (this.cells[r - 1] || [])[c - 1]; return v === undefined ? '' : v; }
  set(r, c, v) { while (this.cells.length < r) this.cells.push([]); this.cells[r - 1][c - 1] = v; }
  getRange(a, b, nr, nc) {
    let r, c, rows = 1, cols = 1;
    if (typeof a === 'string') {
      const [s, e] = a.replace(/^.*!/, '').split(':');
      if (/^[A-Z]+$/.test(s)) { [r, c] = [1, A1(s + '1')[1]]; rows = this.maxRows; cols = e ? A1(e + '1')[1] - c + 1 : 1; }
      else { [r, c] = A1(s); if (e) { const [r2, c2] = A1(e); rows = r2 - r + 1; cols = c2 - c + 1; } }
    } else { r = a; c = b; rows = nr || 1; cols = nc || 1; }
    return new FakeRange(this, r, c, rows, cols);
  }
  appendRow(vals) { const r = this.getLastRow() + 1; vals.forEach((v, i) => this.set(r, i + 1, v)); }
  getSheetId() { return 1; }
  getBandings() { return []; }
  getProtections() { return []; }
}
class FakeRange {
  constructor(sh, r, c, rows, cols) { Object.assign(this, { sh, r, c, rows, cols }); return chain(this); }
  getValues() { const out = []; for (let i = 0; i < this.rows; i++) { const row = []; for (let j = 0; j < this.cols; j++) row.push(this.sh.get(this.r + i, this.c + j)); out.push(row); } return out; }
  getValue() { return this.sh.get(this.r, this.c); }
  setValues(v) { v.forEach((row, i) => row.forEach((x, j) => this.sh.set(this.r + i, this.c + j, x))); return chain(this); }
  setValue(v) { this.sh.set(this.r, this.c, v); return chain(this); }
  clearContent() { for (let i = 0; i < this.rows; i++) for (let j = 0; j < this.cols; j++) if ((this.sh.cells[this.r + i - 1] || [])[this.c + j - 1] !== undefined) this.sh.set(this.r + i, this.c + j, ''); return chain(this); }
  clear() { return this.clearContent(); }
  getA1Notation() { return letters(this.c) + this.r; }
}
class FakeBook {
  constructor() { this.sheets = {}; }
  getSheetByName(n) { return this.sheets[n] || null; }
  insertSheet(n) { return (this.sheets[n] = chain(new FakeSheet(n))); }
  getSpreadsheetTimeZone() { return 'Africa/Johannesburg'; }
  getSheets() { return Object.values(this.sheets); }
  toast() {}
}

function loadAppsScript() {
  const book = new FakeBook();
  const cacheStore = {};
  const ctx = {
    console, JSON, Math, Date, Number, String, Object, Array, isFinite, RegExp,
    SpreadsheetApp: chain({ getActive: () => book, BorderStyle: {}, BandingTheme: {}, ProtectionType: {} }),
    Utilities: { formatDate: (d, tz, f) => {
      const p = n => String(n).padStart(2, '0');
      const s = { yyyy: d.getFullYear(), MM: p(d.getMonth() + 1), dd: p(d.getDate()), HH: p(d.getHours()), mm: p(d.getMinutes()) };
      return f.replace('yyyy', s.yyyy).replace('MM', s.MM).replace('dd', s.dd).replace('HH', s.HH).replace('mm', s.mm).replace('d MMM', '');
    } },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    CacheService: { getScriptCache: () => ({
      putAll: o => Object.assign(cacheStore, o), get: k => cacheStore[k] || null,
      getAll: ks => Object.fromEntries(ks.filter(k => k in cacheStore).map(k => [k, cacheStore[k]])),
    }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) },
  };
  vm.createContext(ctx);
  for (const f of ['Scoring', 'Demo', 'Sheet', 'Api']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', f + '.gs'), 'utf8'), ctx, { filename: f + '.gs' });
  }
  // build empty tabs with headers (what setup() does, minus formatting)
  vm.runInContext(`
    Object.keys(HH.TABS).concat(['Standings']).forEach(function (n) {
      var sh = SpreadsheetApp.getActive().insertSheet(n);
      if (HH.TABS[n]) sh.getRange(1, 1, 1, HH.TABS[n].length).setValues([HH.TABS[n]]);
    });
    HH.SETTINGS.forEach(function (s) { hhSheet_('Settings').appendRow([s[0], s[1] === 'pin' ? '' : s[2], s[3]]); });
  `, ctx);
  return { ctx, book, run: code => vm.runInContext(code, ctx) };
}

function fillDemo(env) {
  // same mapping as loadDemoData() in Setup.gs
  env.run(`
    var d = HHDemo.data(), name = {};
    d.members.forEach(function (m) { name[m.id] = m.name; });
    var put = function (tab, rows) { rows.forEach(function (r) { hhSheet_(tab).appendRow(r); }); };
    put('Members', d.members.map(function (m) { return ['', m.name, true, m.hcType, m.tee, m.startHH === undefined ? '' : m.startHH, '', '']; }));
    put('Courses', d.courses.map(function (c) { return [c.course, c.tee, c.cr, c.slope].concat(c.par).concat(c.si); }));
    put('Games', d.games.map(function (g) {
      var ctp = (g.ctp || []).map(function (x) { return x.name + ' hole ' + x.hole; }); while (ctp.length < 4) ctp.push('');
      return ['', new Date(g.date + 'T00:00'), g.time, g.course, g.tee, g.format, g.notes, !!g.open, g.countsOOM !== false,
              g.groupWinners.map(function (id) { return name[id]; }).join(', ')].concat(ctp).concat(['', '']);
    }));
    put('Indexes', d.indexes.map(function (r) { return [new Date(r.date + 'T00:00'), name[r.memberId], r.index]; }));
    put('Scores', d.scores.map(function (s) {
      return [s.ts, s.gameId, '', s.memberId ? name[s.memberId] : s.guestName, s.memberId ? '' : s.guestIndex, '']
        .concat(s.holes).concat(['', s.source || 'demo', !!s.reviewed, '', '']);
    }));
    hhRows_('Settings').forEach(function (r) { if (r.Setting === 'Club PIN') hhSheet_('Settings').getRange(r._row, 2).setValue('1234'); });
  `);
}

test('recalc from the Sheet tabs matches the engine on the same demo season', () => {
  const env = loadAppsScript();
  fillDemo(env);
  const s = env.run('recalc()');
  assert.deepEqual(Array.from(s.problems), []);
  assert.equal(s.cards.length, 33);
  // IDs were filled in on the Members and Games tabs
  assert.equal(env.book.sheets.Members.get(2, 1), 'M001');
  assert.equal(env.book.sheets.Games.get(2, 1), '2027-01-30');
  // calculated tabs were written
  assert.equal(env.book.sheets.Results.get(2, 6), 'Dawie V');
  assert.equal(env.book.sheets.Results.get(2, 7), 'c/o last 6');
  assert.equal(env.book.sheets.Cards.getLastRow(), 1 + 33);
  // same answers as the engine run directly on the demo data
  const direct = env.run('HHScoring.computeSeason(HHDemo.data())');
  const pick = st => JSON.stringify(st.standings.oom.map(r => [r.name, r.logPoints, r.games, r.position]));   // JSON: arrays come from another vm realm
  assert.equal(pick(s), pick(direct));
});

test('doGet serves the public bundle without contact details', () => {
  const env = loadAppsScript();
  fillDemo(env);
  env.run(`hhSheet_('Contacts').appendRow(['M001', 'Alex B', 'Alex Brown', '0821234567', 'alex@example.com', '8001015009087', '1980-01-01', 'Royal', ''])`);
  env.run('recalc()');
  const out = JSON.parse(env.run('doGet({}).text'));
  assert.equal(out.season, '2027');
  assert.equal(out.games.length, 6);
  assert.equal(out.standings.oom[0].name, 'Dawie V');
  const raw = env.run('doGet({}).text');
  for (const secret of ['0821234567', 'alex@example.com', '8001015009087', 'Alex Brown', '1234']) assert.ok(!raw.includes(secret), secret);
  // only the open game (May) carries playing handicaps for the form
  assert.ok(Object.keys(out.games.find(g => g.id === '2027-05-29').playingHandicaps).length > 0);
  assert.equal(Object.keys(out.games.find(g => g.id === '2027-04-24').playingHandicaps).length, 0);
});

test('doPost: PIN, open game, member/guest and holes are checked; a good card is saved and scored', () => {
  const env = loadAppsScript();
  fillDemo(env);
  env.run('recalc()');
  const post = body => JSON.parse(env.run(`doPost({ postData: { contents: ${JSON.stringify(JSON.stringify(body))} } }).text`));
  const holes = Array(18).fill(5);
  assert.match(post({ pin: '9999', gameId: '2027-05-29', memberId: 'M001', holes }).error, /PIN/);
  assert.match(post({ pin: '1234', gameId: '2027-04-24', memberId: 'M001', holes }).error, /closed/);
  assert.match(post({ pin: '1234', gameId: '2027-05-29', memberId: 'M999', holes }).error, /Unknown member/);
  assert.match(post({ pin: '1234', gameId: '2027-05-29', guestName: 'Visitor', holes }).error, /handicap index/);
  assert.match(post({ pin: '1234', gameId: '2027-05-29', memberId: 'M001', holes: holes.slice(0, 17) }).error, /18 holes/);
  assert.match(post({ pin: '1234', gameId: '2027-05-29', memberId: 'M001', holes: [...holes.slice(0, 17), 20] }).error, /Hole 18/);

  const before = env.book.sheets.Scores.getLastRow();
  const ok = post({ pin: '1234', gameId: '2027-05-29', memberId: 'M001', holes });
  assert.equal(ok.ok, true, ok.error);
  assert.equal(ok.name, 'Alex B');
  assert.equal(ok.position, 1);
  assert.equal(typeof ok.points, 'number');
  assert.equal(env.book.sheets.Scores.getLastRow(), before + 1);

  // resubmission replaces the first card; the guest gets no position
  const again = post({ pin: '1234', gameId: '2027-05-29', memberId: 'M001', holes: holes.map((h, i) => (i === 0 ? 'X' : 4)) });
  assert.equal(again.ok, true);
  const guest = post({ pin: '1234', gameId: '2027-05-29', guestName: 'Visiting Val', guestIndex: '10.4', holes });
  assert.equal(guest.ok, true);
  assert.equal(guest.position, null);
  const statusCol = env.run("HH.TABS.Scores.indexOf('Status') + 1");
  assert.equal(env.book.sheets.Scores.get(before + 1, statusCol), 'Superseded');
  assert.equal(env.book.sheets.Scores.get(before + 2, statusCol), 'Live');
  const site = JSON.parse(env.run('doGet({}).text'));
  const may = site.games.find(g => g.id === '2027-05-29');
  assert.equal(may.result.board.length, 1);
  assert.equal(may.result.guests.length, 1);
});

test('a member added as one row on the Members tab shows up in the standings after their first card', () => {
  const env = loadAppsScript();
  fillDemo(env);
  env.run(`hhSheet_('Members').appendRow(['', 'New Nandi', true, 'HH', 'White', 20, '', ''])`);
  env.run('recalc()');
  const post = body => JSON.parse(env.run(`doPost({ postData: { contents: ${JSON.stringify(JSON.stringify(body))} } }).text`));
  const id = env.book.sheets.Members.get(12, 1);
  assert.equal(id, 'M011');
  const r = post({ pin: '1234', gameId: '2027-05-29', memberId: id, holes: Array(18).fill(5) });
  assert.equal(r.ok, true, r.error);
  const site = JSON.parse(env.run('doGet({}).text'));
  const row = site.standings.oom.find(x => x.name === 'New Nandi');
  assert.equal(row.games, 1);
  assert.ok(row.logPoints >= 2);
});
