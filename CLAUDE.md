# CLAUDE.md — Project rules for Happy Hookers (HH)

A small static site for a golf social club, hosted on GitHub Pages. This file
captures rules that should be respected without being asked. Add to it whenever
the user gives feedback that should stick across sessions.

## Stack rules — non-negotiable

- **Plain HTML/CSS/JS only.** No frameworks (no React/Vue/Svelte/jQuery), no
  bundlers, no npm. Core files: `index.html`, `styles.css`, `app.js`, plus
  `js/config.js` (Apps Script URL) and `js/scoring.js` (shared scoring engine).
- **`js/scoring.js` is shared with Apps Script.** `apps-script/Scoring.gs` must
  stay an exact copy — edit `js/scoring.js`, run `tools/sync-scoring.sh`, then
  `node --test tests/*.test.js`. No `?.` / `??` in that file (Apps Script V8).
- **No build step.** Files served directly by GitHub Pages. Anything you add
  must work as-is when opened over HTTP.
- **No external runtime dependencies** beyond the existing Google Fonts link
  (Anton + Inter) and the club's own Apps Script web app (`js/config.js`
  `apiUrl`), which serves standings/results and receives score cards. Don't pull in icon libraries, UI kits, analytics, etc.
  unless the user explicitly asks.

## Design rules

- **Palette is locked: black + `#2c76af`.** Don't introduce a third accent
  colour without asking. Exception (approved): gold / silver / bronze
  (`--gold`, `--silver`, `--bronze`) for 1st/2nd/3rd medals only.
- **Mobile-first, always.** Most members view on phones. After any UI change,
  mentally walk through 360px / 390px / 768px before declaring done. The
  failure mode to avoid: a layout that "works" on desktop but overflows or
  needs zooming on a phone.
- **Tap targets ≥ 44×44px.** Buttons, nav items, lightbox controls.
- **Use `clamp()` for type and padding.** Hard-coded `px` values that don't
  scale break the responsive feel.
- **Use `100dvh`/`100dvw` (not `vh`/`vw`) for full-screen overlays** so iOS
  Safari's URL bar doesn't clip the lightbox.
- **Layout is tab-based**, not anchor-scrolling. Tabs are Home, Upcoming Games,
  Standings, Results, News, and an **About Us** drop-down (History, Honours
  board, Photos, Sponsors), plus the hidden routes `#submit` and `#player/<id>`.
  About Us opens inline inside the ☰ menu on phones and as a drop-down from
  720px up. Results replaced Winners; past winners live on the Honours board
  (old `#winners` links go there). The countdown lives in the Home tab.
  (A Tee Times tab existed briefly but was removed — the user gets tee times
  the Friday before each game, so a permanent on-site section was overkill.
  A Handicaps tab was also built and rolled back — the user decided a public
  on-site list wasn't needed. From 2027 handicaps are worked out in the Google
  Sheet and only shown per player/game; still no standalone Handicaps tab. Don't reintroduce either without asking.)
- **The hero is compact** — logo on the left, club name + tagline on the
  right. Don't restore the big stacked centred hero.

## Content rules

- **All content lives in CSVs under `data/`** so non-developers can edit in a
  spreadsheet. When the user wants to change something content-shaped (game
  list, photo captions, footer quotes), prefer adding/editing a CSV over
  hard-coding in HTML or JS.
- **Photos group by year then by event.** `data/photos.csv` columns:
  `filename,date,event,caption`. The `event` value is the grouping key —
  multiple photos sharing the same `event` and `date` render under one
  heading. Newest year and newest event come first. Don't flatten back to
  a single grid.
- **Honours board** = `data/winners.csv` (`date,event,winner,score,notes`,
  one row per month, any year — past years can be added any time) plus the
  winners the Google Sheet works out from 2027 (same date: the Sheet wins).
  Grouped by year, newest first. Score is optional (e.g. "38pts") and notes is
  for context like "count out from Mike and Coenie".
- **History** text lives in `data/history.txt` (blank line between paragraphs,
  `# ` = heading, `— ` = sign-off). It is the club's own write-up (Jerry
  Maharaj, 1994–2015); don't rewrite it without asking.
- **Sponsors** live in `data/sponsors.csv` (`name,url,logo,blurb`). The footer
  supporter logo stays as well.
- **Footer is the random golf quote only.** Don't add the patch image back or
  re-add a "Happy Hookers Golf Society" credit line — both were explicitly
  removed.
- **From 2027 the schedule comes from the Google Sheet** (Games tab, via the
  Apps Script). `data/games.csv` is the fallback and still shows when the Sheet
  is unreachable; for the same date the Sheet wins.
- **Scores, members, handicaps live in the Google Sheet**, not in CSVs. The
  admin guide is `apps-script/README.md`. **Never commit the club PIN** (it is
  only in the Sheet's Settings tab) and never send contacts / ID numbers /
  dates of birth to the site — `siteBundle()` only exposes public fields.
- **The 2026 schedule is curated** by the user (mostly last Saturdays, some
  exceptions called out in the `notes` column). Don't auto-generate dates —
  copy what the user gives. `data/games.csv` columns:
  `date,day,time,location,notes`. The `day` column is for human reference
  (Sat/Sun), not displayed; the renderer derives the weekday from the date.
  Blank cells render as `—`. The `notes` column is the one place to flag
  things like "Sunday not Saturday" or "Not last Sat" — keep all 4 visible
  columns showing at every screen size so members don't miss those.

## Logo handling

- The line-art logo is recoloured via a CSS `mask-image` over a transparent
  PNG (`images/logo-mask.png`) generated once with Pillow from `images/logo.jpg`.
- If the source logo changes, regenerate the mask with the same Pillow recipe
  (`ImageOps.invert` of grayscale, slight contrast curve, crop transparent
  borders). Don't switch to a different recolouring technique unless the mask
  is producing visible artifacts.

## Local preview

- **`python3 -m http.server 8765`** in the project root, then open
  `http://localhost:8765/`. The site uses `fetch()` to load CSVs, which
  browsers block on `file://` — never tell the user to "just double-click
  index.html". Always run a server.
- **`?mock`** (`http://localhost:8765/?mock`) uses `data/sample-api.json`
  (a made-up season, regenerate with `node tools/make-sample.js`) instead of
  the Apps Script, so Standings/Results/Submit can be checked offline. In mock
  mode PIN `0000` simulates a wrong PIN.

## Git & deploy

- **Personal `melissapalmer` GitHub identity only.** This repo's local git
  config (`user.name`, `user.email`) is set explicitly — never override with
  the global config or push under any MIT identity. If you ever need to verify:
  `git config --local --get user.email` should be `melissa.palmer@gmail.com`.
- **Repo lives at `github.com/melissapalmer/HH`.** Site URL:
  `https://melissapalmer.github.io/HH/` — note the **capital `HH`**, the URL
  is case-sensitive. `…/hh/` returns 404 on GitHub Pages.
- **Deploy is automatic** — every push to `main` redeploys via GitHub Pages.
  Pages is set to **Source: GitHub Actions** (not "Deploy from a branch") so
  the [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) workflow
  can inject the short commit SHA into `index.html` as a cache-buster on the
  asset URLs (`styles.css?v=__VERSION__` → `styles.css?v=abc1234`). **Do not**
  remove the `__VERSION__` placeholder or hardcode a value — keep it as the
  literal string so the workflow can substitute on each deploy.
- **First-time push instructions are in [README.md](README.md)** under
  *First-time setup*. Don't duplicate them here.

## When the user gives feedback

If the user corrects something or expresses a preference that would apply to
*future* changes (not just the current task), append a one-line rule to the
relevant section above. Keep rules short; longer than two lines means it's
probably better captured as a comment in the code.
