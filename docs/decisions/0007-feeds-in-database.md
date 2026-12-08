# 0007: Agenda links live in the database, managed in the app

- Date: 2026-12-08
- Status: accepted (changes the settings file part of 0002)

## Context
Until now every agenda link (Canvas, Outlook) was pasted by hand in `settings.toml`. That is hard for normal users: the file is hidden in AppData, TextEdit on the Mac turns quotes into curly quotes, and the Claude desktop app cannot write it (MSIX). Zjef wants a guide with real screens and a place in Instellingen to change, delete and add links, also several of the same kind.

## Decision
- Links are stored in a new table `feeds` in `hub.db` (schema version 8): name, kind (canvas, outlook, other), link.
- The app adds, changes and deletes them (Instellingen > Agenda's, the guide windows and the welcome screen). Rust checks every link before it is saved (`hub-core/src/feeds.rs`): https only, `webcal://` becomes `https://`, an Outlook HTML link becomes the ICS link, and a link of the wrong kind gets a clear message. Error messages never contain the link.
- Links that are still in an old `settings.toml` are copied once (preference `feeds_imported`). After that only the database counts, so a deleted agenda does not come back.
- The feed name stays the key for events and choices. A rename moves events, status, priorities and cancellations along. A delete removes them.
- `settings.toml` only keeps `sync_interval_minutes`.
- The window never gets the full link, except when the user clicks "Toon".

## Alternatives
- Keep `settings.toml` and let the app write it: one file for people and the app at the same time gives conflicts and lost comments. Writing TOML back also needs an extra crate.
- Store links in the system keychain: safer, but it is a different API on Windows and macOS and the database already lives in the user's own folder. Can come later if Blok is sold.

## Consequences
- Users never have to open a file. The first start shows a welcome screen with the guides.
- Links are in `hub.db` in plain text, like before in the settings file. Same risk, same folder rights.
- `hub-sync` (developer tool) reads the same database, so it has no links until they are added in the app.
