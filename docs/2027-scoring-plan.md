# Happy Hookers 2027: Google Sheet scoring + HH site

## Context
In 2026 scores were kept in an Excel workbook with one block of columns per month and formulas copied down each player row. When a formula wasn't copied down, points went missing (Robert Noble, Peter K/N, Derek). Bonuses were typed in by hand, count-out was decided off the sheet, and the order of merit was a pasted copy.

For 2027:
- **Google Sheet is the single master.** The local Excel is dropped.
- **Players submit their own full 18-hole cards** from their phone on the HH site. Cards go live straight away; an admin can check and correct them later.
- **The HH site shows standings, monthly results and player pages,** updated by itself.
- **Adding a member is one row.** No formulas to copy, ever.
- **Branded:** black + HH blue `#2c76af`, logo, gold/silver/bronze for 1st/2nd/3rd.

## Decisions (agreed)
| Topic | Decision |
|---|---|
| Score entry | Players submit; live immediately; admin reviews/edits later (Reviewed tick + note) |
| Scorecard | Full 18 holes (gross per hole) for every card |
| Handicap | Two types per member: **Official** (HNA index typed in monthly) or **HH** (best 4 of last 12 (gross − par) × 0.96, cap 30) |
| HH handicap start | Start fresh in 2027. An HH-type member uses a **starting handicap** set by the admin until they have 4 rounds |
| Group prize | Admin types the winning group's names per game |
| Entry form | Branded "Submit card" page on the HH site, saved to the Sheet through Google Apps Script |
| Form protection | One club PIN (in the WhatsApp group, changeable in Settings) |
| Guests | Can submit, flagged as guest: they appear in that day's results but get no log points and win no prizes |
| Count-out | Stableford points → back 9 → last 6 → last 3 → last hole. Still tied: flagged for the admin to settle (override) |
| Log rules | Same as 2026: 2 per game, +2 individual winner, +1 individual 2nd (still-tied shares), +1 each in the winning group, December not counted, OOM ties → more games |
| Courses | Admin enters each course/tee once on a Courses tab (par, SI, CR, slope) |
| 2026 data | Not imported |
| Site pages | Standings, Monthly results, Player pages (+ Submit card) |
| Setup | One-click Apps Script `setup()` builds the whole Sheet |
| Privacy | The site shows display name + golf stats only. Contacts, ID numbers and DOB live in a private tab that the API never reads |

## Architecture
```
 phone ──(Submit card page)──► Apps Script web app ──append──► Google Sheet (master)
                                     ▲  doPost (PIN check)        │ formulas compute everything
 HH site (GitHub Pages) ──fetch JSON─┘  doGet  ◄──reads public tabs┘
```
- **Sheet** does all the maths with whole-column formulas (`ARRAYFORMULA` / `BYROW` / `QUERY`), so the admin can see and check every number.
- **Apps Script** is a thin layer:
  - `doPost` checks and saves a card.
  - `doGet` returns one public JSON bundle (standings, results, players), cached for 5 minutes. The cache is cleared when a card is submitted.
- **Site** stays plain HTML/CSS/JS and fetches that JSON the same way it loads CSVs today.

## Google Sheet tabs
Input tabs: the only places anyone types.
- **Settings**: season year, club PIN, points values (2 / +2 / +1 / +1), handicap cap (30), HH rule (4 of 12, × 0.96), minimum games for Best Average (6).
- **Members**: ID, Display name, Full name, Active, Handicap type (Official/HH), Default tee, Starting HH handicap, Joined.
  - **New member = add a row.**
- **Contacts** (private): ID, cell, email, SA ID, DOB, club. It is never read by the API.
- **Indexes**: Date, Member ID, Official index. You paste a fresh column from HNA each month; the latest one before the game date is used.
- **Courses**: Course, Tee, Par 1–18, SI 1–18, CR, Slope.
- **Games**: Game ID, Date, Course, Tee, Format, Counts for OOM (Dec = No), Open for entries, Winning group (names), Closest to pin 1–4 (name + hole), Individual 1st/2nd override, Notes.
- **Scores**: one row per card, with these columns:
  - Timestamp, Game ID, Member ID or Guest name, Guest?, Tee, H1–H18 gross ("X" = pickup)
  - Source (form/admin), Reviewed ☐, Admin note
  - Resubmitting the same member + game marks the older card *Superseded*, so the history is kept.

Calculated tabs: protected, nothing to copy.
- **Cards**: one row per card, all computed from Scores.
  - Handicap used: the official index → course handicap (index × slope/113 + CR − par), or the HH handicap; capped at 30.
  - Strokes per hole from the stroke index.
  - Stableford points per hole: max(0, 2 + par + strokes − gross).
  - Gross, total points, back 9 / last 6 / last 3 / last hole.
  - **Count-out key** = points·10⁸ + back9·10⁶ + last6·10⁴ + last3·10² + last1. Ranking on one number gives the count-out automatically.
- **Results**: per game, the leaderboard by count-out key (members only), with the reason shown (e.g. "c/o last 6"), plus a still-tied flag.
- **Log**: per member per game, attendance 2 + winner 2 + 2nd 1 + group 1. This replaces the hand-typed `+1+2` bonuses.
- **Standings**: Order of merit (log points, then games), Best average (6+ games), Attendance. Same rules as the checked 2026 OOM.
- **HH Handicaps**: per HH-type member, last 12 rounds (gross − par), best 4 average × 0.96. Uses the starting handicap until there are 4 rounds.
- **Branded OOM**: presentation sheet styled like "OOM 2026 HH", for prize-giving and printing.

**Sheet menu "Happy Hookers ▸":** New game, Close game, Recalculate / clear site cache, Print OOM (PDF), Start new season (copies Members/Courses/Settings into a fresh year).

## HH site changes (repo `GOLF/HH`, branch `f/2027-scoring`, through a PR)
- **Standings tab:** three tables (Order of Merit, Best Average, Attendance) with gold/silver/bronze for the top 3. Mobile: one table at a time with a toggle.
- **Results tab:** replaces Winners for 2027 (2026 `winners.csv` stays as an archive section).
  - Per game: winner, 2nd (with count-out reason), winning group, closest to pin and the full leaderboard. Tap a row to open that card.
- **Player page** (`#player/<id>`): rounds with scorecards, points per game, log points by month, handicap history, attendance.
- **Submit card page:**
  1. Enter the PIN (remembered on the phone), pick the game (defaults to the open one) and your name, or Guest + name + handicap.
  2. Shows the tee, your handicap and each hole's par/SI.
  3. 18 big number pads with an X for pickup; live points as you type.
  4. Review → Submit. A confirmation shows your points and your current place.
- `config.js` holds the Apps Script URL. If the API is down, the site shows a friendly message and the rest still works.
- Follows the HH `CLAUDE.md` rules: plain JS, mobile-first (360/390/768), tap targets ≥ 44px, `clamp()`.
  - **The CLAUDE.md needs two rule updates**, which this plan asks for:
    - (a) allow the Apps Script endpoint as a runtime dependency;
    - (b) gold/silver/bronze as medal colours in addition to black + `#2c76af`.

## Files to create
- `GOLF/HH/apps-script/Setup.gs`: builds tabs, headers, formulas, validation (member/game/course dropdowns), protections, branding, menu.
- `GOLF/HH/apps-script/Api.gs`: `doPost` (PIN, game open, member valid, 18 holes 1–15 or X) and `doGet` (public JSON, cached).
- `GOLF/HH/apps-script/README.md`: step-by-step setup (blank Sheet → Extensions → Apps Script → paste → Run `setup` → Deploy as web app "Anyone" → paste the URL into `config.js`).
- `GOLF/HH/js/scoring.js`: shared stableford/count-out maths for live points in the form. It must give the same answers as the Sheet.
- `GOLF/HH/index.html`, `styles.css`, `app.js`: the new tabs and pages.
- `GOLF/HH/data/sample-api.json`: mock data, so the site can be previewed locally before the Sheet exists.

## Monthly admin routine
1. **Before the game:** add the Games row (date, course, tee, format) and paste the HNA indexes. The game opens for entries.
2. **After the game:** players submit. Tick Reviewed and fix any typos. Enter the winning group and closest to pin. Settle any flagged tie. Close the game.
3. The site updates by itself; no CSV commits are needed for results.

## Build phases
1. **Sheet + Apps Script:** `setup()`, calc formulas, API. Test with a made-up season (5 members, 3 games, known cards), including a count-out tie, a guest, a pickup, an HH-type member, a mid-year new member and a December game.
2. **Site:** Standings, Results, Player page and Submit, against `sample-api.json`, then against the live test Sheet.
3. **Pilot:** a dry run at the next game alongside paper cards. Compare results and fix.
4. **Go live** for January 2027; post the PIN and link in WhatsApp.

## Verification
- Calculations: hand-worked cards match the Sheet (points per hole, strokes for handicaps over 18, X pickups, count-out order, still-tied flag, guest excluded, December excluded, HH handicap at fewer than 4 and 4+ rounds).
- `scoring.js` and the Sheet give identical points for the same test cards.
- New member added mid-season: appears everywhere with no formula work.
- Form: wrong PIN rejected; closed game rejected; resubmission supersedes; works on a 360px phone.
- API JSON contains no Contacts fields.
- Site preview via `python3 -m http.server 8765` at 360/390/768 widths.

## Needed from you before building
- 2027 course list with each course's scorecard (par, SI per hole; CR and slope per tee). Photos of scorecards are fine.
- Member list for 2027 with display names and handicap type (Official/HH), plus starting HH handicaps.
- Which Google account owns the Sheet (a club Gmail is better than a personal one so it can be handed over).
- Approval for the two HH `CLAUDE.md` rule updates above.
