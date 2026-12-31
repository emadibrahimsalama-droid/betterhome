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
- `src/lib/calc.ts` — `gridCalc`, `sectionSummary`, `settingsOf`, the finishing bands and the interlock helpers (`interlockArea`, `interlockPerM2`, `interlockQty`, `interlockPavers`, `interlockSand`, `interlockThickness`, `interlockThickLabel`), and `lineMaterialCost` / `lineLaborCost` / `lineCost`.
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

## Warehouse (built 2026-12-31, migrations 0022–0024 applied to both projects)
- Permits: `warehouse-permits` bucket (private, org-scoped policies), `warehouse_movement_files`, `warehouse_attach_permit()` (the path must sit under the movement's own folder). The screen shows a movement's permits as chips opening a one-hour signed link, and `أضف إذن` uploads JPG/PNG/PDF up to 10 MB. The day's PDF prints them as an appendix; the Excel carries an `الأذون` column and a third sheet.
- Stock count: `warehouse_counts` (one per item per day) and `warehouse_set_count()`. The report row, the PDF balances table and the Excel show `الجرد` and `الفرق`. The variance is shown, never applied to the ledger.
- Report edit request: `warehouse_report_requests`, `warehouse_request_report_edit()`, `warehouse_decide_report_request()` (owner only). A report has no edit and no delete; the member asks and the owner decides.
- `warehouse_daily_report()` now returns each movement's id and each item's id, its counted figure and the variance.

## Applying a migration without retyping it
Create a scoped personal access token in the Supabase dashboard (Account → Access Tokens: Project scope, both projects, Database → Read and write), keep it in a file, and POST each migration file's contents to
`https://api.supabase.com/v1/projects/<ref>/database/query` with `Authorization: Bearer <token>`. Verify with a read query after each one, then delete the token. Do not retype SQL into the editor.

## Interlock thickness (built 2026-12-31, migration 0025 applied to both projects)
- «لأن ده بسعر وده بسعر»: the paver's thickness is part of the line. `thk` sits on the interlock line (6, 8 or typed), `lineTitle` names the item «إنترلوك 6 سم», and the description adds «سماكة 6 سم». The thickness rides through save/reload because the line object is stored as it is.
- The price stays on the line, so two interlock lines at 6 and at 8 keep their own rates; the grand total adds each line's own material plus labour.
- `interlock_prices` (org + thickness → price, migration 0025) remembers the last rate used for each thickness, and `interlock_rates()` / `interlock_rate_save()` read and write it. Picking a thickness offers the remembered price; a price he typed is never overwritten, and the figure he finally uses is the one stored.
- Verified without a session by building the real documents in Chrome from fixed data: two lines (120 m² at 8 cm, 150 ج.م + 10 مصنعية; 60 m² at 6 cm, 120 ج.م) give 20,160 and 7,560, grand total 27,720, and the PDF item column reads «إنترلوك 8 سم» and «إنترلوك 6 سم».

## Warehouse report fixes (migration 0026 applied to both projects)
- The movement row printed the recorder's email; `warehouse_daily_report()` resolves `created_by_name` from `profiles.full_name`, so the PDF, the Excel and the sheet's `سجلها` column print the name, falling back to the address only when no name exists.
- The screen needed the same, and could not join `profiles` itself (readable own-row only), so migration 0027 recreates `warehouse_state()` with `created_by_name` on each movement and `created_by_name` / `decided_by_name` on each request, and migration 0028 adds `warehouse_report_requests(p_limit)` returning the report-level request log with the same two names. Every card in the warehouse module now prints a person by name and falls back to the address only when the profile has none: the movement card, the movement-request card and the report-request card.
- «فروق في الجرد» counted every count that was not zero instead of every count that disagreed with the ledger; it now counts the disagreement.
- `sheetXml(rows, widths, { print: true })` writes `pageSetUpPr fitToPage`, `printOptions`, page margins and `pageSetup fitToWidth="1" fitToHeight="0"` in landscape, so the warehouse workbook prints one page wide per sheet (3 pages instead of 9). The takeoff workbook is deliberately left alone: its grid sheet is far too wide to fit one page.

## Open work
1. A live pass on the warehouse screen with the deployed build: a test item and movement, an image permit and a PDF permit, a count with a deliberate variance, a report edit request approved as the owner, then remove the test data.
2. The reports list screen already deletes reports; the author/date/sign-in line now prints on the files.

## Piles, retaining walls and a carpentry section (built 2026-12-31, migration 0029 must be applied to both projects)
- Concrete: two new items, «خوازيق» and «حوائط ساند», in `CONCRETE_ELEMENTS` (before «أخرى», which stays the fallback for an unknown old type).
- A pile is a cylinder, not a box: `isPile` / `pileDiaCm` / `pileDepth` / `pileVol` and `concreteVol` measures it as count × (π/4) × d² × depth, the diameter typed in centimetres. The line is **counted and priced by the pile** (unit عدد, «سعر الخازوق» and «مصنعية الخازوق»); its concrete volume still feeds the section's cubic metres, and a pile line with no price of its own is priced at the section's م³ rate. `lineQty` returns the count for a pile, `lineUnit` عدد, and `bracketTotals` / `sectionSummary` keep the volume in the section totals (bracket qty uses `concreteBuy`, not `lineQty`, for concrete).
- A retaining wall is count × length × height × thickness in م³, the four fields labelled الطول / الارتفاع / السمك.
- Every concrete line may now carry its own مصنعية per unit (`line.labor`): a line with its own rate takes it, and its poured volume is taken out of the section's per-م³ labour base, so nothing is counted twice. Section, bracket and report all follow `lineLaborCost`.
- New section «نجارة» (`carp`, `CARP_BANDS`): أبواب داخلية / أبواب خارجية (عدد), شبابيك خشب / ألومنيوم / UPVC (م²), مطابخ (م.ط), دواليب حائط (م.ط), أخرى (عدد). Each line: count × length (× width for m²), price per unit, مصنعية per unit, plus the section's per-unit and per-count rates and a wastage on the measured items only. Add an item by adding one line to `CARP_BANDS`; nothing else needs to know.
- **Migration 0029_carp_section.sql widens the three section_id check constraints and adds `carp` to `create_project`. Apply it to both projects before the new build is used with a signed-in account**, or saving a project with a carpentry line is refused. `src/data/doc.ts` SECTION_ORDER carries `carp`.
- Verified in Chrome against the built app with fixed data: 12 piles ⌀60 at 12 m deep = 40.72 م³, 12 × 4,500 + 12 × 500 = 60,000; a wall 2 × 12 × 3 × 0.30 = 21.6 م³ at 2,000 + 150 = 46,440; concrete 106,440 with «حجم القطع 62.32 م³» and «عدد القطع 14». Carpentry: 5 doors 0.90 × 2.10 at 1,800 + 300 = 10,500; 4 windows 1.20 × 1.20 = 5.76 م² at 1,500 + 200 = 9,792; 3 م.ط kitchen at 4,000 + 500 = 13,500; 6 م.ط wardrobe at 2,500 + 300 = 16,800; section 50,592; grand 157,032. The PDF prints both sections with material and labour columns and the Excel carries every row (the pile row reads 12 | 12 | ⌀ 60 سم | 12 | عدد).

## Pile type (built 2026-12-31, migration 0030 must be applied to both projects)
- «الخوازيق نوعين»: `PILE_TYPES` in `calc.ts` (خوازيق خرسانية / خوازيق بنتونايت), picked with a chip group in the pile form. Same count, same cylinder volume, same unit عدد for both; only the label and the price differ. A third type is one line in `PILE_TYPES` and needs no migration: `pile_prices.pile_type` is plain text.
- The item label is the type («خوازيق بنتونايت») in the screen, the PDF row and the Excel item column, and the section summary splits its groups by type (`groupKey` = `khawaziq-<type>`).
- `pile_prices` + `pile_rates()` / `pile_rate_save()` remember the last price per pile for each type, per company, exactly like `interlock_prices` does per thickness: picking a type offers its remembered price, a price he typed is never overwritten, and the price on the line he adds is what gets stored. `src/data/rates.ts` carries `fetchPileRates` / `savePileRate`.
- Verified in Chrome: 12 piles ⌀60 at 12 m = 40.72 م³ each line; خرسانية at 4,500 + 500 = 60,000; بنتونايت at 6,000 + 500 = 78,000; section 138,000. The PDF and the sheet print both type labels and the sheet summary lists them apart.
- **Components (the price of a pile is their sum).** `PILE_PARTS` in `calc.ts` holds the components, each with a `types` array: حفر (م.ط) for both types, بنتونايت (م³) for bentonite only, شبكة حديد (خازوق) and خرسانة (أسمنت ورمل وزلط أو سن، م³) for concrete only. The line's own مصنعية stays the labour part, apart from the material, as on every other line. A part's quantity is one pile, its depth in metres, or its own cubic metres (`pilePartQty`); the pile's material price is `pileUnitPrice` = the sum, falling back to the single typed price when no part is priced. `lineMaterialCost`, `sectionSummary` and `bracketTotals` all read that figure, so the section total includes it.
- The breakdown prints as a note under the concrete section (`pileBreakdownNotes` in `model.ts`), so it appears in the PDF and in the sheet, and the line card shows «سعر الخازوق … ج.م من مكوناته».
- Verified in Chrome: bentonite 12 × ⌀60 × 12 م with drill 120/م and bentonite 350/م³ = 1,440 + 1,187.52 = 2,627.52 per pile + 500 مصنعية; concrete with drill 120/م + mesh 900/خازوق + concrete 1,800/م³ = 1,440 + 900 + 6,107.26 = 8,447.26 per pile + 500 مصنعية. Both print their type and their breakdown in the PDF and the sheet.
- **Bentonite mix ratio and the pile concrete mix.** The bentonite component carries a quantity per cubic metre of pile (م³, the same control and unit as the section's concrete mix) beside its price per م³, so the bentonite quantity and its cost follow the ratio. The concrete component of a concrete pile is a mix of its own, the same rows as the section's خلطة: `PILE_MIX_DEFAULTS` = أسمنت 400 كجم، رمل 0.40 م³، ركام 0.80 م³، مياه 0.20 م³ (w/c 0.50, 1 : 1.5 : 3 by volume, 400 kg/m³ is the pile minimum), all editable on the line and stored on it as `line.mix`. `pileMixCost` reuses `mixCost`, and the mix part is left out of the components' rate fields (it is priced by its mix).
