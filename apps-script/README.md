# Happy Hookers scoring — Google Sheet + Apps Script

The Google Sheet is the master for the season. Players submit their cards on the site
(**Submit card**), the script works everything out, and the site's **Standings** and **Results**
tabs update by themselves.

You only ever type into the **input tabs**. The **calculated tabs** are rewritten by the script
every time something changes, so there are no formulas to copy down — adding a member is one row.

| Input tabs (you type here) | Calculated tabs (don't edit — the script rewrites them) |
|---|---|
| **Games**: one row per game day | **Standings**: branded order of merit, best average, attendance (print this) |
| **Scores**: one row per card (players' cards land here) | **Results**: winner, how (count-out), 2nd, winning group, closest to pin |
| **Members**: one row per member | **Cards**: every card with handicap, points per hole, count-out figures |
| **Indexes**: official HNA handicap indexes | **Log**: log points per member per game |
| **Courses**: scorecard per course and tee | **Handicaps**: everyone's handicap for the next game |
| **Settings**: club PIN and rule values | **Check**: problems, ties to settle, cards not yet reviewed |
| **Contacts**: private, never used by the site | |

---

## 1. First-time setup (about 15 minutes)

1. In Google Drive (ideally the club's Google account): **New ▸ Google Sheets**, name it `Happy Hookers 2027`.
2. **Extensions ▸ Apps Script.** Delete the sample `Code.gs`, then add five script files
   (**＋ ▸ Script**) with these names and paste in the contents of the files in this folder:
   `Scoring`, `Demo`, `Sheet`, `Api`, `Setup` (from `Scoring.gs`, `Demo.gs`, `Sheet.gs`, `Api.gs`, `Setup.gs`).
   Save (💾).
3. In the editor's function box pick **setup** and press **Run**. Google asks for permission
   the first time (*Review permissions ▸ your account ▸ Advanced ▸ Go to … ▸ Allow*).
   When it finishes, reload the Sheet — a **Happy Hookers** menu appears.
4. Optional check: **Happy Hookers ▸ Admin tools ▸ Self-test the scoring engine** → "All checks passed".
5. **Publish the web app** (this is what the site talks to):
   **Deploy ▸ New deployment ▸ ⚙ Web app** · *Execute as:* **Me** · *Who has access:* **Anyone** ▸ **Deploy**.
   Copy the **Web app URL** (ends in `/exec`).
6. Put that URL in the site's `js/config.js` (`apiUrl: '…/exec'`), commit and push (via a PR).
7. In **Settings**, type a **Club PIN** (e.g. 4 digits) and share it in the WhatsApp group.

> **Trying it out first?** On a *separate* blank Sheet, run setup, then
> **Admin tools ▸ Load demo data** — a made-up season (PIN `1234`) so you can click around.
> Don't load demo data into the real season's Sheet.

> **After changing any script file** you must publish the change:
> **Deploy ▸ Manage deployments ▸ ✏ ▸ Version: New version ▸ Deploy** (the URL stays the same).

## 2. Before the season

- **Courses** — one row per course **and tee**: course name, tee (e.g. `White`, `Red`),
  course rating, slope, then Par 1–18 and SI 1–18 from the scorecard. Enter a course once and reuse it.
- **Members** — Name (how it shows on the site, e.g. `Peter N`), Active ✔, Handicap type
  (`Official` = has an HNA index, `HH` = club calculates it), usual Tee.
  For `HH` members, fill **Starting HH handicap** — it's used until they have 4 rounds this season.
  Leave **ID** blank; the script fills it in.
- **Contacts** — phone, email, ID number, date of birth if you want them here. This tab is never sent to the site.

## 3. Every game

**Before the day**
1. **Happy Hookers ▸ New game…** (date + course) — or type a row in **Games**.
   December games get *Counts for OOM* unticked automatically.
2. **Indexes** — paste this month's HNA indexes: Date, Name, Index (one row per member; the latest one on or before the game date is used).
3. Check **Handicaps** — everyone's playing handicap for the game.
4. On the day: tick **Open for cards** (or **Happy Hookers ▸ Open / close a game**).

**After the round**
1. Players open the site ▸ **Submit card**, enter the PIN, pick their name and type 18 scores (X = pickup).
   Paper cards can also be typed straight into **Scores** (pick the Game ID and Name; guests: type their name and Guest index).
2. Go through **Scores**: fix any typo in the hole scores, tick **Reviewed**. A player who submits twice — the newest card counts, the older one shows *Superseded*.
3. In **Games**: type the **Winning group** names (comma separated) and **Closest to pin** (e.g. `Keith P hole 7`).
4. Look at **Check**: if two players are still tied after count-out (back 9, last 6, last 3, last hole), type the decided name(s) in **1st (override)** / **2nd (override)**.
5. Untick **Open for cards**. Done — the site updates within a minute.

## 4. During the year

- **New member**: add one row to **Members**. That's all.
- **Member leaves**: untick **Active** (their results stay).
- **Wrong handicap on one card**: put an index in that card's **Handicap override**.
- **Something looks stale**: **Happy Hookers ▸ Recalculate now**.
- **Print for prize-giving**: **Happy Hookers ▸ Print / PDF the Standings**.

## 5. New season

**Happy Hookers ▸ Admin tools ▸ Start a new season…** makes a copy named `Happy Hookers 2028` with the
same members, courses and settings, and empty games/scores/indexes. In the copy: run setup,
make a new web-app deployment and put its URL in `js/config.js`.

## Rules the script applies

- **Playing handicap** = index × slope ÷ 113 + (course rating − par), rounded, max 30 (Settings).
- **HH handicap** (members without an official index) = average of the best 4 (gross − par) of their last 12 rounds × 0.96.
- **Stableford** per hole = 2 + par + strokes received − gross (never below 0). X / pickup = 0 points
  (counted as net double bogey for gross and HH handicaps).
- **Individual winner** = most points; ties: back 9 ▸ last 6 ▸ last 3 ▸ last hole; still tied → flagged for you.
  Guests can't win — the next member moves up.
- **Log points** = 2 for playing, +2 winner, +1 2nd (still-tied players share), +1 each in the winning group.
  Games with *Counts for OOM* unticked (December) don't add log points.
- **Order of merit** = log points; tie → more games played; still level → shared position.
- **Best average** = average stableford points, players with 6+ games. **Attendance** = games played.

All values (points, cap, 4-of-12, 0.96, 6 games) can be changed in **Settings**.

## For developers

- `Scoring.gs` / `Demo.gs` are copies of `js/scoring.js` / `js/demo-season.js` — edit the `js/` files and run
  `tools/sync-scoring.sh`. `node --test tests/*.test.js` checks the maths, the copies, and runs
  `Sheet.gs` + `Api.gs` against an in-memory fake Sheet.
- `doGet` returns the site bundle (cached in chunks; refreshed by every recalc). `doPost` takes
  `{pin, gameId, memberId | guestName + guestIndex, tee, holes[18]}` as a text/plain JSON body.
- The PIN lives only in the Sheet's Settings tab — never commit it.
