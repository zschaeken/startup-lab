# 0003: Also support macOS

- Date: 2026-12-08
- Status: accepted

## Context
Decision 0002 made the student hub a Windows app. A second tester (a student at the same school, so also Canvas and Outlook) uses a Mac. A tester other than the builder finds problems the builder no longer sees.

## Decision
- The app also runs on macOS. Windows stays the main platform.
- File locations come from a cross-platform helper instead of `%APPDATA%` and `%LOCALAPPDATA%`. Done in MVP step 4, while there is little code.
- Hourly background sync: Task Scheduler on Windows, launchd (a LaunchAgent) on macOS. Both in MVP step 9.
- Mac builds are made by GitHub Actions on a macOS runner, because a Mac app cannot be built on Windows. New MVP step 10.
- No Apple notarization for now. The tester opens the app once with right-click, Open (or "Open Anyway" in Privacy & Security).
- The tester only gets the app when the MVP is complete, so feedback is about usefulness and not about missing parts.

## Alternatives
- Windows only: simpler, but no second tester.
- Web version for the Mac user: loses offline use, autostart and background sync, which are the core of the app.
- Apple Developer account for notarization: about 99 euro per year, not worth it for one tester.

## Consequences
- A bit more code: one helper for paths, two scheduler implementations.
- Every change must also build on macOS. GitHub Actions checks this.
- The Mac build is never tested by hand by the builder, only by the tester.
