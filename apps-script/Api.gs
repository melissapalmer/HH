/* Happy Hookers — web app endpoints used by the HH site.
   Deploy ▸ New deployment ▸ Web app ▸ Execute as: Me ▸ Who has access: Anyone.
   GET  ?action=site      → public JSON bundle (standings, games, results, players). No contacts, no PIN.
   POST {pin, gameId, memberId | guestName+guestIndex, tee, holes[18]}  → saves a card, recalcs, returns points. */

function doGet(e) {
  var json = hhCachedBundle_();
  if (!json) {
    var data = hhReadInputs_();
    json = hhCacheBundle_(HHScoring.siteBundle(data, data.settings.season));
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var reply = function (obj) {
    return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
  };
  try {
    var p = JSON.parse(e.postData.contents || '{}');
    var settings = hhSettings_();
    if (!settings.pin) return reply({ ok: false, error: 'Card entry is not switched on yet (no club PIN in Settings).' });
    if (hhStr_(p.pin) !== settings.pin) return reply({ ok: false, error: 'That PIN is not right. Check the WhatsApp group.', field: 'pin' });

    var data = hhReadInputs_();
    var game = data.games.filter(function (g) { return g.id === hhStr_(p.gameId); })[0];
    if (!game) return reply({ ok: false, error: 'Unknown game.' });
    if (!game.open) return reply({ ok: false, error: 'This game is closed for cards. Ask the admin.' });

    var memberId = hhStr_(p.memberId), guestName = hhStr_(p.guestName), member = null;
    if (memberId) {
      member = data.members.filter(function (m) { return m.id === memberId && m.active; })[0];
      if (!member) return reply({ ok: false, error: 'Unknown member.' });
    } else {
      if (!guestName) return reply({ ok: false, error: 'Guests: please enter your name.', field: 'guestName' });
      var gi = Number(p.guestIndex);
      if (hhStr_(p.guestIndex) === '' || !isFinite(gi) || gi < -10 || gi > 54) {
        return reply({ ok: false, error: 'Guests: enter your handicap index (e.g. 14.2).', field: 'guestIndex' });
      }
    }
    var holes = (p.holes || []).map(function (h) { return hhStr_(h).toUpperCase() === 'X' ? 'X' : Number(h); });
    var bad = HHScoring.validateHoles(holes);
    if (bad) return reply({ ok: false, error: bad, field: 'holes' });
    var tee = hhStr_(p.tee);
    if (tee && !data.courses.some(function (c) { return c.course === game.course && c.tee === tee; })) tee = '';

    var row = [new Date(), game.id, memberId, member ? member.name : guestName, member ? '' : Number(p.guestIndex), tee]
      .concat(holes).concat(['', 'form', false, '', 'Live']);
    var lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try { hhSheet_('Scores').appendRow(row); } finally { lock.releaseLock(); }

    var s = recalc();
    var r = s.results[game.id];
    var mine = r.board.concat(r.guests).filter(function (c) {
      return member ? c.memberId === memberId : c.guest && c.name.indexOf(guestName) === 0;
    })[0];
    return reply({ ok: true, name: member ? member.name : guestName, points: mine ? mine.points : null,
                   gross: mine ? mine.gross : null, ph: mine ? mine.ph : null, position: mine && !mine.guest ? mine.pos : null,
                   cards: r.board.length });
  } catch (err) {
    return reply({ ok: false, error: 'Something went wrong saving your card. Please tell the admin. (' + err.message + ')' });
  }
}
