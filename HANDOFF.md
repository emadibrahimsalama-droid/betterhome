# Handoff — Hasr (المباني) and Better Home

## Repos and deploy
- Working copy: `/workspace/hasr-shamel` (one git tree, pushed to both repos).
- Remotes: `https://github.com/emadibrahimsalama-droid/hasr-shamel` (المباني, GitHub Pages published to the `gh-pages` branch, repo var `DEPLOY_TARGET=gh-pages`) and `https://github.com/emadibrahimsalama-droid/betterhome` (Better Home, Pages deployment API). Both repos carry the same history; a commit made once is pushed to both.
- Build on `main`. Push both after every change. The token is not in the tree: whoever holds it pushes with
  `git push "https://x-access-token:$TOKEN@github.com/emadibrahimsalama-droid/hasr-shamel.git" HEAD:main` and the same line for `betterhome`.
- Each push builds and publishes in Actions; read the live `index.html` afterwards for the new `assets/index-*.js` and `.css` pair and report those names (the parent rebuilds the APKs from them).
- Local build for testing: `npx vite build --base=/hasr-shamel/` (personal) or `npx vite build --mode betterhome --base=/betterhome/`. Serve the result with `python3 -m http.server 4173 --directory dist`. With no `.env.local` the build comes up unconfigured (local storage only, no sign-in), which is the quickest way to click through a change; put `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` in `.env.local` for a build that talks to the database, and delete it afterwards.

## Supabase
- المباني ref `joqapzbrnsxumkdwbabn`, Better Home ref `yjqfwnthznpcbwvchbfg`; anon keys are in the repos' Pages variables (and `.env.betterhome` carries the Better Home one).
- Migrations 0001–0018 (users, orgs, RLS, projects, sessions, usernames, sign-in events, device id), 0019 `reports` (report records: author, kind, project, method, regions, total, `signed_in_at`, owner/member delete rules, `record_report()`), 0020 `projects.deleted_at` + `delete_project`/`restore_project`/`project_bin` (30-day bin).
- Apply a migration by POSTing its SQL to `https://api.supabase.com/v1/projects/<ref>/database/query` with a Supabase management token.

## Code map
- `src/lib/survey.ts` — SDR parse, LandXML parse, Delaunay, constrained triangulation (cdt2d), TIN volumes, `regionVolumes`, `volumeBetweenSurfaces`.
- `src/lib/calc.ts` — `gridCalc`, `sectionSummary`, `settingsOf`, the finishing bands and the interlock helpers (`interlockArea`, `interlockPerM2`, `interlockQty`, `interlockPavers`, `interlockSand`), and `lineMaterialCost` / `lineLaborCost` / `lineCost`.
- `src/lib/model.ts` — normalises saved records, builds report rows (`reportModelFrom`), per-line `material` / `labor` / `cost`, and the report stamp (`author`, `signedIn`).
- `src/lib/report.ts` — PDF (HTML pages rasterised to JPEG, `coverHtml`, `rowHtml`, `buildBlocks`, `paginate`) and Excel (`sheetXml`, `buildXlsx`). The table carries material and labour as their own columns (`COLS`), and the sheet has the matching columns (A–M).
- `src/data/reports.ts` — `recordReport()` calls `record_report()` and reads back `author`, `created_at`, `signed_in_at`; the PDF and the Excel header print those three.
- `src/components/GridSurvey.tsx` — survey import, regions, drawing, design surface. `src/components/OwnerPanel.tsx` — members, projects list, trash and bin.
- `src/data/*` — Supabase access (`projects.ts` has the bin/delete/restore RPCs).
- `public/sw.js` + `src/pwa.ts` — service worker (network-first navigation, v4) and the reload on `controllerchange`. **Do not touch the service worker without checking it**: `curl …/sw.js | node --check`.

## Verifying as a user
Playwright with the system Chrome: `chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] })`, then drive the built app served on 127.0.0.1. Two useful checks, both done for this change:
- finishing: pick تشطيبات, add an إنترلوك line (area, paver size, waste, kerbs, sand thickness, price, labour) and a سيراميك line with its own labour rate, press PDF and Excel, read the files back, then reload and confirm both lines survived.
- numbers to expect: 120 m² at 20×20 cm with 5% waste = 126 m², 3,150 pavers, 6.00 m³ sand at 5 cm, material 22,680 and labour 5,670 at 180 and 45 per m².

## Open work
1. Warehouse batch (permits upload, movement ledger, daily report per item, edit-request approval) — still not started.
2. The reports list screen already deletes reports; the author/date/sign-in line now prints on the files.
