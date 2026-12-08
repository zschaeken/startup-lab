// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use hub_core::schedule::SYNC_ARG;

fn main() {
    // De Taakplanner (Windows) en launchd (macOS) starten de app elk uur met --sync.
    // Dan alleen de feeds ophalen en stoppen: geen venster, geen WebView.
    if std::env::args().any(|arg| arg == SYNC_ARG) {
        std::process::exit(hub_app_lib::sync_in_background());
    }
    hub_app_lib::run()
}
