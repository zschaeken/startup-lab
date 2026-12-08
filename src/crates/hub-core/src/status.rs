//! Sync-status per bron, als korte tekst voor de gebruiker.
//!
//! Offline werken mag, maar de gebruiker moet altijd zien hoe oud de data is.

use chrono::{DateTime, Utc};
use serde::Serialize;

use crate::store::SourceStatus;

/// Na zoveel uur zonder gelukte sync krijgt een bron een zichtbare waarschuwing.
const OLD_AFTER_HOURS: i64 = 24;
/// Bij het openen van de app syncen we als de laatste poging langer geleden is.
pub const AUTO_SYNC_AFTER_MINUTES: i64 = 15;

/// Toestand van een bron. De UI kiest hiermee een kleur of icoon.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SyncState {
    Ok,
    /// Gelukt, maar langer dan een dag geleden.
    Old,
    /// De laatste poging mislukte. Oude data blijft zichtbaar.
    Failed,
    /// Nog nooit gesynct.
    Never,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct StatusView {
    pub name: String,
    pub state: SyncState,
    pub label: String,
    /// Korte versie voor de zijbalk: "3 min", "2 u", "fout".
    pub short: String,
}

/// Een regel voor alle bronnen samen, onderaan de zijbalk.
///
/// Alles in orde: rustig "Bijgewerkt 5 min geleden". Gaat er iets mis, dan noemt hij
/// de bron met het ergste probleem. Zo is de status alleen opvallend als het nodig is.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct StatusSummary {
    pub state: SyncState,
    pub text: String,
}

pub fn summarize(views: &[StatusView]) -> Option<StatusSummary> {
    // Bij gelijke ernst houdt max_by_key de laatste; de volgorde maakt dan niet uit.
    let worst = views.iter().max_by_key(|view| severity(view.state))?;
    let text = match worst.state {
        SyncState::Ok => capitalize(&worst.label),
        SyncState::Old => format!("{}: verouderd", worst.name),
        SyncState::Failed => format!("{}: bijwerken mislukt", worst.name),
        SyncState::Never => "Nog niet bijgewerkt".to_string(),
    };
    Some(StatusSummary { state: worst.state, text })
}

/// Hoe erg een toestand is: een mislukte sync weegt het zwaarst.
fn severity(state: SyncState) -> u8 {
    match state {
        SyncState::Ok => 0,
        SyncState::Never => 1,
        SyncState::Old => 2,
        SyncState::Failed => 3,
    }
}

fn capitalize(text: &str) -> String {
    let mut chars = text.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().chain(chars).collect(),
        None => String::new(),
    }
}

/// Zet de status uit de database om naar een tekst zoals "bijgewerkt 5 min geleden".
pub fn describe(name: &str, status: Option<&SourceStatus>, now: DateTime<Utc>) -> StatusView {
    let last_success = status.and_then(|status| parse_utc(status.last_success.as_deref()?));
    let last_error = status.and_then(|status| status.last_error.clone());

    let short = match (&last_error, last_success) {
        (Some(_), _) => "fout".to_string(),
        (None, Some(success)) => short_age(success, now),
        (None, None) => "nog niet".to_string(),
    };
    let (state, label) = match (last_error, last_success) {
        (Some(error), Some(success)) => (
            SyncState::Failed,
            format!("bijwerken mislukt: {error}. Data van {}", relative_age(success, now)),
        ),
        (Some(error), None) => (SyncState::Failed, format!("bijwerken mislukt: {error}")),
        (None, Some(success)) if (now - success).num_hours() >= OLD_AFTER_HOURS => {
            (SyncState::Old, format!("verouderd: bijgewerkt {}", relative_age(success, now)))
        }
        (None, Some(success)) => (SyncState::Ok, format!("bijgewerkt {}", relative_age(success, now))),
        (None, None) => (SyncState::Never, "nog niet bijgewerkt".to_string()),
    };
    StatusView { name: name.to_string(), state, label, short }
}

/// Moet de app bij het openen meteen syncen?
///
/// We kijken naar de laatste poging en niet naar de laatste gelukte sync:
/// zonder internet zou de app anders bij elke start opnieuw proberen.
pub fn needs_sync<'a>(statuses: impl IntoIterator<Item = Option<&'a SourceStatus>>, now: DateTime<Utc>) -> bool {
    statuses.into_iter().any(|status| {
        let last_attempt = status.and_then(|status| parse_utc(status.last_attempt.as_deref()?));
        match last_attempt {
            Some(attempt) => (now - attempt).num_minutes() >= AUTO_SYNC_AFTER_MINUTES,
            None => true,
        }
    })
}

/// "net nu", "5 min geleden", "3 uur geleden", "2 dagen geleden".
pub fn relative_age(since: DateTime<Utc>, now: DateTime<Utc>) -> String {
    let minutes = (now - since).num_minutes();
    // Een klok die achterloopt kan een negatief verschil geven: toon dan "net nu".
    if minutes < 1 {
        return "net nu".to_string();
    }
    if minutes < 60 {
        return format!("{minutes} min geleden");
    }
    let hours = minutes / 60;
    if hours < 24 {
        return format!("{hours} uur geleden");
    }
    match hours / 24 {
        1 => "1 dag geleden".to_string(),
        days => format!("{days} dagen geleden"),
    }
}

/// "nu", "5 min", "3 u", "2 d": past naast een naam in de smalle zijbalk.
pub fn short_age(since: DateTime<Utc>, now: DateTime<Utc>) -> String {
    let minutes = (now - since).num_minutes();
    match minutes {
        i64::MIN..1 => "nu".to_string(),
        1..60 => format!("{minutes} min"),
        60..1440 => format!("{} u", minutes / 60),
        _ => format!("{} d", minutes / 1440),
    }
}

/// Leest een tijd zoals de database hem bewaart ("2026-12-08T07:30:00Z").
fn parse_utc(text: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(text).ok().map(|moment| moment.with_timezone(&Utc))
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::{Duration, TimeZone};

    fn now() -> DateTime<Utc> {
        Utc.with_ymd_and_hms(2026, 12, 8, 12, 0, 0).unwrap()
    }

    fn text(moment: DateTime<Utc>) -> String {
        moment.format("%Y-%m-%dT%H:%M:%SZ").to_string()
    }

    fn status(success_ago: Option<Duration>, attempt_ago: Option<Duration>, error: Option<&str>) -> SourceStatus {
        SourceStatus {
            name: "Canvas".to_string(),
            kind: "canvas".to_string(),
            last_attempt: attempt_ago.map(|ago| text(now() - ago)),
            last_success: success_ago.map(|ago| text(now() - ago)),
            last_error: error.map(str::to_string),
            event_count: 3,
        }
    }

    #[test]
    fn relative_age_texts() {
        assert_eq!(relative_age(now(), now()), "net nu");
        assert_eq!(relative_age(now() + Duration::minutes(5), now()), "net nu");
        assert_eq!(relative_age(now() - Duration::minutes(5), now()), "5 min geleden");
        assert_eq!(relative_age(now() - Duration::minutes(59), now()), "59 min geleden");
        assert_eq!(relative_age(now() - Duration::minutes(60), now()), "1 uur geleden");
        assert_eq!(relative_age(now() - Duration::hours(25), now()), "1 dag geleden");
        assert_eq!(relative_age(now() - Duration::days(3), now()), "3 dagen geleden");
    }

    fn view(name: &str, state: SyncState, label: &str) -> StatusView {
        StatusView { name: name.to_string(), state, label: label.to_string(), short: String::new() }
    }

    #[test]
    fn summary_is_calm_when_everything_is_fine() {
        let views = [view("Canvas", SyncState::Ok, "bijgewerkt 5 min geleden"), view("Outlook", SyncState::Ok, "bijgewerkt 5 min geleden")];
        let summary = summarize(&views).unwrap();
        assert_eq!(summary.state, SyncState::Ok);
        assert_eq!(summary.text, "Bijgewerkt 5 min geleden");
    }

    #[test]
    fn summary_names_the_worst_source() {
        let views = [
            view("Canvas", SyncState::Old, "verouderd"),
            view("Outlook", SyncState::Failed, "bijwerken mislukt: geen internet"),
            view("Werk", SyncState::Ok, "bijgewerkt net nu"),
        ];
        let summary = summarize(&views).unwrap();
        assert_eq!(summary.state, SyncState::Failed);
        assert_eq!(summary.text, "Outlook: bijwerken mislukt");
        assert!(summarize(&[]).is_none(), "zonder feeds geen statusregel");
    }

    #[test]
    fn short_age_texts() {
        assert_eq!(short_age(now() + Duration::minutes(5), now()), "nu");
        assert_eq!(short_age(now() - Duration::minutes(3), now()), "3 min");
        assert_eq!(short_age(now() - Duration::minutes(150), now()), "2 u");
        assert_eq!(short_age(now() - Duration::days(3), now()), "3 d");
    }

    #[test]
    fn short_label_per_state() {
        let failed = status(Some(Duration::hours(2)), Some(Duration::minutes(1)), Some("geen internet"));
        assert_eq!(describe("Canvas", Some(&failed), now()).short, "fout");
        assert_eq!(describe("Canvas", None, now()).short, "nog niet");
    }

    #[test]
    fn fresh_source_is_ok() {
        let fresh = status(Some(Duration::minutes(5)), Some(Duration::minutes(5)), None);
        let view = describe("Canvas", Some(&fresh), now());
        assert_eq!(view.state, SyncState::Ok);
        assert_eq!(view.label, "bijgewerkt 5 min geleden");
        assert_eq!(view.short, "5 min");
    }

    #[test]
    fn source_older_than_a_day_gets_a_warning() {
        let old = status(Some(Duration::hours(30)), Some(Duration::hours(30)), None);
        assert_eq!(describe("Canvas", Some(&old), now()).state, SyncState::Old);
    }

    #[test]
    fn failed_source_still_says_how_old_the_data_is() {
        let failed = status(Some(Duration::hours(2)), Some(Duration::minutes(1)), Some("geen internet"));
        let view = describe("Canvas", Some(&failed), now());
        assert_eq!(view.state, SyncState::Failed);
        assert_eq!(view.label, "bijwerken mislukt: geen internet. Data van 2 uur geleden");
    }

    #[test]
    fn unknown_source_was_never_synced() {
        assert_eq!(describe("Canvas", None, now()).state, SyncState::Never);
    }

    #[test]
    fn needs_sync_looks_at_the_last_attempt() {
        let recent = status(Some(Duration::minutes(5)), Some(Duration::minutes(5)), None);
        let old = status(Some(Duration::minutes(20)), Some(Duration::minutes(20)), None);
        // Mislukt maar net geprobeerd: niet meteen opnieuw.
        let failed_recently = status(None, Some(Duration::minutes(2)), Some("geen internet"));

        assert!(!needs_sync([Some(&recent)], now()));
        assert!(!needs_sync([Some(&recent), Some(&failed_recently)], now()));
        assert!(needs_sync([Some(&recent), Some(&old)], now()));
        assert!(needs_sync([Some(&recent), None], now()), "nieuwe feed zonder status");
        assert!(!needs_sync([], now()), "geen feeds, niets te doen");
    }
}
