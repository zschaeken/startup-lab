# 0005: The app itself does the hourly sync (`--sync`), switched on in Instellingen

- Date: 2026-12-08
- Status: accepted (replaces the "separate `hub-sync` program" part of 0002)

## Context
Decision 0002 planned a separate program, `hub-sync`, started every hour by Windows Task Scheduler. For a real install that means the installer has to ship two programs and the app has to find the second one on disk. On the Mac it is the same problem inside the `.app` bundle. The foundation doc also said the app would register the task by itself on first start, without asking.

## Decision
- The app program has a second mode: `hub-app --sync` fetches the feeds and stops, without a window or WebView. Task Scheduler (Windows) and launchd (macOS) start that every `sync_interval_minutes` from the settings file (default 60).
- The task is switched on and off with "Op de achtergrond bijwerken" in Instellingen. It is off until the user turns it on.
- Windows: one task "Student Hub bijwerken" (since decision 0006: "Blok bijwerken", the old task is replaced on the next start), made from an XML file with `schtasks`. At the set interval, also on battery, and a missed run follows as soon as the PC is on again (`StartWhenAvailable`). That replaces a separate "at login" trigger.
- macOS: a LaunchAgent `be.zschaeken.studenthub.sync` with `StartInterval` (the interval in seconds) and `RunAtLoad`.
- The app remembers the path and interval it registered. If the app moved (for example on the Mac from the disk image to Applications) or the interval changed, it registers again on the next start.
- `hub-sync` stays as a developer tool that explains a sync in the console.

## Alternatives
- Ship `hub-sync` as a Tauri sidecar (`bundle.externalBin`): works, but needs an extra build step that copies and renames the program per platform. More to go wrong for the same result.
- Keep the app running in the system tray: Zjef chose "not running all day" (foundation doc).
- Register the task silently on first start: changes the user's system without asking. A switch is clearer and easier to undo.
- `schtasks /Create /SC HOURLY` without XML: cannot turn off "do not start on battery", so a laptop on battery would skip most syncs.

## Consequences
- One program to install, sign and update.
- Background sync only works after the user turns it on once. The app still syncs on open when the data is older than 15 minutes.
- The macOS part cannot be tested on Windows. Only the plist text has tests. The Mac tester checks it in step 10.
- In development the task points to `target\debug\hub-app.exe`. Turn it off again after testing.
