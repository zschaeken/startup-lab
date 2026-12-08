# 0004: Glass background with an own photo, built in CSS

- Date: 2026-12-08
- Status: accepted

## Context
Zjef wants to choose a glass background in the MVP. Tauri offers system effects (Mica on Windows 11, vibrancy and Liquid Glass on macOS), but real Liquid Glass only exists on macOS 26 and uses an Apple API that is not public. Windows is the main platform, and a Mac tester gets the same app later.

## Decision
The user picks an own photo in Instellingen. The window shows it behind everything, and the sidebar and the big cards are semi-transparent with a blur (`backdrop-filter`). A "Leesbaarheid" slider controls a light layer over the photo. "Effen" stays the default.

Update 2026-12-08: Zjef wants the glass to look like Windows Acrylic, still over the own photo (not the real system effect). So every glass surface has three layers: the blur, a light grey-blue tint (`--acrylic-tint`) and a fine noise texture (`--acrylic-noise`, an SVG in the CSS with 7 % opacity). The noise is what makes it look like a matte material instead of plain frosted glass. The photo is copied into the app data folder and never leaves the computer.

## Alternatives
- System effect only: no own photo, a different look per platform, and a transparent window plus a private Apple API on macOS. Can still come later as an extra choice.
- Both at once: more work and two looks to test before the MVP is done.

## Consequences
- Same code and look on Windows and macOS, testable on Zjef's laptop.
- Blur costs graphics power, so only the sidebar and large cards get it, not every event block.
- Text that sits directly on the photo (titles, subtitles) needs a darker colour, and a busy or dark photo needs the slider. We have to test with a few different photos.
- An Instellingen screen is needed first (MVP step 8b).
