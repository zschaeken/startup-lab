# 0009: The app is called "Onefold", with a logo of a folded 1

- Date: 2026-12-08
- Status: accepted
- Replaces: the name and logo part of 0006

## Context
Zjef found "Blok" dumb, not professional and not catchy. He wanted a name that says: everything in one place, school, work, organised, clean and custom. English or an invented word was fine. The name has to be easy to say in Dutch and English.

## Decision
- Name: **Onefold**, one word. One + fold: everything folded into one. It is said the same way in Dutch and English.
- Logo: the number 1 made from one strip of paper that is folded once, drawn like origami. The strip is white paper, each face has its own tint (white and three shades of light orange), on a rounded square that goes from yellow to orange. The fold line rises 22.5 degrees, so the flag leaves at 45 degrees, like a real folded strip. One drawing in two places: `src/app/src/lib/Logo.svelte` and `src/app/src-tauri/icons/logo.svg` (app icons, made with `npm run tauri icon`). In Figma it is component "Logo Onefold / L3" in section "6. Naam en logo: Onefold" on the current design page.
- Why a light tile: the first pick (D2) had yellow and orange faces on a dark tile. Zjef found a dark tile odd because the app is light. Of three light tiles, the orange one with a white 1 (L3) is the only one that stays clear on both a dark and a light taskbar.
- What changes: `APP_NAME`, `productName`, window titles, page title, user agent (`Onefold/0.1.0`), the npm package name (`onefold`), the workflow artifact (`onefold-mac`), the Task Scheduler tasks ("Onefold bijwerken", "Onefold openen bij aanmelden"), the tester guide.
- What stays: the identifier `be.zschaeken.studenthub`, the LaunchAgent labels and the crate names (`hub-core`, `hub-app`). The identifier decides the data folder, so changing it would hide everyone's data.
- Old tasks: if "Blok bijwerken", "Student Hub bijwerken" or "Blok openen bij aanmelden" exists, the switch counts it as on. The next start of the installed app registers the new task and only then removes the old one.
- The app accent colour stays blue for now. Whether it follows the logo (orange) is a later choice.

## Alternatives
- Names that were proposed and not picked: Atrio, Deskora, Weekfold, Tessera, Corelo, Docket.
- Names dropped because a near-identical app exists: Homeroom (student planner), Dayboard (tasks, links and calendar on one page), Dayfold (planner), Kanso (three productivity apps), Trove and Stow (bookmark and link managers).
- Logo directions that were not picked (all in the Figma section): A open sheet, B the O with a folded corner, C a check from a folded strip, E a pocket with coloured cards, F the O cut diagonally. Of the folded 1: the first blue version (D), D1 ribbon in orange and pink, D2 on a dark tile, D3 black and red on paper colour, D4 slanted on mint green, L1 on a white tile, L2 on a cream tile.
- The only other "Onefold" found on 2026-12-08 is a small web framework for developers on Product Hunt. One or two web searches per name is not a trademark check. Domain names and the Microsoft Store were not looked up. Before selling the app: check BOIP (Benelux) and EUIPO.

## Consequences
- The bundle is called `Onefold.app` / `Onefold_0.1.0_universal.dmg` on the Mac and "Onefold" on Windows.
- On Windows the installer puts the app in `%LOCALAPPDATA%\Onefold`. The old install in `%LOCALAPPDATA%\Blok` stays until it is removed by hand. When removing it, never tick "delete the application data": both names share the same data folder.
- The Figma file and older docs keep "Blok" and "Student Hub" as history.
- If a trademark check fails later, only the name changes: the identifier is separate.
