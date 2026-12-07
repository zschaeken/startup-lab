// Geen consolevenster in release: Task Scheduler start dit elk uur,
// en een flitsend zwart venster zou storen.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::process::ExitCode;

fn main() -> ExitCode {
    // Exitcode 1 bij een fout, zodat Task Scheduler "laatste resultaat: mislukt" toont.
    match hub_core::sync::run() {
        Ok(report) => {
            println!(
                "sync klaar: {} bronnen ok, {} mislukt",
                report.sources_ok, report.sources_failed
            );
            ExitCode::SUCCESS
        }
        Err(reason) => {
            eprintln!("sync mislukt: {reason}");
            ExitCode::FAILURE
        }
    }
}
