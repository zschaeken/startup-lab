//! Een volledige sync-ronde: feeds ophalen, lezen en opslaan.
//!
//! Wordt aangeroepen door de app (knop, bij openen en `--sync`) en door `hub-sync`.

use std::path::Path;

use crate::feed;
use crate::fetch;
use crate::feeds::Feed;
use crate::settings::Settings;
use crate::store::Store;

/// Wat er met een feed gebeurde.
#[derive(Debug)]
pub struct FeedOutcome {
    pub name: String,
    pub result: Result<FeedStats, String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FeedStats {
    pub stored: usize,
    pub skipped: usize,
}

/// Resultaat van een sync-ronde, zodat de aanroeper kan tonen wat er gebeurde.
#[derive(Debug, Default)]
pub struct SyncReport {
    pub outcomes: Vec<FeedOutcome>,
    /// Bronnen zonder agenda (bv. weggehaald in de app) die opgeruimd zijn.
    pub removed_sources: usize,
}

impl SyncReport {
    pub fn failed_count(&self) -> usize {
        self.outcomes.iter().filter(|outcome| outcome.result.is_err()).count()
    }
}

/// Synct alle gekoppelde agenda's.
///
/// Een feed die mislukt, stopt de andere niet. Alleen een probleem met de
/// database zelf breekt de hele ronde af. Links uit een oud settings.toml
/// worden eerst een keer overgenomen.
pub fn run(settings: &Settings, db_path: &Path) -> Result<SyncReport, String> {
    let mut store = Store::open(db_path)?;
    store.import_feeds(&settings.feeds)?;
    let active = store.feeds()?;
    let names: Vec<&str> = active.iter().map(|feed| feed.name.as_str()).collect();

    let mut report = SyncReport {
        removed_sources: store.remove_sources_except(&names)?,
        ..SyncReport::default()
    };
    for feed in &active {
        let result = sync_feed(&mut store, feed);
        if let Err(reason) = &result {
            store.mark_failed(&feed.name, feed.kind, reason)?;
        }
        report.outcomes.push(FeedOutcome { name: feed.name.clone(), result });
    }
    Ok(report)
}

fn sync_feed(store: &mut Store, feed: &Feed) -> Result<FeedStats, String> {
    let raw = fetch::fetch_feed(&feed.url)?;
    let parsed = feed::parse_events(&raw);
    store.replace_events(&feed.name, feed.kind, &parsed.events)?;
    Ok(FeedStats { stored: parsed.events.len(), skipped: parsed.skipped })
}
