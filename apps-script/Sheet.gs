/* Happy Hookers — read the input tabs, run the scoring engine (Scoring.gs), write the calculated tabs.
   Nothing in the calculated tabs is a formula, so there is never anything to copy down:
   recalc() rewrites them completely from the input tabs every time. */

var HH = {
  BLACK: '#000000', BLUE: '#2c76af', BLUE_DARK: '#1a4a6e', NAVY: '#0d1f2d', GREY: '#9aa3ac',
  STRIPE: '#eaf2f9', WHITE: '#ffffff', GOLD: '#e9c46a', SILVER: '#d3d8dd', BRONZE: '#dda46e',
  HOLES: (function () { var a = []; for (var i = 1; i <= 18; i++) a.push(i); return a; })(),
  SETTINGS: [
    // label in the Settings tab, engine key, default, note
    ['Season', 'season', '2027', 'Shown on the site and the Standings sheet'],
    ['Club PIN', 'pin', '', 'Players type this on the Submit card page. Share it in the WhatsApp group; change it any time'],
    ['Points: played', 'pointsPlay', 2, 'Every member card'],
    ['Points: individual winner', 'pointsWin', 2, ''],
    ['Points: individual 2nd', 'pointsSecond', 1, 'Players still tied after count-out share it'],
    ['Points: winning group (each)', 'pointsGroup', 1, 'Names typed in Games ▸ Winning group'],
    ['Handicap cap', 'hcCap', 30, 'Maximum playing handicap'],
    ['HH handicap: best', 'hhBest', 4, 'HH handicap = average of the best N (gross − par) …'],
    ['HH handicap: of last', 'hhOf', 12, '… of the last M rounds …'],
    ['HH handicap: factor', 'hhFactor', 0.96, '… × this factor'],
    ['Best average: min games', 'minGamesAvg', 6, 'Players need this many games to be ranked on average']
  ]
};

HH.TABS = {
  Settings: ['Setting', 'Value', 'Notes'],
  Members: ['ID', 'Name', 'Active', 'Handicap type', 'Tee', 'Starting HH handicap', 'Joined', 'Notes'],
  Contacts: ['ID', 'Name', 'Full name', 'Cell', 'Email', 'SA ID', 'Date of birth', 'Home club', 'Notes'],
  Indexes: ['Date', 'Name', 'Handicap index (HNA)'],
  Courses: ['Course', 'Tee', 'Course rating', 'Slope']
    .concat(HH.HOLES.map(function (h) { return 'Par ' + h; }))
    .concat(HH.HOLES.map(function (h) { return 'SI ' + h; })),
  Games: ['Game ID', 'Date', 'Tee time', 'Course', 'Tee', 'Format', 'Notes', 'Open for cards', 'Counts for OOM',
          'Winning group', 'Closest to pin 1', 'Closest to pin 2', 'Closest to pin 3', 'Closest to pin 4',
          '1st (override)', '2nd (override)'],
  Scores: ['Timestamp', 'Game ID', 'Member ID', 'Name', 'Guest index', 'Tee']
    .concat(HH.HOLES.map(function (h) { return 'H' + h; }))
    .concat(['Handicap override', 'Source', 'Reviewed', 'Admin note', 'Status']),
  Cards: ['Game ID', 'Date', 'Course', 'Tee', 'Name', 'Guest', 'Index', 'Handicap from', 'Playing HC', 'Gross', 'Points',
          'Out', 'Back 9', 'Last 6', 'Last 3', 'Last hole', 'Position', 'Count-out', 'Pickups', 'Reviewed']
    .concat(HH.HOLES.map(function (h) { return 'Pts ' + h; })),
  Results: ['Game ID', 'Date', 'Course', 'Format', 'Cards', 'Winner', 'How', '2nd', 'Winning group', 'Closest to pin', 'Flags'],
  Log: ['Name'],                       // + one column per game + Total (built in recalc)
  Handicaps: ['Name', 'Type', 'Next game', 'Index', 'Playing HC', 'From', 'Rounds this season'],
  Check: ['Last recalculated', 'Problems and flags']
};
HH.INPUT_TABS = ['Settings', 'Members', 'Contacts', 'Indexes', 'Courses', 'Games', 'Scores'];
HH.CALC_TABS = ['Standings', 'Results', 'Cards', 'Log', 'Handicaps', 'Check'];

// ------------------------------------------------------------------ small helpers
function hhSheet_(name) { return SpreadsheetApp.getActive().getSheetByName(name); }
function hhTz_() { return SpreadsheetApp.getActive().getSpreadsheetTimeZone(); }
function hhDate_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, hhTz_(), 'yyyy-MM-dd');
  return String(v || '').trim();
}
function hhTime_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, hhTz_(), 'HH:mm');
  return String(v || '').trim();
}
function hhStr_(v) { return v === null || v === undefined ? '' : String(v).trim(); }
function hhNames_(v) { return hhStr_(v).split(/[,;\n]+/).map(function (s) { return s.trim(); }).filter(String); }

/** Rows of a tab as objects keyed by header (row 1 = headers). Blank rows skipped. */
function hhRows_(name) {
  var sh = hhSheet_(name);
  if (!sh || sh.getLastRow() < 2) return [];
  var vals = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  var head = vals[0].map(hhStr_);
  return vals.slice(1).map(function (r, i) {
    var o = { _row: i + 2 };
    head.forEach(function (h, j) { o[h] = r[j]; });
    return o;
  }).filter(function (o) {
    return head.some(function (h) { return h && hhStr_(o[h]) !== ''; });
  });
}

function hhSettings_() {
  var rows = hhRows_('Settings'), byLabel = {};
  rows.forEach(function (r) { byLabel[hhStr_(r.Setting)] = r.Value; });
  var out = {};
  HH.SETTINGS.forEach(function (s) {
    var v = byLabel[s[0]];
    out[s[1]] = (v === undefined || hhStr_(v) === '') ? s[2] : v;
  });
  out.pin = hhStr_(out.pin);
  out.season = hhStr_(out.season);
  return out;
}

// ------------------------------------------------------------------ read inputs
/** Fill in missing Member IDs / Game IDs on the input tabs, then return the engine's data object. */
function hhReadInputs_() {
  var members = hhRows_('Members');
  var memSheet = hhSheet_('Members');
  var used = {};
  members.forEach(function (m) { if (hhStr_(m.ID)) used[hhStr_(m.ID)] = true; });
  var n = 1;
  members.forEach(function (m) {
    if (!hhStr_(m.ID) && hhStr_(m.Name)) {
      while (used['M' + ('00' + n).slice(-3)]) n++;
      m.ID = 'M' + ('00' + n).slice(-3);
      used[m.ID] = true;
      memSheet.getRange(m._row, 1).setValue(m.ID);
    }
  });
  var idByName = {};
  members.forEach(function (m) { idByName[hhStr_(m.Name).toLowerCase()] = hhStr_(m.ID); });
  var idOf = function (name) { return idByName[hhStr_(name).toLowerCase()] || ''; };

  var games = hhRows_('Games');
  var gSheet = hhSheet_('Games');
  games.forEach(function (g) {
    if (!hhStr_(g['Game ID']) && hhDate_(g.Date)) {
      g['Game ID'] = hhDate_(g.Date);
      gSheet.getRange(g._row, 1).setValue(g['Game ID']);
    }
  });

  var data = {
    settings: hhSettings_(),
    members: members.filter(function (m) { return hhStr_(m.Name); }).map(function (m) {
      return { id: hhStr_(m.ID), name: hhStr_(m.Name), active: m.Active !== false,
               hcType: hhStr_(m['Handicap type']) === 'HH' ? 'HH' : 'Official',
               tee: hhStr_(m.Tee), startHH: m['Starting HH handicap'] };
    }),
    courses: hhRows_('Courses').map(function (c) {
      return { course: hhStr_(c.Course), tee: hhStr_(c.Tee), cr: Number(c['Course rating']), slope: Number(c.Slope),
               par: HH.HOLES.map(function (h) { return Number(c['Par ' + h]); }),
               si: HH.HOLES.map(function (h) { return Number(c['SI ' + h]); }) };
    }),
    games: games.filter(function (g) { return hhStr_(g['Game ID']); }).map(function (g) {
      var ctp = [1, 2, 3, 4].map(function (k) {
        var t = hhStr_(g['Closest to pin ' + k]);
        if (!t) return null;
        var m = t.match(/^(.*?)[\s\-–:,]*(?:hole|h|#)\s*(\d+)\s*$/i);
        return m ? { name: m[1].trim(), hole: Number(m[2]) } : { name: t, hole: '' };
      }).filter(Boolean);
      return { id: hhStr_(g['Game ID']), date: hhDate_(g.Date), time: hhTime_(g['Tee time']), course: hhStr_(g.Course),
               tee: hhStr_(g.Tee), format: hhStr_(g.Format), notes: hhStr_(g.Notes),
               open: g['Open for cards'] === true, countsOOM: g['Counts for OOM'] !== false,
               groupWinners: hhNames_(g['Winning group']).map(idOf).filter(String),
               override1st: hhNames_(g['1st (override)']).map(idOf).filter(String),
               override2nd: hhNames_(g['2nd (override)']).map(idOf).filter(String),
               ctp: ctp, _row: g._row };
    }),
    indexes: hhRows_('Indexes').map(function (r) {
      return { date: hhDate_(r.Date), memberId: idOf(r.Name), index: r['Handicap index (HNA)'] };
    }).filter(function (r) { return r.memberId; }),
    scores: hhRows_('Scores').map(function (s) {
      var mid = hhStr_(s['Member ID']) || idOf(s.Name);
      return { ts: s.Timestamp instanceof Date ? s.Timestamp.toISOString() : hhStr_(s.Timestamp),
               gameId: hhStr_(s['Game ID']), memberId: mid, guestName: mid ? '' : hhStr_(s.Name),
               guestIndex: s['Guest index'], tee: hhStr_(s.Tee),
               holes: HH.HOLES.map(function (h) { return s['H' + h]; }),
               hcOverride: s['Handicap override'], source: hhStr_(s.Source), reviewed: s.Reviewed === true,
               _row: s._row };
    }).filter(function (s) { return s.gameId; })
  };
  return data;
}

// ------------------------------------------------------------------ recalc
/** Rebuild every calculated tab from the input tabs. Safe to run any time. */
function recalc() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var data = hhReadInputs_();
    var s = HHScoring.computeSeason(data);
    hhWriteScoreStatus_(data);
    hhWriteCards_(s);
    hhWriteResults_(s, data);
    hhWriteLog_(s, data);
    hhWriteHandicaps_(s, data);
    hhWriteStandings_(s, data);
    hhWriteCheck_(s);
    hhCacheBundle_(HHScoring.siteBundle(data, data.settings.season));
    return s;
  } finally {
    lock.releaseLock();
  }
}

function hhWriteTable_(name, header, rows) {
  var sh = hhSheet_(name);
  var last = Math.max(sh.getLastRow(), 2);
  sh.getRange(1, 1, last, Math.max(sh.getMaxColumns(), header.length)).clearContent();
  if (sh.getMaxColumns() < header.length) sh.insertColumnsAfter(sh.getMaxColumns(), header.length - sh.getMaxColumns());
  sh.getRange(1, 1, 1, header.length).setValues([header]);
  if (rows.length) sh.getRange(2, 1, rows.length, header.length).setValues(rows);
}

function hhWriteScoreStatus_(data) {
  var live = HHScoring.liveCards(data.scores);
  var sh = hhSheet_('Scores');
  var col = HH.TABS.Scores.indexOf('Status') + 1;
  var idCol = HH.TABS.Scores.indexOf('Member ID') + 1;
  live.forEach(function (c) {
    sh.getRange(c._row, col).setValue(c.superseded ? 'Superseded' : 'Live');
    if (c.memberId && !hhStr_(sh.getRange(c._row, idCol).getValue())) sh.getRange(c._row, idCol).setValue(c.memberId);
  });
}

function hhWriteCards_(s) {
  var rows = [];
  s.games.forEach(function (g) {
    var r = s.results[g.id];
    r.board.concat(r.guests).forEach(function (c) {
      rows.push([g.id, g.date, g.course, c.tee, c.name, c.guest ? 'Guest' : '', c.index === null ? '' : c.index, c.hcSource, c.ph,
                 c.gross, c.points, c.out, c.back9, c.last6, c.last3, c.last1, c.pos || '', c.reason || '', c.pickups,
                 c.reviewed ? 'Yes' : ''].concat(c.holePoints));
    });
  });
  hhWriteTable_('Cards', HH.TABS.Cards, rows);
}

function hhWriteResults_(s, data) {
  var name = {};
  data.members.forEach(function (m) { name[m.id] = m.name; });
  var nm = function (ids) { return ids.map(function (id) { return name[id] || id; }).join(', '); };
  var rows = s.games.map(function (g) {
    var r = s.results[g.id];
    var n = r.board.length + r.guests.length;
    return [g.id, g.date, g.course, g.format, n || '', nm(r.first), r.winReason, nm(r.second), nm(r.group),
            (g.ctp || []).map(function (c) { return c.name + (c.hole ? ' (hole ' + c.hole + ')' : ''); }).join(', '),
            r.flags.join(' · ')];
  });
  hhWriteTable_('Results', HH.TABS.Results, rows);
}

function hhWriteLog_(s, data) {
  var played = s.games.filter(function (g) { return s.cardsByGame[g.id].length; });
  var header = ['Name'].concat(played.map(function (g) { return g.date + (g.countsOOM ? '' : ' (not counted)'); })).concat(['Log points']);
  var rows = s.standings.oom.map(function (r) {
    return [r.name].concat(played.map(function (g) { var v = r.logByGame[g.id]; return v === undefined ? '' : v; })).concat([r.logPoints]);
  });
  hhWriteTable_('Log', header, rows);
}

function hhWriteHandicaps_(s, data) {
  var today = Utilities.formatDate(new Date(), hhTz_(), 'yyyy-MM-dd');
  var next = s.games.filter(function (g) { return g.open; })[0] ||
             s.games.filter(function (g) { return g.date >= today; })[0] || s.games[s.games.length - 1];
  var rows = data.members.map(function (m) {
    var h = next && s.handicapsUsed[next.id] ? s.handicapsUsed[next.id][m.id] : null;
    return [m.name, m.hcType, next ? next.date + ' ' + next.course : '', h && h.index !== null ? h.index : '',
            h && h.ph !== null ? h.ph : '', h ? h.source : 'No course card for the next game',
            (s.roundsByMember[m.id] || []).length];
  });
  hhWriteTable_('Handicaps', HH.TABS.Handicaps, rows);
}

function hhWriteCheck_(s) {
  var items = s.problems.slice();
  s.games.forEach(function (g) {
    s.results[g.id].flags.forEach(function (f) { items.push(g.id + ' ' + g.course + ': ' + f); });
    var unreviewed = s.cardsByGame[g.id].filter(function (c) { return !c.reviewed; }).length;
    if (unreviewed) items.push(g.id + ' ' + g.course + ': ' + unreviewed + ' card(s) not yet reviewed');
  });
  var when = Utilities.formatDate(new Date(), hhTz_(), 'yyyy-MM-dd HH:mm');
  var rows = items.length ? items.map(function (t, i) { return [i ? '' : when, t]; }) : [[when, 'All good ✓']];
  hhWriteTable_('Check', HH.TABS.Check, rows);
}

// ------------------------------------------------------------------ branded Standings tab
function hhWriteStandings_(s, data) {
  var sh = hhSheet_('Standings');
  sh.clear();
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).setFontFamily('Arial').setFontSize(10).setVerticalAlignment('middle');
  var widths = [12, 44, 200, 64, 64, 64, 70, 64, 18, 44, 200, 70, 64, 18, 44, 200, 64];
  widths.forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
  var season = hhStr_(data.settings.season);
  // title band
  sh.getRange('B2:Q4').setBackground(HH.BLACK);
  sh.getRange('B2:Q2').merge().setValue('HAPPY HOOKERS').setFontSize(22).setFontWeight('bold').setFontColor(HH.WHITE);
  sh.getRange('B3:Q3').merge().setValue('ORDER OF MERIT ' + season).setFontSize(12).setFontWeight('bold').setFontColor(HH.BLUE);
  var played = s.standings.attendance.length;
  sh.getRange('B4:Q4').merge().setValue('Updated ' + Utilities.formatDate(new Date(), hhTz_(), 'd MMM yyyy HH:mm') + '  ·  ' + played + ' players have played')
    .setFontSize(10).setFontColor(HH.GREY);
  sh.setRowHeight(2, 40); sh.setRowHeight(3, 22); sh.setRowHeight(4, 20); sh.setRowHeight(5, 10);
  sh.setRowHeight(6, 24); sh.setRowHeight(7, 32);

  var sections = [['B', 'H', 'ORDER OF MERIT'], ['J', 'M', 'BEST AVERAGE  (' + s.options.minGamesAvg + '+ games)'], ['O', 'Q', 'ATTENDANCE']];
  sections.forEach(function (x) {
    sh.getRange(x[0] + '6:' + x[1] + '6').merge().setValue(x[2]).setBackground(HH.BLUE).setFontColor(HH.WHITE).setFontWeight('bold');
  });
  var heads = { B: 'Pos', C: 'Name', D: 'Log Points', E: 'Games Played', F: 'Total Points', G: 'Average', H: 'Avg Rank',
                J: 'Rank', K: 'Name', L: 'Average', M: 'Games Played', O: 'Pos', P: 'Name', Q: 'Games Played' };
  Object.keys(heads).forEach(function (c) {
    sh.getRange(c + '7').setValue(heads[c]).setBackground(HH.BLACK).setFontColor(HH.WHITE).setFontWeight('bold')
      .setFontSize(9).setWrap(true).setHorizontalAlignment(heads[c] === 'Name' ? 'left' : 'center')
      .setBorder(null, null, true, null, null, null, HH.BLUE, SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
  });

  var block = function (startCol, rows, values, posOf) {
    if (!rows.length) return;
    var range = sh.getRange(8, startCol, rows.length, values(rows[0]).length);
    range.setValues(rows.map(values)).setHorizontalAlignment('center');
    sh.getRange(8, startCol + 1, rows.length, 1).setHorizontalAlignment('left');
    var bg = rows.map(function (r, i) {
      var p = posOf(r);
      var c = p === 1 ? HH.GOLD : p === 2 ? HH.SILVER : p === 3 ? HH.BRONZE : (i % 2 ? HH.STRIPE : HH.WHITE);
      return values(r).map(function () { return c; });
    });
    range.setBackgrounds(bg);
    range.setFontWeights(rows.map(function (r) { var p = posOf(r); return values(r).map(function () { return p <= 3 ? 'bold' : 'normal'; }); }));
    range.setBorder(null, null, true, null, null, true, '#d6e2ec', SpreadsheetApp.BorderStyle.SOLID);
  };
  block(2, s.standings.oom, function (r) { return [r.position, r.name, r.logPoints, r.games, r.totalPoints, r.average === null ? '' : r.average, r.avgRank || '']; },
        function (r) { return r.position; });
  block(10, s.standings.average, function (r) { return [r.avgRank, r.name, r.average, r.games]; }, function (r) { return r.avgRank; });
  block(15, s.standings.attendance, function (r) { return [r.attendancePos, r.name, r.games]; }, function (r) { return r.attendancePos; });
  sh.getRange('G8:G200').setNumberFormat('0.0');
  sh.getRange('L8:L200').setNumberFormat('0.0');
  var last = 8 + Math.max(s.standings.oom.length, 1) + 1;
  sh.getRange('B' + last + ':Q' + last).merge().setWrap(true).setFontStyle('italic').setFontSize(9).setFontColor('#6b7680')
    .setValue('Log points: ' + s.options.pointsPlay + ' for every game played, +' + s.options.pointsWin + ' individual winner, +' +
              s.options.pointsSecond + ' individual 2nd, +' + s.options.pointsGroup + ' each for the winning group. ' +
              'Count-out: back 9, last 6, last 3, last hole. Order of merit ties: more games played ranks higher.');
  sh.setRowHeight(last, 30);
  sh.setFrozenRows(7);
  sh.setHiddenGridlines(true);
  sh.setTabColor(HH.BLUE);
}

// ------------------------------------------------------------------ site cache (chunked: CacheService max is 100 KB per key)
function hhCacheBundle_(bundle) {
  var json = JSON.stringify(bundle);
  var cache = CacheService.getScriptCache();
  var size = 90000, parts = {}, n = Math.ceil(json.length / size);
  for (var i = 0; i < n; i++) parts['site_' + i] = json.substr(i * size, size);
  parts.site_n = String(n);
  cache.putAll(parts, 21600);   // 6 h; every recalc refreshes it
  return json;
}

function hhCachedBundle_() {
  var cache = CacheService.getScriptCache();
  var n = Number(cache.get('site_n') || 0);
  if (!n) return null;
  var keys = [];
  for (var i = 0; i < n; i++) keys.push('site_' + i);
  var got = cache.getAll(keys);
  var out = '';
  for (var j = 0; j < n; j++) { if (!got['site_' + j]) return null; out += got['site_' + j]; }
  return out;
}
