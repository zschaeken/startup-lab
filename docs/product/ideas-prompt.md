# Ideeën van 2026-12-14: zeventien nieuwe dingen voor Onefold

Dit document heeft twee delen. Eerst de afspraak: welke ideeën Zjef koos, in welke volgorde ze gebouwd
worden en wat al nagekeken is. Daarna de prompt die je in een nieuwe sessie in deze map plakt.

## 1. De afspraak

**Zjef koos deze 17 ideeën (2026-12-14).** Ze zijn verdeeld in rondes, van klein en lokaal naar groter.
Per ronde één commit per idee, en na elke ronde schermfoto's naar Zjef.

| Ronde | Idee | Grootte | Server nodig? |
|---|---|---|---|
| 1 | Uitleg voor Google Agenda en iCloud | klein | nee |
| 1 | Snel toevoegen in gewone taal (Ctrl K: "werk za 9-17") | klein tot middel | nee |
| 1 | Back-up en herstellen | klein | nee |
| 1 | Eigen accentkleur | klein | nee |
| 1 | Grotere tekst en bediening met het toetsenbord | klein | nee |
| 1 | Spaardoel bij het geschatte loon | klein | nee |
| 2 | Kaart "trein naar huis" (iRail) | klein | nee |
| 2 | Kaart voor een GitHub-project | klein | nee |
| 2 | Kaart met een eigen feed (RSS of Atom) | klein | nee |
| 2 | Weekoverzicht in drie zinnen, zonder AI | klein | nee |
| 2 | Eigen activiteiten exporteren als .ics voor je gsm | klein | nee |
| 3 | Examenperiode: aftellen, blokweken | middel | nee |
| 3 | Studieblokken voorstellen in vrije gaten | middel | nee |
| 3 | Donkere modus als instelling | middel | nee |
| 3 | Mini-venster "vandaag" dat bovenaan blijft | middel | nee |
| 4 | Meldingen ("deadline morgen") | middel | nee, wel een extra pakket |
| 4 | Bewegende achtergrond (alleen een proef met meting) | middel | nee |
| 5 | Gsm-agenda die vanzelf bijwerkt (optioneel) | middel | ja, Cloudflare |

**Ronde 5 is veranderd (2026-12-14, beslissing 0019):** het wordt geen `.ics`-link maar een web-app op
je gsm die opdrachten naar de pc stuurt. Het plan staat in `docs/product/phone-plan.md`. Idee 18 in de
prompt hieronder is daardoor vervangen.

**Al nagekeken (2026-12-14):**
- `webcal://`-links (iCloud) worden al omgezet naar `https://` (`feeds.rs`, `fetch.rs`). Voor Google en
  iCloud ontbreekt alleen de uitleg.
- iRail is gratis en vraagt geen sleutel. De gebruiksregels zijn nog niet gelezen.
- Cloudflare gratis laag, per account (niet per domein), gelezen op de officiële pagina's:
  Workers 100.000 aanvragen per dag en 10 ms rekentijd per aanvraag, D1 5 miljoen rijen lezen en
  100.000 rijen schrijven per dag, 5 GB opslag in totaal, 500 MB per database, 10 databases.
  Statische bestanden (de downloadpagina) zijn gratis en onbeperkt. Bij te veel gebruik komt er een
  fout tot middernacht UTC, nooit een rekening. Betaald begint bij 5 dollar per maand.
- Schatting voor ronde 5 (niet gemeten): met één rij per gebruiker kost één gebruiker ongeveer 0,12%
  van de aanvragen per dag. De aanvragen raken als eerste op, bij ongeveer 800 gebruikers.

**Waar Zjef eerst ja moet zeggen:**
- Elke zware build (`cargo`, `npm run tauri dev`, `npm run tauri build`) en elke installatie.
- Meldingen: die hebben `tauri-plugin-notification` nodig, een nieuw pakket.
- Een sleutel voor een privé GitHub-project (hoe die veilig bewaard wordt).
- De bewegende achtergrond blijft alleen als de meting in de geïnstalleerde app goed is.
- Ronde 5 helemaal: dan gaan er gegevens van gebruikers naar een server.

## 2. De prompt

Plak alles tussen de lijnen in een nieuwe sessie in deze map.

---

You are working on Onefold, a Tauri 2 + Svelte 5 desktop app for students in Flanders (agenda from
Canvas and Outlook feeds, own activities, deadlines, a customizable Home page with cards, links,
news). The owner is Zjef, a 3rd year applied computer science student. Zjef picked 17 new ideas on
2026-12-14. You build them in rounds, smallest and fully local first. The app must stay as light as it
is now.

**Read first, in this order:**
1. `CLAUDE.md`. Its rules override your defaults. Read all of "Rules that came out of the fixes".
2. `docs/product/ideas-prompt.md` part 1 (the ideas, the rounds, what was checked, what needs a yes).
3. The top of `REPORT.md` and `docs/decisions/` 0011 (Home grid), 0013 (news card), 0014 and 0015
   (download page and Cloudflare).
4. The files you touch. For a new Home card: `src/app/src/lib/StartPage.svelte` (`CHOICE_GROUPS`),
   `lib/types.ts`, `lib/grid.ts`, `lib/cards.ts`, `src/crates/hub-core/src/cards.rs`, `lib/dev/mock.ts`.

**How to work (every idea):**
- Start each round with a short plan in Dutch: per idea where it lives (card, Instellingen row, Ctrl K
  action, window), what is stored and what goes over the internet. Wait for Zjef's OK, then build.
- Build in the demo first (`npm run dev` in `src/app`, `http://localhost:1420/?demo=full`). A new
  command gets a line in `mock.ts` that really changes the demo data, and `npm run check:demo` gets a
  step for the new feature.
- Logic without screen (parsing, maths, picking) goes in a `lib/*.ts` file with tests in
  `scripts/test-grid.mjs` (`npm test`), or in `hub-core` with Rust tests when it needs the database.
- Rust is compiled and tested by the Mac build on GitHub after a push (`gh run view`), not on Zjef's
  laptop, unless he says yes.
- After each idea: `npm run check` (0 errors, 0 warnings), `npm test`, `npm run check:demo`, an entry
  at the top of `REPORT.md`, "Current state" in `CLAUDE.md`, and a commit with
  `.\scripts\sync.ps1 "type: short description"`.
- After each round: sharp screenshots of the demo (headless Edge, `deviceScaleFactor: 2`) sent to Zjef,
  who follows from his phone, plus one short question if a choice is needed. Then ask whether to build
  and install (heavy, so ask first) and check the real program with a test copy as `CLAUDE.md` says.

**Hard rules:**
- Never change the identifier `be.zschaeken.studenthub`.
- No new npm packages or Rust crates, no big images, no timers that keep running, unless Zjef agrees.
  `ureq` for HTTP and the own feed reader in `news.rs` already exist: reuse them.
- Nothing goes to an outside service while the feature that needs it is not in use (same rule as the
  news card: only when the card is on Home, at most once per set interval, never inside `sync_now` or
  the background sync unless the idea says so).
- Never print, commit or send calendar feed links or other tokens. Real data stays on the laptop.
- Layout rule: no new tabs. A feature is a card on Home, a row in an existing Instellingen category,
  a Ctrl K action, or a window opened where you use it.
- A new Home card gets a line in a group of `CHOICE_GROUPS` and entries in `CardKind`, `SINGLE_CARDS`,
  `SIZES`, `STYLES` and `KIND_LABELS`. Small saved text uses `save_card_data` with a new name in
  `cards::CARD_NAMES`. A class inside a card may not have the name of a card kind.
- New Tauri commands get `#[tauri::command(async)]`. Errors to the user go through `sentence()`.
- Words in the UI: Dutch, "bijwerken", "aanpassen", "sjabloon". Calm screens: few words, no badges or
  counts that shout. No em dashes anywhere. Comments in Dutch that explain why.
- Do not guess. If you cannot check a fact (an API, a label in another app, a limit), say so and mark it.

### Round 1: small and local

1. **Google Agenda and iCloud guide.** Add both to the guide in "Agenda koppelen" (`GuideDialog.svelte`,
   `lib/guide.ts`, images in `static/guide/` as WebP). Feed kind "Andere" already exists and `webcal://`
   is already handled. Look up the exact current Dutch labels on Google's and Apple's own help pages
   (Google: the secret address in iCal format, iCloud: a public calendar link) and quote where you
   found them. Pictures: made-up or blurred, never a real link. Mention that a school Google account
   can have the secret address switched off by its admin.
2. **Quick add in plain language.** In the Ctrl K search: text such as "werk za 9-17", "training
   morgen 19u-21u", "match zo 14:30" or the name of a sjabloon plus a day and hours. Parser in
   `lib/quickadd.ts` with many tests (Dutch day names and short forms, vandaag, morgen, overmorgen,
   dates like 14/12 and 14 dec, hours like 9, 9u, 9:30, 9-17, no hours at all). Show one preview line
   ("Werk, zaterdag 19 december, 09:00 tot 17:00") before Enter, create with `add_activities`, then the
   existing undo bar. Text that does not parse stays a normal search.
3. **Back-up and restore.** A row in Instellingen > Algemeen. Back-up: a dated folder under
   `Documents\Onefold-backup\` with a copy of the database made with `VACUUM INTO` (no new crate) and
   the photo files. Restore: list the backups found there, check the schema version, first make a
   safety copy of the current data, then replace and reload. Remember that files written from inside
   the Claude app land in a hidden MSIX folder: test in the demo and say what was not tested for real.
4. **Own accent colour.** A row in Instellingen > Weergave with 6 to 8 fixed choices, orange stays the
   default. Each choice has an `--accent` and an `--accent-text` that pass the contrast rules in
   `CLAUDE.md` (white text on the accent, small text 4.5:1). Stored in `preferences`. The logo stays
   orange.
5. **Bigger text and keyboard.** A row "Tekstgrootte" (Normaal, Groot) in Weergave. Check that the Home
   grid, the week grid and every window still fit at Groot. Then walk every screen with Tab, Enter and
   Escape only and fix what cannot be reached or has no visible focus.
6. **Savings goal.** On the Werkuren card or as a small card of its own (propose which): a goal amount
   and what is already saved, with how many work hours are still needed at the user's hourly wage.
   Maths in `lib/cards.ts` with tests. Stored with `save_card_data`.

### Round 2: new cards and an export

7. **Train home.** A card with the next departures from a station the user picks (for example near
   school) to their home station, set once in the card's own window. Read the iRail documentation and
   its usage rules first and follow them (identification, how often you may ask). Fetch from Rust with
   `ureq`, only while the card is on Home and not more than needed. Show the next two or three trains
   after the end of today's last lesson, with delays. Only station names go out.
8. **GitHub project.** A card for one public repository (owner/name): last commit message and time,
   number of open issues and pull requests. The public API works without a key with a low hourly limit:
   check the current limit in GitHub's docs and fetch rarely. A private repository needs a token: do not
   build that, ask Zjef how he wants it stored.
9. **Own feed.** A card that follows one RSS or Atom feed chosen by the user and shows its last three to
   five titles. Reuse the reader in `news.rs`. The window only gets the host, never the full link, like
   own news sources. Several feed cards may exist.
10. **Week overview.** Three short sentences built from the user's own numbers, no AI: deadlines this
    week, work hours, the busiest day, an exam if there is one. Logic in a `lib/*.ts` file with tests.
11. **Export to the phone.** In Instellingen > Agenda's: export the own activities (and optionally the
    feed events) as an `.ics` file in Documents. Writer in `hub-core` with tests (escaping, line folding
    at 75 octets, time zone Europe/Brussels). Say clearly in the UI that the file does not update itself.

### Round 3: bigger local features

12. **Exam period.** The user sets the period (start and end date) once. Ask Zjef whether his Outlook
    timetable marks exams before you try to detect them. Countdown to the first exam without work days,
    block weeks shown calmly in the agenda, the Drukte and week overview cards aware of the period.
13. **Study blocks.** For each exam or big deadline, propose study blocks in free gaps (respecting
    lessons, work, sleep hours the user can set, a minimum block length). Pure function with tests. The
    user accepts or rejects each proposal; nothing lands in the agenda by itself. Ask Zjef which kind
    an accepted block becomes.
14. **Dark mode.** A setting Licht / Donker (light stays the default, also when Windows is dark: Zjef's
    choice). Dark values for every token in `theme.css`, the photo glass, guide pictures and every
    window. Contrast checked, screenshots of every screen in both modes.
15. **Mini window.** A small second window "Vandaag" that stays on top: now, next, today's deadlines.
    Opened from Ctrl K. A light route of its own, not the whole page. Window and capability setup in
    `tauri.conf.json` and `capabilities/`. Measure the extra memory of the second WebView and report it.

### Round 4: only with a yes from Zjef

16. **Notifications.** Needs `tauri-plugin-notification`: ask first. Sent from the hourly `--sync` run:
    "deadline morgen" once per deadline, nothing at night, a switch in Instellingen that is off by
    default. Say that "vertrek nu" cannot be on time with an hourly task.
17. **Moving background.** A trial only, following the motion rules in `CLAUDE.md`: a pre-blurred copy,
    `transform` only, off with reduced motion. Measure in the installed app after a fresh start (frames
    and idle CPU). Zjef decides with the numbers in hand.

### Round 5: optional, a server

18. **Phone calendar that updates itself.** Only after Zjef says yes to the whole round, because user
    data then leaves the laptop. Plan first, in Dutch, with the privacy text for the download page.
    Shape: the existing Cloudflare Worker `onefold` (`wrangler.jsonc`, now static assets only) gets an
    API path and a D1 database. One row per user with the finished `.ics` text, a random secret link
    per user to subscribe from the phone, no accounts. The app uploads only when something changed and
    only the own activities by default, never feed links. A button removes the row. Stay inside the free
    limits in part 1 and say what happens when they are reached.

---
