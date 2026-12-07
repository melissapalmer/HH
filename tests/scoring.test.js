// Run: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../js/scoring.js');

// A simple par-72 course: CR 72 / slope 113, so course handicap = rounded index.
const PAR = [4, 4, 3, 5, 4, 4, 3, 5, 4, 4, 4, 3, 5, 4, 4, 3, 5, 4];
const SI = [1, 3, 5, 7, 9, 11, 13, 15, 17, 2, 4, 6, 8, 10, 12, 14, 16, 18];
const COURSE = { course: 'Test GC', tee: 'White', par: PAR, si: SI, cr: 72, slope: 113 };

/** Gross scores that earn exactly `pts[i]` stableford points per hole for playing handicap `ph`. */
function holesFor(pts, ph = 0) {
  return pts.map((p, i) => PAR[i] + S.strokesOnHole(ph, SI[i]) + 2 - p);
}
const flat = n => Array(18).fill(n);
/** 2 points everywhere except the listed holes (1-based) which get the given points. */
function card(overrides) {
  const pts = flat(2);
  Object.entries(overrides || {}).forEach(([h, p]) => { pts[Number(h) - 1] = p; });
  return pts;
}

function season({ members, games, scores, indexes, settings }) {
  return S.computeSeason({
    settings: settings || {},
    members, courses: [COURSE], games, scores,
    indexes: indexes || members.map(m => ({ date: '2027-01-01', memberId: m.id, index: 0 })),
  });
}
const M = (id, extra) => Object.assign({ id, name: id.toUpperCase(), hcType: 'Official', active: true }, extra);
const G = (id, date, extra) => Object.assign({ id, date, course: 'Test GC', tee: 'White', countsOOM: true }, extra);
const C = (gameId, memberId, pts, extra) => Object.assign({ ts: '2027-01-01T10:00', gameId, memberId, holes: holesFor(pts) }, extra);

// ------------------------------------------------------------------ handicaps
test('course handicap uses slope, rating and par, rounds, and caps at 30', () => {
  assert.equal(S.courseHandicap(16.7, 72.7, 123, 72), 19);   // 16.7*123/113 + 0.7 = 18.88
  assert.equal(S.courseHandicap(10, 72, 113, 72), 10);
  assert.equal(S.courseHandicap(40, 72, 113, 72), 30);
  assert.equal(S.courseHandicap('', 72, 113, 72), null);
});

test('strokes per hole: over 18, zero and plus handicaps', () => {
  assert.equal(S.strokesOnHole(20, 1), 2);
  assert.equal(S.strokesOnHole(20, 2), 2);
  assert.equal(S.strokesOnHole(20, 3), 1);
  assert.equal(S.strokesOnHole(18, 18), 1);
  assert.equal(S.strokesOnHole(0, 1), 0);
  assert.equal(S.strokesOnHole(-2, 18), -1);
  assert.equal(S.strokesOnHole(-2, 17), -1);
  assert.equal(S.strokesOnHole(-2, 16), 0);
});

test('stableford points per hole, pickups score 0', () => {
  assert.equal(S.holePoints(5, 4, 1), 2);
  assert.equal(S.holePoints(3, 4, 1), 4);
  assert.equal(S.holePoints(7, 4, 1), 0);
  assert.equal(S.holePoints('X', 4, 1), 0);
  assert.equal(S.holePoints('x', 4, 1), 0);
});

test('HH handicap: starting value until 4 rounds, then best 4 of last 12 x 0.96', () => {
  const r = (date, diff) => ({ date, gross: 72 + diff, par: 72 });
  assert.equal(S.hhHandicap([r('2027-01-01', 20), r('2027-02-01', 25), r('2027-03-01', 30)], 22), 22);
  assert.equal(S.hhHandicap([], ''), null);
  // best 4 of 30,20,25,28,40 → 20,25,28,30 → 25.75 × 0.96 = 24.72
  assert.equal(S.hhHandicap([r('a1', 30), r('a2', 20), r('a3', 25), r('a4', 28), r('a5', 40)], 22), 24.7);
  // only the last 12 count: two very old low rounds are ignored
  const many = [r('2026-01-01', 5), r('2026-02-01', 5)];
  for (let i = 1; i <= 12; i++) many.push(r(`2027-${String(i).padStart(2, '0')}-01`, 20));
  assert.equal(S.hhHandicap(many, 10), 19.2);
  // capped at 30
  assert.equal(S.hhHandicap([r('1', 40), r('2', 40), r('3', 40), r('4', 40)], 0), 30);
});

// ------------------------------------------------------------------ one card
test('card summary: totals, back 9 / last 6 / last 3 / last hole, pickup = net double bogey', () => {
  const pts = card({ 18: 3, 17: 0, 10: 4 });
  const holes = holesFor(pts, 0);
  holes[16] = 'X';                            // hole 17 picked up (0 pts anyway)
  const s = S.cardSummary(holes, COURSE, 0);
  assert.equal(s.points, 36 + 1 - 2 + 2);     // 37
  assert.equal(s.back9, 18 + 1 - 2 + 2);
  assert.equal(s.last6, 12 + 1 - 2);
  assert.equal(s.last3, 6 + 1 - 2);
  assert.equal(s.last1, 3);
  assert.equal(s.pickups, 1);
  assert.equal(s.gross, 72 - 1 + 2 - 2 + 0);  // hole 17 counted as par+2
  assert.equal(s.par, 72);
});

test('playing handicap 20 gives the right points', () => {
  const holes = PAR.map(p => p + 1);          // bogey golf
  const s = S.cardSummary(holes, COURSE, 20);
  // every hole gets >= 1 stroke, SI 1-2 get 2: bogey = 3 pts there, 2 elsewhere
  assert.equal(s.points, 2 * 3 + 16 * 2);
});

test('validateHoles accepts 1-15 and X only, 18 holes', () => {
  assert.equal(S.validateHoles(flat(5)), '');
  assert.equal(S.validateHoles(card().map((_, i) => (i === 3 ? 'X' : 4))), '');
  assert.match(S.validateHoles(flat(5).slice(0, 17)), /18 holes/);
  assert.match(S.validateHoles([...flat(5).slice(0, 17), 0]), /Hole 18/);
  assert.match(S.validateHoles([...flat(5).slice(0, 17), '']), /Hole 18/);
  assert.match(S.validateHoles([...flat(5).slice(0, 17), 16]), /Hole 18/);
});

// ------------------------------------------------------------------ a game
test('winner on points; count-out steps back 9, last 6, last 3, last hole', () => {
  const steps = [
    [{ 1: 3 }, { 10: 3 }, 'c/o back 9'],                        // same 37 pts, B has the better back 9
    [{ 10: 3 }, { 13: 3 }, 'c/o last 6'],
    [{ 13: 3 }, { 16: 3 }, 'c/o last 3'],
    [{ 16: 3 }, { 18: 3 }, 'c/o last hole'],
  ];
  for (const [a, b, reason] of steps) {
    const s = season({
      members: [M('a'), M('b')], games: [G('g1', '2027-01-30')],
      scores: [C('g1', 'a', card(a)), C('g1', 'b', card(b))],
    });
    const r = s.results.g1;
    assert.deepEqual(r.first, ['b'], reason);
    assert.deepEqual(r.second, ['a'], reason);
    assert.equal(r.winReason, reason);
    assert.equal(r.flags.length, 0);
  }
});

test('identical cards: tied for 1st is flagged and both get winner points until admin overrides', () => {
  const base = { members: [M('a'), M('b'), M('c')], games: [G('g1', '2027-01-30')],
    scores: [C('g1', 'a', card({ 1: 4 })), C('g1', 'b', card({ 1: 4 })), C('g1', 'c', card())] };
  let r = season(base).results.g1;
  assert.deepEqual(r.first.sort(), ['a', 'b']);
  assert.deepEqual(r.second, ['c']);
  assert.match(r.flags[0], /admin to settle/);
  assert.equal(r.log.a.total, 4);
  base.games = [G('g1', '2027-01-30', { override1st: ['b'] })];
  r = season(base).results.g1;
  assert.deepEqual(r.first, ['b']);
  assert.deepEqual(r.second, ['a']);
  assert.equal(r.winReason, 'admin decision');
});

test('still tied for 2nd after count-out: both share the 2nd point', () => {
  const s = season({
    members: [M('a'), M('b'), M('c'), M('d')], games: [G('g1', '2027-01-30')],
    scores: [C('g1', 'a', card({ 1: 5 })), C('g1', 'b', card({ 18: 3 })), C('g1', 'c', card({ 18: 3 })), C('g1', 'd', card())],
  });
  const r = s.results.g1;
  assert.deepEqual(r.first, ['a']);
  assert.deepEqual(r.second.sort(), ['b', 'c']);
  assert.equal(r.log.b.total, 3);
  assert.equal(r.log.c.total, 3);
  assert.equal(r.log.d.total, 2);
});

test('guests play but get no points and do not block members (visitor wins on the day)', () => {
  const s = season({
    members: [M('a'), M('b')], games: [G('g1', '2027-01-30')],
    scores: [
      { ts: 't', gameId: 'g1', memberId: '', guestName: 'Janus', guestIndex: 0, holes: holesFor(card({ 1: 6 })) },
      C('g1', 'a', card({ 1: 4 })), C('g1', 'b', card()),
    ],
  });
  const r = s.results.g1;
  assert.deepEqual(r.first, ['a']);
  assert.deepEqual(r.second, ['b']);
  assert.equal(r.guests.length, 1);
  assert.equal(r.log.Janus, undefined);
});

test('log points: 2 play, +2 winner, +1 second, +1 each winning-group member', () => {
  const s = season({
    members: [M('a'), M('b'), M('c'), M('d')],
    games: [G('g1', '2027-01-30', { groupWinners: ['a', 'd'] })],
    scores: [C('g1', 'a', card({ 1: 5 })), C('g1', 'b', card({ 1: 4 })), C('g1', 'c', card()), C('g1', 'd', card({ 1: 0 }))],
  });
  const log = s.results.g1.log;
  assert.equal(log.a.total, 2 + 2 + 1);
  assert.equal(log.b.total, 2 + 1);
  assert.equal(log.c.total, 2);
  assert.equal(log.d.total, 2 + 1);
});

test('resubmitting a card replaces the earlier one', () => {
  const s = season({
    members: [M('a')], games: [G('g1', '2027-01-30')],
    scores: [C('g1', 'a', card(), { ts: '2027-01-30T12:00' }), C('g1', 'a', card({ 1: 4 }), { ts: '2027-01-30T12:05' })],
  });
  assert.equal(s.cards.length, 1);
  assert.equal(s.cards[0].points, 38);
});

// ------------------------------------------------------------------ season
test('order of merit: December not counted; tie on log points goes to more games', () => {
  const s = season({
    members: [M('a'), M('b'), M('c')],
    games: [G('g1', '2027-01-30'), G('g2', '2027-02-27'), G('g12', '2027-12-11', { countsOOM: false })],
    scores: [
      // g1: a wins (4), b 2nd (3)   g2: a plays (2), c wins (4)   Dec: b wins (not counted)
      C('g1', 'a', card({ 1: 5 })), C('g1', 'b', card({ 1: 4 })),
      C('g2', 'a', card()), C('g2', 'c', card({ 1: 5 })),
      C('g12', 'b', card({ 1: 5 })), C('g12', 'c', card()),
    ],
  });
  const oom = s.standings.oom;
  const row = id => oom.find(r => r.id === id);
  assert.equal(row('a').logPoints, 4 + 2 + 1);   // win(4) + 2nd in g2 (2+1)
  assert.equal(row('b').logPoints, 3);           // Dec win not counted
  assert.equal(row('c').logPoints, 4);
  assert.equal(row('b').games, 2);               // Dec still counts as a game played
  assert.deepEqual(oom.map(r => r.id), ['a', 'c', 'b']);
});

test('OOM tie on log points: more games played ranks higher, equal games share the position', () => {
  const st = S.standings(
    [M('a'), M('b'), M('c')],
    [G('g1', '1'), G('g2', '2')],
    { g1: [{ memberId: 'a', points: 30 }, { memberId: 'b', points: 30 }], g2: [{ memberId: 'b', points: 30 }, { memberId: 'c', points: 30 }] },
    { g1: { log: { a: { total: 4 }, b: { total: 2 } } }, g2: { log: { b: { total: 2 }, c: { total: 4 } } } },
  );
  const pos = Object.fromEntries(st.oom.map(r => [r.id, r.position]));
  assert.deepEqual(pos, { b: 1, a: 2, c: 2 });   // all on 4: b has 2 games
});

test('best average only for players with enough games; attendance positions shared', () => {
  const games = [G('g1', '2027-01-30'), G('g2', '2027-02-27'), G('g3', '2027-03-27')];
  const s = season({
    settings: { minGamesAvg: 2 },
    members: [M('a'), M('b'), M('c')], games,
    scores: [
      C('g1', 'a', card()), C('g2', 'a', card()), C('g3', 'a', card()),      // 36 avg, 3 games
      C('g1', 'b', card({ 1: 6 })), C('g2', 'b', card({ 1: 6 })),            // 40 avg, 2 games
      C('g1', 'c', card({ 1: 10 })),                                          // 44, 1 game: not ranked
    ],
  });
  assert.deepEqual(s.standings.average.map(r => [r.id, r.avgRank]), [['b', 1], ['a', 2]]);
  assert.equal(s.standings.oom.find(r => r.id === 'c').avgRank, null);
  assert.deepEqual(s.standings.attendance.map(r => [r.id, r.attendancePos]), [['a', 1], ['b', 2], ['c', 3]]);
});

test('HH-type member: starting handicap, then calculated from their own 2027 rounds', () => {
  const games = ['01', '02', '03', '04', '05'].map((mm, i) => G('g' + (i + 1), `2027-${mm}-28`));
  // the HH member shoots 72 + 20 every time → after 4 rounds HH = 20 × 0.96 = 19.2 → course hc 19
  const holes = PAR.map((p, i) => p + (i < 2 ? 2 : 1));   // 92 gross
  const scores = games.map(g => ({ ts: 't', gameId: g.id, memberId: 'h', holes }));
  const s = season({ members: [M('h', { hcType: 'HH', startHH: 25 })], games, scores, indexes: [] });
  const used = games.map(g => s.handicapsUsed[g.id].h);
  assert.deepEqual(used.slice(0, 4).map(u => u.ph), [25, 25, 25, 25]);
  assert.equal(used[4].index, 19.2);
  assert.equal(used[4].ph, 19);
  assert.match(used[4].source, /best 4/);
});

test('official index: latest index on or before the game date is used', () => {
  const s = season({
    members: [M('a')], games: [G('g1', '2027-01-30'), G('g2', '2027-02-27')],
    scores: [C('g1', 'a', card()), C('g2', 'a', card())],
    indexes: [{ date: '2027-01-25', memberId: 'a', index: 12.4 }, { date: '2027-02-20', memberId: 'a', index: 11.6 }, { date: '2027-03-20', memberId: 'a', index: 9 }],
  });
  assert.equal(s.handicapsUsed.g1.a.ph, 12);
  assert.equal(s.handicapsUsed.g2.a.ph, 12);   // 11.6 rounds to 12
});

test('a member added mid-season just appears, no other changes needed', () => {
  const s = season({
    members: [M('a'), M('new', { tee: 'White' })],
    games: [G('g1', '2027-01-30'), G('g2', '2027-06-26')],
    scores: [C('g1', 'a', card()), C('g2', 'a', card()), C('g2', 'new', card({ 1: 4 }))],
  });
  const row = s.standings.oom.find(r => r.id === 'new');
  assert.equal(row.games, 1);
  assert.equal(row.logPoints, 4);
  assert.equal(s.standings.oom.find(r => r.id === 'a').logPoints, (2 + 2) + (2 + 1));   // won g1 alone, 2nd in g2
});

test('problems are reported, not thrown (unknown member, missing course, missing handicap)', () => {
  const s = S.computeSeason({
    members: [M('a')], courses: [COURSE], indexes: [],
    games: [G('g1', '2027-01-30'), G('g2', '2027-02-27', { course: 'Nowhere' })],
    scores: [C('g1', 'zz', card()), C('g1', 'a', card()), C('g2', 'a', card())],
  });
  assert.equal(s.problems.length, 3);
  assert.equal(s.cards.length, 1);
});

// ------------------------------------------------------------------ site bundle
test('site bundle carries no contact details and only open games get handicaps', () => {
  const members = [M('a', { cell: '0820000000', email: 'x@example.com', saId: '123', dob: '1980-01-01' })];
  const b = S.siteBundle({
    members, courses: [COURSE], indexes: [{ date: '2027-01-01', memberId: 'a', index: 5 }],
    games: [G('g1', '2027-01-30'), G('g2', '2027-02-27', { open: true })],
    scores: [C('g1', 'a', card())],
  }, '2027');
  const json = JSON.stringify(b);
  for (const secret of ['0820000000', 'x@example.com', '1980-01-01']) assert.ok(!json.includes(secret), secret);
  assert.deepEqual(b.games[0].playingHandicaps, {});
  assert.equal(b.games[1].playingHandicaps.a, 5);
  assert.equal(b.games[0].result.first[0], 'A');
  assert.equal(b.standings.oom[0].logPoints, 4);
});

// ------------------------------------------------------------------ Apps Script copy
test('apps-script/Scoring.gs and Demo.gs are exact copies of the shared JS', () => {
  const root = path.join(__dirname, '..');
  for (const [js, gs] of [['js/scoring.js', 'apps-script/Scoring.gs'], ['js/demo-season.js', 'apps-script/Demo.gs']]) {
    const a = fs.readFileSync(path.join(root, js), 'utf8');
    const b = fs.readFileSync(path.join(root, gs), 'utf8');
    assert.equal(b, a, `${gs} is stale: run tools/sync-scoring.sh`);
  }
});

test('demo season computes cleanly and the bundle stays under the cache budget', () => {
  const D = require('../js/demo-season.js');
  const s = S.computeSeason(D.data());
  assert.deepEqual(s.problems, []);
  assert.ok(s.cards.length > 25);
  const size = JSON.stringify(S.siteBundle(D.data(), '2027')).length;
  assert.ok(size < 90000, `bundle ${size} bytes`);
});
