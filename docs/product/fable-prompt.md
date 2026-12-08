# Fable: animaties en vloeiendheid voor Blok

Dit document heeft twee delen. Eerst de afspraak: wat Claude Opus al bouwde en wat Fable daarna doet.
Daarna de prompt die je in een nieuwe sessie met Fable plakt.

## 1. De verdeling

**Al gebouwd (Opus, 2026-12-08), zonder animaties:**
- Zijbalk met alleen Start en Agenda, Instellingen onderaan. Deadlines staan alleen bij Agenda.
- Start: begroeting, datum, zoeken op links, stil potloodje. Kaarten Canvas, Vandaag (Outlook), Klok,
  Foto, links en mappen in een raster van 12 kolommen. Bewerkmodus met slepen, weghalen (min-knopje),
  pijltjes op het toetsenbord en "Kaart toevoegen". De volgorde wordt bewaard (`start_layout`).
- Instellingen v2 met eigen navigatie, zoeken en de categorieen Algemeen, Weergave, Agenda's,
  Sjablonen en Over Blok.
- Vensters in de nieuwe vorm: Nieuwe activiteit (met "Bewaar als sjabloon" en "Meer"),
  Sjabloon wijzigen, Link toevoegen of aanpassen.
- Rustige popover in de agenda.
- Bewegingstokens in `theme.css` (`--ease-out`, `--ease-in-out`, `--dur-fast`, `--dur-medium`,
  `--dur-slow`), die op 0 ms springen bij "minder beweging".

**Fable doet daarna alleen beweging.** Geen nieuwe functies, geen andere layout, niets in Rust.
Waarom zo: als een animatie iets breekt, weet je meteen waar het zit. En de logica is dan al getest
voor Fable begint.

**Volgorde:**
1. Eerst test Zjef de build van Opus in de app (`cargo test`, `npm run tauri dev`).
2. Daarna een nieuwe sessie in deze map, met Fable als model (modelkeuze in de app), en de prompt hieronder.
3. Fable werkt in kleine stappen. Na elke stap kijkt Zjef in de draaiende app.

**Wat Fable moet laten:** de wazige lagen (`.app` met `backdrop-filter`, `.wallpaper`) nooit animeren.
Die zijn zwaar voor de laptop, die vertraagt onder hoge belasting.

## 2. De prompt

Plak alles tussen de lijnen in de nieuwe sessie.

---

You are adding motion to Blok, a Tauri 2 + Svelte 5 desktop app (student hub: agenda, Canvas deadlines,
links). The screens and logic are finished and tested. Your job is ONLY animation and smoothness.

**Read first, in this order:**
1. `CLAUDE.md` (project rules: they override your defaults).
2. `docs/product/fable-prompt.md` part 1 (what was built and why you only do motion).
3. `src/app/src/lib/theme.css`: the motion tokens `--ease-out`, `--ease-in-out`, `--dur-fast`,
   `--dur-medium`, `--dur-slow` and the reduced-motion block. Use these tokens everywhere.
4. The components you touch: `StartPage.svelte`, `start.ts`, `Sidebar.svelte`, `SettingsPage.svelte`,
   `EventPopover.svelte`, `ActivityDialog.svelte`, `TemplateDialog.svelte`, `LinkDialog.svelte`,
   `FeedDialog.svelte`, `GuideDialog.svelte`, `WeekGrid.svelte`, `MonthGrid.svelte`, `routes/+page.svelte`.

**Hard rules (do not break these):**
- Animate only `transform` and `opacity`. Never animate `backdrop-filter`, `filter`, `width`,
  `height`, `top`/`left` or the photo layers (`.app`, `.wallpaper`). The owner's laptop throttles under
  load, so motion must stay cheap. No `requestAnimationFrame` loops that run while nothing moves.
- No new npm packages. Use Svelte's built-ins (`svelte/transition`, `svelte/animate`, `svelte/motion`)
  and plain CSS.
- `prefers-reduced-motion: reduce` must turn every animation off or make it instant. The CSS tokens
  already go to 0 ms. Svelte transitions do not read CSS: give them a duration helper that returns 0
  when reduced motion is on, in one shared file (for example `src/app/src/lib/motion.ts`).
- Dialogs are centered with `inset: 0; margin: auto`, never with `transform`, because a transform traps
  `position: fixed` children such as the date picker in "Nieuwe activiteit". An open animation may use
  `transform`, but when it ends the dialog must have no transform left. Check that the date picker
  still opens in the right place after your change.
- `backdrop-filter` on `.app` traps fixed children, so popovers and dialogs stay outside `.app`.
  Do not move them inside.
- Do not change behaviour, data, texts, Rust code, the layout or the design. If you think something
  should change beyond motion, write it down as a suggestion instead of doing it.
- Keep the app calm. The owner rejected busy designs. Movement should feel quiet and quick
  (120 to 320 ms), never bouncy or showy.
- Code style: small functions, comments in Dutch that explain WHY. No em dashes anywhere.
- Do NOT run `cargo build`, `cargo test` or `npm run tauri dev` without asking the owner first
  (heavy builds slow the laptop down). `npm run check` (svelte-check) is fine and must pass with
  0 errors and 0 warnings.

**What to animate, in this order (one commit per group):**
1. **Base.** Tune the tokens in `theme.css` if needed and add `motion.ts` with the reduced-motion
   helper. Buttons and rows get a quick hover and press state (opacity or a 1 to 2 px lift).
   The segmented controls (`.seg`) get a sliding selected pill. The switch already slides: keep it.
2. **Dialogs and popovers.** The backdrop fades. Dialogs open with a small scale (about 0.97 to 1)
   plus fade and close faster than they open. The event popover grows from the side of the block it
   points at (set `transform-origin` from its position). Menus ("Meer", "Kaart toevoegen", search
   results on Start) drop in from their button.
3. **Start.** Cards appear one after another on first load (short stagger, only once per app start).
   A soft hover lift on cards. In edit mode: cards reorder with `animate:flip` while dragging, a card
   that is removed shrinks and fades, a new card fades in. An optional, very small wiggle in edit mode
   (off with reduced motion). The clock card may get a smooth minute change.
4. **Moving between places.** Start, Agenda and Instellingen change with a short crossfade. Use the
   View Transitions API (`document.startViewTransition`) when it exists and fall back to no animation.
   The selected item in the sidebar and in the Instellingen navigation slides to its new place.
   In Instellingen the content crossfades between categories, and search results fade in.
5. **Agenda.** Week to month and back crossfades. The previous and next week slide a little in the
   direction you go. Event blocks and deadlines do not animate on every refresh (the app reloads
   data every minute): only on navigation.

**When you finish each group:**
- Run `npm run check` in `src/app`.
- Ask the owner to look at it in the running app, and say exactly what to try.
- Add an entry at the top of `REPORT.md` (date, what, why, files) and update "Current state" in
  `CLAUDE.md` with one line.
- Commit and push with `.\scripts\sync.ps1 "feat: short description"` (PowerShell). The pre-commit hook
  needs `REPORT.md` staged.

Talk to the owner in Dutch, plain words, solution first and then a short explanation.

---
