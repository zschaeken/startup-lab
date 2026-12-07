//! Basistypes die door de hele app gebruikt worden.

use chrono::{DateTime, NaiveDate, Utc};

/// Waar een event vandaan komt. Bepaalt hoe het gesynct wordt.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SourceKind {
    /// Canvas kalenderfeed (ICS-link): deadlines en opdrachten.
    Canvas,
    /// Gepubliceerde Outlook-kalender (ICS-link): lessen en eigen afspraken.
    Outlook,
    /// Zelf ingegeven via een activiteit-template (job, training, match).
    Manual,
}

/// Soort activiteit-template. Het soort bepaalt welke velden gevraagd worden.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TemplateKind {
    WorkShift,
    Training,
    Match,
    Free,
}

/// Wanneer een event plaatsvindt.
///
/// Deadlines in Canvas zijn vaak "hele dag" zonder uur. Die mogen we niet
/// omrekenen naar UTC, anders schuift de datum soms een dag op.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EventTime {
    AllDay(NaiveDate),
    At(DateTime<Utc>),
}

impl EventTime {
    /// Tekst voor de database: "2026-11-08" of "2026-11-15T17:00:00Z".
    /// Beide sorteren goed als tekst, zodat de weekweergave simpel kan filteren.
    pub fn to_db_text(&self) -> String {
        match self {
            EventTime::AllDay(date) => date.format("%Y-%m-%d").to_string(),
            EventTime::At(moment) => moment.format("%Y-%m-%dT%H:%M:%SZ").to_string(),
        }
    }

    pub fn is_all_day(&self) -> bool {
        matches!(self, EventTime::AllDay(_))
    }
}

/// Een event uit een feed, klaar om op te slaan.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Event {
    /// Unieke sleutel binnen een bron: UID, plus RECURRENCE-ID als die bestaat.
    pub key: String,
    pub title: String,
    pub description: Option<String>,
    pub location: Option<String>,
    pub url: Option<String>,
    pub start: EventTime,
    pub end: EventTime,
}
