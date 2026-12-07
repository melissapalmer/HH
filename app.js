/* Happy Hookers — site script
   Loads CSV data, renders the page, runs the countdown and lightbox.
   No build step, no dependencies. */

(() => {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  // -------- CSV parser (handles quoted fields with embedded commas / quotes) --------
  function parseCSV(text) {
    const rows = [];
    let row = [], field = '', inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; } else { inQuotes = false; }
        } else { field += c; }
      } else if (c === '"') { inQuotes = true; }
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field); rows.push(row); row = []; field = '';
      } else { field += c; }
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }

    const cleaned = rows.filter(r => r.length && r.some(v => v.trim() !== ''));
    if (!cleaned.length) return [];
    const headers = cleaned[0].map(h => h.trim());
    return cleaned.slice(1).map(r => {
      const o = {};
      headers.forEach((h, i) => { o[h] = (r[i] ?? '').trim(); });
      return o;
    });
  }

  async function loadCSV(path) {
    try {
      const res = await fetch(path, { cache: 'no-store' });
      if (!res.ok) throw new Error(`${path} → ${res.status}`);
      return parseCSV(await res.text());
    } catch (e) {
      console.error('CSV load failed:', e);
      return null;
    }
  }

  // -------- Date helpers --------
  const todayMidnight = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };

  function parseGameDateTime(dateStr, timeStr) {
    // dateStr: YYYY-MM-DD ; timeStr: HH:MM (optional)
    if (!dateStr) return null;
    const [y, m, d] = dateStr.split('-').map(Number);
    let h = 0, min = 0;
    if (timeStr && /^\d{1,2}:\d{2}$/.test(timeStr)) {
      [h, min] = timeStr.split(':').map(Number);
    }
    return new Date(y, (m || 1) - 1, d || 1, h, min);
  }

  function formatLongDate(d) {
    return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }

  function formatShortDate(d) {
    return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  }

  function formatGameDate(d) {
    return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  }

  // -------- Games --------
  async function renderGames() {
    const list = $('#games-list');
    const csv = await loadCSV('data/games.csv');
    const fromSheet = (SITE && SITE.games ? SITE.games : []).map(g => ({ date: g.date, time: g.time, location: g.course, notes: g.notes }));
    if (csv === null && !fromSheet.length) { list.innerHTML = `<p class="muted">Couldn't load games.csv. If you opened the file directly, run a local server (see README) — fetch needs http.</p>`; return null; }
    // The Sheet is the source for 2027+; games.csv still fills in any dates the Sheet doesn't have.
    const sheetDates = new Set(fromSheet.map(g => g.date));
    const games = fromSheet.concat((csv || []).filter(g => !sheetDates.has(g.date)));

    const today = todayMidnight();
    const upcoming = games
      .map(g => ({ ...g, _dt: parseGameDateTime(g.date, g.time) }))
      .filter(g => g._dt && g._dt >= today)
      .sort((a, b) => a._dt - b._dt);

    if (!upcoming.length) {
      list.innerHTML = `<p class="muted">No upcoming games yet — check back soon.</p>`;
      return null;
    }

    const cell = v => escapeHtml(v && v.trim() ? v : '—');
    list.innerHTML = `
      <div class="games-table-wrap">
        <table class="games-table">
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Course</th>
              <th scope="col">Tee off</th>
            </tr>
          </thead>
          <tbody>
            ${upcoming.map(g => `
              <tr>
                <td>${escapeHtml(formatGameDate(g._dt))}</td>
                <td>
                  ${cell(g.location)}
                  ${g.notes && g.notes.trim() ? `<span class="game-note">${escapeHtml(g.notes)}</span>` : ''}
                </td>
                <td>${cell(g.time)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;

    const now = new Date();
    return upcoming.find(g => g._dt > now) || null;
  }

  // -------- Countdown --------
  function startCountdown(nextGame) {
    const card = $('#countdown-card');
    const value = $('#countdown');
    if (!nextGame) { card.hidden = true; return; }
    card.hidden = false;
    $('#next-course').textContent = nextGame.location || '—';
    $('#next-time').textContent = nextGame.time || 'tba';

    const tick = () => {
      const now = new Date();
      let diff = nextGame._dt - now;
      if (diff <= 0) {
        value.textContent = 'Tee off!';
        clearInterval(handle);
        return;
      }
      const d = Math.floor(diff / 86400000); diff -= d * 86400000;
      const h = Math.floor(diff / 3600000);  diff -= h * 3600000;
      const m = Math.floor(diff / 60000);
      const parts = [];
      if (d) parts.push(`${d} day${d === 1 ? '' : 's'}`);
      if (h || d) parts.push(`${h} hr`);
      parts.push(`${m} min`);
      value.textContent = parts.join(', ');
    };
    tick();
    const handle = setInterval(tick, 60_000);
  }

  // -------- Photos & lightbox --------
  let currentPhotos = [];
  let currentIndex = 0;

  async function renderPhotos() {
    const grid = $('#photo-grid');
    const rows = await loadCSV('data/photos.csv');
    if (rows === null) { grid.innerHTML = `<p class="muted">Couldn't load photos.csv.</p>`; return; }
    if (!rows.length) {
      grid.innerHTML = `<p class="muted">No photos yet — add some to <code>images/photos/</code> and list them in <code>data/photos.csv</code>.</p>`;
      return;
    }

    // Annotate, then sort newest first by date (fall back to filename if no date)
    const photos = rows.map(p => ({
      ...p,
      _dt: parseGameDateTime(p.date, '') || new Date(0),
      _year: p.date ? p.date.slice(0, 4) : 'Undated',
    })).sort((a, b) => b._dt - a._dt);

    // Lightbox iterates the same order as displayed
    currentPhotos = photos;

    // Group by year, then by event within the year (preserving the sorted order)
    const byYear = new Map();
    photos.forEach((p, i) => {
      if (!byYear.has(p._year)) byYear.set(p._year, new Map());
      const eventKey = p.event && p.event.trim() ? p.event.trim() : 'Other';
      const events = byYear.get(p._year);
      if (!events.has(eventKey)) events.set(eventKey, []);
      events.get(eventKey).push({ ...p, _index: i });
    });

    const renderTile = p => `
      <button type="button" data-index="${p._index}" aria-label="${escapeHtml(p.caption || p.event || p.filename)}">
        <img src="images/photos/${encodeURIComponent(p.filename)}" alt="${escapeHtml(p.caption || p.event || '')}" loading="lazy">
        ${p.caption ? `<span class="caption">${escapeHtml(p.caption)}</span>` : ''}
      </button>
    `;

    const eventDate = items => {
      const d = items[0]._dt;
      if (!d || d.getTime() === 0) return '';
      return d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
    };

    grid.innerHTML = [...byYear.entries()].map(([year, events]) => `
      <section class="photo-year">
        <h3 class="photo-year-heading">${escapeHtml(year)}</h3>
        ${[...events.entries()].map(([eventName, items]) => `
          <div class="photo-event">
            <h4 class="photo-event-heading">
              <span class="photo-event-name">${escapeHtml(eventName)}</span>
              ${eventDate(items) ? `<span class="photo-event-date">${escapeHtml(eventDate(items))}</span>` : ''}
            </h4>
            <div class="photo-event-grid">${items.map(renderTile).join('')}</div>
          </div>
        `).join('')}
      </section>
    `).join('');

    $$('#photo-grid button').forEach(btn => {
      btn.addEventListener('click', () => openLightbox(Number(btn.dataset.index)));
    });
  }

  function openLightbox(index) {
    if (!currentPhotos.length) return;
    currentIndex = (index + currentPhotos.length) % currentPhotos.length;
    const p = currentPhotos[currentIndex];
    $('#lightbox-img').src = `images/photos/${encodeURIComponent(p.filename)}`;
    $('#lightbox-img').alt = p.caption || '';
    $('#lightbox-caption').textContent = p.caption || '';
    $('#lightbox').hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function closeLightbox() {
    $('#lightbox').hidden = true;
    document.body.style.overflow = '';
  }
  function step(delta) { openLightbox(currentIndex + delta); }

  function wireLightbox() {
    $('#lightbox-close').addEventListener('click', closeLightbox);
    $('#lightbox-prev').addEventListener('click', () => step(-1));
    $('#lightbox-next').addEventListener('click', () => step(1));
    $('#lightbox').addEventListener('click', e => { if (e.target.id === 'lightbox') closeLightbox(); });
    document.addEventListener('keydown', e => {
      if ($('#lightbox').hidden) return;
      if (e.key === 'Escape') closeLightbox();
      else if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'ArrowRight') step(1);
    });
  }

  // -------- Honours board (About Us) --------
  // data/winners.csv (past years, typed by hand) + winners worked out by the Sheet (2027 on).
  // Same date in both: the Sheet wins. Grouped by year, newest first.
  async function renderWinners() {
    const list = $('#winners-list');
    const rows = await loadCSV('data/winners.csv');
    const fromSheet = playedGames().filter(g => g.result.first.length).map(g => {
      const w = g.result.board.find(c => g.result.first.includes(c.name));
      return { date: g.date, event: g.course, winner: g.result.first.join(' & '),
               score: w ? `${w.points} pts` : '', notes: g.result.winReason || '' };
    });
    const sheetDates = new Set(fromSheet.map(r => r.date));
    const items = (rows || []).filter(r => r.winner && !sheetDates.has(r.date)).concat(fromSheet)
      .map(r => ({ ...r, _dt: parseGameDateTime(r.date, '') }))
      .filter(r => r._dt)
      .sort((a, b) => b._dt - a._dt);
    if (!items.length) {
      list.innerHTML = `<p class="muted">${rows === null ? "Couldn't load winners.csv." : 'No winners recorded yet.'}</p>`;
      return;
    }
    const years = [...new Set(items.map(r => r._dt.getFullYear()))];
    list.innerHTML = years.map(y => `
      <h3 class="honours-year">${y}</h3>
      ${items.filter(r => r._dt.getFullYear() === y).map(r => `
      <article class="winner-item">
        <time datetime="${escapeHtml(r.date)}">${escapeHtml(formatShortDate(r._dt))}</time>
        <div class="winner-body">
          <div class="winner-name">${escapeHtml(r.winner)}${r.score ? ` <span class="winner-score">${escapeHtml(r.score)}</span>` : ''}</div>
          ${r.event ? `<div class="winner-event">${escapeHtml(r.event)}</div>` : ''}
          ${r.notes ? `<div class="winner-notes">${escapeHtml(r.notes)}</div>` : ''}
        </div>
      </article>`).join('')}`).join('');
  }

  // -------- History (About Us) --------
  // data/history.txt: paragraphs separated by a blank line; "# " = heading; "— " = sign-off.
  async function renderHistory() {
    const box = $('#history-body');
    let text = null;
    try { const r = await fetch('data/history.txt', { cache: 'no-cache' }); if (r.ok) text = await r.text(); } catch (e) { /* shown below */ }
    if (text === null) { box.innerHTML = `<p class="muted">Couldn't load history.txt.</p>`; return; }
    const blocks = text.replace(/\r/g, '').split(/\n\s*\n/).map(b => b.trim().replace(/\s*\n\s*/g, ' ')).filter(Boolean);
    box.innerHTML = blocks.map(b => {
      if (b.startsWith('# ')) return `<h3>${escapeHtml(b.slice(2))}</h3>`;
      if (/^[—-]\s/.test(b)) return `<p class="signoff">${escapeHtml(b)}</p>`;
      return `<p>${escapeHtml(b)}</p>`;
    }).join('');
  }

  // -------- Sponsors (About Us) --------
  // data/sponsors.csv: name,url,logo,blurb
  async function renderSponsors() {
    const list = $('#sponsor-list');
    const rows = await loadCSV('data/sponsors.csv');
    if (rows === null) { list.innerHTML = `<p class="muted">Couldn't load sponsors.csv.</p>`; return; }
    const items = rows.filter(r => r.name);
    if (!items.length) { list.innerHTML = `<p class="muted">No sponsors listed yet.</p>`; return; }
    const safeUrl = u => (/^https?:\/\//i.test(u || '') ? u : '');
    list.innerHTML = items.map(r => {
      const url = safeUrl(r.url);
      const logo = r.logo ? `<span class="sponsor-logo"><img src="${escapeHtml(r.logo)}" alt="${escapeHtml(r.name)}" loading="lazy"></span>` : '';
      const name = url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.name)}</a>` : escapeHtml(r.name);
      return `
      <article class="sponsor-card">
        ${url && logo ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" tabindex="-1" aria-hidden="true">${logo}</a>` : logo}
        <div class="sponsor-body">
          <div class="sponsor-name">${name}</div>
          ${r.blurb ? `<p class="muted">${escapeHtml(r.blurb)}</p>` : ''}
        </div>
      </article>`;
    }).join('');
  }

  // -------- News --------
  async function renderNews() {
    const list = $('#news-list');
    const rows = await loadCSV('data/news.csv');
    if (rows === null) { list.innerHTML = `<p class="muted">Couldn't load news.csv.</p>`; return; }
    if (!rows.length) {
      list.innerHTML = `<p class="muted">No news yet.</p>`;
      return;
    }
    const items = rows
      .map(r => ({ ...r, _dt: parseGameDateTime(r.date, '') }))
      .filter(r => r._dt && r.text)
      .sort((a, b) => b._dt - a._dt);

    list.innerHTML = items.map(r => `
      <article class="news-item">
        <time datetime="${escapeHtml(r.date)}">${escapeHtml(formatShortDate(r._dt))}</time>
        <div class="news-body">
          <p>${escapeHtml(r.text)}</p>
          ${r.author ? `<p class="news-author">— ${escapeHtml(r.author)}</p>` : ''}
        </div>
      </article>
    `).join('');
  }

  // ======================================================================
  // 2027 scoring: Standings, Results, Player pages, Submit card.
  // Data comes from the Google Sheet's web app (js/config.js → apiUrl),
  // or data/sample-api.json when the page address has ?mock.
  // ======================================================================
  const CFG = window.HH_CONFIG || {};
  const MOCK = new URLSearchParams(location.search).has('mock');
  let SITE = null;

  async function loadSite() {
    const url = MOCK ? 'data/sample-api.json' : (CFG.apiUrl ? CFG.apiUrl + '?action=site' : '');
    if (!url) return null;
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`${url} → ${res.status}`);
      return await res.json();
    } catch (e) {
      console.error('Scores load failed:', e);
      return null;
    }
  }

  const NO_SEASON = `<p class="muted">The ${new Date().getFullYear() + (new Date().getMonth() === 11 ? 1 : 0)} scores will show here once the season starts.</p>`;
  const fmt1 = n => (n === null || n === undefined || n === '' ? '—' : Number(n).toFixed(1));
  const medal = p => (p === 1 ? 'gold' : p === 2 ? 'silver' : p === 3 ? 'bronze' : '');
  const posCell = p => `<span class="pos ${medal(p)}">${p ?? ''}</span>`;
  const playerLink = (id, name) => (id ? `<a class="player-link" href="#player/${encodeURIComponent(id)}">${escapeHtml(name)}</a>` : escapeHtml(name));
  const gameDate = g => formatGameDate(parseGameDateTime(g.date, ''));
  const playedGames = () => (SITE ? SITE.games.filter(g => g.result) : []);
  const idByName = name => { const m = (SITE?.members || []).find(x => x.name === name); return m ? m.id : ''; };
  const sum = a => a.reduce((s, v) => s + (Number(v) || 0), 0);
  const ordinal = n => { const t = n % 100, u = n % 10; return n + (t > 10 && t < 14 ? 'th' : u === 1 ? 'st' : u === 2 ? 'nd' : u === 3 ? 'rd' : 'th'); };

  // -------- Scorecard (used by Results and Player pages) --------
  function scorecardHtml(c, game) {
    const card = game && game.card;
    if (!card) return '';
    const half = (from, to) => {
      const idx = [...Array(to - from).keys()].map(i => i + from);
      return idx;
    };
    const front = half(0, 9), back = half(9, 18);
    const cellRow = (label, vals, outV, inV, totV, cls = '') => `
      <tr class="${cls}"><th scope="row">${label}</th>
        ${front.map(i => `<td>${vals(i)}</td>`).join('')}<td class="sub">${outV}</td>
        ${back.map(i => `<td>${vals(i)}</td>`).join('')}<td class="sub">${inV}</td><td class="sub">${totV}</td></tr>`;
    const par = i => card.par[i];
    const gross = i => escapeHtml(c.holes[i] ?? '');
    const pts = i => c.holePoints[i];
    const dots = i => '•'.repeat(Math.max(0, c.strokes?.[i] || 0));
    return `
      <div class="scorecard-wrap">
        <table class="scorecard">
          <thead><tr><th scope="col">Hole</th>${front.map(i => `<th scope="col">${i + 1}</th>`).join('')}<th class="sub">Out</th>
            ${back.map(i => `<th scope="col">${i + 1}</th>`).join('')}<th class="sub">In</th><th class="sub">Tot</th></tr></thead>
          <tbody>
            ${cellRow('Par', par, sum(card.par.slice(0, 9)), sum(card.par.slice(9)), sum(card.par))}
            ${cellRow('SI', i => card.si[i], '', '', '', 'muted-row')}
            ${cellRow('Shots', dots, '', '', c.ph, 'muted-row')}
            ${cellRow('Score', gross, '', '', c.gross, 'score-row')}
            ${cellRow('Points', pts, sum(c.holePoints.slice(0, 9)), sum(c.holePoints.slice(9)), c.points, 'pts-row')}
          </tbody>
        </table>
      </div>
      <p class="scorecard-note">Playing handicap ${escapeHtml(c.ph)} · back 9 ${c.back9} · last 6 ${c.last6} · last 3 ${c.last3} · last hole ${c.last1}${c.pickups ? ` · ${c.pickups} pickup${c.pickups > 1 ? 's' : ''}` : ''}</p>`;
  }

  // Leaderboard rows that open their scorecard underneath when tapped.
  function wireCardRows(root) {
    $$('tr.card-toggle', root).forEach(tr => {
      const open = () => {
        const next = tr.nextElementSibling;
        const isOpen = next && next.classList.contains('card-row') && !next.hidden;
        if (next && next.classList.contains('card-row')) next.hidden = isOpen;
        tr.setAttribute('aria-expanded', isOpen ? 'false' : 'true');
      };
      tr.addEventListener('click', e => { if (!e.target.closest('a')) open(); });
      tr.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    });
  }

  // -------- Standings --------
  let standingsView = 'oom';
  function renderStandings() {
    const box = $('#standings-body');
    if (!SITE) { box.innerHTML = NO_SEASON; return; }
    const st = SITE.standings;
    const minG = SITE.rules?.minGamesAvg ?? 6;
    const views = {
      oom: {
        label: 'Order of Merit',
        head: ['Pos', 'Name', 'Log pts', 'Games', 'Avg'],
        rows: st.oom.filter(r => r.games > 0),
        row: r => [posCell(r.position), playerLink(r.id, r.name), `<strong>${r.logPoints}</strong>`, r.games, fmt1(r.average)],
        pos: r => r.position,
        note: `Log points: ${SITE.rules.pointsPlay} for playing, +${SITE.rules.pointsWin} winner, +${SITE.rules.pointsSecond} 2nd, +${SITE.rules.pointsGroup} winning group. Level on points? More games played goes higher.`,
      },
      average: {
        label: 'Best Average',
        head: ['Rank', 'Name', 'Average', 'Games'],
        rows: st.average,
        row: r => [posCell(r.avgRank), playerLink(r.id, r.name), `<strong>${fmt1(r.average)}</strong>`, r.games],
        pos: r => r.avgRank,
        note: `Average stableford points. Players need ${minG} or more games to be ranked.`,
      },
      attendance: {
        label: 'Attendance',
        head: ['Pos', 'Name', 'Games'],
        rows: st.attendance,
        row: r => [posCell(r.attendancePos), playerLink(r.id, r.name), `<strong>${r.games}</strong>`],
        pos: r => r.attendancePos,
        note: 'Games played this season. Level players share a position.',
      },
    };
    const v = views[standingsView];
    box.innerHTML = `
      <div class="seg" role="tablist" aria-label="Standings view">
        ${Object.entries(views).map(([k, x]) => `<button type="button" role="tab" class="seg-btn${k === standingsView ? ' active' : ''}" aria-selected="${k === standingsView}" data-view="${k}">${x.label}</button>`).join('')}
      </div>
      ${v.rows.length ? `
      <div class="games-table-wrap">
        <table class="games-table standings-table">
          <thead><tr>${v.head.map((h, i) => `<th scope="col"${i > 1 ? ' class="num"' : ''}>${h}</th>`).join('')}</tr></thead>
          <tbody>
            ${v.rows.map(r => `<tr class="${medal(v.pos(r)) ? 'medal-row ' + medal(v.pos(r)) : ''}">${v.row(r).map((c, i) => `<td${i > 1 ? ' class="num"' : ''}>${c}</td>`).join('')}</tr>`).join('')}
          </tbody>
        </table>
      </div>` : `<p class="muted">${standingsView === 'average' ? `Nobody has played ${minG} games yet.` : 'No cards yet this season.'}</p>`}
      <p class="table-note">${escapeHtml(v.note)}</p>
      <p class="table-note">Season ${escapeHtml(SITE.season)} · updated ${escapeHtml(new Date(SITE.generated).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</p>`;
    $$('.seg-btn', box).forEach(b => b.addEventListener('click', () => { standingsView = b.dataset.view; renderStandings(); }));
  }

  // -------- Results --------
  function resultSummary(g) {
    const r = g.result;
    const names = list => list.map(n => playerLink(idByName(n), n)).join(', ');
    const winners = r.board.filter(c => r.first.includes(c.name));
    const pts = winners[0] ? ` <span class="winner-score">${winners[0].points} pts</span>` : '';
    return `
      <dl class="result-facts">
        <div><dt><span class="pos gold">1st</span></dt><dd>${names(r.first) || '—'}${pts}${r.winReason ? ` <span class="countout">${escapeHtml(r.winReason)}</span>` : ''}</dd></div>
        <div><dt><span class="pos silver">2nd</span></dt><dd>${names(r.second) || '—'}</dd></div>
        ${r.group.length ? `<div><dt>Group</dt><dd>${names(r.group)}</dd></div>` : ''}
        ${r.ctp.length ? `<div><dt>Nearest pin</dt><dd>${r.ctp.map(x => `${escapeHtml(x.name)}${x.hole ? ` <span class="muted">(hole ${escapeHtml(x.hole)})</span>` : ''}`).join(', ')}</dd></div>` : ''}
      </dl>`;
  }

  function leaderboardHtml(g) {
    const r = g.result;
    const rows = r.board.concat(r.guests);
    return `
      <div class="games-table-wrap">
        <table class="games-table leaderboard">
          <thead><tr><th scope="col">Pos</th><th scope="col">Name</th><th scope="col" class="num">HC</th><th scope="col" class="num">Gross</th><th scope="col" class="num">Pts</th><th scope="col">Count-out</th></tr></thead>
          <tbody>
            ${rows.map(c => `
              <tr class="card-toggle${c.guest ? ' guest' : ''}" tabindex="0" aria-expanded="false" title="Show scorecard">
                <td>${c.guest ? '<span class="pos">G</span>' : posCell(c.pos)}</td>
                <td>${c.guest ? escapeHtml(c.name) : playerLink(c.memberId, c.name)}</td>
                <td class="num">${escapeHtml(c.ph)}</td><td class="num">${c.gross}</td><td class="num"><strong>${c.points}</strong></td>
                <td class="muted">${escapeHtml(c.reason && c.reason !== 'tied' ? c.reason : '')}</td>
              </tr>
              <tr class="card-row" hidden><td colspan="6">${scorecardHtml(c, g)}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>
      <p class="table-note">Tap a row for the scorecard. Count-out: back 9, last 6, last 3, last hole.${r.guests.length ? ' Guests (G) play for fun: no log points.' : ''}</p>`;
  }

  function renderResults() {
    const box = $('#results-body');
    if (!SITE) { box.innerHTML = NO_SEASON; return; }
    const games = playedGames().sort((a, b) => (a.date < b.date ? 1 : -1));
    if (!games.length) { box.innerHTML = `<p class="muted">No results yet this season.</p>`; return; }
    box.innerHTML = games.map((g, i) => `
      <article class="result-card">
        <header class="result-head">
          <time datetime="${escapeHtml(g.date)}">${escapeHtml(gameDate(g))}</time>
          <div><div class="result-course">${escapeHtml(g.course)}</div>${g.format ? `<div class="muted result-format">${escapeHtml(g.format)}</div>` : ''}</div>
          ${g.countsOOM ? '' : '<span class="tag">Not in order of merit</span>'}
        </header>
        ${resultSummary(g)}
        <details${i === 0 ? ' open' : ''}>
          <summary>Leaderboard · ${g.result.board.length + g.result.guests.length} cards</summary>
          ${leaderboardHtml(g)}
        </details>
      </article>`).join('');
    wireCardRows(box);
  }

  function renderHomeLatest() {
    const box = $('#home-latest');
    if (!box || !SITE) return;
    const g = playedGames().sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    const top = SITE.standings.oom.filter(r => r.games > 0).slice(0, 3);
    if (!g && !top.length) return;
    box.innerHTML = `
      <div class="home-cards">
        ${g ? `<a class="home-card" href="#results"><span class="home-card-label">Latest result · ${escapeHtml(gameDate(g))}</span>
          <span class="home-card-main">${escapeHtml(g.result.first.join(', ') || '—')}</span>
          <span class="muted">${escapeHtml(g.course)}${g.result.winReason ? ' · ' + escapeHtml(g.result.winReason) : ''}</span></a>` : ''}
        ${top.length ? `<a class="home-card" href="#standings"><span class="home-card-label">Order of merit</span>
          ${top.map(r => `<span class="home-card-row">${posCell(r.position)} ${escapeHtml(r.name)} <span class="muted">${r.logPoints} pts</span></span>`).join('')}</a>` : ''}
      </div>`;
  }

  // -------- Player page --------
  function renderPlayer(id) {
    const box = $('#player-body');
    const back = `<p><a class="back-link" href="#standings">← Standings</a></p>`;
    if (!SITE) { box.innerHTML = back + NO_SEASON; return; }
    const p = SITE.players[id];
    if (!p) { box.innerHTML = back + `<p class="muted">Player not found.</p>`; return; }
    const oom = SITE.standings.oom.find(r => r.id === id) || {};
    const att = SITE.standings.attendance.find(r => r.id === id);
    const rounds = playedGames()
      .map(g => ({ g, c: g.result.board.find(c => c.memberId === id) }))
      .filter(x => x.c)
      .sort((a, b) => (a.g.date < b.g.date ? 1 : -1));
    const hc = p.handicaps.length ? p.handicaps[p.handicaps.length - 1] : null;
    const tile = (label, value, sub) => `<div class="stat"><span class="stat-label">${label}</span><span class="stat-value">${value}</span>${sub ? `<span class="stat-sub">${sub}</span>` : ''}</div>`;
    box.innerHTML = `
      ${back}
      <h2>${escapeHtml(p.name)}</h2>
      <div class="stats">
        ${tile('Order of merit', oom.games ? posCell(oom.position) : '—', oom.games ? `${oom.logPoints} log pts` : 'no games yet')}
        ${tile('Games', oom.games ?? 0, att && att.attendancePos ? `${ordinal(att.attendancePos)} for attendance` : '')}
        ${tile('Average', fmt1(oom.average), oom.avgRank ? `ranked ${oom.avgRank}` : `needs ${SITE.rules.minGamesAvg}+ games`)}
        ${tile('Handicap', hc && hc.ph !== null ? hc.ph : '—', escapeHtml(p.hcType === 'HH' ? 'HH handicap' : 'Official index') + (hc && hc.index !== null ? ` ${fmt1(hc.index)}` : ''))}
      </div>
      <h3>Rounds</h3>
      ${rounds.length ? `
      <div class="games-table-wrap">
        <table class="games-table leaderboard">
          <thead><tr><th scope="col">Date</th><th scope="col">Course</th><th scope="col" class="num">Pos</th><th scope="col" class="num">Pts</th><th scope="col" class="num">Log</th></tr></thead>
          <tbody>
            ${rounds.map(({ g, c }) => {
              const lp = g.result.log[id];
              return `
              <tr class="card-toggle" tabindex="0" aria-expanded="false" title="Show scorecard">
                <td>${escapeHtml(gameDate(g))}</td><td>${escapeHtml(g.course)}</td>
                <td class="num">${posCell(c.pos)}</td><td class="num"><strong>${c.points}</strong></td>
                <td class="num">${lp ? lp.total : ''}${g.countsOOM ? '' : '*'}</td>
              </tr>
              <tr class="card-row" hidden><td colspan="5">${scorecardHtml(c, g)}</td></tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
      <p class="table-note">Tap a round for the scorecard.${rounds.some(x => !x.g.countsOOM) ? ' * not counted in the order of merit.' : ''}</p>` : `<p class="muted">No rounds yet this season.</p>`}`;
    wireCardRows(box);
  }

  // -------- Submit card --------
  const LS = {
    get: k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } },
    del: k => { try { localStorage.removeItem(k); } catch (e) { /* private mode */ } },
  };

  function renderSubmit() {
    const box = $('#submit-body');
    if (!SITE) { box.innerHTML = `<p class="muted">Card entry opens when the season's scoring sheet is live.</p>`; return; }
    const open = SITE.games.filter(g => g.open && g.card);
    if (!open.length) {
      box.innerHTML = `<p class="muted">No game is open for cards right now. The admin opens the game on the day, so check back after your round.</p>`;
      return;
    }
    const memberOpts = SITE.members.slice().sort((a, b) => a.name.localeCompare(b.name))
      .map(m => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.name)}</option>`).join('');
    box.innerHTML = `
      <form class="card-form" id="card-form" novalidate>
        <div class="form-grid">
          <label class="field">Game
            <select id="f-game">${open.map(g => `<option value="${escapeHtml(g.id)}">${escapeHtml(gameDate(g))} · ${escapeHtml(g.course)}</option>`).join('')}</select>
          </label>
          <label class="field">Your name
            <select id="f-who"><option value="">Choose…</option>${memberOpts}<option value="__guest">Guest / visitor</option></select>
          </label>
          <label class="field guest-only" hidden>Guest name <input id="f-gname" type="text" autocomplete="name" maxlength="40"></label>
          <label class="field guest-only" hidden>Handicap index <input id="f-gindex" type="text" inputmode="decimal" placeholder="e.g. 14.2" maxlength="5"></label>
          <label class="field">Club PIN <input id="f-pin" type="password" inputmode="numeric" autocomplete="off" maxlength="12"></label>
        </div>
        <p class="hc-line" id="hc-line"></p>
        <div class="holes" id="holes"></div>
        <div class="card-total" id="card-total"></div>
        <div class="form-msg" id="form-msg" role="alert"></div>
        <div class="form-actions" id="form-actions"></div>
      </form>`;
    const st = { game: open[0], who: '', holes: Array(18).fill('') };
    const el = { game: $('#f-game'), who: $('#f-who'), gname: $('#f-gname'), gindex: $('#f-gindex'), pin: $('#f-pin') };
    el.pin.value = LS.get('hh_pin');

    const draftKey = () => `hh_draft_${st.game.id}_${st.who === '__guest' ? 'g_' + el.gname.value.trim().toLowerCase() : st.who}`;
    const ph = () => {
      const card = st.game.card;
      if (st.who === '__guest') {
        const ix = el.gindex.value.trim();
        return ix === '' || isNaN(Number(ix)) ? null : HHScoring.courseHandicap(Number(ix), card.cr, card.slope, sum(card.par), card.hcCap);
      }
      const v = st.game.playingHandicaps[st.who];
      return v === undefined ? null : v;
    };
    const msg = (text, kind = 'error') => { $('#form-msg').innerHTML = text ? `<p class="${kind}">${text}</p>` : ''; };

    function drawHoles() {
      const card = st.game.card;
      const p = ph() ?? 0;
      $('#holes').innerHTML = card.par.map((par, i) => {
        const strokes = HHScoring.strokesOnHole(p, card.si[i]);
        return `
          <div class="hole${i === 9 ? ' back-nine' : ''}" data-i="${i}">
            <div class="hole-info"><span class="hole-no">${i + 1}</span><span class="hole-meta">Par ${par} · SI ${card.si[i]}${strokes > 0 ? ` · <span class="shots">${'•'.repeat(strokes)}</span>` : ''}</span></div>
            <div class="stepper">
              <button type="button" class="step" data-d="-1" aria-label="Hole ${i + 1} one less">−</button>
              <input type="text" inputmode="numeric" maxlength="2" aria-label="Hole ${i + 1} score" value="${escapeHtml(st.holes[i])}">
              <button type="button" class="step" data-d="1" aria-label="Hole ${i + 1} one more">+</button>
              <button type="button" class="pickup${st.holes[i] === 'X' ? ' on' : ''}" aria-label="Hole ${i + 1} pickup">X</button>
            </div>
            <span class="hole-pts" aria-label="points"></span>
          </div>`;
      }).join('');
      $$('#holes .hole').forEach(row => {
        const i = Number(row.dataset.i);
        const input = $('input', row);
        const set = v => { st.holes[i] = v; input.value = v; $('.pickup', row).classList.toggle('on', v === 'X'); update(); };
        $$('.step', row).forEach(b => b.addEventListener('click', () => {
          const cur = st.holes[i];
          const base = cur === '' || cur === 'X' ? card.par[i] : Number(cur) + Number(b.dataset.d);
          set(String(Math.min(15, Math.max(1, base))));
        }));
        $('.pickup', row).addEventListener('click', () => set(st.holes[i] === 'X' ? '' : 'X'));
        input.addEventListener('input', () => {
          const v = input.value.trim().toUpperCase();
          st.holes[i] = v === 'X' ? 'X' : v.replace(/\D/g, '');
          $('.pickup', row).classList.toggle('on', st.holes[i] === 'X');
          update();
        });
      });
      update();
    }

    function update() {
      const card = st.game.card;
      const p = ph();
      const known = st.who && (st.who !== '__guest' || p !== null);
      $('#hc-line').innerHTML = !st.who ? 'Pick your name to see your handicap and points.'
        : p === null ? (st.who === '__guest' ? 'Enter your handicap index to see your points.' : 'Your handicap for this game isn\'t in the sheet yet; the admin will add it. You can still submit.')
        : `Playing handicap <strong>${p}</strong> · ${escapeHtml(st.game.course)} (${escapeHtml(card.tee)} tees)`;
      const s = HHScoring.cardSummary(st.holes, card, p ?? 0);
      $$('#holes .hole').forEach((row, i) => {
        const filled = st.holes[i] !== '';
        $('.hole-pts', row).textContent = filled && known ? s.holePoints[i] : '';
        $('.hole-pts', row).className = 'hole-pts' + (filled && known ? ' p' + Math.min(s.holePoints[i], 4) : '');
      });
      const done = st.holes.filter(h => h !== '').length;
      const front = sum(s.holePoints.slice(0, 9)), backP = sum(s.holePoints.slice(9));
      $('#card-total').innerHTML = known ? `
        <span>Out <strong>${front}</strong></span><span>In <strong>${backP}</strong></span>
        <span class="big">Total <strong>${s.points}</strong> pts</span><span class="muted">${done}/18 holes</span>` : `<span class="muted">${done}/18 holes</span>`;
      if (st.who) LS.set(draftKey(), JSON.stringify(st.holes));
      drawActions(done === 18);
    }

    function drawActions(complete, reviewing) {
      $('#form-actions').innerHTML = reviewing
        ? `<button type="button" class="btn" id="b-edit">Change something</button><button type="submit" class="btn btn-cta" id="b-send">Yes, submit my card</button>`
        : `<button type="button" class="btn btn-cta" id="b-review"${complete ? '' : ' disabled'}>${complete ? 'Check my card' : 'Fill in all 18 holes'}</button>`;
      $('#b-review')?.addEventListener('click', review);
      $('#b-edit')?.addEventListener('click', () => { msg(''); drawActions(true); });
    }

    function payload() {
      const guest = st.who === '__guest';
      return {
        pin: el.pin.value.trim(), gameId: st.game.id,
        memberId: guest ? '' : st.who, guestName: guest ? el.gname.value.trim() : '', guestIndex: guest ? el.gindex.value.trim() : '',
        holes: st.holes.map(h => (h === 'X' ? 'X' : Number(h))),
      };
    }

    function review() {
      const p = payload();
      if (!st.who) return msg('Pick your name first.');
      if (st.who === '__guest' && (!p.guestName || p.guestIndex === '' || isNaN(Number(p.guestIndex)))) return msg('Guests: enter your name and handicap index.');
      if (!p.pin) { el.pin.focus(); return msg('Enter the club PIN (it\'s in the WhatsApp group).'); }
      const bad = HHScoring.validateHoles(p.holes);
      if (bad) return msg(escapeHtml(bad));
      const s = HHScoring.cardSummary(st.holes, st.game.card, ph() ?? 0);
      const who = st.who === '__guest' ? p.guestName + ' (guest)' : SITE.members.find(m => m.id === st.who).name;
      msg(`<strong>${escapeHtml(who)}</strong>: ${s.points} points (gross ${s.gross}) at ${escapeHtml(st.game.course)}. Is that right?`, 'info');
      drawActions(true, true);
      $('#b-send').scrollIntoView({ block: 'center', behavior: 'smooth' });
    }

    async function send(e) {
      e.preventDefault();
      if (!$('#b-send')) return;
      const p = payload();
      $('#b-send').disabled = true;
      $('#b-send').textContent = 'Sending…';
      let res;
      try {
        if (MOCK) {
          const s = HHScoring.cardSummary(st.holes, st.game.card, ph() ?? 0);
          res = p.pin === '0000' ? { ok: false, error: 'That PIN is not right. Check the WhatsApp group.', field: 'pin' }
            : { ok: true, name: p.guestName || SITE.members.find(m => m.id === p.memberId).name, points: s.points, gross: s.gross, position: p.memberId ? 1 : null, cards: 1 };
        } else {
          const r = await fetch(CFG.apiUrl, { method: 'POST', body: JSON.stringify(p) });   // text/plain: no CORS preflight
          res = await r.json();
        }
      } catch (err) {
        res = { ok: false, error: 'Couldn\'t reach the scoring sheet. Check your signal and try again. Your card is saved on this phone.' };
      }
      if (!res.ok) {
        msg(escapeHtml(res.error || 'Something went wrong.'));
        drawActions(true);
        if (res.field === 'pin') el.pin.focus();
        return;
      }
      LS.set('hh_pin', p.pin);
      LS.del(draftKey());
      box.innerHTML = `
        <div class="submit-done">
          <p class="big">Card saved ✓</p>
          <p><strong>${escapeHtml(res.name)}</strong>: ${res.points} points${res.position ? `, currently <strong>${ordinal(res.position)}</strong> of ${res.cards}` : ''}.</p>
          <p class="muted">Made a mistake? Submit again: your newest card replaces the old one. The admin also checks every card.</p>
          <div class="home-actions"><a class="btn btn-cta" href="#results">See the results</a><a class="btn" href="#standings">Standings</a></div>
        </div>`;
      if (!MOCK) {
        SITE = (await loadSite()) || SITE;
        renderStandings(); renderResults(); renderHomeLatest();
      }
    }

    const restore = () => {
      const saved = st.who ? LS.get(draftKey()) : '';
      st.holes = saved ? JSON.parse(saved) : Array(18).fill('');
      drawHoles();
    };
    el.game.addEventListener('change', () => { st.game = open.find(g => g.id === el.game.value); restore(); });
    el.who.addEventListener('change', () => {
      st.who = el.who.value;
      $$('.guest-only', box).forEach(x => { x.hidden = st.who !== '__guest'; });
      LS.set('hh_who', st.who === '__guest' ? '' : st.who);
      restore();
    });
    el.gindex.addEventListener('input', drawHoles);
    $('#card-form').addEventListener('submit', send);
    const lastWho = LS.get('hh_who');
    if (lastWho && SITE.members.some(m => m.id === lastWho)) { el.who.value = lastWho; st.who = lastWho; }
    restore();
  }

  // -------- Tabs --------
  const TABS = ['home', 'games', 'standings', 'results', 'news', 'history', 'honours', 'photos', 'sponsors', 'player', 'submit'];

  function switchTab(route) {
    // routes: "results", "player/M001"
    const [name0, arg] = String(route || '').split('/');
    let name = name0;
    if (name === 'winners') name = 'honours';          // old links
    if (!TABS.includes(name)) name = 'home';
    if (name === 'player') renderPlayer(arg);
    if (name === 'submit') renderSubmit();
    const navName = name === 'player' ? 'standings' : name;
    $$('.tab-btn[data-tab]').forEach(b => {
      const on = b.dataset.tab === navName;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    // a parent menu (About Us) is highlighted when one of its pages is showing; the dropdown closes
    $$('.nav-group').forEach(grp => {
      grp.querySelector('.nav-parent').classList.toggle('active', !!grp.querySelector(`[data-tab="${navName}"]`));
      setGroupOpen(grp, false);
    });
    $$('.tab-content').forEach(p => p.classList.toggle('active', p.id === name));
    $('#nav-toggle').checked = false;
    const want = name + (arg && name === 'player' ? '/' + arg : '');
    if (decodeURIComponent(location.hash.slice(1)) !== want) history.replaceState(null, '', '#' + want);
    window.scrollTo({ top: 0 });
    showRandomQuote();
  }

  function setGroupOpen(grp, open) {
    grp.classList.toggle('open', open);
    grp.querySelector('.nav-parent').setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function wireNav() {
    $$('.tab-btn[data-tab]').forEach(b => {
      b.addEventListener('click', () => switchTab(b.dataset.tab));
    });
    // About Us: tap/click opens and closes its sub-menu (inline on phones, dropdown on wider screens)
    $$('.nav-group').forEach(grp => {
      grp.querySelector('.nav-parent').addEventListener('click', e => {
        e.stopPropagation();
        setGroupOpen(grp, !grp.classList.contains('open'));
      });
    });
    document.addEventListener('click', e => {
      $$('.nav-group.open').forEach(grp => { if (!grp.contains(e.target)) setGroupOpen(grp, false); });
    });
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      $$('.nav-group.open').forEach(grp => { setGroupOpen(grp, false); grp.querySelector('.nav-parent').focus(); });
    });
    $('.logo')?.addEventListener('click', e => { e.preventDefault(); switchTab('home'); });
    window.addEventListener('hashchange', () => switchTab(decodeURIComponent(location.hash.slice(1))));
    const initial = decodeURIComponent(location.hash.slice(1));
    if (initial) switchTab(initial);
  }

  // -------- Util --------
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  // -------- Footer quote --------
  const QUOTES = [
    { text: "Golf is a good walk spoiled.", who: "Mark Twain" },
    { text: "The most important shot in golf is the next one.", who: "Ben Hogan" },
    { text: "I have a tip that can take five strokes off anyone's golf game. It's called an eraser.", who: "Arnold Palmer" },
    { text: "Golf is deceptively simple and endlessly complicated.", who: "Arnold Palmer" },
    { text: "Don't play too much golf. Two rounds a day are plenty.", who: "Harry Vardon" },
    { text: "If you think it's hard to meet new people, try picking up the wrong golf ball.", who: "Jack Lemmon" },
    { text: "Real golfers don't cry when they line up their fourth putt.", who: "Karen Hurwitz" },
    { text: "Golf is a game whose aim is to hit a very small ball into an even smaller hole, with weapons singularly ill-designed for the purpose.", who: "Winston Churchill" },
    { text: "I'd give up golf if I didn't have so many sweaters.", who: "Bob Hope" },
    { text: "Why do golfers always wear two pairs of trousers? In case they get a hole in one.", who: "" },
    { text: "Golfer to caddy: 'I think I'm going to drown myself in the lake.' Caddy: 'Think you can keep your head down that long?'", who: "" },
    { text: "The only sure rule in golf is — he who has the fastest cart never has to play the bad lie.", who: "Mickey Mantle" },
    { text: "Golf is the closest game to the game we call life. You get bad breaks from good shots and good breaks from bad shots — but you have to play the ball where it lies.", who: "Bobby Jones" },
    { text: "I'm not saying my golf game went bad, but if I grew tomatoes they'd come up sliced.", who: "Miller Barber" },
    { text: "Forget your opponents; always play against par.", who: "Sam Snead" },
    { text: "Golf is a game of inches. The most important are the six inches between your ears.", who: "Arnold Palmer" },
    { text: "Through years of experience I have found that air offers less resistance than dirt.", who: "Jack Nicklaus" },
    { text: "The harder I practice, the luckier I get.", who: "Gary Player" },
    { text: "If you watch a game, it's fun. If you play it, it's recreation. If you work at it, it's golf.", who: "Bob Hope" },
    { text: "I never pray on a golf course. Actually, the Lord answers my prayers everywhere except on the course.", who: "Billy Graham" },
    { text: "You swing your best when you have the fewest things to think about.", who: "Bobby Jones" },
    { text: "Don't be too proud to take lessons. I'm not.", who: "Jack Nicklaus" },
    { text: "Don't hurry, don't worry. You're only here for a short visit — so don't forget to stop and smell the flowers.", who: "Walter Hagen" },
    { text: "A bad day on the golf course still beats a good day at the office.", who: "" },
    { text: "I'm not over the hill — I'm just on the back nine.", who: "" },
    { text: "If profanity had any influence on the flight of the ball, golf would be played far better than it is.", who: "Horace Hutchinson" },
    { text: "A champion is afraid of losing. Everyone else is afraid of winning.", who: "Gary Player" },
    { text: "Golf is a puzzle without an answer. I've played the game for 50 years and I still haven't found the answer.", who: "Gary Player" },
    { text: "The greatest thing about tomorrow is, I will be better than I am today.", who: "Tiger Woods" },
    { text: "No matter how good you get, you can always get better — and that's the exciting part.", who: "Tiger Woods" },
    { text: "I want to be the best of my generation. That's a way of moving forward.", who: "Rory McIlroy" },
    { text: "I'm a shy person — I don't really like to be the centre of attention.", who: "Rory McIlroy" },
    { text: "I want to push the boundaries of golf and bring something different to the game.", who: "Bryson DeChambeau" },
    { text: "Golf is a game of misses. The man who misses the best is the winner.", who: "Ben Hogan" },
    { text: "The secret is in the dirt.", who: "Ben Hogan" },
  ];
  function showRandomQuote() {
    const el = $('#footer-quote');
    if (!el) return;
    const q = QUOTES[Math.floor(Math.random() * QUOTES.length)];
    el.innerHTML = `<span class="quote-text">${escapeHtml(q.text)}</span>${q.who ? `<span class="attr">${escapeHtml(q.who)}</span>` : ''}`;
  }

  // -------- Boot --------
  document.addEventListener('DOMContentLoaded', async () => {
    wireLightbox();
    SITE = await loadSite();
    wireNav();
    showRandomQuote();
    const nextGame = await renderGames();
    startCountdown(nextGame);
    renderStandings();
    renderResults();
    renderHomeLatest();
    await renderWinners();
    await renderNews();
    await renderPhotos();
    await renderHistory();
    await renderSponsors();
  });
})();
