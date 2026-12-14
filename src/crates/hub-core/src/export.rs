//! Agenda exporteren als `.ics`-bestand, om in te lezen op een gsm of in een andere agenda-app.
//!
//! Een momentopname: het bestand werkt zichzelf niet bij. Het venster zegt dat ook.
//! Regels uit RFC 5545: regels eindigen op CRLF, tekst krijgt een \ voor , ; \ en nieuwe regels,
//! en een regel langer dan 75 bytes gaat verder op een nieuwe regel die met een spatie begint.

use std::fs;
use std::path::{Path, PathBuf};

use chrono::{DateTime, Days, NaiveDate, Utc};
use chrono_tz::Europe::Brussels;

use crate::model::EventTime;
use crate::store::{Store, StoredEvent};

/// De naam van het bestand in Documenten. Altijd dezelfde: een nieuwe export vervangt de vorige.
pub const FILE_NAME: &str = "Onefold-agenda.ics";
/// Zoveel dagen terug en vooruit. Een jaar vooruit dekt een heel academiejaar.
const DAYS_BACK: u64 = 30;
const DAYS_AHEAD: u64 = 365;
/// Langste regel in bytes, zonder de CRLF.
const MAX_LINE: usize = 75;

/// Europe/Brussels met de regels voor zomer- en wintertijd. Telefoons kennen de zone ook zelf,
/// maar de norm vraagt dit blok bij elke TZID.
const BRUSSELS_ZONE: [&str; 16] = [
    "BEGIN:VTIMEZONE",
    "TZID:Europe/Brussels",
    "BEGIN:DAYLIGHT",
    "TZOFFSETFROM:+0100",
    "TZOFFSETTO:+0200",
    "TZNAME:CEST",
    "DTSTART:19700329T020000",
    "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
    "END:DAYLIGHT",
    "BEGIN:STANDARD",
    "TZOFFSETFROM:+0200",
    "TZOFFSETTO:+0100",
    "TZNAME:CET",
    "DTSTART:19701025T030000",
    "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
    "END:STANDARD",
];

/// Schrijft de eigen activiteiten (en met `with_feeds` ook de lessen en deadlines) naar
/// Documenten. Geeft het pad en het aantal items terug.
pub fn export(store: &Store, with_feeds: bool, documents: &Path, now: DateTime<Utc>) -> Result<(PathBuf, usize), String> {
    let today = now.with_timezone(&Brussels).date_naive();
    let from = today - Days::new(DAYS_BACK);
    let to = today + Days::new(DAYS_AHEAD);
    let mut events = store.activities_between(from, to)?;
    if with_feeds {
        events.extend(store.events_between(from, to)?);
    }
    let path = documents.join(FILE_NAME);
    fs::create_dir_all(documents).map_err(|err| format!("map Documenten niet bereikbaar: {err}"))?;
    fs::write(&path, calendar_file(&events, now)).map_err(|err| format!("bestand bewaren mislukt: {err}"))?;
    Ok((path, events.len()))
}

/// Het hele bestand als tekst.
pub fn calendar_file(events: &[StoredEvent], now: DateTime<Utc>) -> String {
    let mut lines: Vec<String> = vec![
        "BEGIN:VCALENDAR".into(),
        "VERSION:2.0".into(),
        "PRODID:-//Onefold//Onefold//NL".into(),
        "CALSCALE:GREGORIAN".into(),
        "X-WR-CALNAME:Onefold".into(),
    ];
    lines.extend(BRUSSELS_ZONE.iter().map(|line| line.to_string()));
    lines.push("END:VTIMEZONE".into());
    let stamp = now.format("%Y%m%dT%H%M%SZ").to_string();
    for event in events {
        lines.extend(event_lines(event, &stamp));
    }
    lines.push("END:VCALENDAR".into());
    lines.iter().map(String::as_str).map(fold).collect::<Vec<String>>().join("\r\n") + "\r\n"
}

fn event_lines(event: &StoredEvent, stamp: &str) -> Vec<String> {
    let mut lines = vec![
        "BEGIN:VEVENT".to_string(),
        format!("UID:{}@onefold", uid_part(&event.item_key)),
        format!("DTSTAMP:{stamp}"),
        format!("DTSTART{}", time_value(&event.start)),
        format!("DTEND{}", time_value(&end_after_start(&event.start, &event.end))),
        format!("SUMMARY:{}", escape(&event.title)),
    ];
    if let Some(location) = event.location.as_deref().filter(|text| !text.trim().is_empty()) {
        lines.push(format!("LOCATION:{}", escape(location)));
    }
    if let Some(description) = event.description.as_deref().filter(|text| !text.trim().is_empty()) {
        lines.push(format!("DESCRIPTION:{}", escape(description)));
    }
    if event.cancelled {
        lines.push("STATUS:CANCELLED".to_string());
    }
    lines.push("END:VEVENT".to_string());
    lines
}

/// ";VALUE=DATE:20261219" voor een hele dag, ";TZID=Europe/Brussels:20261219T090000" voor een uur.
fn time_value(time: &EventTime) -> String {
    match time {
        EventTime::AllDay(date) => format!(";VALUE=DATE:{}", date.format("%Y%m%d")),
        EventTime::At(moment) => format!(";TZID=Europe/Brussels:{}", moment.with_timezone(&Brussels).format("%Y%m%dT%H%M%S")),
    }
}

/// Een hele dag eindigt de dag erna (de einddatum telt niet mee). Een kapot einde wordt zo hersteld.
fn end_after_start(start: &EventTime, end: &EventTime) -> EventTime {
    match (start, end) {
        (EventTime::AllDay(first), EventTime::AllDay(last)) if last <= first => EventTime::AllDay(next_day(*first)),
        (EventTime::At(begin), EventTime::At(finish)) if finish < begin => EventTime::At(*begin),
        _ => *end,
    }
}

fn next_day(date: NaiveDate) -> NaiveDate {
    date + Days::new(1)
}

/// De sleutel van een item zonder tekens die in een UID vreemd staan.
fn uid_part(key: &str) -> String {
    key.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '-' }).collect()
}

/// Tekst volgens RFC 5545: \ , ; en nieuwe regels krijgen een \ ervoor.
pub fn escape(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            ';' => out.push_str("\\;"),
            ',' => out.push_str("\\,"),
            '\n' => out.push_str("\\n"),
            '\r' => {}
            _ => out.push(c),
        }
    }
    out
}

/// Plooit een lange regel: na 75 bytes een CRLF en een spatie. Nooit midden in een letter
/// (een é is twee bytes in UTF-8).
pub fn fold(line: &str) -> String {
    let mut out = String::with_capacity(line.len() + line.len() / MAX_LINE * 3);
    let mut used = 0;
    for c in line.chars() {
        if used + c.len_utf8() > MAX_LINE {
            out.push_str("\r\n ");
            // De spatie vooraan telt mee in de 75 bytes van de nieuwe regel.
            used = 1;
        }
        out.push(c);
        used += c.len_utf8();
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn event(title: &str, start: EventTime, end: EventTime) -> StoredEvent {
        StoredEvent {
            source: "Eigen".to_string(),
            kind: "work".to_string(),
            title: title.to_string(),
            description: Some("Regel 1\nRegel 2".to_string()),
            location: Some("Delhaize, Leuven".to_string()),
            url: None,
            start,
            end,
            activity_id: Some(12),
            group: None,
            repeats: false,
            item_key: "activity:12".to_string(),
            priority: false,
            cancelled: false,
            moved: false,
        }
    }

    #[test]
    fn text_is_escaped() {
        assert_eq!(escape("a,b;c\\d\ne\r"), "a\\,b\\;c\\\\d\\ne");
    }

    #[test]
    fn long_lines_fold_at_75_bytes_without_breaking_a_letter() {
        let line = format!("SUMMARY:{}", "é".repeat(60));
        let folded = fold(&line);
        for part in folded.split("\r\n") {
            assert!(part.len() <= MAX_LINE, "{} bytes", part.len());
        }
        // Terug aan elkaar (CRLF en spatie weg) is het weer dezelfde regel.
        assert_eq!(folded.replace("\r\n ", ""), line);
        assert_eq!(fold("KORT"), "KORT");
    }

    #[test]
    fn times_are_in_brussels_time_in_summer_and_winter() {
        // 07:00 UTC is 09:00 in de zomer en 08:00 in de winter.
        let summer = EventTime::At(Utc.with_ymd_and_hms(2026, 7, 1, 7, 0, 0).unwrap());
        let winter = EventTime::At(Utc.with_ymd_and_hms(2026, 12, 1, 7, 0, 0).unwrap());
        assert_eq!(time_value(&summer), ";TZID=Europe/Brussels:20260701T090000");
        assert_eq!(time_value(&winter), ";TZID=Europe/Brussels:20261201T080000");
    }

    #[test]
    fn a_whole_day_ends_the_next_day() {
        let day = NaiveDate::from_ymd_opt(2026, 12, 19).unwrap();
        let end = end_after_start(&EventTime::AllDay(day), &EventTime::AllDay(day));
        assert_eq!(time_value(&end), ";VALUE=DATE:20261220");
    }

    #[test]
    fn the_file_has_crlf_a_time_zone_and_one_event_per_item() {
        let start = EventTime::At(Utc.with_ymd_and_hms(2026, 12, 19, 8, 0, 0).unwrap());
        let end = EventTime::At(Utc.with_ymd_and_hms(2026, 12, 19, 16, 0, 0).unwrap());
        let mut cancelled = event("Werk", start, end);
        cancelled.cancelled = true;
        let now = Utc.with_ymd_and_hms(2026, 12, 14, 12, 0, 0).unwrap();
        let file = calendar_file(&[event("Werk", start, end), cancelled], now);
        assert!(file.starts_with("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"));
        assert!(file.ends_with("END:VCALENDAR\r\n"));
        assert!(!file.replace("\r\n", "").contains('\n'));
        assert_eq!(file.matches("BEGIN:VEVENT").count(), 2);
        assert!(file.contains("TZID:Europe/Brussels\r\n"));
        assert!(file.contains("DTSTART;TZID=Europe/Brussels:20261219T090000\r\n"));
        assert!(file.contains("DTEND;TZID=Europe/Brussels:20261219T170000\r\n"));
        assert!(file.contains("LOCATION:Delhaize\\, Leuven\r\n"));
        assert!(file.contains("DESCRIPTION:Regel 1\\nRegel 2\r\n"));
        assert!(file.contains("UID:activity-12@onefold\r\n"));
        assert!(file.contains("DTSTAMP:20261214T120000Z\r\n"));
        assert_eq!(file.matches("STATUS:CANCELLED").count(), 1);
    }

    #[test]
    fn export_writes_the_own_activities_to_the_folder() {
        let store = Store::open_in_memory().unwrap();
        let docs = std::env::temp_dir().join(format!("hub-core-export-{}", std::process::id()));
        let now = Utc.with_ymd_and_hms(2026, 12, 14, 12, 0, 0).unwrap();
        let (path, count) = export(&store, true, &docs, now).unwrap();
        assert_eq!(count, 0);
        let text = fs::read_to_string(&path).unwrap();
        assert!(text.contains("BEGIN:VCALENDAR"));
        assert_eq!(path.file_name().unwrap(), FILE_NAME);
    }
}
