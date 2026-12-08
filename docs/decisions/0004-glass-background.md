# 0004: Glass background with an own photo, built in CSS

- Date: 2026-12-08
- Status: accepted

## Context
Zjef wants to choose a glass background in the MVP. Tauri offers system effects (Mica on Windows 11, vibrancy and Liquid Glass on macOS), but real Liquid Glass only exists on macOS 26 and uses an Apple API that is not public. Windows is the main platform, and a Mac tester gets the same app later.

## Decision
The user picks an own photo in Instellingen. The window shows it behind everything, and the sidebar and the big cards are semi-transparent with a blur (`backdrop-filter`). A "Leesbaarheid" slider controls a light layer over the photo. "Effen" stays the default.

Update 2026-12-08: Zjef wants the glass to look like Windows Acrylic, still over the own photo (not the real system effect). So every glass surface has three layers: the blur, a light grey-blue tint (`--acrylic-tint`) and a fine noise texture (`--acrylic-noise`, an SVG in the CSS with 7 % opacity). The noise is what makes it look like a matte material instead of plain frosted glass.

Update 2026-12-08, after Zjef tried his own photo: text that sat directly on a busy photo (page titles, the empty Links page) was not readable, and he does not want a slider. So the "Leesbaarheid" slider is gone and the layers are fixed, built like a Windows 11 app: the photo with a 20 % white layer, one Acrylic layer over the whole window (tint 68 %, blur 40 px, noise), the sidebar directly on it, the content on a lighter layer (white 50 %) with a rounded corner next to the sidebar, and cards at white 78 % on top. Grey text is a bit darker in photo mode. No text ever sits directly on the photo. One blur for the whole window instead of one per card is also lighter for the graphics card.

Update 2026-12-08: with the soft layers Zjef could not tell what was on his photo. So there are two fixed styles in Instellingen, each checked for readability with a busy photo: **Zacht** (default, the layers above) and **Duidelijk** (window acrylic tint 42 % with a 14 px blur, white layer over the photo 10 %, no separate content layer, cards at 82 %, darker grey text). Two tested styles instead of a slider: a slider allows in-between values nobody checked. The photo is copied into the app data folder and never leaves the computer.

Update 2026-12-08: the native Windows title bar cannot show the acrylic, so on Windows the app draws its own bar (`TitleBar.svelte`, 32 px, the Windows 11 buttons in Segoe Fluent Icons). `decorations: false` only lives in `tauri.windows.conf.json`, so the Mac keeps its own title bar with the traffic lights. Dragging and double-click to maximize come from `data-tauri-drag-region`. Without a photo the bar has the sidebar colour.

## Alternatives
- System effect only: no own photo, a different look per platform, and a transparent window plus a private Apple API on macOS. Can still come later as an extra choice.
- Both at once: more work and two looks to test before the MVP is done.

## Consequences
- Same code and look on Windows and macOS, testable on Zjef's laptop.
- Blur costs graphics power, so only the sidebar and large cards get it, not every event block.
- Text that sits directly on the photo (titles, subtitles) needs a darker colour, and a busy or dark photo needs the slider. We have to test with a few different photos.
- An Instellingen screen is needed first (MVP step 8b).
