// Geen consolevenster in release: Task Scheduler start dit elk uur,
// en een flitsend zwart venster zou storen.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::process::ExitCode;

use hub_core::settings;
use hub_core::sync::{self, SyncReport};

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

    let db_path = settings::default_db_path().map_err(|err| err.to_string())?;
    println!("database: {}", db_path.display());
    let report = sync::run(&settings, &db_path)?;
    print_report(&report);

    if report.failed_count() > 0 {
        return Err(format!("{} feed(s) mislukt, oude data blijft bewaard", report.failed_count()));
    }
    Ok(())
}

fn print_report(report: &SyncReport) {
    for outcome in &report.outcomes {
        match &outcome.result {
            Ok(stats) => println!(
                "{}: {} events opgeslagen, {} overgeslagen",
                outcome.name, stats.stored, stats.skipped
            ),
            Err(reason) => println!("{}: mislukt: {reason}", outcome.name),
        }
    }
    if report.removed_sources > 0 {
        println!("{} oude bron(nen) opgeruimd", report.removed_sources);
    }
}
