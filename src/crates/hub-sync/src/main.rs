// Geen consolevenster in release: Task Scheduler start dit elk uur,
// en een flitsend zwart venster zou storen.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::process::ExitCode;

use hub_core::settings::{self, Settings};
use hub_core::sync;

fn main() -> ExitCode {
    // Exitcode 1 bij een fout, zodat Task Scheduler "laatste resultaat: mislukt" toont.
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(reason) => {
            eprintln!("sync mislukt: {reason}");
            ExitCode::FAILURE
        }
    }
}

fn run() -> Result<(), String> {
    let path = settings::default_path().map_err(|err| err.to_string())?;
    let settings = settings::load_or_create(&path)
        .map_err(|err| format!("instellingen in {} : {err}", path.display()))?;

    println!("instellingen: {}", path.display());
    if settings.active_feeds().count() == 0 {
        // Geen fout: na de eerste start is het bestand nog leeg.
        println!("nog geen feed-links ingevuld. Open het bestand hierboven en plak je links.");
        return Ok(());
    }

    print_feeds(&settings);
    let report = sync::run(&settings)?;
    println!(
        "sync klaar: {} bronnen ok, {} mislukt",
        report.sources_ok, report.sources_failed
    );
    Ok(())
}

fn print_feeds(settings: &Settings) {
    for feed in settings.active_feeds() {
        // Nooit de volledige link tonen: die bevat een geheime token.
        println!("feed: {} ({:?}) {}", feed.name, feed.kind, settings::redact_url(&feed.url));
    }
}
