//! De prullenbak van de agenda, zoals het venster ze toont.
//!
//! Wat je uit de agenda weghaalt blijft `store::TRASH_DAYS` dagen staan, zodat je een
//! vergissing kan terugdraaien. De opslag zelf zit in `store.rs`.

use chrono::{DateTime, TimeZone, Utc};
use serde::Serialize;

use crate::model::EventTime;
use crate::store::{TRASH_DAYS, TrashRow};
use crate::titles;

/// Een regel in de prullenbak.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct TrashItem {
    pub item_key: String,
    pub title: String,
    /// Naam van de agenda, of "Eigen" voor een eigen activiteit.
    pub source: String,
    /// De dag waarop het stond, "2026-12-09".
    pub date: String,
    /// "09:00". Leeg bij iets dat een hele dag duurt.
    pub start_time: Option<String>,
    pub end_time: Option<String>,
    /// Zoveel dagen blijft het nog staan. Altijd minstens 1.
    pub days_left: u32,
}

/// Maakt van de rijen uit de database de regels voor het venster.
pub fn trash_view<Tz: TimeZone>(rows: &[TrashRow], now: DateTime<Utc>, tz: &Tz) -> Vec<TrashItem> {
    rows.iter().map(|row| trash_item(row, now, tz)).collect()
}

fn trash_item<Tz: TimeZone>(row: &TrashRow, now: DateTime<Utc>, tz: &Tz) -> TrashItem {
    let (date, start_time) = match row.start {
        EventTime::AllDay(day) => (day, None),
        EventTime::At(moment) => {
            let local = moment.with_timezone(tz).naive_local();
            (local.date(), Some(local.format("%H:%M").to_string()))
        }
    };
    let end_time = match row.end {
        EventTime::At(moment) if start_time.is_some() && row.end != row.start => {
            Some(moment.with_timezone(tz).naive_local().format("%H:%M").to_string())
        }
        _ => None,
    };
    TrashItem {
        item_key: row.item_key.clone(),
        title: shown_title(row),
        source: row.source.clone(),
        date: date.format("%Y-%m-%d").to_string(),
        start_time,
        end_time,
        days_left: days_left(&row.deleted_at, now),
    }
}

/// Dezelfde opgekuiste titel als in de agenda, anders herken je niet wat je weghaalde.
fn shown_title(row: &TrashRow) -> String {
    match row.kind.as_str() {
        "canvas" => titles::split_canvas_title(&row.title).title,
        "outlook" => titles::clean_lesson_title(&row.title),
        _ => row.title.clone(),
    }
}

fn days_left(deleted_at: &str, now: DateTime<Utc>) -> u32 {
    let Ok(deleted) = DateTime::parse_from_rfc3339(deleted_at) else {
        return 1;
    };
    let gone = (now - deleted.with_timezone(&Utc)).num_days().max(0) as u64;
    TRASH_DAYS.saturating_sub(gone).max(1) as u32
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono_tz::Europe::Brussels;

    fn row(kind: &str, title: &str, start: &str, end: &str, deleted_at: &str) -> TrashRow {
        TrashRow {
            item_key: "feed:Test:a".to_string(),
            source: "Test".to_string(),
            kind: kind.to_string(),
            title: title.to_string(),
            start: EventTime::from_db_text(start).unwrap(),
            end: EventTime::from_db_text(end).unwrap(),
            deleted_at: deleted_at.to_string(),
        }
    }

    fn now(text: &str) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339(text).unwrap().with_timezone(&Utc)
    }

    #[test]
    fn a_lesson_shows_local_times_and_a_clean_title() {
        let rows = [row("outlook", "Z12345 Voorbeeldvak (V)", "2026-12-09T08:00:00Z", "2026-12-09T10:00:00Z", "2026-12-09T12:00:00Z")];
        let view = trash_view(&rows, now("2026-12-09T13:00:00Z"), &Brussels);
        assert_eq!(view[0].title, "Voorbeeldvak");
        assert_eq!(view[0].date, "2026-12-09");
        assert_eq!(view[0].start_time.as_deref(), Some("09:00"));
        assert_eq!(view[0].end_time.as_deref(), Some("11:00"));
        assert_eq!(view[0].days_left, 30);
    }

    #[test]
    fn a_whole_day_has_no_times() {
        let rows = [row("work", "Shift", "2026-12-09", "2026-12-10", "2026-12-01T12:00:00Z")];
        let view = trash_view(&rows, now("2026-12-11T13:00:00Z"), &Brussels);
        assert_eq!(view[0].title, "Shift");
        assert_eq!(view[0].start_time, None);
        assert_eq!(view[0].end_time, None);
        assert_eq!(view[0].days_left, 20);
    }

    #[test]
    fn the_last_day_still_counts_as_one() {
        let rows = [row("work", "Shift", "2026-12-09", "2026-12-10", "2026-11-01T12:00:00Z")];
        let view = trash_view(&rows, now("2026-12-01T11:00:00Z"), &Brussels);
        assert_eq!(view[0].days_left, 1);
    }
}
