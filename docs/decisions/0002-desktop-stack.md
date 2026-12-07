# 0002: Stack for the student hub desktop app

- Date: 2026-12-07
- Status: proposed (waiting for Zjef)

## Context
Idea F is a desktop app for Windows. It must start with the PC, show a tray icon, work offline, and store data only on the PC. No phone version and no user accounts for now. Zjef already knows TypeScript, React and Next.js. The repo is public, so other students should be able to run it.

## Decision
- Tauri 2 for the desktop shell (window, tray icon, autostart).
- React + TypeScript + Vite for the screens.
- SQLite as the local database.
- Most logic (fetching and reading ICS feeds, sync, status) in TypeScript, so only a little Rust is needed.

## Alternatives
- Electron: everything in JavaScript, so easier to start. Not chosen because the installer is much bigger and it uses more memory for an app that runs all day.
- Web app (Next.js): known stack, but it cannot start with Windows or sit in the tray, and offline is harder.
- .NET (WPF or WinUI): good on Windows, but a new language and no reuse of React knowledge.

## Consequences
- Small app that is fine to run in the background all day.
- Zjef has to learn a little Rust and the Tauri setup (Rust toolchain on Windows).
- The data logic is separate from the screens, so a cloud sync could be added later without starting over.
