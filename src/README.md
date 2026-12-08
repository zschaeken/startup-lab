# Student hub: code

See `docs/product/hub-foundation.md` for what the app does and `docs/decisions/0002-desktop-stack.md` for why this stack.

## Structure
| Folder | What | Runs when |
|---|---|---|
| `crates/hub-core` | Shared logic: reading feeds, templates, local database | Used by the two programs below |
| `crates/hub-sync` | Developer tool: syncs once and explains the result in the console | When you run `cargo run -p hub-sync` |
| `app/` | The window: Svelte + TypeScript screens in `app/src`, Tauri (Rust) in `app/src-tauri` | When you open it, and every hour as `hub-app --sync` (no window) if "Op de achtergrond bijwerken" is on in Instellingen |

All three Rust parts are one Cargo workspace (`Cargo.toml` in this folder), so they share one `target/` build folder.

## Requirements (Windows)
- Rust (stable, MSVC toolchain)
- Visual Studio Build Tools with "Desktop development with C++"
- Node.js and npm
- WebView2 (already on Windows 11)

## Commands
Run from this `src` folder unless noted.

```powershell
cargo test -p hub-core
```

```powershell
cargo run -p hub-sync
```

Window in development mode (first time: `npm install` in `app`):

```powershell
cd app; npm run tauri dev
```

Note: the first Rust build compiles all dependencies and takes several minutes of heavy CPU.

## Settings
The first run of `hub-sync` (or the app) creates the settings file: `%APPDATA%\be.zschaeken.studenthub\settings.toml` on Windows, `~/Library/Application Support/be.zschaeken.studenthub/settings.toml` on macOS. It only holds the sync interval. Agenda links are added in the app (Instellingen > Agenda's) and stored in `hub.db` (decision 0007). Links are only shown shortened (host only), never in full.

## Privacy
Never put real feed links or real calendar data in code, tests or commits. Tests use made-up data.
