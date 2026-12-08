# 0002: Stack for the student hub desktop app

- Date: 2026-12-07 (updated same day after research on background sync)
- Status: accepted (2026-12-07). Extended by 0003: also macOS. The separate `hub-sync` program is replaced by `hub-app --sync` in 0005.

## Context
Idea F is a Windows desktop app. Data is stored only on the PC and must be readable offline. No phone version and no user accounts for now. Zjef does not want the app running all day: data should refresh in the background every 30 to 60 minutes, and the window should only run when opened. Zjef already built Frog with a Rust backend and Svelte frontend, and knows React and Next.js.

## Decision
- **Rust core library** (`hub-core`): reads ICS feeds, handles templates, writes to SQLite. Shared by both programs below.
- **`hub-sync`**: small Rust command-line program without a window. Started by Windows Task Scheduler every 60 minutes and at login. Runs a few seconds, then exits.
- **`hub` app**: Tauri 2 window with Svelte + TypeScript. Only runs when opened. Reads the database, and can start a sync through `hub-core`.
- **SQLite** as the local database.

## Alternatives
- One Tauri app that stays in the tray all day: simpler, but on Windows the hidden WebView2 window still uses about as much memory as Electron. Not light. (GitHub tauri-apps/tauri #5889)
- Electron: everything in JavaScript, but large installer, and the background part would need Node or a running process.
- Background sync logic in TypeScript: would need the window or Node to run, so it cannot run light from Task Scheduler.
- React instead of Svelte for the screens: also fine, Zjef knows it. Svelte chosen because Frog already uses it and it builds smaller apps. Easy to change before coding starts.

## Consequences
- Nothing runs between syncs, so almost no memory or battery use.
- Two programs to build and install, but they share one core library.
- The app has to register and remove the scheduled task itself (on install and uninstall).
- Zjef reuses Rust and Svelte experience from Frog.
