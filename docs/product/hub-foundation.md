# Idea F: student hub, foundation

Status: draft (2026-12-07, updated after Zjef's answers).
Name: the app is called **Onefold** since 2026-12-08 (decision 0009). "Student Hub" and "Blok" below are older names.

## Goal in one sentence
One desktop app that shows today and this week: classes, school deadlines, student job shifts, sports, side business tasks and my saved web pages. Data stays up to date in the background without the app running all day.

## Who it is for
- First user: me.
- Later: working students in Flanders who juggle school, a student job and maybe a side business.

## Version 1 (MVP): only what I need every day
Rule: outside sources are read only. The app shows them, it does not change them.

| Feature | Source | Why in v1 |
|---|---|---|
| Today, week and month view | All sources below | This is the core of the app. Month view added 2026-12-08 for planning ahead |
| Canvas deadlines | Canvas calendar feed (ICS link) | Easy, no login needed |
| Lessons and my agenda | Outlook school calendar, published ICS link | Lessons are only in this calendar |
| Activities from templates (work, training, match) | Own entries, see "Activity templates" | Randstad has no known export, manual must be fast |
| Saved web pages | Add a link by hand in the app | Simple start, browser extension comes later |
| Background sync every hour | Task Scheduler (Windows) or launchd (macOS) starts the app with `--sync`, see "How sync works" | Fresh data when I open the app |

Done when: I use it every day for 2 weeks instead of opening Canvas, Outlook and Randstad separately.

## Activity templates (reusable events)
Problem: typing "Work at DAF" plus times and location again for every shift is slow. Same for soccer training and matches.

Solution: the user makes a template once. Adding an event is then: pick template, pick date, done. Fields that are the same every time come from the template. Fields that change are asked each time.

Each template has a type. The type decides which fields are asked:

| Type | Saved in template (asked once) | Asked each time | Extra |
|---|---|---|---|
| Work shift | Employer, location, usual start and end, break | Date (time only if it differs) | Hours count towards the 650 hours limit (later, idea E) |
| Training | Club, location, usual day and time | Nothing, or skip a date | Repeat every week until a chosen date |
| Match | Club, home location | Date, opponent, home or away, meet-up time | Away: address of the other club |
| Free event | Title, location | Date, time | For anything else |

Rules:
- A repeating training creates real entries in the database, so one training can be moved or cancelled without breaking the rest.
- Editing a template changes future entries only, never past ones.
- Templates are stored in the local database, so users can share them later as a file if wanted.

## How sync works (light, not running all day)
Research result: on Windows, a Tauri window uses WebView2, which is Chromium. A hidden window that stays open all day uses about as much memory as Electron. So the screen part should only run when I open it. [GitHub tauri-apps/tauri #5889], [Hopp DEV post]

Design:
1. **`hub-app --sync`**: the app program in a mode without a window. It downloads the feeds, reads them, writes to the local SQLite database and closes. It runs for a few seconds. (First plan was a separate program `hub-sync`. Changed in decision 0005: one program is easier to install. `hub-sync` stays as a developer tool.)
2. **Windows Task Scheduler** (or launchd on macOS) starts it every 60 minutes. A run that was missed because the PC was off or asleep follows as soon as it is on again. The user turns this on with "Op de achtergrond bijwerken" in Instellingen. Nothing stays running in between.
3. **The app** (window) only reads the database. When it opens and the data is older than 15 minutes, it starts a sync right away and refreshes the screen. There is also a "sync now" button.

Why 60 minutes and not 30: lessons and deadlines rarely change during the day, and the app syncs anyway when it is opened. Can be set to 30 in the settings.

## How offline works
- The app always reads from the local database, never straight from the internet.
- Each source shows its status: "updated 5 min ago", "offline, data from yesterday 14:02", or "sync failed: link no longer valid".
- A failed sync never deletes old data. It only marks the source as out of date.
- Data older than 24 hours gets a visible warning.

## Sources: what we know now
| Source | How | What I found in my own feed |
|---|---|---|
| Canvas | Canvas calendar feed (ICS link) | 26 events, all assignments, mostly all-day dates, no lessons. Canvas writes `VALUE=DATE` twice in one line, so the parser must accept that. |
| Outlook school calendar | Published calendar ICS link | 360 events up to about 2.5 months ahead. Every lesson is a separate event (no repeat rules to unfold). Time zone uses the Windows name "Romance Standard Time", which must be mapped to Europe/Brussels. The description has fixed lines (course code and name, teacher, room, activity), so the app can show course, room and teacher as separate fields. |
| Student job (Randstad) | Templates, manual | Randstad app export not known. Later: maybe AI reads a screenshot of the schedule. |
| Saved web pages | In the app | Frog is a film and series tracker, not a bookmark tool. Its browser extension (WXT + Svelte) can serve as an example for a later "save page" extension. |

## Outlook published link: does it update?
- Outlook gives two links: one ending in `calendar.html` (a web page to look at) and one ending in `calendar.ics` (the data). The app needs the `.ics` one. Tested: it returns all 360 events in about 2 seconds.
- Yes, the link stays the same and the content changes. Our app downloads it again every hour. Only a downloaded `.ics` file is a frozen copy.
- Unknown: how fast Microsoft updates the published file after a change. Microsoft only documents that subscribers (like Outlook itself) refresh every few hours. Our app polls itself, so that part is under our control. To test: move an event in Outlook and see when the link shows it. [Microsoft Learn: publish and subscribe calendars], [Microsoft Q&A]
- Fallback if it is too slow or the school blocks it: Microsoft Graph API with login (may need admin approval from the school).

## Future upgrades (not in v1)
Ordered from most to least useful, my guess. To re-order after v1.

1. Notifications before deadlines and shifts (the hourly sync can show a Windows notification).
2. Browser extension to save pages in one click.
3. Student job hours counter (650 hours limit), later all income limits (idea E).
4. Google calendar and more accounts.
5. Side business tasks and deadlines (VAT, Peppol, invoices).
6. Import shifts from email, PDF or screenshot (AI).
7. AI: "what do I need to do today?" summary, and planning study time around shifts.
8. Share templates between students (for example a club's training schedule).
9. Accounts and sync between devices.
10. Two-way sync (edit an Outlook event from the hub).

## Decisions that pick the stack (answered 2026-12-07)

| Question | Answer | Because |
|---|---|---|
| Phone version? | No, desktop only | Schoolwork happens on the computer. An iOS app costs money (Apple developer account) and time. |
| Where is data stored? | Locally on the PC | No server costs, privacy is simple. The repo is public, so users can run and change it themselves. |
| User accounts? | Not in the MVP | Only needed if there is ever a cloud version. |
| Offline? | Must work offline | Show the last synced data with a clear status per source. |
| Always running? | No | Background sync every hour through Task Scheduler, window only when opened. |
| License? | Not now | Zjef decides later. |

## Settings file (built in MVP step 2)
- Location: `%APPDATA%\be.zschaeken.studenthub\settings.toml` (macOS: `~/Library/Application Support/be.zschaeken.studenthub/`, since step 4). Same folder name as the Tauri app identifier, so the app and `hub-sync` share it.
- Created automatically on the first run, with comments that explain where to find each link.
- Checks: interval 15 to 1440 minutes, unique feed names, only `https://` or `webcal://`, a clear error for an Outlook `.html` link, and typos in field names are reported instead of ignored.
- Empty links are skipped, so the new file is valid right away.
- Since 2026-12-08 (decision 0007) the links live in the database and are managed in the app (Instellingen > Agenda's). The file only keeps `sync_interval_minutes`. Old links in the file are imported once.

## MVP build order (updated 2026-12-08)

| Step | What | Status |
|---|---|---|
| 1 | First build and tests | Done |
| 2 | Local settings file for feed links | Done |
| 3 | Sync Canvas and Outlook into SQLite | Done |
| 4 | Week view, plain style, with real data and sync status. Also: file locations that work on Windows and macOS | Done |
| 5 | **Figma round 1:** Claude puts the plain week view in Figma as a starting point, Zjef designs it, Claude applies the design. Added 2026-12-08: a month view with a Week/Maand switch | In progress: Figma rounds 1 and 2 done, round 2 built in Svelte, tests pass, not yet checked in the app with real data |
| 6 | Outlook details: course, room and teacher as separate fields | Built 2026-12-08: a lesson (description with "Docent", "Ruimte(s)" or "Activiteitstype" lines) gets a title without course code and the rows Type, Locatie and Docent in the popover instead of the raw description. Other Outlook events stay as they are. Rules in `titles::lesson_details`, with tests |
| 7 | Activity templates: logic and a plain form | Done 2026-12-08 (plus date picker, priority and cancelled lessons) |
| 8 | **Figma round 2:** Zjef designs the template screens, Claude applies them | In progress: starting point on page "Round 3: templates", waiting for Zjef's design |
| 8b | **Instellingen with a background choice** (Zjef wants the glass look in the MVP, 2026-12-08). Needs a settings screen first. Approach chosen: own photo with glass in CSS (decision 0004) | Built 2026-12-08: Instellingen page, photo stored as `background.*` in the data folder, choice in table `preferences` (schema version 6) |
| 9 | Hourly sync without the app open: Task Scheduler (Windows) and launchd (macOS) | Built 2026-12-08: `hub-app --sync`, switch "Op de achtergrond bijwerken" in Instellingen, logic in `hub-core/src/schedule.rs` (decision 0005). macOS part only checked by tests, the Mac tester checks it in step 10 |
| 10 | Mac build through GitHub Actions, then the Mac tester tries the full MVP | Build ready 2026-12-08: workflow `.github/workflows/mac-build.yml` makes a universal .dmg (artifact, 30 days). Guide for the tester: `docs/product/mac-tester-guide.md`. The tester gets it when step 8 is done (decision 0003) |

Why Figma comes after a plain version and not before: with real data on screen (360 lessons, long course names, all-day deadlines), the design solves real problems instead of guessed ones.

Why macOS (decision 0003): a second tester at the same school uses a Mac. Same school means the same Canvas and Outlook feeds, so her test covers the real use. She gets the app only after step 10, when the MVP is complete.

## UI workflow (decided 2026-12-07)
- Zjef designs and iterates screens in Figma, because changing a design there is faster for him than in code. Claude turns the design into Svelte.
- Order per screen: first a working, plain version (logic and data), then the look from Figma. So step 4 starts plain.
- Connection: Figma's remote MCP server works on all plans, with a low monthly limit on the free Starter plan. A Figma Education plan (for students) gives a much higher limit. Fallback without connector: export the frame as PNG and share it.
- Status 2026-12-08: connector works. Zjef's own team is now on the Education (student) plan, verified, with Zjef as admin. The Student Hub file goes there. The connector showed his seat as "View" earlier that day, while the admin page shows no seat at all (Education has no paid seats). Editing is checked when the file is made in step 5.
- Figma file tips so the design translates well: one frame per screen at the app window size, Auto Layout everywhere, clear layer names, colors and spacing as variables, repeated parts as components.

## Week view (built in MVP step 4)
- The window shows one week (Monday to Sunday) with buttons for previous, this and next week, and a "Sync nu" button.
- Above the week: one status line per feed, for example "bijgewerkt 5 min geleden", "verouderd" after 24 hours, or "sync mislukt: ... Data van 2 uur geleden". Feeds that never synced say so.
- On opening, the app syncs when the last attempt for a feed is more than 15 minutes ago. It looks at the last attempt, not the last success, so without internet it does not retry on every start. While the window is open it checks this every minute.
- Times are shown in the time zone of the computer. Deadlines without an hour sit at the top of the day. A multi-day all-day event shows on every day (ICS end date not included).
- Known limit: an event with an hour only shows on the day it starts. Events over midnight are rare in our feeds.
- File locations come from `hub-core/src/paths.rs`: Windows `%APPDATA%` (settings) and `%LOCALAPPDATA%` (database), macOS `~/Library/Application Support` for both, Linux the XDG folders.

## Round 2 in the app (MVP step 5, 2026-12-08)
- Layout: sidebar (Agenda, Links, deadlines, favourite links, one status line at the bottom) and a main part. Vandaag, Deadlines, Templates and Instellingen are left out until those screens exist.
- Week: time grid that grows past 08:00 to 18:00 when needed and a red now line. Above the grid only all-day events (such as a holiday). The weekend only shows when something is planned in it, otherwise the week has 5 equal columns. (Changed after Zjef's first check: deadlines above the grid and narrow weekend columns looked messy.)
- Deadlines: in the sidebar, grouped per day ("Vandaag", "Morgen", "Vr 11 dec"), each with a coloured bar and the course name in its colour. The list follows the week the agenda shows; its own small arrows look ahead without moving the agenda. Days that are over are greyed out. In the week view, a small flag per deadline sits in the day header (click opens the popover).
- Sources: no list in the sidebar anymore. One line at the bottom says "Bijgewerkt 5 min geleden" in grey, or names the source with the worst problem in red ("Canvas: sync mislukt"). The tooltip shows every source, a click syncs. The summary rule lives in `status.rs` with tests.
- Switching between week and month stays at the same point in time. The time grid fills the window height (minimum 40 px per hour).
- Titles: Canvas titles like "[Assignment] Title [group - Course (codes | year)]" are split into the title and the course (`titles.rs`). Outlook lessons keep their full title, but the course code is dropped for the colour key. So a lesson and a deadline of the same course get the same colour. These are rules of thumb based on our feeds; other titles stay as they are. Overlapping events sit side by side (rule in `week.rs`, with tests). An event over midnight stops at the bottom of its first day.
- Month: full weeks Monday to Sunday, up to 3 lines per day plus "+N meer". Clicking a day opens that week.
- Popover: course name in its colour, clean title, "Inleveren" or "Wanneer" with day and time, location, description (the Canvas heading "Assignment content" is dropped), a button to open the link, the colour row and the source.
- Theme: always light (Zjef's choice), also when Windows is dark. Dark colours are ready for a later setting.
- Window: starts at 1200 x 720 in the middle of the screen. At 800 px high the bottom fell behind the taskbar on a laptop screen with 125% scaling.
- Colours: stored in the local database (table `course_colors`), keyed by the event title for now. Without a choice, a course gets a fixed default colour from a small hash of its name, so colours never jump between starts.
- Links: table `links` in the same database. Only http and https links are accepted, because a `file://` link could start a program. Letter tiles, groups, search, favourites in the sidebar, delete in two clicks.
- Keys: left and right for weeks or months, T for today, W and M for the view, Escape closes the popover.
- The database is now schema version 2. Colours and links sit in their own tables, so a sync never deletes them.

## Activity templates in the app (MVP step 7, 2026-12-08)
- Templates: a "Templates" page in the sidebar. Four kinds: Werk, Training, Match, Anders. A template has a name, a location, usual hours (required for work), a break (work only) and a colour. Names are unique, because the colour hangs on the name (same system as the course colours).
- Adding: a "+" button in the agenda toolbar (key N), a double-click on an empty spot in the week grid (rounded to the half hour, one hour long), or "Inplannen" on a template card. Pick a template and a date; the rest is filled in. "Iets anders" adds a one-off activity with its own title.
- Per kind: a shift asks the date (hours and break from the template, can be changed). A training can repeat every week until a chosen date. A match asks the opponent, home or away and a meet-up time. The title becomes "Thuismatch tegen X" or "Uitmatch bij X"; an away match does not get the home address. Break and meet-up time end up as lines in the note, so they can be changed later like any text.
- Stored as real rows (table `activities`, schema version 3), with their own title, location and times. So one training can be moved or removed without touching the others. Removing one of a weekly series asks "Alleen deze" or "Deze en volgende".
- Editing a template: future activities that still have the old name or location follow. Past activities and activities changed by hand stay. Times never follow, because a shift that was moved by hand must stay moved. Deleting a template keeps its planned activities.
- Times: typed in the time zone of the computer and stored in UTC, like the feeds. An end time before the start time means the next day (night shift 22:00 to 06:00). An hour that does not exist because of summer time (02:30 on the last Sunday of March) gives a clear error instead of a silent shift. A weekly repeat keeps the same local hour across the summer time change. Repeating stops after 53 weeks, so a typo in the year cannot create thousands of rows.
- Different from the plan above: a training template does not store a usual weekday. The date you pick sets the weekday of the repeat. The 650 hours counter for work stays for later (idea E).
- Date picker: an own Dutch picker (Monday first, "Vandaag", arrows and Page Up/Down) instead of `<input type="date">`. The built-in one follows the language of the WebView, which on Zjef's laptop is English with Sunday first, and a web page cannot change that.
- Priority for overlaps (Zjef's request after the first try): the popover of an event that overlaps another one says "Overlapt met ..." with a "Voorrang geven" button. The chosen event stays normal with a small shadow; the events it overlaps turn striped and faded (also faded in the month view). Only events that really overlap count, not events that just touch (10:30 end, 10:30 start). Giving one event priority takes it away from the events it overlaps. The choice is stored locally (table `priorities`, schema version 4), keyed by the UID from the feed, so it survives a sync. When an activity is deleted, its priority goes too, because SQLite can reuse its number.
- Cancelled lessons (Zjef's request): a cancelled lesson often stays in the Outlook feed. Every event that is not a deadline gets a "Gaat niet door" button in the popover. It then turns striped, faded and struck through, in the week and the month view, with a short note in the popover. "Gaat toch door" undoes it. A cancelled event no longer counts as an overlap, so there is nothing to choose. Stored locally (table `cancellations`, schema version 5) with the same keys as the priority, so it survives a sync.
- No break field anymore (Zjef, 2026-12-08: not needed). The template form and the activity window no longer ask for it, and saving a template clears an old break. Rust still accepts `break_minutes`, so it can come back if the hours counter (idea E) needs worked hours without the break.
- Not yet: the Randstad import (future upgrade 6). The Figma round for these screens is in progress (see "Figma round 3" below).

## Figma round 1 (MVP step 5, started 2026-12-08)
- File: "Student Hub" in Zjef's own Education team (https://www.figma.com/design/izLbwbkL4EJbkCFc31nvZR). Page "Week view".
- Zjef asked for a clean, iOS-like look. Start design: light grey window background, white rounded day cards, today as a blue circle, lessons as light blue cards with a blue bar, Canvas deadlines as light orange cards with an orange dot, status per feed as white pills with a green, yellow, red or grey dot.
- Built so it translates to code: colours, spacing and corner radius are variables (collection "Student Hub", modes Light and Dark), text uses 6 text styles, and lesson, deadline, status chip, day header and button are components. A light and a dark copy of the screen sit next to each other.
- Demo data is made up (no real courses or rooms), because Figma is an online service.
- Font: Inter in Figma. SF Pro shows up in Figma's font list but is missing when rendered, and Apple's licence only allows SF Pro on Apple platforms. In the app the CSS asks for the system font first, so a Mac shows SF Pro and Windows shows Segoe UI.
- Month view (added on Zjef's request): one white card with the month grid (Monday first), thin lines between days, today as a blue circle, days of other months in light grey. Each day shows at most 3 compact lines (Canvas deadlines first, then lessons); more becomes "+N meer". A Week/Maand switch (segmented control) sits in the header of both views. Extra components: Segmented control, Month/Event line, Month/Date.
- Detail popover (added on Zjef's request): clicking a card opens a white popover with a small arrow next to that card, like the macOS Calendar app. No dark overlay, so the week stays visible. It closes with Esc or a click outside.
  - Lesson: course title and type (for example "Hoorcollege"), day and time with duration, then rows for room, teacher and course code, and at the bottom the source with its sync status. Teacher, course code and type come from the Outlook description, so they need MVP step 6. Until then the popover shows title, time, room and the raw description.
  - Deadline: title and course, due date and time with "nog 5 uur" in orange, up to 4 lines of the description, rows for course and type, and an "Open in Canvas" button that opens the assignment in the normal browser (the link is already stored).
  - Components: Detail/Row, Popover/Lesson, Popover/Deadline. Two example screens show both popovers on the week view.
- Vorige and Volgende have a chevron arrow (Button component, booleans "Leading icon" and "Trailing icon"). The chevron path comes from Lucide (open source, ISC licence), so the app can use the same SVG.
- Long titles: a card shows at most 2 lines and ends with "...". The popover shows the full title (wraps, at most 4 lines) and grows in height. An example screen with a very long deadline title shows both.
- Popover placement rule for the code: open to the right of the card, flip to the left near the right window edge, and shift up when it would fall below the window.
- Navigation concept (for later): a sidebar on the left, like Apple Calendar, Mail and Notes on Mac and iPad. A bottom tab bar is a phone pattern, and top tabs cost height that the week grid needs. The sidebar holds places (Agenda, Vandaag, Deadlines with a count, Templates), the sources as checkboxes with their sync status (so the status row leaves the header), quick links (Canvas, Outlook, Randstad, add link) and Instellingen at the bottom. The Week/Maand switch stays in the toolbar, so nothing appears twice. Components: Icon/* (Lucide-style, swappable), Sidebar/Item, Sidebar/Source. Screen: "Concept: sidebar navigation".
- The connector reports Zjef's seat as "View", but creating and editing the file works.
- Next: Zjef changes the design in Figma, then Claude reads the frames and applies them in Svelte.

## Design backlog (review of Figma round 1, 2026-12-08)
Ideas from a design review. Not decided yet, Zjef picks.
1. Time grid for the week view: hours on the left, cards as tall as the lesson, a red "now" line. Shows free time between lessons, which a list hides. Costs some room for text.
2. Colour per course instead of per source. The shape still shows the source (bar for a lesson, dot for a deadline).
3. "Vandaag" view: next lesson with room and a countdown, today's deadlines, today's shift.
4. Calm sync button: sync is automatic, so a big blue "Sync nu" draws too much attention. Better: a small icon button with the status next to it, spinning while it syncs.
5. Compact navigation: one control "chevron Vandaag chevron" instead of three loose buttons (Apple Calendar pattern).
6. Narrow empty weekend columns, and a sidebar that collapses (automatic below about 1100 px), so lesson times fit on one line.
7. First start and error states: a welcome screen to paste the two links (instead of editing the settings file), an offline banner, a failed source in red with "opnieuw proberen", and loading placeholders.
8. Settings screen: feeds, sync interval, light/dark/system.
9. Deadline urgency: "vandaag" and "morgen" labels, overdue in red, and a local checkbox to mark a deadline as done.
10. Keyboard: left and right for weeks, T for today, W and M for the view, Esc closes the popover, Ctrl+K to search.
11. Accessibility: the light grey tertiary text (#AEAEB2 on white, about 2.2:1) is below the WCAG 4.5:1 minimum, so use it only for unimportant text. Visible focus rings for keyboard users.
12. School calendar context: "Lesweek 11", holidays and exam periods as a band over the days.
13. App icon and a final name.

Later ideas (2026-12-08, not for the MVP):
14. Own background with a glass effect (Zjef): the user picks a picture, and the sidebar and cards show it blurred through them. Tauri 2 also offers the system effects (Mica and Acrylic on Windows 11, vibrancy on macOS) as a cheaper option. Watch out: text on a busy picture gets hard to read, so the cards need enough opacity, and large blur areas cost graphics power.
15. Real logos for links (Zjef): when a link is added, fetch the site's own icon once (preferably the large apple-touch-icon, because a 16 px favicon looks blurry on a 44 px tile) and store it locally. The letter tile stays as the fallback, and the user can upload an own picture. Never use a third-party favicon service: that would send the whole link list to someone else.
16. Collapsible sidebar (Zjef, extends idea 6): an icon-only rail of about 56 px with tooltips, a button and a shortcut to toggle, automatic below about 1100 px window width. The choice is remembered.
17. Reminders: a Windows notification before a lesson or shift ("over 15 min: Security Basics in C110") and the evening before a deadline. hub-sync could send them, so the window does not need to stay open.
18. Quick add in plain words: typing "Randstad za 9-17" creates a shift from the Randstad template. Fits the AI interest and saves clicks.
19. Week load: hours of lessons, work and deadlines per week, with a warning for an overloaded day. Later also a counter for student work hours (the legal limit still has to be checked, see idea E).
20. Study blocks: plan study time in free gaps before a deadline by dragging in the time grid. These stay local and are never sent to Outlook.
21. Backup and export: all data is local, so a laptop crash loses templates, colours and links. One file to export and import.
22. Subscriptions (Zjef, 2026-12-08, not for the MVP): add subscriptions and manage them on their own tab. Still to clarify: personal subscriptions (streaming, gym, phone: price, renewal date, end of a free trial, monthly total) or calendar subscriptions (more ICS feeds than Canvas and Outlook, managed in the app instead of the settings file).

## Figma round 2 (page "Round 2", 2026-12-08)
Zjef's feedback on round 1: card text got cut off in narrow columns, he wants to pick colours himself, and links should look like a dashboard with icons. He also liked backlog ideas 1, 2, 4, 5 and 6, so they are in this round.
- Week view v2: time grid from 08:00 to 18:00. A block is as tall as the lesson, so the end time does not need text. A block only shows the course name (may wrap) and "08:30 · B204". The full details are in the popover. Red "now" line with the time in the hour column.
- Deadlines get their own strip above the time grid, marked with a flag. A deadline at 23:59 would otherwise land outside the grid.
- Empty weekend columns are narrow (64 px), so weekdays get more room. A weekend with activities would get normal width.
- Toolbar: month as title with "Week 50 · lesweek 11" under it, Week/Maand switch, one compact "chevron Vandaag chevron" control and a small round sync icon.
- Sidebar: places (Agenda, Vandaag, Deadlines with a count, Links, Templates), sources with a status dot, favourite links with coloured tiles, settings at the bottom.
- Colour per course, picked by the user: 8 colours (blue, green, indigo, purple, pink, orange, teal, brown), each with a solid, a light tint and a text colour for light and dark mode. The popover has a "Kleur" row with 8 dots. A choice counts for all lessons and deadlines of that course.
- Links dashboard: cards in groups (School, Werk, Tools) with a coloured letter tile, name and domain, a search field and a "Link toevoegen" button and card. Clicking opens the default browser.

Open points for the build:
- Course colours are stored locally (SQLite), keyed by course. A Canvas deadline and an Outlook lesson of the same course share a colour since the "Round 2 in the app" build (course name from the Canvas title, course code dropped from the Outlook title).
- Letter tiles are the default for now. Real site icons come later (idea 15): fetched once from the site itself and stored locally, never through a third-party service.
- The time grid needs a rule for lessons that overlap (side by side, half width) and for activities outside 08:00 to 18:00 (the grid grows).

## Figma round 3: template screens (MVP step 8, page "Round 3: templates", 2026-12-08)
Starting point for Zjef's design: the screens exactly as they are built now, with made-up demo data (Supermarkt, Voetbal, FC Demo, Evenementen, Fitness, Bijles geven).
- Templates page: overview with cards in a grid (the first card shows the hover state with the delete button), a template being edited (form above the cards), and the empty state with three starter buttons. The window is 1200 x 720, like the app.
- "Nieuwe activiteit" window: shift (date, hours and break from the template), weekly training (repeat until a date, "7 keer"), away match (opponent, Thuis/Uit, meet-up time, address of the other club), one-off activity ("Iets anders" with its own title) and "Activiteit aanpassen". One screen shows the shift window over the week view with the light backdrop.
- Popover of own activities: a match, and a repeating training that overlaps a shift, in the delete state ("Alleen deze" and "Deze en volgende").
- Components: Form/Field, Form/Textarea, Form/Check, Segmented/Option, Template/Chip, Template/Card, Button/Action (Primary, Secondary, Danger), Button/Small (Action, Danger) and icons plus, close, trash, repeat, pencil and calendar (Lucide paths, the same as `Icon.svelte`). Colours, text and corner radius follow the existing variables and text styles.
- Known gaps in this starting point: the sidebar is the round 2 Figma version (with Vandaag, Bronnen and Instellingen), not the simpler built sidebar. The colour picker component has no variant per chosen colour, so the ring is moved by hand.
- Next: Zjef changes the design, then Claude reads the frames and builds them in Svelte.

## Glass background options (for MVP step 8b, researched 2026-12-08)
Chosen by Zjef: option 2 (decision 0004). Three ways, from least to most work:
1. **System effect:** Mica on Windows 11, vibrancy or Liquid Glass on macOS, through Tauri's window effects (the `window-vibrancy` crate from the Tauri team). The window must be transparent, and on macOS it needs `macOSPrivateApi`. Liquid Glass itself only exists on macOS 26 and uses an Apple API that is not public, so Windows never gets that exact look. Mica follows the Windows wallpaper, the user cannot pick a picture.
2. **Own picture with glass panels in CSS:** the user picks a photo, the window shows it, and the sidebar and cards are semi-transparent with `backdrop-filter: blur()`. Same code and same look on Windows and macOS, and testable on Zjef's laptop. Costs GPU power on large blurred areas, and cards need enough opacity (about 70 to 80 %) to keep text readable.
3. Both, as a choice in Instellingen: Effen (default), Systeem, Eigen foto.
Advice: start with option 2. It is the look Zjef described (idea 14), works the same for the Mac tester, and needs no private Apple API. Option 1 can be added later as an extra choice.
Sources: [window-vibrancy](https://www.github.com/tauri-apps/window-vibrancy), [Tauri WindowEffect](https://docs.rs/tauri-utils/2.9.3/tauri_utils/enum.WindowEffect.html), [tauri-plugin-liquid-glass](https://docs.rs/crate/tauri-plugin-liquid-glass/latest).

## Figma round 3b: Instellingen and glass (page "Round 3b: instellingen en glas", 2026-12-08)
- Instellingen screen with one card, "Achtergrond": a choice Effen or Eigen foto. With a photo: a thumbnail, the file name, "Andere foto" and "Weghalen", and a "Leesbaarheid" slider from "Meer foto" to "Beter leesbaar". The hint says the photo stays on this computer.
- Glass versions of the week view, the Templates page and Instellingen. The photo is a stand-in component (Background/Photo, soft blurred colours), so Zjef can drop real photos in to test.
- Values for the code: sidebar white at 50 % with a 40 px blur, big cards (agenda, template cards, forms) white at 72 % with a 30 px blur, and a white layer of 15 % over the photo that the slider changes. Text that sits directly on the photo (subtitles under a title) uses the primary label colour at 75 % instead of the grey secondary colour, because grey was too weak on the photo.
- Not in this round: dark mode with glass, and the system effect (Mica or Liquid Glass) as an extra choice.
- Changed after round 3b (Zjef, 2026-12-08): the glass gets the Windows Acrylic look (tint plus fine noise) instead of plain frosted glass. Still over the own photo, see decision 0004. Later the same day: the Leesbaarheid slider is removed and the layers are fixed (photo, window acrylic, content layer, cards), because text directly on a busy photo was not readable. Then a fixed choice Zacht or Duidelijk was added, so you can still recognize your photo (decision 0004).

## Figma round 4: agenda's koppelen (page "Round 4: agenda's koppelen", 2026-12-08)
- Why: users must find their agenda links (ICS) themselves, and until now they had to paste them in `settings.toml`. Zjef wants a professional guide with real screens, and a place in Instellingen to change links and add more.
- Screens: real screenshots of Canvas (Thomas More) and Outlook on the web, taken in Zjef's Chrome on 2026-12-08. Names, courses, events and both feed links were blurred on the page itself before the screenshot. The images were first only in Figma. Since the build they are also in the repo, cropped.
- Guide windows: Canvas 2 steps (Kalender, Kalenderfeed, copy the link), Outlook 4 steps (Gedeelde agenda's, choose the agenda, "Kan alle details weergeven" and Publiceren, copy the ICS link), Andere agenda 1 step (text only, any ICS link). Every window has the screenshot with an amber marking, a short explanation, step dots, and on the last step a paste field. Outlook step 1 has a button that opens the Outlook settings page directly (checked: `outlook.office.com/calendar/options/calendar/SharedCalendars` opens it). A pasted Outlook HTML link is converted to the ICS link automatically.
- Instellingen: a card "Agenda's" above Achtergrond with one row per agenda (tile, name, kind, status) and "Wijzigen", plus "+ Agenda toevoegen". Dialogs: choose the kind (Canvas, Outlook, Andere agenda), and edit (name, hidden link with "Toon", "Hoe vind ik deze link?", Verwijderen).
- First start: "Welkom bij Blok" with the logo and checkboxes for Canvas, Outlook and Andere agenda, then the guides one after the other. "Later" goes to the app.
- Not verified: the steps for other agenda apps (Google, iCloud) are kept general on purpose, there are no screenshots of them.
- Built 2026-12-08: the screenshots are cropped into `src/app/static/guide/`, the markings are CSS boxes in percent (`src/app/src/lib/guide.ts`). Agenda's are stored in the database (decision 0007).

## Sync and database (built in MVP step 3)
- `hub-sync` downloads every feed with a link, reads the events and stores them in `%LOCALAPPDATA%\be.zschaeken.studenthub\hub.db` (SQLite). Local and not roaming, because it is a copy of online data.
- Per feed all events are replaced in one transaction. A feed that fails keeps its old events and only gets an error status. One failing feed does not stop the others.
- Feeds removed from the settings are cleaned up together with their events.
- Times: all-day dates stay plain dates (no time zone shift). Timed events are stored in UTC. Outlook's "Romance Standard Time" and times without a zone are read as Europe/Brussels.
- Not supported yet: repeat rules (RRULE). Such events are counted as "skipped". Our feeds do not use them.
- Errors never show the feed link. The HTTP part uses Windows' own TLS and certificates.
- First real run (2026-12-07): Canvas 26 events, Outlook 360 events, 0 skipped, 7 seconds. All 358 timed Outlook events matched a hand-calculated UTC check.

## Security rules
- A calendar feed link contains a private token. Anyone with the link can read the calendar. Links are only stored in the local app settings, never in the repo. `*.ics` is in `.gitignore`.
- Never put a real feed link, real course data or real names in an issue, screenshot, test or commit. Tests use made-up feeds.

## Sources
- [Microsoft Learn: publish and subscribe calendars](https://learn.microsoft.com/exchange/sharing/publish-subscribe-calendars)
- [Microsoft Q&A: calendar subscription does not refresh](https://learn.microsoft.com/en-au/answers/questions/4479407/calendar-subscription-does-not-refresh)
- [GitHub tauri-apps/tauri #5889: memory usage with WebView2](https://github.com/tauri-apps/tauri/issues/5889)
- [DEV (Hopp): Tauri vs Electron, the real trade-offs](https://dev.to/gethopp/tauri-vs-electron-performance-bundle-size-and-the-real-trade-offs-1el4)
