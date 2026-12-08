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

    /// Omgekeerde van `to_db_text`. `None` bij tekst die niet klopt.
    pub fn from_db_text(text: &str) -> Option<EventTime> {
        if let Ok(date) = NaiveDate::parse_from_str(text, "%Y-%m-%d") {
            return Some(EventTime::AllDay(date));
        }
        DateTime::parse_from_rfc3339(text)
            .ok()
            .map(|moment| EventTime::At(moment.with_timezone(&Utc)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn db_text_round_trip() {
        let day = EventTime::AllDay(NaiveDate::from_ymd_opt(2026, 12, 8).unwrap());
        let moment = EventTime::At(Utc.with_ymd_and_hms(2026, 12, 8, 7, 30, 0).unwrap());
        assert_eq!(EventTime::from_db_text(&day.to_db_text()), Some(day));
        assert_eq!(EventTime::from_db_text(&moment.to_db_text()), Some(moment));
        assert_eq!(EventTime::from_db_text("geen datum"), None);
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
