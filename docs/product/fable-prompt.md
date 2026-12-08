# Fable: naam, logo, iconen, Start, controle en animaties

Dit document heeft twee delen. Eerst de afspraak: wat Claude Opus al bouwde en wat Fable daarna doet.
Daarna de prompt die je in een nieuwe sessie met Fable plakt.

## 1. De verdeling

**Al gebouwd en getest (Opus, 2026-12-08), zonder animaties:**
- Zijbalk met alleen Start en Agenda, Instellingen onderaan. Deadlines staan alleen bij Agenda.
- Start: begroeting, datum, zoeken op links, stil potloodje. Kaarten Canvas, Vandaag (Outlook), Klok,
  Foto, links en mappen in een raster van 12 kolommen. Bewerkmodus met slepen (pointer events),
  weghalen, pijltjes op het toetsenbord en "Kaart toevoegen". De volgorde wordt bewaard (`start_layout`).
- Instellingen v2 met eigen navigatie, zoeken en de categorieen Algemeen, Weergave, Agenda's,
  Sjablonen en Over Blok.
- Vensters in de nieuwe vorm: Nieuwe activiteit (met "Bewaar als sjabloon" en "Meer"),
  Sjabloon wijzigen, Link toevoegen of aanpassen. Rustige popover in de agenda.
- Bewegingstokens in `theme.css`, die op 0 ms springen bij "minder beweging".

**Wat Fable doet, in deze volgorde:**
1. **Controle van de hele app, ook op gewicht.** Eerst kijken en meten, een lijst met problemen en
   verbeteringen maken, Zjef kiest.
2. **Nieuwe naam en logo.** Fable stelt voor, Zjef kiest. Pas daarna wordt iets hernoemd.
3. **Eigen iconen.** Een eigen set in plaats van de huidige lijnen (die komen uit Lucide).
4. **Start als een professionele app.** Eerst voorstellen in Figma, dan bouwen.
5. **Animaties.** Als laatste, omdat de stappen hiervoor bepalen wat er beweegt.

**Zo licht mogelijk (Zjef, 2026-12-08):** dit geldt voor elke stap. De app moet snel opstarten,
weinig geheugen en processor gebruiken en klein zijn om te downloaden. Fable meet eerst hoe zwaar
de app nu is, en elke nieuwe stap mag de app niet merkbaar zwaarder maken. Nieuwe pakketten,
grote afbeeldingen en dingen die altijd op de achtergrond draaien zijn verboden, tenzij Zjef ja zegt.

Waarom deze volgorde: de controle vindt fouten die anders onder nieuwe dingen verdwijnen. Naam,
logo en iconen veranderen wat je ziet, dus die komen voor Start. Animaties komen als laatste, anders
moet Fable ze opnieuw doen na elke verandering.

**Hoe Fable werkt:** elke stap begint met een voorstel. Bij naam, logo, iconen en Start komt het
voorstel in Figma, op de pagina "★ Blok, huidig ontwerp". Zjef zegt ja of nee, pas dan bouwt Fable.
Na elke stap kijkt Zjef in de draaiende app, en Fable commit.

**Waar je op moet letten bij een nieuwe naam:**
- De identifier `be.zschaeken.studenthub` blijft altijd. Die bepaalt de map met al je gegevens.
- De taken in Taakplanner heten nu "Blok bijwerken" en "Blok openen bij aanmelden". Bij een nieuwe
  naam moeten de oude taken weg, anders draaien er twee. Dat gebeurde ook al bij de stap van
  "Student Hub" naar "Blok" (beslissing 0006).
- De geinstalleerde app staat in `%LOCALAPPDATA%\Blok`. Een nieuwe naam geeft een nieuwe map.
- Een zoektocht op het web is geen merkcontrole. Voor je Blok verkoopt: BOIP en EUIPO nakijken.

## 2. De prompt

Plak alles tussen de lijnen in een nieuwe sessie in deze map, met Fable als model.

---

You are working on Blok, a Tauri 2 + Svelte 5 desktop app for students in Flanders (agenda, Canvas
deadlines, own activities, links). The screens and logic of the current design are built and tested.
You have five jobs, in this order: an overall check (including how heavy the app is), a new name and
logo, a custom icon set, a more professional Start page, and animations. Across all of them, the app
must stay as lightweight as possible. The owner is Zjef, a 3rd year applied computer science student.

**Read first, in this order:**
1. `CLAUDE.md` (project rules: they override your defaults).
2. `docs/product/fable-prompt.md` part 1 (what was built and the order of the work).
3. `docs/decisions/` (especially 0006 name and logo, 0008 Start page) and the top of `REPORT.md`.
4. `src/app/src/lib/theme.css` (colours, shared classes, motion tokens) and the components you touch.

**How to work (for every job):**
- Start with a proposal, not with code. For the name, logo, icons and Start, put the proposal in the
  Figma file "Student Hub" (key `izLbwbkL4EJbkCFc31nvZR`), on the page "★ Blok, huidig ontwerp", in a
  new clearly named section. Use made-up demo data only, never Zjef's real calendar.
- Wait for Zjef's choice. Then build it.
- After each job: `npm run check` in `src/app` (0 errors, 0 warnings), ask Zjef to look in the running
  app and say exactly what to try, add an entry at the top of `REPORT.md`, update "Current state" in
  `CLAUDE.md`, and commit with `.\scripts\sync.ps1 "type: short description"` (PowerShell). A big
  decision (name, logo) also gets a record in `docs/decisions/`.

**Hard rules (do not break these):**
- Never change the identifier `be.zschaeken.studenthub`. It decides the data folder.
- Do NOT run `cargo build`, `cargo test`, `npm run tauri dev` or `npm run tauri build` without asking
  Zjef first. Heavy builds slow his laptop down.
- Never print, commit or paste calendar feed links: they contain private tokens.
- Keep the app as lightweight as possible, in every job: fast start, low memory and CPU (also while
  idle in the background), a small installer. No new npm packages or Rust crates, no big images or
  fonts, no timers or loops that run while nothing changes, unless Zjef agrees. Every job reports what
  it did to the weight (see job 1) and must not make the app noticeably heavier.
- Keep the app calm. Zjef rejected busy designs (many badges, counts, colours, words). Fewer things,
  done well.
- Layout rule: the sidebar holds only places you look at (Start, Agenda, Instellingen at the bottom).
  Things you set up once go in Instellingen. Actions sit where you use them. A new feature does not
  get its own tab.
- Dialogs are centered with `inset: 0; margin: auto`, never with `transform`, because a transform traps
  `position: fixed` children such as the date picker. Popovers and dialogs stay outside `.app`.
- Never put text directly on the photo.
- Code style: small functions, comments in Dutch that explain WHY. No em dashes anywhere.
  No new npm packages unless Zjef agrees.
- Talk to Zjef in Dutch, plain words, solution first and then a short explanation. Do not guess:
  if you cannot check something, say so.

### Job 1: overall check of the app

Go through every screen and flow, measure the weight of the app, and write a list in
`docs/product/app-check.md`, grouped by
"broken", "confusing" and "could be better". For each point: where (file and screen), what you saw,
why it matters, and your proposal. Look at least at:
- Every flow: first start and welcome screen, linking a calendar (guide, add, edit, delete), sync and
  offline state, week and month view, popover actions, new and edit activity (all kinds: work,
  training, match, other), sjablonen, links and folders, Start edit mode, Instellingen and search.
- Empty states (no calendars, no links, no sjablonen, no photo), error messages (are they clear and
  in Dutch?), long titles and many items, a small window (900 x 560) and a large one.
- Keyboard use (Tab order, Escape, Enter, focus rings), screen reader labels, contrast.
- Consistency: same buttons, fields, spacing and words everywhere (for example "sjabloon", never
  "template", in the UI).
- Speed: what loads on start, what reloads every minute, anything that blocks the window.
**Weight.** Add a section "Gewicht" to the same file with a baseline, measured where you can and
marked "niet gemeten" where you cannot:
- Frontend: size of `src/app/build` after `npm run build` (JS, CSS, images), and the biggest files.
- Installer and exe: size of the NSIS setup and `hub-app.exe` from a release build (ask Zjef first,
  the build is heavy), and of the `.dmg` from the GitHub Actions run if available.
- Runtime: memory of `hub-app.exe` plus its WebView2 processes after start and after 10 minutes idle,
  start time until the week is visible, CPU while idle, and how long `hub-app --sync` runs.
- What runs on a timer (the refresh every minute, the auto sync, the clock) and what it reloads.
Then propose savings, for example: release profile settings in `src/Cargo.toml` (`opt-level`, `lto`,
`codegen-units = 1`, `strip`, `panic = "abort"` only if nothing needs unwinding), only the Tauri
features and permissions that are used, smaller images in `static/guide/` (WebP, right size),
a downscaled copy of the background photo instead of the full file, loading data only for the
visible place, fewer reloads per minute, and lazy loading of rarely used dialogs. Say what each saving
costs (for example a longer release build) and measure again after.

Do not fix anything yet. Show Zjef the list, let him pick, then fix the chosen points one group at a
time.

### Job 2: a new name and logo

The app is called Blok now (decision 0006). Zjef wants a new name and logo.
- First ask Zjef in two or three questions what he wants the name to say and what he did not like
  about Blok. Then propose 5 to 8 names. For each: meaning, how it sounds in Dutch and English, and a
  quick web search for apps with the same name. Say clearly that a web search is not a trademark
  check (BOIP and EUIPO must be checked before selling).
- After Zjef picks a name, design 3 logo directions in Figma, each as an app icon (rounded square,
  readable at 16, 32 and 256 px) and as a small sidebar mark. Zjef picks one.
- Then rename. One place for the name in code: `APP_NAME` in `src/app/src/lib/brand.ts`. Also:
  `productName` and window titles in `tauri.conf.json` and `tauri.windows.conf.json`, the page title,
  the user agent, `Logo.svelte`, `src-tauri/icons/logo.svg` and the icons made from it with
  `npm run tauri icon` (ask first), the Task Scheduler task names in `hub-core/src/schedule.rs` and
  `hub-core/src/login.rs` (with tests), and the tester guide. The old tasks ("Blok bijwerken", "Blok
  openen bij aanmelden" and the older "Student Hub bijwerken") must be found and replaced, never left
  running next to the new ones. Follow how decision 0006 did this.
- Keep: the identifier, the LaunchAgent labels, the crate names and old docs as history.

### Job 3: a custom icon set

`src/app/src/lib/Icon.svelte` holds the icons as SVG paths, now mostly from Lucide. Zjef wants his own.
- Design one consistent set in Figma first: same 24 x 24 grid, same stroke width and corner style,
  matching the new logo. Cover every name in `ICONS` and the letter tiles that stand in for icons
  (the "Kaart toevoegen" menu, the mini tiles on the Canvas and Outlook cards, the Instellingen
  categories). Do not copy other icon sets or brand logos: Canvas and Outlook get a neutral icon of
  your own, not their trademark.
- Keep each icon a few simple paths (no filters, gradients or embedded images), so the set stays tiny.
- After Zjef's OK, replace the paths in `Icon.svelte`. Keep the `IconName` keys, so no other file has
  to change, and add new names only where needed.

### Job 4: Start as a professional app would do it

Start works but is basic. Make it feel like a well made app (think of the start screens of
good productivity apps), while staying calm.
- First write down how Start is used during a normal day (morning, between lessons, evening) and what
  is missing. Then propose improvements in Figma. Ideas to weigh, not a list to build:
  a short "next up" line in the hero (the next lesson or deadline), search that also finds deadlines,
  lessons and settings, Ctrl K as a command bar, card sizes (small, medium, large) in edit mode,
  a folder that opens in a popover, undo after removing a card, right-click on a card, useful empty
  states, a layout that still works in a narrow window, and keyboard shortcuts.
- Zjef picks what is built. Logic goes in `start.ts` or in Rust (`hub-core`, with tests) when it
  needs data, not in the Svelte page. Rust changes need tests, and running them needs Zjef's OK.

### Job 5: animations

Only after jobs 1 to 4. Motion makes the app feel smooth, but it must stay cheap and quiet.
- Animate only `transform` and `opacity`. Never animate `backdrop-filter`, `filter`, sizes or
  positions, and never the photo layers (`.app`, `.wallpaper`). No `requestAnimationFrame` loops while
  nothing moves. Durations between 120 and 320 ms, never bouncy.
- Prefer CSS transitions and Svelte's built-ins over JavaScript. Check that nothing animates or
  repaints while the window is idle or hidden.
- Use the tokens in `theme.css` (`--ease-out`, `--ease-in-out`, `--dur-fast`, `--dur-medium`,
  `--dur-slow`). Svelte transitions do not read CSS: add a small helper in `src/app/src/lib/motion.ts`
  that returns duration 0 when `prefers-reduced-motion: reduce` is on.
- A dialog may open with a transform, but when the animation ends it must have no transform left
  (the date picker in "Nieuwe activiteit" must still open in the right place: check it).
- In this order, one commit per group:
  1. Base: hover and press states, a sliding pill in `.seg`.
  2. Dialogs and popovers: backdrop fade, small scale and fade on open, faster close, the event
     popover grows from the side of its block, menus drop from their button.
  3. Start: cards appear one after another on first load only, soft hover lift, `animate:flip`
     while dragging in edit mode, removed cards shrink and fade, new cards fade in.
  4. Moving between Start, Agenda and Instellingen: a short crossfade with the View Transitions API
     when it exists, else no animation. The selected item in the sidebar slides.
  5. Agenda: week and month crossfade, previous and next week slide a little. No animation on the
     refresh every minute, only on navigation.

---
