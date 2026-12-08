# 0006: The app is called "Blok", with a logo of week blocks

- Date: 2026-12-08
- Status: accepted

## Context
"Student Hub" was a working name. Zjef did not like it or the first logo. It describes a category, not a product, and many school portals and apps already use "student hub". The app is for students in Flanders who combine school, a student job and their own activities. The name has to be short, easy to say in Dutch and English, and fit a planner.

## Decision
- Name: **Blok**. It has two meanings for the audience: time blocks in a week planner, and "blokken", the Flemish word for studying hard before exams.
- Logo: a rounded square with an indigo to blue gradient (close to the app's accent colour `#007aff`) and four rounded blocks like a week view. White blocks are lessons and tasks, one amber block is a deadline. One drawing in two places: `src/app/src/lib/Logo.svelte` (sidebar) and `src/app/src-tauri/icons/logo.svg` (app icons, made with `npm run tauri icon`).
- What changes: `productName`, window title, page title, user agent (`Blok/0.1.0`), the Task Scheduler task ("Blok bijwerken"), the tester guide.
- What stays: the identifier `be.zschaeken.studenthub` and the LaunchAgent label. The identifier decides the data folder, so changing it would hide everyone's data. Crate names (`hub-core`, `hub-app`) also stay: users never see them.
- Old task: if "Student Hub bijwerken" exists, the switch counts it as on, and the next start registers "Blok bijwerken" and only then removes the old one.

## Alternatives
- **Kwartier**: clear for Flemish students (a quarter hour, an academic quarter), but long and hard to say for English speakers.
- **Weekwijs**: says what the app does, but sounds like an education brand and is long.
- Keep **Student Hub**: generic, no character, and easy to confuse with school portals.
- A search on 2026-12-08 found no planner apps with these names in the App Store or on student.be, but a web search is not a trademark check. Before selling the app: check BOIP (Benelux) and EUIPO.

## Consequences
- The bundle is called `Blok.app` / `Blok_0.1.0_universal.dmg` on the Mac and "Blok" on Windows.
- The Figma file and older docs keep "Student Hub" as history.
- If a trademark check fails later, only the name changes: the identifier is separate.
