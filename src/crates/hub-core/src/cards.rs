//! Kaarten op Start met eigen gegevens: aftellen, kladblok, werkuren en de takenlijst.
//!
//! Aftellen en kladblok bewaren een stukje tekst (JSON) dat alleen het venster begrijpt.
//! Werkuren rekent uit wat er in de agenda staat aan shiften van een studentenjob.

use chrono::{DateTime, Datelike, Days, NaiveDate, TimeZone, Utc};
use serde::Serialize;

use crate::model::EventTime;
use crate::store::StoredEvent;

/// De kaarten die een eigen stukje tekst mogen bewaren.
pub const CARD_NAMES: [&str; 8] = ["countdown", "notes", "hours", "todo", "savings", "train", "bus", "route"];
/// Een kladblok van een paar bladzijden past hier ruim in. Groter is een fout in de app.
pub const MAX_CARD_DATA: usize = 20_000;

/// Weigert een onbekende kaart of te veel tekst, voor er iets bewaard wordt.
pub fn check_card_data(name: &str, data: &str) -> Result<(), String> {
    if !CARD_NAMES.contains(&name) {
        return Err("onbekende kaart".to_string());
    }
    if data.len() > MAX_CARD_DATA {
        return Err("dat is te veel tekst voor een kaart".to_string());
    }
    Ok(())
}

/// Een shift van een studentenjob.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Shift {
    pub start: DateTime<Utc>,
    pub end: DateTime<Utc>,
}

/// Gewerkte en geplande minuten: deze week (maandag tot zondag), deze maand en dit jaar.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct WorkHours {
    pub week_done: u32,
    pub week_planned: u32,
    pub month_done: u32,
    pub month_planned: u32,
    pub year_done: u32,
    pub year_planned: u32,
}

/// Een shift van meer dan een dag is een tikfout: die telt voor hoogstens een dag.
const MAX_SHIFT_MINUTES: i64 = 24 * 60;

/// De shiften uit een lijst agenda-items: eigen activiteiten van de soort "work" met een
/// begin- en einduur, die niet geschrapt zijn.
pub fn shifts(events: &[StoredEvent]) -> Vec<Shift> {
    events
        .iter()
        .filter(|event| event.activity_id.is_some() && event.kind == "work" && !event.cancelled)
        .filter_map(|event| match (&event.start, &event.end) {
            (EventTime::At(start), EventTime::At(end)) => Some(Shift { start: *start, end: *end }),
            _ => None,
        })
        .collect()
}

/// De dagen waartussen we shiften moeten opvragen: het hele jaar van `today`, en de week
/// van `today` als die over nieuwjaar loopt.
pub fn hours_range(today: NaiveDate) -> (NaiveDate, NaiveDate) {
    let (monday, sunday) = week_of(today);
    let first = NaiveDate::from_ymd_opt(today.year(), 1, 1).unwrap_or(today);
    let last = NaiveDate::from_ymd_opt(today.year(), 12, 31).unwrap_or(today);
    (first.min(monday), last.max(sunday))
}

fn week_of(day: NaiveDate) -> (NaiveDate, NaiveDate) {
    let monday = day - Days::new(u64::from(day.weekday().num_days_from_monday()));
    (monday, monday + Days::new(6))
}

/// Telt de shiften op. Een shift telt bij de dag waarop hij begint (in de tijdzone van de
/// gebruiker) en is "gedaan" zodra zijn einduur voorbij is.
pub fn work_hours<Tz: TimeZone>(shifts: &[Shift], now: DateTime<Utc>, tz: &Tz) -> WorkHours {
    let today = now.with_timezone(tz).date_naive();
    let (monday, sunday) = week_of(today);
    let mut hours = WorkHours::default();
    for shift in shifts {
        let length = (shift.end - shift.start).num_minutes().clamp(0, MAX_SHIFT_MINUTES);
        let minutes = u32::try_from(length).unwrap_or(0);
        let day = shift.start.with_timezone(tz).date_naive();
        let done = shift.end <= now;
        if (monday..=sunday).contains(&day) {
            add(&mut hours.week_done, &mut hours.week_planned, done, minutes);
        }
        if day.year() != today.year() {
            continue;
        }
        add(&mut hours.year_done, &mut hours.year_planned, done, minutes);
        if day.month() == today.month() {
            add(&mut hours.month_done, &mut hours.month_planned, done, minutes);
        }
    }
    hours
}

fn add(done_total: &mut u32, planned_total: &mut u32, done: bool, minutes: u32) {
    let total = if done { done_total } else { planned_total };
    *total = total.saturating_add(minutes);
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::FixedOffset;

    fn utc(text: &str) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339(text).unwrap().with_timezone(&Utc)
    }

    fn shift(start: &str, end: &str) -> Shift {
        Shift { start: utc(start), end: utc(end) }
    }

    fn belgium() -> FixedOffset {
        FixedOffset::east_opt(3600).unwrap()
    }

    #[test]
    fn hours_are_split_in_done_and_planned_per_week_month_and_year() {
        // Woensdag 9 december 2026, 12:00 in Belgie.
        let now = utc("2026-12-09T11:00:00Z");
        let shifts = [
            shift("2026-12-07T08:00:00Z", "2026-12-07T12:30:00Z"), // maandag, gedaan: 270
            shift("2026-12-12T09:00:00Z", "2026-12-12T17:00:00Z"), // zaterdag, gepland: 480
            shift("2026-12-01T08:00:00Z", "2026-12-01T10:00:00Z"), // vorige week, deze maand: 120
            shift("2026-03-14T08:00:00Z", "2026-03-14T16:00:00Z"), // dit jaar: 480
            shift("2025-12-20T08:00:00Z", "2025-12-20T16:00:00Z"), // vorig jaar: telt niet
        ];
        let hours = work_hours(&shifts, now, &belgium());
        assert_eq!((hours.week_done, hours.week_planned), (270, 480));
        assert_eq!((hours.month_done, hours.month_planned), (390, 480));
        assert_eq!((hours.year_done, hours.year_planned), (870, 480));
    }

    #[test]
    fn a_shift_counts_for_the_local_day_it_starts_on() {
        // Zondag 23:30 in Belgie is 22:30 UTC: nog deze week, ook al eindigt hij op maandag.
        let now = utc("2026-12-09T11:00:00Z");
        let late = [shift("2026-12-13T22:30:00Z", "2026-12-14T02:30:00Z")];
        assert_eq!(work_hours(&late, now, &belgium()).week_planned, 240);
        // Maandag 00:30 in Belgie is zondag 23:30 UTC: dat is al volgende week.
        let next = [shift("2026-12-13T23:30:00Z", "2026-12-14T03:30:00Z")];
        assert_eq!(work_hours(&next, now, &belgium()).week_planned, 0);
    }

    #[test]
    fn odd_shifts_do_not_break_the_sum() {
        let now = utc("2026-12-09T11:00:00Z");
        let odd = [
            shift("2026-12-08T10:00:00Z", "2026-12-08T09:00:00Z"), // einde voor begin: 0
            shift("2026-12-08T00:00:00Z", "2026-12-11T00:00:00Z"), // drie dagen: hoogstens een dag
        ];
        let hours = work_hours(&odd, now, &belgium());
        assert_eq!(hours.week_done, 0);
        assert_eq!(hours.week_planned, 24 * 60);
        assert_eq!(work_hours(&[], now, &belgium()), WorkHours::default());
    }

    #[test]
    fn the_week_around_new_year_is_inside_the_range() {
        // Donderdag 31 december 2026: de week loopt tot zondag 3 januari 2027.
        let (from, to) = hours_range(NaiveDate::from_ymd_opt(2026, 12, 31).unwrap());
        assert_eq!(from, NaiveDate::from_ymd_opt(2026, 1, 1).unwrap());
        assert_eq!(to, NaiveDate::from_ymd_opt(2027, 1, 3).unwrap());
        // Vrijdag 1 januari 2027: de week begon op maandag 28 december 2026.
        let (from, _) = hours_range(NaiveDate::from_ymd_opt(2027, 1, 1).unwrap());
        assert_eq!(from, NaiveDate::from_ymd_opt(2026, 12, 28).unwrap());
    }

    #[test]
    fn only_known_cards_with_a_normal_size_are_stored() {
        assert!(check_card_data("notes", "een tekst").is_ok());
        assert!(check_card_data("todo", "{}").is_ok());
        assert!(check_card_data("start_layout", "{}").is_err());
        assert!(check_card_data("notes", &"x".repeat(MAX_CARD_DATA + 1)).is_err());
    }
}
