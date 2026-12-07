/* Happy Hookers — one-click setup, the "Happy Hookers" menu and admin tools.
   First time: Extensions ▸ Apps Script, paste Scoring.gs, Demo.gs, Sheet.gs, Api.gs, Setup.gs, then Run ▸ setup.
   setup() is safe to run again: it never deletes rows you typed, it only (re)creates missing tabs,
   headers, dropdowns, colours, protections and the edit trigger. */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Happy Hookers')
    .addItem('Recalculate now', 'menuRecalc')
    .addSeparator()
    .addItem('New game…', 'menuNewGame')
    .addItem('Open / close a game for cards…', 'menuToggleGame')
    .addItem('Print / PDF the Standings', 'menuPrintStandings')
    .addSeparator()
    .addSubMenu(SpreadsheetApp.getUi().createMenu('Admin tools')
      .addItem('Run setup (safe to repeat)', 'setup')
      .addItem('Self-test the scoring engine', 'selfTest')
      .addItem('Load demo data (empty sheet only)', 'loadDemoData')
      .addItem('Start a new season (copy this file)…', 'menuNewSeason'))
    .addToUi();
}

function setup() {
  var ss = SpreadsheetApp.getActive();
  var order = ['Standings', 'Results', 'Games', 'Scores', 'Members', 'Indexes', 'Courses', 'Settings', 'Contacts',
               'Cards', 'Log', 'Handicaps', 'Check'];
  order.forEach(function (name, i) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    ss.setActiveSheet(sh);
    ss.moveActiveSheet(i + 1);
  });
  var blank = ss.getSheetByName('Sheet1');
  if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);

  Object.keys(HH.TABS).forEach(function (name) {
    if (name === 'Log') return;                 // headers built by recalc
    hhHeader_(ss.getSheetByName(name), HH.TABS[name], HH.CALC_TABS.indexOf(name) >= 0);
  });

  // Settings rows (only adds missing ones, never overwrites a value you typed)
  var st = ss.getSheetByName('Settings');
  var have = hhRows_('Settings').map(function (r) { return hhStr_(r.Setting); });
  HH.SETTINGS.forEach(function (s) {
    if (have.indexOf(s[0]) < 0) st.appendRow([s[0], s[1] === 'pin' ? '' : s[2], s[3]]);
  });
  st.setColumnWidth(1, 220); st.setColumnWidth(2, 120); st.setColumnWidth(3, 520);
  st.getRange('B:B').setHorizontalAlignment('left').setNumberFormat('@');

  hhValidation_();
  hhWidths_();
  hhProtect_();

  // installable edit trigger → recalc after admin edits on input tabs
  var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'onInputEdit'; });
  if (!has) ScriptApp.newTrigger('onInputEdit').forSpreadsheet(ss).onEdit().create();

  recalc();
  ss.setActiveSheet(ss.getSheetByName('Standings'));
  hhToast_('Setup done. Next: fill in Members, Courses and Games, and set the Club PIN in Settings.');
}

/** Runs after any edit; only input tabs trigger a recalc. */
function onInputEdit(e) {
  var name = e && e.range ? e.range.getSheet().getName() : '';
  if (HH.INPUT_TABS.indexOf(name) < 0 || name === 'Contacts') return;
  recalc();
}

// ------------------------------------------------------------------ setup helpers
function hhHeader_(sh, header, calculated) {
  if (sh.getMaxColumns() < header.length) sh.insertColumnsAfter(sh.getMaxColumns(), header.length - sh.getMaxColumns());
  var cur = sh.getRange(1, 1, 1, header.length).getValues()[0].map(hhStr_);
  if (cur.join('|') !== header.join('|')) sh.getRange(1, 1, 1, header.length).setValues([header]);
  sh.getRange(1, 1, 1, sh.getMaxColumns()).setBackground(HH.BLACK).setFontColor(HH.WHITE).setFontWeight('bold')
    .setFontFamily('Arial').setWrap(true).setVerticalAlignment('middle')
    .setBorder(null, null, true, null, null, null, HH.BLUE, SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
  sh.setRowHeight(1, 34);
  sh.setFrozenRows(1);
  sh.setTabColor(calculated ? HH.BLUE_DARK : HH.BLUE);
  if (sh.getName() === 'Contacts') sh.setTabColor('#6b7680');
  if (sh.getName() !== 'Standings') {
    sh.getBandings().forEach(function (b) { b.remove(); });
    if (sh.getMaxRows() < 1000) sh.insertRowsAfter(sh.getMaxRows(), 1000 - sh.getMaxRows());
    sh.getRange(1, 1, sh.getMaxRows(), header.length)
      .applyRowBanding(SpreadsheetApp.BandingTheme.LIGHT_GREY, true, false)
      .setHeaderRowColor(HH.BLACK).setFirstRowColor(HH.WHITE).setSecondRowColor(HH.STRIPE);
  }
}

function hhCol_(tab, header) { return HH.TABS[tab].indexOf(header) + 1; }

function hhValidation_() {
  var ss = SpreadsheetApp.getActive();
  var rows = 1000;
  var list = function (values) { return SpreadsheetApp.newDataValidation().requireValueInList(values, true).build(); };
  var fromRange = function (a1, strict) {
    return SpreadsheetApp.newDataValidation().requireValueInRange(ss.getRange(a1), true).setAllowInvalid(!strict).build();
  };
  var check = SpreadsheetApp.newDataValidation().requireCheckbox().build();
  var num = function (lo, hi) { return SpreadsheetApp.newDataValidation().requireNumberBetween(lo, hi).setAllowInvalid(false).build(); };
  // custom formulas are relative to the top-left cell of the range they are applied to (H1 on row 2)
  var h1 = ss.getSheetByName('Scores').getRange(2, hhCol_('Scores', 'H1')).getA1Notation();
  var holeRule = SpreadsheetApp.newDataValidation()
    .requireFormulaSatisfied('=OR(ISBLANK(' + h1 + '),UPPER(' + h1 + ')="X",AND(ISNUMBER(' + h1 + '),' + h1 + '>=1,' + h1 + '<=15))')
    .setHelpText('1–15, or X for a pickup').setAllowInvalid(false).build();

  var m = ss.getSheetByName('Members');
  m.getRange(2, hhCol_('Members', 'Active'), rows).setDataValidation(check);
  m.getRange(2, hhCol_('Members', 'Handicap type'), rows).setDataValidation(list(['Official', 'HH']));
  m.getRange(2, hhCol_('Members', 'Tee'), rows).setDataValidation(fromRange('Courses!B2:B', false));
  m.getRange(2, hhCol_('Members', 'Starting HH handicap'), rows).setDataValidation(num(-10, 54));
  m.getRange(2, hhCol_('Members', 'Joined'), rows).setNumberFormat('yyyy-mm-dd');

  var ix = ss.getSheetByName('Indexes');
  ix.getRange(2, 1, rows).setNumberFormat('yyyy-mm-dd');
  ix.getRange(2, 2, rows).setDataValidation(fromRange('Members!B2:B', true));
  ix.getRange(2, 3, rows).setDataValidation(num(-10, 54));

  var c = ss.getSheetByName('Courses');
  c.getRange(2, 5, rows, 18).setDataValidation(num(3, 6));
  c.getRange(2, 23, rows, 18).setDataValidation(num(1, 18));

  var g = ss.getSheetByName('Games');
  g.getRange(2, 1, rows).setNumberFormat('@');
  g.getRange(2, hhCol_('Games', 'Date'), rows).setNumberFormat('yyyy-mm-dd');
  g.getRange(2, hhCol_('Games', 'Tee time'), rows).setNumberFormat('hh:mm');
  g.getRange(2, hhCol_('Games', 'Course'), rows).setDataValidation(fromRange('Courses!A2:A', true));
  g.getRange(2, hhCol_('Games', 'Tee'), rows).setDataValidation(fromRange('Courses!B2:B', false));
  g.getRange(2, hhCol_('Games', 'Open for cards'), rows).setDataValidation(check);
  g.getRange(2, hhCol_('Games', 'Counts for OOM'), rows).setDataValidation(check);
  g.getRange(2, hhCol_('Games', '1st (override)'), rows, 2).setNote(null);
  g.getRange(1, hhCol_('Games', 'Winning group')).setNote('Member names separated by commas, e.g. "Peter N, Greg S, Deon V"');
  g.getRange(1, hhCol_('Games', 'Closest to pin 1')).setNote('Name and hole, e.g. "Keith P hole 7"');
  g.getRange(1, hhCol_('Games', '1st (override)')).setNote('Only if the Check tab says a tie needs settling. Name(s), comma separated.');

  var s = ss.getSheetByName('Scores');
  s.getRange(2, 1, rows).setNumberFormat('yyyy-mm-dd hh:mm');
  s.getRange(2, hhCol_('Scores', 'Game ID'), rows).setDataValidation(fromRange('Games!A2:A', true));
  s.getRange(2, hhCol_('Scores', 'Name'), rows).setDataValidation(fromRange('Members!B2:B', false))
    .setNote(null);
  s.getRange(1, hhCol_('Scores', 'Name')).setNote('Pick a member, or type a guest\'s name (then fill Guest index)');
  s.getRange(2, hhCol_('Scores', 'H1'), rows, 18).setDataValidation(holeRule).setHorizontalAlignment('center');
  s.getRange(2, hhCol_('Scores', 'Reviewed'), rows).setDataValidation(check);
  s.getRange(1, hhCol_('Scores', 'Handicap override')).setNote('Optional: a handicap INDEX to use for this card instead of the usual one');
}

function hhWidths_() {
  var ss = SpreadsheetApp.getActive();
  var w = function (tab, header, px) { var col = hhCol_(tab, header); if (col) ss.getSheetByName(tab).setColumnWidth(col, px); };
  w('Members', 'Name', 160); w('Members', 'Notes', 260); w('Contacts', 'Full name', 200); w('Contacts', 'Email', 220);
  w('Indexes', 'Name', 160); w('Courses', 'Course', 200);
  w('Games', 'Course', 180); w('Games', 'Format', 220); w('Games', 'Notes', 200); w('Games', 'Winning group', 260);
  w('Scores', 'Timestamp', 140); w('Scores', 'Name', 150); w('Scores', 'Admin note', 220);
  var sc = ss.getSheetByName('Scores');
  sc.setColumnWidths(hhCol_('Scores', 'H1'), 18, 34);
  ss.getSheetByName('Courses').setColumnWidths(5, 36, 34);
  w('Cards', 'Name', 160); w('Cards', 'Course', 160); w('Cards', 'Handicap from', 170);
  ss.getSheetByName('Cards').setColumnWidths(hhCol_('Cards', 'Pts 1'), 18, 40);
  w('Results', 'Course', 170); w('Results', 'Format', 200); w('Results', 'Winner', 150); w('Results', '2nd', 150);
  w('Results', 'Winning group', 240); w('Results', 'Closest to pin', 240); w('Results', 'Flags', 320);
  w('Handicaps', 'Name', 160); w('Handicaps', 'Next game', 200); w('Handicaps', 'From', 220);
  w('Check', 'Last recalculated', 150); w('Check', 'Problems and flags', 640);
}

function hhProtect_() {
  var ss = SpreadsheetApp.getActive();
  HH.CALC_TABS.forEach(function (name) {
    var sh = ss.getSheetByName(name);
    sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).forEach(function (p) { p.remove(); });
    sh.protect().setDescription('Calculated by the Happy Hookers script — edit the input tabs instead').setWarningOnly(true);
  });
  var sc = ss.getSheetByName('Scores');
  sc.getProtections(SpreadsheetApp.ProtectionType.RANGE).forEach(function (p) { p.remove(); });
  sc.getRange(1, hhCol_('Scores', 'Status'), 1000).protect().setDescription('Status is set by the script').setWarningOnly(true);
}

function hhToast_(msg) { SpreadsheetApp.getActive().toast(msg, 'Happy Hookers', 8); }

// ------------------------------------------------------------------ menu actions
function menuRecalc() {
  var s = recalc();
  hhToast_('Recalculated: ' + s.cards.length + ' cards, ' + s.problems.length + ' problem(s). See the Check tab.');
}

function menuNewGame() {
  var ui = SpreadsheetApp.getUi();
  var d = ui.prompt('New game', 'Date (yyyy-mm-dd):', ui.ButtonSet.OK_CANCEL);
  if (d.getSelectedButton() !== ui.Button.OK) return;
  var date = hhStr_(d.getResponseText());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { ui.alert('Please use yyyy-mm-dd, e.g. 2027-01-30'); return; }
  var c = ui.prompt('New game', 'Course (exactly as on the Courses tab):', ui.ButtonSet.OK_CANCEL);
  if (c.getSelectedButton() !== ui.Button.OK) return;
  var course = hhStr_(c.getResponseText());
  var tees = hhRows_('Courses').filter(function (r) { return hhStr_(r.Course) === course; }).map(function (r) { return hhStr_(r.Tee); });
  if (!tees.length) { ui.alert('"' + course + '" is not on the Courses tab yet. Add its scorecard there first.'); return; }
  var dec = date.slice(5, 7) === '12';
  var g = SpreadsheetApp.getActive().getSheetByName('Games');
  var row = HH.TABS.Games.map(function (h) {
    return { 'Game ID': date, 'Date': date, 'Tee time': '06:30', 'Course': course, 'Tee': tees.indexOf('White') >= 0 ? 'White' : tees[0],
             'Open for cards': false, 'Counts for OOM': !dec }[h];
  }).map(function (v) { return v === undefined ? '' : v; });
  g.appendRow(row);
  recalc();
  SpreadsheetApp.getActive().setActiveSheet(g);
  hhToast_('Game added' + (dec ? ' (December: not counted for the order of merit)' : '') + '. Tick "Open for cards" on the day.');
}

function menuToggleGame() {
  var ui = SpreadsheetApp.getUi();
  var games = hhRows_('Games');
  var r = ui.prompt('Open / close a game', 'Game ID (date), e.g. ' + (games.length ? hhStr_(games[games.length - 1]['Game ID']) : '2027-01-30') + ':', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  var g = games.filter(function (x) { return hhStr_(x['Game ID']) === hhStr_(r.getResponseText()); })[0];
  if (!g) { ui.alert('No game with that ID.'); return; }
  var cell = SpreadsheetApp.getActive().getSheetByName('Games').getRange(g._row, hhCol_('Games', 'Open for cards'));
  cell.setValue(!(cell.getValue() === true));
  recalc();
  hhToast_('Game ' + hhStr_(g['Game ID']) + ' is now ' + (cell.getValue() ? 'OPEN' : 'CLOSED') + ' for cards.');
}

function menuPrintStandings() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName('Standings');
  var url = ss.getUrl().replace(/edit.*$/, '') + 'export?format=pdf&gid=' + sh.getSheetId() +
            '&portrait=false&size=A4&fitw=true&gridlines=false&printtitle=false&sheetnames=false&top_margin=0.4&bottom_margin=0.4&left_margin=0.4&right_margin=0.4';
  var html = HtmlService.createHtmlOutput('<p style="font-family:Arial">Standings as a landscape A4 PDF:</p>' +
    '<p><a href="' + url + '" target="_blank" style="font-family:Arial;font-size:16px;color:#2c76af">Open / download the PDF</a></p>')
    .setWidth(360).setHeight(140);
  SpreadsheetApp.getUi().showModalDialog(html, 'Print the Standings');
}

/** Copies this file for next season: keeps Settings, Members, Contacts, Courses; empties Games, Scores, Indexes. */
function menuNewSeason() {
  var ui = SpreadsheetApp.getUi();
  var cur = Number(hhSettings_().season) || new Date().getFullYear();
  var r = ui.alert('Start a new season', 'This makes a COPY of this file named "Happy Hookers ' + (cur + 1) + '" with the same members, ' +
    'courses and settings, and empty games and scores. This file is left unchanged. Continue?', ui.ButtonSet.YES_NO);
  if (r !== ui.Button.YES) return;
  var copy = SpreadsheetApp.openById(DriveApp.getFileById(SpreadsheetApp.getActive().getId()).makeCopy('Happy Hookers ' + (cur + 1)).getId());
  ['Games', 'Scores', 'Indexes'].forEach(function (name) {
    var sh = copy.getSheetByName(name);
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, sh.getMaxColumns()).clearContent();
  });
  var st = copy.getSheetByName('Settings');
  var vals = st.getRange(1, 1, st.getLastRow(), 2).getValues();
  vals.forEach(function (v, i) { if (hhStr_(v[0]) === 'Season') st.getRange(i + 1, 2).setValue(String(cur + 1)); });
  ui.alert('Done: "Happy Hookers ' + (cur + 1) + '" is in your Google Drive.\n\nOpen it, run Happy Hookers ▸ Admin tools ▸ Run setup, ' +
           'then Deploy ▸ New deployment and put the new web app URL into js/config.js on the site.');
}

// ------------------------------------------------------------------ demo + self-test
function loadDemoData() {
  var ui = SpreadsheetApp.getUi();
  if (hhRows_('Scores').length || hhRows_('Members').length) {
    ui.alert('Demo data is only for an empty sheet (Members and Scores must be empty), so nothing real gets mixed up.');
    return;
  }
  var d = HHDemo.data();
  var ss = SpreadsheetApp.getActive();
  var put = function (tab, rows) { if (rows.length) ss.getSheetByName(tab).getRange(2, 1, rows.length, rows[0].length).setValues(rows); };
  put('Members', d.members.map(function (m) { return [m.id, m.name, true, m.hcType, m.tee, m.startHH === undefined ? '' : m.startHH, '', 'demo']; }));
  put('Courses', d.courses.map(function (c) { return [c.course, c.tee, c.cr, c.slope].concat(c.par).concat(c.si); }));
  var name = {}; d.members.forEach(function (m) { name[m.id] = m.name; });
  put('Games', d.games.map(function (g) {
    var ctp = (g.ctp || []).map(function (x) { return x.name + ' hole ' + x.hole; });
    while (ctp.length < 4) ctp.push('');
    return [g.id, g.date, g.time, g.course, g.tee, g.format, g.notes, !!g.open, g.countsOOM !== false,
            g.groupWinners.map(function (id) { return name[id]; }).join(', ')].concat(ctp).concat(['', '']);
  }));
  put('Indexes', d.indexes.map(function (r) { return [r.date, name[r.memberId], r.index]; }));
  put('Scores', d.scores.map(function (s) {
    return [s.ts.replace('T', ' '), s.gameId, s.memberId, s.memberId ? name[s.memberId] : s.guestName,
            s.memberId ? '' : s.guestIndex, ''].concat(s.holes).concat(['', s.source || 'demo', !!s.reviewed, '', '']);
  }));
  var st = ss.getSheetByName('Settings');
  hhRows_('Settings').forEach(function (r) { if (hhStr_(r.Setting) === 'Club PIN' && !hhStr_(r.Value)) st.getRange(r._row, 2).setValue('1234'); });
  recalc();
  hhToast_('Demo season loaded (Club PIN 1234). Make a fresh copy of the blank sheet for the real season.');
}

/** Runs the engine on fixed cards and checks the answers (same cases as tests/scoring.test.js). */
function selfTest() {
  var fails = [];
  var eq = function (label, got, want) { if (JSON.stringify(got) !== JSON.stringify(want)) fails.push(label + ': got ' + JSON.stringify(got) + ', want ' + JSON.stringify(want)); };
  var S = HHScoring;
  eq('course handicap', S.courseHandicap(16.7, 72.7, 123, 72), 19);
  eq('cap 30', S.courseHandicap(40, 72, 113, 72), 30);
  eq('strokes hc 20 SI 2', S.strokesOnHole(20, 2), 2);
  eq('strokes plus 2 SI 18', S.strokesOnHole(-2, 18), -1);
  eq('points net birdie', S.holePoints(3, 4, 0), 3);
  eq('pickup', S.holePoints('X', 4, 1), 0);
  eq('HH handicap best 4 of 5', S.hhHandicap([{ date: '1', gross: 102, par: 72 }, { date: '2', gross: 92, par: 72 }, { date: '3', gross: 97, par: 72 },
                                               { date: '4', gross: 100, par: 72 }, { date: '5', gross: 112, par: 72 }], 22), 24.7);
  var d = HHDemo.data();
  var s = S.computeSeason(d);
  eq('demo problems', s.problems, []);
  eq('demo cards', s.cards.length, 33);
  eq('demo game 1 winner', s.results['2027-01-30'].first, ['M004']);
  eq('demo game 1 how', s.results['2027-01-30'].winReason, 'c/o last 6');
  eq('demo OOM leader', [s.standings.oom[0].name, s.standings.oom[0].logPoints], ['Dawie V', 15]);
  var msg = fails.length ? 'FAILED:\n' + fails.join('\n') : 'All ' + 13 + ' checks passed ✓';
  Logger.log(msg);
  try { SpreadsheetApp.getUi().alert('Scoring self-test', msg, SpreadsheetApp.getUi().ButtonSet.OK); } catch (e) { /* run from editor */ }
  return msg;
}
