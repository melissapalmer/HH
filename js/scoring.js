/* Happy Hookers — scoring engine (2027+)
   One file, three homes:
     - the site (window.HHScoring)       → live points on the Submit card page
     - Google Apps Script (Scoring.gs)    → recalc() writes the Sheet's calculated tabs
     - Node tests (module.exports)        → tests/scoring.test.js
   Pure functions only: no DOM, no Sheets API. Keep it ES2017-ish (no ?. or ??) so
   Apps Script's V8 runtime runs it unchanged. apps-script/Scoring.gs must stay an
   exact copy — run tools/sync-scoring.sh after editing. */

var HHScoring = (function () {
  'use strict';

  var DEFAULTS = {
    pointsPlay: 2,        // attendance: every member card
    pointsWin: 2,         // individual winner
    pointsSecond: 1,      // individual 2nd (still-tied players share it)
    pointsGroup: 1,       // each member of the winning group
    hcCap: 30,            // maximum course handicap
    hhBest: 4,            // HH handicap: best N ...
    hhOf: 12,             // ... of the last M rounds
    hhFactor: 0.96,
    minGamesAvg: 6        // Best Average needs this many games
  };

  function opts(o) {
    var out = {};
    Object.keys(DEFAULTS).forEach(function (k) {
      out[k] = (o && o[k] !== undefined && o[k] !== '' && o[k] !== null) ? Number(o[k]) : DEFAULTS[k];
    });
    return out;
  }

  function round1(x) { return Math.round(x * 10) / 10; }
  function sum(a) { return a.reduce(function (s, v) { return s + v; }, 0); }
  function isPickup(v) { return String(v).trim().toUpperCase() === 'X'; }
  function isBlank(v) { return v === null || v === undefined || String(v).trim() === ''; }

  // ---------------------------------------------------------------- handicaps
  /** Course handicap from an index (official HNA index, or the HH handicap, which 2026 also used as an index). */
  function courseHandicap(index, cr, slope, par, cap) {
    if (index === null || index === undefined || index === '' || isNaN(Number(index))) return null;
    var ch = Math.round(Number(index) * Number(slope) / 113 + Number(cr) - Number(par));
    var c = cap === undefined ? DEFAULTS.hcCap : cap;
    return Math.min(c, ch);
  }

  /** HH handicap: average of the best `hhBest` (gross − par) of the last `hhOf` rounds × hhFactor.
      rounds: [{date, gross, par}] (any order). Fewer than hhBest rounds → startHH. */
  function hhHandicap(rounds, startHH, o) {
    o = opts(o);
    var last = rounds.filter(function (r) { return r.gross !== null && r.gross !== undefined; })
      .slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; })
      .slice(0, o.hhOf);
    if (last.length < o.hhBest) {
      return (startHH === '' || startHH === null || startHH === undefined) ? null : Math.min(o.hcCap, Number(startHH));
    }
    var diffs = last.map(function (r) { return r.gross - r.par; }).sort(function (a, b) { return a - b; });
    return Math.min(o.hcCap, round1(sum(diffs.slice(0, o.hhBest)) / o.hhBest * o.hhFactor));
  }

  /** Handicap strokes received on a hole of stroke index `si` for playing handicap `ph` (plus handicaps give strokes back on SI 18, 17, …). */
  function strokesOnHole(ph, si) {
    ph = Number(ph) || 0;
    if (ph >= 0) return Math.floor(ph / 18) + (si <= ph % 18 ? 1 : 0);
    var p = -ph;
    var back = Math.floor(p / 18) + (si > 18 - (p % 18) ? 1 : 0);
    return back ? -back : 0;
  }

  /** Stableford points for one hole. Pickup ("X") or blank scores 0. */
  function holePoints(gross, par, strokes) {
    if (isBlank(gross) || isPickup(gross)) return 0;
    return Math.max(0, 2 + Number(par) + Number(strokes) - Number(gross));
  }

  // ---------------------------------------------------------------- one card
  /** holes: 18 values (number, "X" pickup, or blank). course: {par:[18], si:[18]}. ph: playing handicap. */
  function cardSummary(holes, course, ph) {
    var strokes = [], pts = [], gross = 0, pickups = 0, blanks = 0;
    for (var i = 0; i < 18; i++) {
      var s = strokesOnHole(ph, course.si[i]);
      strokes.push(s);
      var g = holes[i];
      pts.push(holePoints(g, course.par[i], s));
      if (isBlank(g)) { blanks++; gross += course.par[i] + s + 2; }
      else if (isPickup(g)) { pickups++; gross += course.par[i] + s + 2; }   // net double bogey for gross / handicap
      else gross += Number(g);
    }
    var range = function (a, b) { return sum(pts.slice(a, b)); };
    var points = range(0, 18), back9 = range(9, 18), last6 = range(12, 18), last3 = range(15, 18), last1 = pts[17];
    return {
      strokes: strokes, holePoints: pts,
      gross: gross, par: sum(course.par), points: points,
      out: range(0, 9), back9: back9, last6: last6, last3: last3, last1: last1,
      key: countoutKey(points, back9, last6, last3, last1),
      pickups: pickups, incomplete: blanks > 0
    };
  }

  /** One number that sorts by points, then back 9, last 6, last 3, last hole. */
  function countoutKey(points, back9, last6, last3, last1) {
    return points * 1e8 + back9 * 1e6 + last6 * 1e4 + last3 * 1e2 + last1;
  }

  /** Why card a finished ahead of card b. */
  function countoutReason(a, b) {
    if (a.points !== b.points) return '';
    if (a.back9 !== b.back9) return 'c/o back 9';
    if (a.last6 !== b.last6) return 'c/o last 6';
    if (a.last3 !== b.last3) return 'c/o last 3';
    if (a.last1 !== b.last1) return 'c/o last hole';
    return 'tied';
  }

  // ---------------------------------------------------------------- season
  function byDate(a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }

  function courseFor(courses, course, tee) {
    var c = courses.filter(function (x) { return x.course === course && x.tee === tee; })[0];
    if (!c) c = courses.filter(function (x) { return x.course === course; })[0];
    return c || null;
  }

  function latestIndex(indexes, memberId, date) {
    var rows = indexes.filter(function (r) { return r.memberId === memberId && r.date <= date && !isBlank(r.index); })
      .sort(byDate);
    return rows.length ? Number(rows[rows.length - 1].index) : null;
  }

  /** Keep the newest card per (game, member/guest); older ones are superseded. */
  function liveCards(scores) {
    var newest = {};
    scores.forEach(function (c, i) {
      var who = c.memberId ? 'm:' + c.memberId : 'g:' + String(c.guestName || '').trim().toLowerCase();
      var k = c.gameId + '|' + who;
      var cur = newest[k];
      if (!cur || String(c.ts) >= String(cur.c.ts)) newest[k] = { c: c, i: i };
    });
    var keep = {};
    Object.keys(newest).forEach(function (k) { keep[newest[k].i] = true; });
    return scores.map(function (c, i) { return Object.assign({}, c, { superseded: !keep[i] }); });
  }

  /** Handicap index a member plays off for a game, and where it came from. */
  function indexFor(member, game, data, roundsBefore, o) {
    if (member.hcType === 'HH') {
      var hh = hhHandicap(roundsBefore, member.startHH, o);
      return { index: hh, source: roundsBefore.length >= o.hhBest ? 'HH (best ' + o.hhBest + ' of last ' + o.hhOf + ')' : 'HH starting' };
    }
    return { index: latestIndex(data.indexes || [], member.id, game.date), source: 'Official index' };
  }

  /** Rank a game's member cards and work out winner / 2nd / log points.
      cards: computed member cards for this game (not superseded). */
  function gameResult(game, cards, members, o) {
    o = opts(o);
    var nameOf = {};
    members.forEach(function (m) { nameOf[m.id] = m.name; });
    var board = cards.filter(function (c) { return !c.guest; })
      .slice().sort(function (a, b) { return b.key - a.key; });
    // positions: equal key → same position
    board.forEach(function (c, i) {
      c.pos = (i > 0 && board[i - 1].key === c.key) ? board[i - 1].pos : i + 1;
      c.reason = i + 1 < board.length ? countoutReason(c, board[i + 1]) : '';
    });
    var firstIds = [], secondIds = [], flags = [];
    var ov1 = (game.override1st || []).filter(Boolean), ov2 = (game.override2nd || []).filter(Boolean);
    if (ov1.length) {
      firstIds = ov1;
      secondIds = ov2.length ? ov2 : (function () {
        var rest = board.filter(function (c) { return firstIds.indexOf(c.memberId) < 0; });
        return rest.length ? rest.filter(function (c) { return c.key === rest[0].key; }).map(function (c) { return c.memberId; }) : [];
      })();
    } else if (board.length) {
      firstIds = board.filter(function (c) { return c.key === board[0].key; }).map(function (c) { return c.memberId; });
      if (firstIds.length > 1) flags.push('Tied for 1st after count-out: admin to settle (override 1st)');
      if (ov2.length) secondIds = ov2;
      else {
        var rest2 = board.filter(function (c) { return firstIds.indexOf(c.memberId) < 0; });
        if (rest2.length) secondIds = rest2.filter(function (c) { return c.key === rest2[0].key; }).map(function (c) { return c.memberId; });
      }
    }
    var groupIds = (game.groupWinners || []).filter(function (id) { return nameOf[id]; });
    var log = {};
    board.forEach(function (c) {
      var lp = { play: o.pointsPlay, win: 0, second: 0, group: 0 };
      if (firstIds.indexOf(c.memberId) >= 0) lp.win = o.pointsWin;
      if (secondIds.indexOf(c.memberId) >= 0) lp.second = o.pointsSecond;
      if (groupIds.indexOf(c.memberId) >= 0) lp.group = o.pointsGroup;
      lp.total = lp.play + lp.win + lp.second + lp.group;
      log[c.memberId] = lp;
    });
    var winner = board.filter(function (c) { return firstIds.indexOf(c.memberId) >= 0; })[0];
    var runner = board.filter(function (c) { return secondIds.indexOf(c.memberId) >= 0; })[0];
    if (cards.some(function (c) { return c.incomplete; })) flags.push('Incomplete card(s): blank holes scored as 0');
    return {
      gameId: game.id,
      first: firstIds, second: secondIds, group: groupIds,
      winReason: winner && runner && !ov1.length ? countoutReason(winner, runner) : (ov1.length ? 'admin decision' : ''),
      board: board, guests: cards.filter(function (c) { return c.guest; }),
      log: log, flags: flags
    };
  }

  /** Order of merit, best average and attendance. */
  function standings(members, games, cardsByGame, results, o) {
    o = opts(o);
    var oomGame = {};
    games.forEach(function (g) { oomGame[g.id] = g.countsOOM !== false; });
    var rows = members.filter(function (m) {
      return m.active !== false || games.some(function (g) { return (cardsByGame[g.id] || []).some(function (c) { return c.memberId === m.id; }); });
    }).map(function (m) {
      var lp = 0, played = 0, pts = 0, byGame = {};
      games.forEach(function (g) {
        var c = (cardsByGame[g.id] || []).filter(function (x) { return x.memberId === m.id && !x.guest; })[0];
        if (!c) return;
        played++; pts += c.points;
        var l = results[g.id] && results[g.id].log[m.id];
        var gl = l ? l.total : 0;
        byGame[g.id] = gl;
        if (oomGame[g.id]) lp += gl;
      });
      return { id: m.id, name: m.name, logPoints: lp, games: played, totalPoints: pts,
               average: played ? round1(pts / played) : null, logByGame: byGame };
    });
    rows.forEach(function (r) {
      r.position = 1 + rows.filter(function (q) { return q.logPoints > r.logPoints || (q.logPoints === r.logPoints && q.games > r.games); }).length;
    });
    var qual = rows.filter(function (r) { return r.games >= o.minGamesAvg; });
    rows.forEach(function (r) {
      r.avgRank = r.games >= o.minGamesAvg ? 1 + qual.filter(function (q) { return q.average > r.average; }).length : null;
    });
    var att = rows.filter(function (r) { return r.games > 0; });
    att.forEach(function (r) { r.attendancePos = 1 + att.filter(function (q) { return q.games > r.games; }).length; });
    var nameSort = function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; };
    return {
      oom: rows.slice().sort(function (a, b) { return a.position - b.position || nameSort(a, b); }),
      average: qual.slice().sort(function (a, b) { return a.avgRank - b.avgRank || nameSort(a, b); }),
      attendance: att.slice().sort(function (a, b) { return a.attendancePos - b.attendancePos || b.logPoints - a.logPoints || nameSort(a, b); })
    };
  }

  /** Everything, from the raw input tabs.
      data: {settings, members, courses, games, indexes, scores} (see apps-script/README.md for columns). */
  function computeSeason(data) {
    var o = opts(data.settings);
    var members = data.members || [], courses = data.courses || [];
    var games = (data.games || []).slice().sort(byDate);
    var memberById = {};
    members.forEach(function (m) { memberById[m.id] = m; });
    var scores = liveCards(data.scores || []);
    var cards = [], problems = [];
    var cardsByGame = {}, roundsByMember = {};
    var handicapsUsed = {};  // gameId → memberId → {index, ph, source}

    games.forEach(function (g) {
      cardsByGame[g.id] = [];
      handicapsUsed[g.id] = {};
      // handicaps for every member for this game (shown on the submit form for open games)
      members.forEach(function (m) {
        var course = courseFor(courses, g.course, m.tee || g.tee);
        if (!course) return;
        var ix = indexFor(m, g, data, roundsByMember[m.id] || [], o);
        handicapsUsed[g.id][m.id] = { index: ix.index, source: ix.source,
          ph: courseHandicap(ix.index, course.cr, course.slope, sum(course.par), o.hcCap), tee: course.tee };
      });
      scores.filter(function (s) { return s.gameId === g.id && !s.superseded; }).forEach(function (s) {
        var guest = !s.memberId;
        var m = guest ? null : memberById[s.memberId];
        if (!guest && !m) { problems.push('Card for unknown member "' + s.memberId + '" in game ' + g.id); return; }
        var tee = s.tee || (m && m.tee) || g.tee;
        var course = courseFor(courses, g.course, tee);
        if (!course) { problems.push('No course card for ' + g.course + ' / ' + tee + ' (game ' + g.id + ')'); return; }
        var index, source;
        if (!isBlank(s.hcOverride)) { index = Number(s.hcOverride); source = 'Admin override'; }
        else if (guest) { index = isBlank(s.guestIndex) ? null : Number(s.guestIndex); source = 'Guest'; }
        else { var h = handicapsUsed[g.id][m.id]; index = h ? h.index : null; source = h ? h.source : ''; }
        var ph = courseHandicap(index, course.cr, course.slope, sum(course.par), o.hcCap);
        if (ph === null) { problems.push('No handicap for ' + (guest ? s.guestName : m.name) + ' in game ' + g.id); ph = 0; }
        var sm = cardSummary(s.holes, course, ph);
        var card = Object.assign({
          gameId: g.id, date: g.date, course: g.course, tee: course.tee,
          memberId: guest ? null : m.id, name: guest ? String(s.guestName).trim() + ' (guest)' : m.name,
          guest: guest, index: index, hcSource: source, ph: ph, holes: s.holes.slice(0, 18),
          reviewed: !!s.reviewed, source: s.source || '', ts: s.ts
        }, sm);
        cards.push(card);
        cardsByGame[g.id].push(card);
      });
      // after the game: its rounds feed later HH handicaps
      cardsByGame[g.id].forEach(function (c) {
        if (c.guest) return;
        (roundsByMember[c.memberId] = roundsByMember[c.memberId] || []).push({ date: g.date, gross: c.gross, par: c.par });
      });
    });

    var results = {};
    games.forEach(function (g) { results[g.id] = gameResult(g, cardsByGame[g.id], members, o); });
    var table = standings(members, games, cardsByGame, results, o);
    return { options: o, games: games, cards: cards, cardsByGame: cardsByGame, results: results,
             standings: table, handicapsUsed: handicapsUsed, roundsByMember: roundsByMember, problems: problems };
  }

  /** The public JSON the site reads (no contacts, no PIN). */
  function siteBundle(data, season) {
    var s = computeSeason(data);
    var o = s.options;
    var name = {};
    (data.members || []).forEach(function (m) { name[m.id] = m.name; });
    var names = function (ids) { return ids.map(function (id) { return name[id] || id; }); };
    var pubCard = function (c) {
      return { gameId: c.gameId, date: c.date, course: c.course, tee: c.tee, memberId: c.memberId, name: c.name,
               guest: c.guest, ph: c.ph, holes: c.holes, holePoints: c.holePoints, strokes: c.strokes,
               gross: c.gross, points: c.points, back9: c.back9, last6: c.last6, last3: c.last3, last1: c.last1,
               pos: c.pos || null, reason: c.reason || '', pickups: c.pickups, incomplete: c.incomplete };
    };
    var courses = data.courses || [];
    var games = s.games.map(function (g) {
      var course = courseFor(courses, g.course, g.tee);
      var r = s.results[g.id];
      var hc = {};
      if (g.open) {
        Object.keys(s.handicapsUsed[g.id]).forEach(function (id) { hc[id] = s.handicapsUsed[g.id][id].ph; });
      }
      return {
        id: g.id, date: g.date, time: g.time || '', course: g.course, tee: g.tee || '', format: g.format || '',
        notes: g.notes || '', open: !!g.open, countsOOM: g.countsOOM !== false,
        card: course ? { tee: course.tee, par: course.par, si: course.si, cr: course.cr, slope: course.slope, hcCap: o.hcCap } : null,
        playingHandicaps: hc,
        played: s.cardsByGame[g.id].length > 0,
        result: s.cardsByGame[g.id].length ? {
          first: names(r.first), second: names(r.second), group: names(r.group), winReason: r.winReason,
          ctp: (g.ctp || []).filter(function (x) { return x && x.name; }),
          board: r.board.map(pubCard), guests: r.guests.map(pubCard),
          log: r.log, flags: r.flags.filter(function (f) { return f.indexOf('admin') < 0; })
        } : null
      };
    });
    // Player pages rebuild their rounds from games[].result.board (keeps the bundle small enough to cache).
    var players = {};
    (data.members || []).forEach(function (m) {
      var hist = s.games.map(function (g) {
        var h = s.handicapsUsed[g.id][m.id];
        return h ? { gameId: g.id, date: g.date, index: h.index, ph: h.ph, source: h.source } : null;
      }).filter(Boolean);
      players[m.id] = { id: m.id, name: m.name, hcType: m.hcType || 'Official', handicaps: hist };
    });
    var strip = function (r) {
      return { id: r.id, name: r.name, logPoints: r.logPoints, games: r.games, totalPoints: r.totalPoints,
               average: r.average, position: r.position, avgRank: r.avgRank, attendancePos: r.attendancePos || null };
    };
    return {
      season: season || '', generated: new Date().toISOString(),
      rules: { pointsPlay: o.pointsPlay, pointsWin: o.pointsWin, pointsSecond: o.pointsSecond, pointsGroup: o.pointsGroup, minGamesAvg: o.minGamesAvg },
      members: (data.members || []).filter(function (m) { return m.active !== false; }).map(function (m) { return { id: m.id, name: m.name }; }),
      games: games,
      standings: { oom: s.standings.oom.map(strip), average: s.standings.average.map(strip), attendance: s.standings.attendance.map(strip) },
      players: players
    };
  }

  /** Check one submitted card before it is saved. Returns '' or an error message. */
  function validateHoles(holes) {
    if (!holes || holes.length !== 18) return 'A card needs 18 holes.';
    for (var i = 0; i < 18; i++) {
      var v = holes[i];
      if (isPickup(v)) continue;
      var n = Number(v);
      if (isBlank(v) || !isFinite(n) || n !== Math.floor(n) || n < 1 || n > 15) return 'Hole ' + (i + 1) + ': enter 1–15 or X.';
    }
    return '';
  }

  return {
    DEFAULTS: DEFAULTS, options: opts,
    courseHandicap: courseHandicap, hhHandicap: hhHandicap, strokesOnHole: strokesOnHole, holePoints: holePoints,
    cardSummary: cardSummary, countoutKey: countoutKey, countoutReason: countoutReason,
    liveCards: liveCards, gameResult: gameResult, standings: standings,
    computeSeason: computeSeason, siteBundle: siteBundle, validateHoles: validateHoles
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = HHScoring;
