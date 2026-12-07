//! Een volledige sync-ronde: feeds ophalen, lezen en opslaan.
//!
//! Wordt aangeroepen door `hub-sync` (Task Scheduler) en door de knop "sync now" in de app.

/// Resultaat van een sync-ronde, zodat de aanroeper kan tonen wat er gebeurde.
#[derive(Debug, Default)]
pub struct SyncReport {
    pub sources_ok: usize,
    pub sources_failed: usize,
}

/// Voert een sync uit.
///
/// Nog niet gebouwd: geeft een leeg rapport terug. Volgende stap is
/// de feed-links uit de lokale instellingen lezen en ze een voor een ophalen.
pub fn run() -> Result<SyncReport, String> {
    Ok(SyncReport::default())
}
