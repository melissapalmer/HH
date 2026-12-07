/* Happy Hookers — demo season (made-up members, courses and cards).
   Used by tools/make-sample.js (→ data/sample-api.json for ?mock previews) and by
   "Load demo data" in the Sheet (apps-script/Demo.gs is an exact copy — run tools/sync-scoring.sh).
   Fictional names only: this file is public. */

var HHDemo = (function () {
  'use strict';

  function rng(seed) {             // small deterministic PRNG (mulberry32)
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  var COURSES = [
    { course: 'Seaview Links', tee: 'White', cr: 71.6, slope: 119,
      par: [4, 4, 3, 5, 4, 4, 3, 5, 4, 4, 5, 3, 4, 4, 3, 5, 4, 4], si: [5, 11, 17, 1, 9, 3, 15, 7, 13, 6, 2, 18, 10, 4, 16, 8, 12, 14] },
    { course: 'Seaview Links', tee: 'Red', cr: 72.7, slope: 123,
      par: [4, 4, 3, 5, 4, 4, 3, 5, 4, 4, 5, 3, 4, 4, 3, 5, 4, 4], si: [5, 11, 17, 1, 9, 3, 15, 7, 13, 6, 2, 18, 10, 4, 16, 8, 12, 14] },
    { course: 'Hillcrest Country Club', tee: 'White', cr: 70.4, slope: 124,
      par: [4, 3, 5, 4, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4, 4, 3, 4, 5], si: [7, 15, 3, 11, 1, 9, 17, 13, 5, 8, 4, 16, 2, 10, 12, 18, 14, 6] },
    { course: 'Riverbend Golf Estate', tee: 'White', cr: 69.8, slope: 116,
      par: [5, 4, 3, 4, 4, 3, 4, 5, 4, 4, 3, 4, 5, 4, 4, 3, 5, 4], si: [3, 9, 15, 1, 11, 17, 7, 5, 13, 12, 18, 2, 6, 10, 4, 16, 8, 14] }
  ];

  var MEMBERS = [
    { id: 'M001', name: 'Alex B', hcType: 'Official', tee: 'White', index: 8.2 },
    { id: 'M002', name: 'Bongani M', hcType: 'Official', tee: 'White', index: 14.6 },
    { id: 'M003', name: 'Chris D', hcType: 'HH', tee: 'White', startHH: 18 },
    { id: 'M004', name: 'Dawie V', hcType: 'Official', tee: 'White', index: 21.3 },
    { id: 'M005', name: 'Erin K', hcType: 'Official', tee: 'Red', index: 16.7 },
    { id: 'M006', name: 'Faizel A', hcType: 'Official', tee: 'White', index: 11.9 },
    { id: 'M007', name: 'Gary T', hcType: 'HH', tee: 'White', startHH: 26 },
    { id: 'M008', name: 'Hennie S', hcType: 'Official', tee: 'White', index: 5.4 },
    { id: 'M009', name: 'Ivan P', hcType: 'Official', tee: 'White', index: 19.8 },
    { id: 'M010', name: 'Jo N', hcType: 'Official', tee: 'White', index: 24.0, joined: '2027-03-01' }
  ];

  var GAMES = [
    { id: '2027-01-30', date: '2027-01-30', time: '06:30', course: 'Seaview Links', tee: 'White', format: '4-ball alliance, 2 scores to count', notes: '' },
    { id: '2027-02-27', date: '2027-02-27', time: '06:30', course: 'Hillcrest Country Club', tee: 'White', format: 'Better ball stableford', notes: '' },
    { id: '2027-03-27', date: '2027-03-27', time: '07:00', course: 'Riverbend Golf Estate', tee: 'White', format: '4-ball alliance, 3 scores to count', notes: '' },
    { id: '2027-04-24', date: '2027-04-24', time: '06:30', course: 'Seaview Links', tee: 'White', format: 'Individual stableford', notes: 'Bring a canned food item' },
    { id: '2027-05-29', date: '2027-05-29', time: '06:30', course: 'Hillcrest Country Club', tee: 'White', format: '2-man better ball', notes: '', open: true },
    { id: '2027-06-26', date: '2027-06-26', time: '06:30', course: 'Riverbend Golf Estate', tee: 'White', format: 'TBC', notes: 'Not last Sat' }
  ];

  /** Raw input tabs for a demo season (the same shape recalc() reads from the Sheet). */
  function data() {
    var r = rng(2027);
    var courseOf = function (g, tee) {
      return COURSES.filter(function (c) { return c.course === g.course && c.tee === tee; })[0] ||
             COURSES.filter(function (c) { return c.course === g.course; })[0];
    };
    var scores = [];
    var played = ['2027-01-30', '2027-02-27', '2027-03-27', '2027-04-24'];
    played.forEach(function (gid, gi) {
      var g = GAMES.filter(function (x) { return x.id === gid; })[0];
      MEMBERS.forEach(function (m, mi) {
        if (m.joined && m.joined > g.date) return;
        if (r() < 0.18) return;                                   // skipped this month
        var c = courseOf(g, m.tee);
        var hc = m.index !== undefined ? m.index : m.startHH;
        var ph = Math.round(hc * c.slope / 113 + c.cr - 72);
        var holes = c.par.map(function (p, i) {
          var strokes = Math.floor(ph / 18) + (c.si[i] <= ph % 18 ? 1 : 0);
          var x = r(), over = x < 0.12 ? -1 : x < 0.45 ? 0 : x < 0.82 ? 1 : x < 0.96 ? 2 : 3;
          if (x > 0.985) return 'X';
          return Math.max(1, p + strokes + over - (mi % 3 === 0 ? 0 : 0));
        });
        scores.push({ ts: g.date + 'T12:' + String(10 + mi).padStart(2, '0'), gameId: gid, memberId: m.id, holes: holes,
                      source: 'form', reviewed: gi < 3 });
      });
      if (gi === 1) scores.push({ ts: g.date + 'T12:40', gameId: gid, memberId: '', guestName: 'Visiting Vince', guestIndex: 12,
                                  holes: courseOf(g, 'White').par.map(function (p, i) { return p + (i % 3 === 0 ? 1 : 0); }), source: 'form' });
    });
    var games = GAMES.map(function (g, i) {
      var copy = Object.assign({ countsOOM: true, open: false, groupWinners: [], ctp: [] }, g);
      if (i === 0) { copy.groupWinners = ['M001', 'M004', 'M006', 'M009']; copy.ctp = [{ name: 'Alex B', hole: 3 }, { name: 'Erin K', hole: 12 }]; }
      if (i === 1) { copy.groupWinners = ['M002', 'M005']; copy.ctp = [{ name: 'Hennie S', hole: 2 }]; }
      if (i === 2) { copy.groupWinners = ['M003', 'M007', 'M008', 'M010']; copy.ctp = [{ name: 'Faizel A', hole: 11 }, { name: 'Gary T', hole: 16 }]; }
      if (i === 3) { copy.groupWinners = ['M006', 'M009']; copy.ctp = [{ name: 'Dawie V', hole: 15 }]; }
      return copy;
    });
    return {
      settings: {},
      members: MEMBERS.map(function (m) { return { id: m.id, name: m.name, hcType: m.hcType, tee: m.tee, startHH: m.startHH, active: true }; }),
      courses: COURSES,
      games: games,
      indexes: MEMBERS.filter(function (m) { return m.index !== undefined; }).map(function (m) { return { date: '2027-01-01', memberId: m.id, index: m.index }; }),
      scores: scores
    };
  }

  return { data: data, COURSES: COURSES, MEMBERS: MEMBERS, GAMES: GAMES };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = HHDemo;
