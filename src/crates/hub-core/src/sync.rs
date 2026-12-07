//! Een volledige sync-ronde: feeds ophalen, lezen en opslaan.
//!
//! Wordt aangeroepen door `hub-sync` (Task Scheduler) en door de knop "sync now" in de app.

use crate::settings::Settings;

/// Resultaat van een sync-ronde, zodat de aanroeper kan tonen wat er gebeurde.
#[derive(Debug, Default)]
pub struct SyncReport {
    pub sources_ok: usize,
    pub sources_failed: usize,
}

/// Voert een sync uit voor alle feeds met een ingevulde link.
///
/// Nog niet gebouwd: geeft een leeg rapport terug. Stap 3 van de MVP haalt
/// hier de feeds een voor een op en slaat ze op in SQLite.
pub fn run(_settings: &Settings) -> Result<SyncReport, String> {
    Ok(SyncReport::default())
}
