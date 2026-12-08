//! Weekweergave: de events van een week, per dag, in lokale tijd.
//!
//! De database bewaart tijden in UTC. Pas hier rekenen we om naar de tijdzone
//! van de computer, zodat een les om 07:30 UTC als 08:30 in Brussel verschijnt.

use chrono::{Datelike, Days, NaiveDate, TimeZone};
use serde::Serialize;

use crate::model::EventTime;
use crate::store::StoredEvent;

/// De maandag van de week waarin `day` valt. Weken beginnen op maandag, zoals in België.
pub fn week_start(day: NaiveDate) -> NaiveDate {
    day - Days::new(u64::from(day.weekday().num_days_from_monday()))
}

/// Een week, klaar om te tonen. Datums als "2026-12-07", zodat de UI ze zelf in het Nederlands zet.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct WeekView {
    pub start: String,
    pub days: Vec<DayView>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DayView {
    pub date: String,
    pub is_today: bool,
    /// Deadlines en andere events zonder uur, bovenaan de dag.
    pub all_day: Vec<WeekItem>,
    /// Events met een uur, gesorteerd op begintijd.
    pub timed: Vec<WeekItem>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct WeekItem {
    pub source: String,
    pub kind: String,
    pub title: String,
    pub location: Option<String>,
    pub url: Option<String>,
    /// "08:30" in lokale tijd, leeg bij een hele dag.
    pub start_time: Option<String>,
    /// Leeg als het event geen duur heeft, zoals een Canvas-deadline.
    pub end_time: Option<String>,
}

/// Verdeelt events over de 7 dagen vanaf `start`.
///
/// `tz` is de tijdzone van de computer (in de app `chrono::Local`), in tests vast Brussel.
/// Een event met een uur staat alleen op de dag waarop het begint. Dat is genoeg
/// voor lessen en shifts; events over middernacht zijn zeldzaam.
pub fn build_week<Tz: TimeZone>(start: NaiveDate, today: NaiveDate, events: &[StoredEvent], tz: &Tz) -> WeekView {
    let mut days: Vec<DayView> = (0..7)
        .map(|offset| {
            let date = start + Days::new(offset);
            DayView { date: date_text(date), is_today: date == today, all_day: Vec::new(), timed: Vec::new() }
        })
        .collect();

    for event in events {
        match event.start {
            EventTime::AllDay(first) => add_all_day(&mut days, start, first, event),
            EventTime::At(moment) => {
                let local = moment.with_timezone(tz);
                if let Some(index) = day_index(start, local.date_naive()) {
                    days[index].timed.push(timed_item(event, local.time().format("%H:%M").to_string(), tz));
                }
            }
        }
    }
    WeekView { start: date_text(start), days }
}

/// Een hele-dag-event kan meerdere dagen duren. In ICS is de einddatum
/// "niet inbegrepen": een event van 7 tot 10 december staat op 7, 8 en 9.
fn add_all_day(days: &mut [DayView], week_start: NaiveDate, first: NaiveDate, event: &StoredEvent) {
    let after_last = match event.end {
        EventTime::AllDay(end) if end > first => end,
        // Canvas zet soms begin en einde op dezelfde dag: dan is het een dag.
        _ => first + Days::new(1),
    };
    for (index, day) in days.iter_mut().enumerate() {
        let date = week_start + Days::new(index as u64);
        if date >= first && date < after_last {
            day.all_day.push(item(event, None, None));
        }
    }
}

fn timed_item<Tz: TimeZone>(event: &StoredEvent, start_time: String, tz: &Tz) -> WeekItem {
    let end_time = match (event.start, event.end) {
        (EventTime::At(start), EventTime::At(end)) if end > start => {
            Some(end.with_timezone(tz).time().format("%H:%M").to_string())
        }
        _ => None,
    };
    item(event, Some(start_time), end_time)
}

fn item(event: &StoredEvent, start_time: Option<String>, end_time: Option<String>) -> WeekItem {
    WeekItem {
        source: event.source.clone(),
        kind: event.kind.clone(),
        title: event.title.clone(),
        location: event.location.clone(),
        url: event.url.clone(),
        start_time,
        end_time,
    }
}

/// Plaats van een datum in de week (0 = maandag), of `None` buiten de week.
fn day_index(week_start: NaiveDate, date: NaiveDate) -> Option<usize> {
    let offset = (date - week_start).num_days();
    (0..7).contains(&offset).then_some(offset as usize)
}

fn date_text(date: NaiveDate) -> String {
    date.format("%Y-%m-%d").to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono_tz::Europe::Brussels;

    fn date(text: &str) -> NaiveDate {
        NaiveDate::parse_from_str(text, "%Y-%m-%d").unwrap()
    }

    fn event(title: &str, start: &str, end: &str) -> StoredEvent {
        StoredEvent {
            source: "Test".to_string(),
            kind: "outlook".to_string(),
            title: title.to_string(),
            description: None,
            location: None,
            url: None,
            start: EventTime::from_db_text(start).unwrap(),
            end: EventTime::from_db_text(end).unwrap(),
        }
    }

    fn titles(items: &[WeekItem]) -> Vec<&str> {
        items.iter().map(|item| item.title.as_str()).collect()
    }

    #[test]
    fn week_starts_on_monday() {
        assert_eq!(week_start(date("2026-12-08")), date("2026-12-07")); // dinsdag
        assert_eq!(week_start(date("2026-12-07")), date("2026-12-07")); // maandag zelf
        assert_eq!(week_start(date("2026-12-13")), date("2026-12-07")); // zondag hoort bij dezelfde week
        assert_eq!(week_start(date("2027-01-01")), date("2026-12-28")); // over de jaargrens
    }

    #[test]
    fn week_has_seven_days_and_marks_today() {
        let week = build_week(date("2026-12-07"), date("2026-12-09"), &[], &Brussels);
        assert_eq!(week.days.len(), 7);
        assert_eq!(week.days[6].date, "2026-12-13");
        let today: Vec<bool> = week.days.iter().map(|day| day.is_today).collect();
        assert_eq!(today, vec![false, false, true, false, false, false, false]);
    }

    #[test]
    fn times_are_shown_in_local_time() {
        let winter = event("Winterles", "2026-12-08T07:30:00Z", "2026-12-08T09:30:00Z");
        let week = build_week(date("2026-12-07"), date("2026-12-07"), &[winter], &Brussels);
        let lesson = &week.days[1].timed[0];
        assert_eq!(lesson.start_time.as_deref(), Some("08:30"));
        assert_eq!(lesson.end_time.as_deref(), Some("10:30"));

        // Zomertijd: UTC+2 in plaats van UTC+1.
        let summer = event("Zomerles", "2026-07-01T06:30:00Z", "2026-07-01T08:00:00Z");
        let week = build_week(date("2026-06-29"), date("2026-06-29"), &[summer], &Brussels);
        assert_eq!(week.days[2].timed[0].start_time.as_deref(), Some("08:30"));
    }

    #[test]
    fn late_utc_time_lands_on_the_next_local_day() {
        // 23:30 UTC is al 00:30 de volgende dag in Brussel.
        let late = event("Laat", "2026-12-08T23:30:00Z", "2026-12-09T00:30:00Z");
        let week = build_week(date("2026-12-07"), date("2026-12-07"), &[late], &Brussels);
        assert!(week.days[1].timed.is_empty());
        assert_eq!(titles(&week.days[2].timed), vec!["Laat"]);
    }

    #[test]
    fn deadline_without_duration_has_no_end_time() {
        let deadline = event("Opdracht", "2026-12-10T22:59:00Z", "2026-12-10T22:59:00Z");
        let week = build_week(date("2026-12-07"), date("2026-12-07"), &[deadline], &Brussels);
        let item = &week.days[3].timed[0];
        assert_eq!(item.start_time.as_deref(), Some("23:59"));
        assert_eq!(item.end_time, None);
    }

    #[test]
    fn all_day_events_span_days_with_exclusive_end() {
        let trip = event("Uitstap", "2026-12-07", "2026-12-10");
        let single = event("Deadline", "2026-12-11", "2026-12-11");
        let week = build_week(date("2026-12-07"), date("2026-12-07"), &[trip, single], &Brussels);
        let per_day: Vec<usize> = week.days.iter().map(|day| day.all_day.len()).collect();
        assert_eq!(per_day, vec![1, 1, 1, 0, 1, 0, 0]);
        assert_eq!(week.days[4].all_day[0].start_time, None);
    }

    #[test]
    fn events_outside_the_week_are_left_out() {
        let before = event("Vorige week", "2026-12-06T10:00:00Z", "2026-12-06T11:00:00Z");
        let after = event("Volgende week", "2026-12-14", "2026-12-14");
        let week = build_week(date("2026-12-07"), date("2026-12-07"), &[before, after], &Brussels);
        assert!(week.days.iter().all(|day| day.all_day.is_empty() && day.timed.is_empty()));
    }
}
