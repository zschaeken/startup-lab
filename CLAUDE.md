# CLAUDE.md

Guide for any AI assistant working in this repo. Read this file fully before you do anything.

## Project
- Name: startup-lab (working name, can change)
- Owner: Zjef Schaeken
- Phase: 1, MVP. Idea chosen: F, student hub desktop app. Product name **Onefold** since 2026-12-08 (decision 0009). Earlier names: "Student Hub" (working name) and "Blok" (decision 0006). Older lines below still say Blok: read that as the same app.
- Repo: https://github.com/zschaeken/startup-lab (public, so never commit secrets)

## Current state
<!-- AI: keep this section short and current. Rewrite it, don't append. -->
- Folder structure and core docs are set up.
- Round 1 ideas (10, no proof) were rejected by Zjef.
- Round 2: 3 evidence-based ideas (A, B, C), but they did not match Zjef's interests.
- Round 3: ideas D (AI compliance check for Flemish creators) and E (student income limits overview), filtered on founder fit. All in `docs/brainstorm/ideas.md`, sources in `docs/brainstorm/research-2026-12.md`.
- Own idea F (Zjef): desktop app that combines agendas, Canvas tasks, student job, side business tasks and saved web pages. Zjef likes this one most so far.
- Foundation draft for F: `docs/product/hub-foundation.md` (MVP, future upgrades, stack decisions, open questions).
- Stack decisions answered: desktop only (Windows), local data, no accounts in MVP, offline with clear status per source, not running all day, license later.
- Sources: Canvas ICS feed and Outlook published ICS feed (both tested), manual entries through activity templates (Randstad, sports).
- Stack accepted (decision 0002). Project skeleton is in `src/`: workspace, `hub-core` with ICS line unfolding and Windows time zone mapping (with tests), `hub-sync` stub, Tauri + Svelte app from the template. Not compiled yet.
- The published Outlook link works when `calendar.html` is replaced by `calendar.ics` (tested: 360 events, about 2 seconds).
- MVP step 1 done: tests pass, hub-sync runs, the Tauri window opens. First full build took about 3 minutes on battery. Later builds are seconds.
- MVP plan (see table in `docs/product/hub-foundation.md`): 4 week view plain, 5 Figma round 1 (week view), 6 Outlook details, 7 activity templates, 8 Figma round 2 (template screens), 9 hourly sync (Task Scheduler on Windows, launchd on macOS), 10 Mac build via GitHub Actions and test by a Mac tester at the same school.
- Figma connector works. Zjef's own Figma team is on the Education plan since 2026-12-08; the Student Hub Figma file goes there (not in a course team). Team verified, Zjef is admin. The connector shows seat "View", but creating and editing files works (checked 2026-12-08).
- MVP step 2 done: settings file at `%APPDATA%\be.zschaeken.studenthub\settings.toml`, created on first `hub-sync` run. Always print feed links through `settings::redact_url`.
- Gotcha: the Claude desktop app is an MSIX package. Files that commands started from Claude create in `%APPDATA%` land in `%LOCALAPPDATA%\Packages\Claude_pzs8sxrjxfjjc\LocalCache\Roaming\` and are invisible to Notepad, Task Scheduler and Zjef's own terminal. Create the real settings file from a normal Windows Terminal outside Claude.
- MVP step 3 done: `hub-sync` fetches Canvas and Outlook feeds and stores them in `%LOCALAPPDATA%\be.zschaeken.studenthub\hub.db`. Zjef's real settings file is readable from Claude (writes are not: never write to it from Claude). The database written from Claude lands in the hidden MSIX folder, which is fine for testing.
- UI workflow: Zjef designs in Figma, Claude implements in Svelte. Build a plain working screen first, apply the Figma design after.
- MVP step 4 done (2026-12-08): plain week view in the Tauri app (`load_week`, `load_overview`, `sync_now` commands), status line per feed, auto sync on open when the last attempt is older than 15 min. File locations come from `hub-core/src/paths.rs` (Windows and macOS). Logic for weeks and status texts lives in `hub-core` (`week.rs`, `status.rs`) with tests, the Svelte page only formats dates.
- MVP step 5 in progress (2026-12-08): iOS-style week and month view (with a Week/Maand switch) in Figma file "Student Hub" (key `izLbwbkL4EJbkCFc31nvZR`, page "Week view"), with variables (Light/Dark), text styles and components. Editing works despite the "View" seat. Use Inter in Figma: SF Pro is listed but missing when rendered (and Apple-only by licence). Figma gets made-up demo data only.
- Figma round 2 (2026-12-08, page "Round 2"): week view v2 with time grid, deadline strip and sidebar, popover with a course colour picker (8 colours, chosen by the user), links dashboard. Details and open points in `docs/product/hub-foundation.md`.
- Round 2 built in Svelte (2026-12-08): sidebar, week time grid, month view, popover with colour picker, links dashboard. Colours and links are stored in the local database (schema version 2). Tests (76) and clippy pass; the app itself is not checked with real data yet.
- First app check by Zjef done (2026-12-08): deadlines moved to the sidebar, weekend only when planned, popover with course label, Canvas titles split by `hub-core/src/titles.rs`, window 720 px high so it fits above the taskbar.
- Computer use can see the running dev app when you request access to "hub-app.exe" (the name "Student Hub" is not found). Do not call `open_application` on it while it runs: that starts a second copy. Take a screenshot instead.
- The app is light by default, also when Windows is dark (Zjef's choice). Dark mode only comes back as a setting.
- Sidebar simplified (2026-12-08): one status line at the bottom instead of a source list, deadlines grouped per day and following the agenda week, flags in the week view day headers.
- MVP step 7 built (2026-12-08): templates (work, training, match, other) and own activities in `hub-core/src/activities.rs`, schema version 3 (`templates`, `activities`). Templates page, "Nieuwe activiteit" window (+, N, double-click in the grid), edit and delete in the popover. Own Dutch date picker (Monday first) and "Voorrang geven" for overlapping events (schema version 4, table `priorities`), "Gaat niet door" for cancelled lessons (schema version 5, table `cancellations`). Tests (112) and clippy pass, checked in the running app.
- MVP step 6 built (2026-12-08): Outlook lessons get a clean title and Type, Locatie and Docent rows (`titles::lesson_details`), codes removed everywhere in lesson titles (`titles::clean_lesson_title`). Tests (115) and clippy pass, checked in the running app.
- MVP step 8 started (2026-12-08): page "Round 3: templates" in the Figma file shows the built template screens, activity windows and activity popovers as a starting point. Waiting for Zjef's design, then Claude applies it in Svelte. No break field anymore (Zjef's choice). Step 8b built (2026-12-08): Instellingen page with an own photo as glass background (decision 0004, Figma page "Round 3b: instellingen en glas"), schema version 6 (table `preferences`). Big surfaces use `--bg-panel` and `--panel-blur` (glass with a photo), popovers and dialogs keep `--bg-card`. The glass has the Windows Acrylic look (Zjef's choice), with fixed layers and no slider: one acrylic layer on `.app` (`--bg-material`, noise plus tint, the only blur), the sidebar transparent on it, `main` on `--bg-content` with a rounded corner, cards on `--bg-panel`. Two fixed photo styles, Zacht (default) and Duidelijk (`data-photo-style="clear"`, less blur and less white), stored as `photo_style` in table `preferences`. Never put text directly on the photo. `--bg-material` holds two layers, so use it with `background:`, never `background-color:`. `backdrop-filter` on `.app` traps `position: fixed` children, so popovers and dialogs stay outside `.app`.
- MVP step 9 built and checked on Windows (2026-12-08): the app itself syncs with `hub-app --sync` (decision 0005). Switch "Op de achtergrond bijwerken" in Instellingen registers (interval = `sync_interval_minutes` from settings.toml) Task Scheduler task "Student Hub bijwerken" (Windows) or LaunchAgent `be.zschaeken.studenthub.sync` (macOS), code in `hub-core/src/schedule.rs`. `hub-sync` is a developer tool now. Turning the switch on from a dev build creates a real task that points to `target\debug\hub-app.exe`: ask Zjef first and turn it off after testing.
- MVP step 10 build ready (2026-12-08): GitHub Actions workflow `mac-build.yml` runs hub-core tests and clippy on macOS and builds a universal .dmg (ad-hoc signed, not notarized) as a run artifact. Nothing is published. Tester guide in Dutch: `docs/product/mac-tester-guide.md`. Only step 8 (Zjef's Figma design for the template screens) is left before the Mac tester gets the app.

- Blok rename, title bar and link logos (2026-12-08): own acrylic title bar on Windows (`TitleBar.svelte`, `tauri.windows.conf.json` with `decorations: false`), new logo (`Logo.svelte`, `src-tauri/icons/logo.svg`, icons made with `npm run tauri icon`, android and ios folders removed). Links get the website logo automatically (`hub-core/src/favicon.rs`, command `fetch_link_icons`, schema version 7 with `icon`, `icon_type`, `icon_checked` on `links`). Task Scheduler task is now "Blok bijwerken". Checked in the running app.

- Blok is installed on Zjef's laptop (2026-12-08): `%LOCALAPPDATA%\Blok\hub-app.exe`, desktop shortcut, task "Blok bijwerken" points there. Dev builds do not touch the task on start. To update the installed app: build with `npm run tauri build -- --bundles nsis` (ask first, heavy) and start the setup through `explorer.exe`, never directly from Claude (MSIX would hide the install). Never call `open_application` on an installer: it starts a second copy.
- Figma round 4 (2026-12-08, page "Round 4: agenda's koppelen"): guide windows with blurred real screenshots for Canvas and Outlook, Instellingen "Agenda's" card, add and edit dialogs, first-start screen. Built in the app (2026-12-08).
- Figma round 5 (2026-12-08, page "Round 5: links", frame "Links v3 (light)"): Links page redesign with favourite tiles, big search, group filter pills, group cards. Zjef found it too plain. Replaced by "Hub v4 (light)" on the same page: the Links page becomes the start page "Start" with a Vandaag card, a bento grid of colourful favourite cards and group folders, all glass cards over the photo or gradient. Animations come later (Fable). v4 got live Canvas and Outlook cards, a clock card, a photo card, a subtle pencil button and a frame "Hub v4, bewerkmodus" (drag and drop, panel "Kaart toevoegen"). Zjef found v4 too busy, so "Hub v5 (rustig)" is the calm version (fewer words, no badges, no counts). Zjef approved v5. "Hub v5, bewerkmodus" is the calm edit mode. The start page must be customizable by drag and drop in an edit mode behind a subtle button.
- Figma round 6 (2026-12-08, page "Round 6: sjablonen"): no Templates tab anymore. Templates are called "sjablonen" in the UI. You make one with "Bewaar als sjabloon" in Nieuwe activiteit, and manage them in the Instellingen card "Sjablonen" (dialog "Sjabloon wijzigen"). This replaces MVP step 8 (no separate template page design). Next: build round 5 v5 and round 6 in Svelte.
- Layout rule (Zjef, 2026-12-08): the sidebar holds only places you look at (Start, Agenda, Instellingen at the bottom). Things you set up once go in Instellingen. Actions sit where you use them (+ button, popover, edit mode). Later Ctrl K can run commands. Never give a new feature its own tab by default.
- Figma round 7 (2026-12-08, page "Round 7: instellingen", frames "Instellingen v2, ..."): Instellingen gets its own navigation in place of the app sidebar ("‹ Terug", search field, categories Algemeen, Weergave, Agenda's, Sjablonen, and "Over Blok" at the bottom). Each category is a grouped list of rows with a title, a grey hint and a control on the right. The Instellingen card from round 6 is replaced by the Sjablonen category. A new setting goes in an existing category as a row, and a new category only when no category fits.
- Figma file cleaned up (2026-12-08): the first page "★ Blok, huidig ontwerp" is the only source of truth, with sections 1. Start, 2. Agenda, 3. Activiteiten en sjablonen, 4. Agenda's koppelen, 5. Instellingen. All other pages are "Archief · Round N: ..." (old versions and the components). Put new screens on the current page in the right section, and archive a replaced version instead of deleting it.
- Switch "Blok openen als je je aanmeldt" (2026-12-08, card Opstarten in Instellingen, off by default): `hub-core/src/login.rs`, Task Scheduler task "Blok openen bij aanmelden" (Windows) or LaunchAgent `be.zschaeken.studenthub.open` (macOS, written but not loaded). Shared task helpers in `hub-core/src/tasks.rs`. Turning it on from a dev build creates a real logon task to `target\debug\hub-app.exe`: ask Zjef first and turn it off after testing.
- Agenda's koppelen built (2026-12-08, decision 0007): links live in table `feeds` (schema version 8), not in `settings.toml` anymore (that file only keeps `sync_interval_minutes`, old links are imported once). Checks in `hub-core/src/feeds.rs`. Instellingen card "Agenda's", `GuideDialog.svelte` (guide texts and markings in `lib/guide.ts`, images in `static/guide/`), `FeedDialog.svelte`, `WelcomeScreen.svelte` (first start, preference `onboarding_done`). The window never gets the full link, only `url_hint`, except through `load_feed_url` ("Toon"). svelte-check and the Mac build pass (152 tests, clippy). Checked in the dev app: card, add window, Outlook guide, link error. Not yet: Canvas guide, edit window, welcome screen, real add. The installed app does not have it yet.

- Current design built in Svelte (2026-12-08, decision 0008), no animations yet: sidebar Start and Agenda, Start page (`StartPage.svelte`, layout helper `start.ts`, cards saved as JSON preference `start_layout`), Instellingen v2 with own navigation and search, `LinkDialog`, `TemplateDialog`, calm `ActivityDialog` and `EventPopover`. Pages Links and Templates are removed. Shared button, field and dialog classes live in `theme.css` (`.btn`, `.input`, `.seg`, `.switch`, `.dialog`, `.form-row`, `.dots`). svelte-check passes.
- Dragging cards on Start uses pointer events (`pointerdown` on the card, `pointermove`/`pointerup` on the window), not HTML drag and drop: that did not start in the Windows WebView. No Tauri setting needed. Computer use can test it with `left_click_drag` (separate mouse down and move steps do not drag).
- Checked in the dev app on Windows (2026-12-08): Start, edit mode (drag, Kaart toevoegen, link edit), Instellingen v2 and search, sjabloon window, Nieuwe activiteit with "Bewaar als sjabloon", popover and delete. 158 tests and clippy pass.
- Next work is for Fable (prompt and rules in `docs/product/fable-prompt.md`), in this order: overall app check with a weight baseline, new name and logo (Zjef picks, identifier stays, old Task Scheduler tasks must be replaced), own icon set, a more professional Start page (proposals in Figma first), then animations (only transform and opacity, never the blurred layers, respect reduced motion).
- Fable job 1 done (2026-12-08): `docs/product/app-check.md` holds the app check (16 broken, 13 confusing, 10 improvements), the weight baseline, and at the bottom "Stand na de fixes" with what was fixed and what was not. Zjef chose to fix everything, one commit per group (A, B, C, G, D, F, H, part of E, Rust). 159 tests and clippy pass, svelte-check passes. Checked in the browser with demo data only: Zjef still has to try the real app (list in the same section). Left for later: CSP and the release measurements (with the build of job 2), V3 and V10 (job 4), V5 and V12 (job 3), old names in `package.json` (job 2). Next: job 2, name and logo.
- Fable job 2 done in the code (2026-12-08, decision 0009): the app is called **Onefold** (one word). Logo: the number 1 made from one folded strip of white paper, drawn like origami, on a yellow to orange tile (Figma "Logo Onefold / L3"), in `Logo.svelte` and `src-tauri/icons/logo.svg`, icons regenerated. Renamed: `APP_NAME`, `productName`, window and page titles, user agent, npm package (`onefold`), workflow artifact (`onefold-mac`), preview config (`onefold-frontend`), tester guide. Task Scheduler tasks are now "Onefold bijwerken" and "Onefold openen bij aanmelden". The old names (`LEGACY_TASK_NAMES` in `schedule.rs`, `LEGACY_LOGIN_TASK_NAME` in `login.rs`) count as on and are replaced at the next start of the installed app. svelte-check passes and the sidebar was checked in the browser with demo data. 160 tests and clippy pass on Windows after the rename. The real replacement of the old tasks is not seen yet: that needs an installed release build. The installed app on Zjef's laptop is still the old Blok build in `%LOCALAPPDATA%\Blok`: a new installer goes to `%LOCALAPPDATA%\Onefold`, and the old one must be removed by hand without ticking "delete the application data" (same data folder). Figma: the current design page is now "★ Onefold, huidig ontwerp", section "6. Naam en logo: Onefold (gekozen: L3)" holds all logo directions (component "Logo Onefold / L3" is the chosen one). The screens in Figma still show the old Blok logo drawing. The first pick was D2 (yellow and orange 1 on a dark tile), but Zjef found a dark tile odd in a light app and picked L3 from Figma row "Ronde 4" (L1 white tile, L2 cream tile, L3 orange tile with a white 1): the logo tile must be light. The app accent colour is still blue: whether it follows the logo is an open choice. The web search for the name is not a trademark check: BOIP and EUIPO before selling. Still open from job 1 for the release build: CSP (B6), release measurements, G9, G10. Next: job 3, own icon set.
- Rules that came out of the fixes (2026-12-08):
  - Every window and popover uses `use:modal={onclose}` from `lib/modal.ts` (focus, Tab, Escape, `inert` on `.app`). Do not add an own Escape handler. A window with text fields keeps `touched` so a click next to it does not throw input away.
  - Page errors go through `call()` or `report(source, err)` in `+page.svelte`. They stay until that source works again or the user closes them. Error text for the user always through `sentence()` from `format.ts`.
  - Weeks come from `loadWeek(offset)` (a cache). After anything that changes the agenda call `agendaChanged()`, not `reloadAgenda()`.
  - Words in the UI: "bijwerken" (never "sync"), "aanpassen" (never "wijzigen"). Windows use the shared classes from `theme.css`, no own copies.
  - Small blue text uses `--accent-text`, placeholders `--placeholder` (contrast 4.5:1).
  - At most 5 favourites in the sidebar (`MAX_FAVORITES`, Zjef's choice).
  - A background photo always goes through `shrinkPhoto` (`lib/photo.ts`, JPEG of at most 1920 px). Guide pictures are WebP.
  - New Tauri commands get `#[tauri::command(async)]` so they do not run on the main thread, unless they borrow from the request.
  - On Windows `npm run tauri build` only makes the NSIS installer (`tauri.windows.conf.json`).
- Checking screens without a Rust build: `npm run dev` in `src/app` (or the preview "onefold-frontend" from `.claude/launch.json`) and open `http://localhost:1420/?demo=full` in a normal browser. Without Tauri the app loads made-up demo data from `src/app/src/lib/dev/mock.ts` (scenarios: full, late, many, empty, welcome, failed, syncfail, savefail). Dev only: `+layout.ts` loads it behind `import.meta.env.DEV`, so it is not in the build. Good for layout, sizes and empty states. It does not show the real title bar buttons working, the photo with glass or real data. A new Tauri command needs a line in `mock.ts`.
- Lightweight rule (Zjef, 2026-12-08): keep the app as light as possible in every change. Fast start, low memory and CPU (also idle), small installer. No new npm packages or crates, big images or always-running timers without Zjef's OK.

## Founder fit (Zjef's answers, 2026-12-07)
- Interests: AI and automation, content and creators, students and young people, small businesses.
- Customer: no preference (B2B or B2C).
- Goal: portfolio and learning, possibly side income while studying. So: small, uses AI, buildable alone next to school.

## Privacy rules for the hub
- Calendar feed links (Canvas, Outlook) contain private tokens. Never commit them, never paste them in issues or docs. `*.ics` is ignored by git.
- Real user data (Zjef's calendar, shifts) stays local. Use made-up test data in tests and examples.

## Research rules
- Every idea needs proof of a real problem (law, survey, official numbers, study) with a source link.
- Reddit and X are not readable by the AI tools (search and built-in browser both blocked). Do not claim Reddit evidence. Zjef can paste threads himself.
- Do not use "validated ideas" blog lists as proof: their scores cannot be checked.

## Rules after EVERY change
1. Add an entry at the top of the log in `REPORT.md` (date, what, why, files).
2. Update "Current state" above if the state changed. Add new rules or decisions below if any were made.
3. Big decision (tech stack, target customer, pricing)? Add a record in `docs/decisions/` (copy `0000-template.md`).
4. Commit and push: `.\scripts\sync.ps1 "message"`. The pre-commit hook blocks commits without a staged `REPORT.md`.

## Conventions
- Commit messages: `type: short description` with type = feat, fix, docs, chore, refactor, test.
- Code: simple and readable, small functions, comments explain WHY.
- No em dashes in texts. Plain words.
- Secrets go in `.env` (ignored by git). Only `.env.example` with fake values is committed.

## Tech stack
Accepted in `docs/decisions/0002-desktop-stack.md`. Code lives in `src/` (see `src/README.md`).
- `src/crates/hub-core`: Rust library, shared logic (feeds, templates, SQLite).
- `src/crates/hub-sync`: developer tool that syncs once and explains it in the console. The hourly sync is `hub-app --sync` (decision 0005).
- `src/app`: Tauri 2 window, Svelte 5 + SvelteKit 3 + TypeScript. SvelteKit 3 has no `svelte.config.js`: its config lives in the `sveltekit()` plugin in `vite.config.js`.
- Never center a dialog with `transform`: it traps `position: fixed` children (like the date picker) inside it. Use `inset: 0; margin: auto`.
- SvelteKit 3 removed `$lib`. Import shared code as `#lib/...` (set in `package.json` "imports") and write the `.ts` extension yourself, for example `#lib/format.ts`.
- Cargo workspace root: `src/Cargo.toml`.
- Show the app name through `APP_NAME` in `src/app/src/lib/brand.ts`, never typed out. Never change the identifier `be.zschaeken.studenthub`: it decides the data folder.
- Favicons: only ever request the site root (`favicon::site_root`), never the full link. Links can hold tokens.
- Windows-only window settings go in `tauri.windows.conf.json` (Tauri merges it, arrays are replaced whole).
- Zjef's laptop throttles under heavy CPU load. Rust builds are heavy: ask Zjef before running `cargo build`, `cargo test` or `npm run tauri dev`.

## Decisions so far
- 0001: Use a REPORT.md log and decision records to keep context for humans and AI.
- 0002: Desktop stack: Rust core, hourly `hub-sync` via Task Scheduler, Tauri 2 + Svelte window, SQLite.
- 0003: Also support macOS (Windows stays main). Cross-platform paths in step 4, launchd in step 9, Mac build via GitHub Actions in step 10, no notarization. The Mac tester gets the app only when the MVP is complete.
- 0004: Glass background = own photo plus CSS `backdrop-filter`, not the system effect (Mica or Liquid Glass). Default stays Effen.
- 0005: The app itself is the background sync (`--sync`), switched on in Instellingen, off by default. Replaces the separate `hub-sync` program from 0002.
- 0006: The app is called Blok, logo of week blocks. The identifier `be.zschaeken.studenthub` stays (data folder). Check BOIP and EUIPO before selling.
- 0007: Agenda links live in the database and are managed in the app (Instellingen > Agenda's, guide, welcome screen). `settings.toml` only keeps the sync interval.
- 0008: Start page replaces the Links and Templates pages. Sjablonen are managed in Instellingen, the Start layout is a JSON preference, Instellingen has its own navigation with search.
- 0009: The app is called Onefold, logo of a folded 1 (origami). Replaces the name and logo of 0006. The identifier stays. Old Task Scheduler tasks are replaced at the next start. Check BOIP and EUIPO before selling.
