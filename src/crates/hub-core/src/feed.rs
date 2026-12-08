//! ICS-feeds (Canvas, Outlook) lezen en omzetten naar `Event`s.
//!
//! We schrijven een kleine eigen parser in plaats van een library, omdat we
//! maar een deel van ICS nodig hebben en zo de eigenaardigheden van de echte
//! feeds (dubbele VALUE=DATE, Windows-tijdzonenamen) zelf in de hand hebben.

use chrono::{NaiveDate, NaiveDateTime, TimeZone, Utc};
use chrono_tz::Tz;

use crate::model::{Event, EventTime};

/// Tijdzone als een tijd geen zone en geen "Z" heeft ("floating time").
/// De app is voor studenten in Belgie, dus dit is de veiligste gok.
const DEFAULT_TZ: Tz = chrono_tz::Europe::Brussels;

/// Resultaat van het lezen van een feed.
#[derive(Debug, Default)]
pub struct ParseResult {
    pub events: Vec<Event>,
    /// Events die we (nog) niet kunnen lezen, bv. herhalingsregels of een kapotte datum.
    pub skipped: usize,
}

/// Leest alle VEVENT-blokken uit een ICS-tekst.
pub fn parse_events(raw: &str) -> ParseResult {
    let mut result = ParseResult::default();
    let mut current: Option<Vec<Property>> = None;
    // Blokken binnen een event (zoals VALARM) slaan we over.
    let mut nested_depth = 0usize;

    for line in unfold_lines(raw) {
        let Some(prop) = Property::parse(&line) else { continue };
        let Some(props) = current.as_mut() else {
            if prop.is("BEGIN", "VEVENT") {
                current = Some(Vec::new());
            }
            continue;
        };
        if prop.is("END", "VEVENT") && nested_depth == 0 {
            match build_event(props) {
                Some(event) => result.events.push(event),
                None => result.skipped += 1,
            }
            current = None;
        } else if prop.name == "BEGIN" {
            nested_depth += 1;
        } else if prop.name == "END" {
            nested_depth = nested_depth.saturating_sub(1);
        } else if nested_depth == 0 {
            props.push(prop);
        }
    }
    result
}

/// Plakt "gevouwen" ICS-regels terug aan elkaar.
///
/// ICS breekt lange regels af na ongeveer 75 tekens. Een vervolgregel begint
/// met een spatie of tab. Zonder deze stap zou een beschrijving in stukken vallen.
pub fn unfold_lines(raw: &str) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    for line in raw.lines() {
        let is_continuation = line.starts_with(' ') || line.starts_with('\t');
        match lines.last_mut() {
            Some(previous) if is_continuation => previous.push_str(&line[1..]),
            _ => lines.push(line.to_string()),
        }
    }
    lines
}

/// Zet een Windows-tijdzonenaam om naar een IANA-naam.
///
/// Outlook schrijft "Romance Standard Time" in plaats van "Europe/Brussels".
/// Voorlopig alleen de zones die we nodig hebben. Onbekend geeft `None`,
/// zodat de sync een duidelijke fout kan tonen in plaats van fout te rekenen.
pub fn windows_tz_to_iana(windows_name: &str) -> Option<&'static str> {
    match windows_name {
        "Romance Standard Time" => Some("Europe/Brussels"),
        "W. Europe Standard Time" => Some("Europe/Amsterdam"),
        "GMT Standard Time" => Some("Europe/London"),
        "UTC" => Some("UTC"),
        _ => None,
    }
}

/// Een ICS-regel zoals `DTSTART;TZID=Romance Standard Time:20261208T083000`.
#[derive(Debug)]
struct Property {
    name: String,
    params: Vec<(String, String)>,
    value: String,
}

impl Property {
    fn parse(line: &str) -> Option<Self> {
        let colon = find_value_colon(line)?;
        let (head, value) = (&line[..colon], &line[colon + 1..]);
        let mut parts = head.split(';');
        let name = parts.next()?.trim().to_ascii_uppercase();
        if name.is_empty() {
            return None;
        }
        let params = parts
            .filter_map(|part| part.split_once('='))
            .map(|(key, val)| (key.trim().to_ascii_uppercase(), val.trim_matches('"').to_string()))
            .collect();
        Some(Property { name, params, value: value.to_string() })
    }

    /// Eerste waarde van een parameter. Canvas zet VALUE=DATE soms twee keer: de eerste volstaat.
    fn param(&self, key: &str) -> Option<&str> {
        self.params.iter().find(|(k, _)| k == key).map(|(_, v)| v.as_str())
    }

    fn is(&self, name: &str, value: &str) -> bool {
        self.name == name && self.value.trim().eq_ignore_ascii_case(value)
    }
}

/// De dubbele punt die naam en waarde scheidt. Een dubbele punt tussen
/// aanhalingstekens hoort bij een parameter (bv. een TZID met ":") en telt niet.
fn find_value_colon(line: &str) -> Option<usize> {
    let mut in_quotes = false;
    for (index, ch) in line.char_indices() {
        match ch {
            '"' => in_quotes = !in_quotes,
            ':' if !in_quotes => return Some(index),
            _ => {}
        }
    }
    None
}

/// Maakt een `Event` van de regels van een VEVENT. `None` als het niet lukt.
fn build_event(props: &[Property]) -> Option<Event> {
    let find = |name: &str| props.iter().find(|p| p.name == name);

    // Herhalingsregels uitrollen is veel werk. Onze feeds gebruiken ze niet
    // (Outlook geeft elke les apart), dus voorlopig overslaan en tellen.
    if find("RRULE").is_some() {
        return None;
    }
    let uid = find("UID")?.value.trim().to_string();
    if uid.is_empty() {
        return None;
    }
    let start = parse_time(find("DTSTART")?)?;
    let end = match find("DTEND") {
        Some(prop) => parse_time(prop)?,
        None => start,
    };
    // Bij een gewijzigde herhaling delen events dezelfde UID: RECURRENCE-ID maakt ze uniek.
    let key = match find("RECURRENCE-ID") {
        Some(prop) => format!("{uid}|{}", prop.value.trim()),
        None => uid,
    };

    Some(Event {
        key,
        title: optional_text(find("SUMMARY")).unwrap_or_else(|| "(geen titel)".to_string()),
        description: optional_text(find("DESCRIPTION")),
        location: optional_text(find("LOCATION")),
        url: find("URL").map(|p| p.value.trim().to_string()).filter(|u| !u.is_empty()),
        start,
        end,
    })
}

fn optional_text(prop: Option<&Property>) -> Option<String> {
    let text = unescape_text(prop?.value.trim());
    if text.is_empty() { None } else { Some(text) }
}

/// ICS escapet komma's, puntkomma's, backslashes en nieuwe regels.
fn unescape_text(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    let mut chars = value.chars();
    while let Some(ch) = chars.next() {
        if ch != '\\' {
            out.push(ch);
            continue;
        }
        match chars.next() {
            Some('n') | Some('N') => out.push('\n'),
            Some(other @ (',' | ';' | '\\')) => out.push(other),
            Some(other) => {
                out.push('\\');
                out.push(other);
            }
            None => out.push('\\'),
        }
    }
    out
}

/// Leest DTSTART of DTEND in een van de drie vormen:
/// hele dag (20261108), UTC (20261115T170000Z) of lokale tijd met TZID.
fn parse_time(prop: &Property) -> Option<EventTime> {
    let value = prop.value.trim();
    if prop.param("VALUE") == Some("DATE") || value.len() == 8 {
        return NaiveDate::parse_from_str(value, "%Y%m%d").ok().map(EventTime::AllDay);
    }
    if let Some(utc_text) = value.strip_suffix('Z') {
        let naive = NaiveDateTime::parse_from_str(utc_text, "%Y%m%dT%H%M%S").ok()?;
        return Some(EventTime::At(naive.and_utc()));
    }
    let naive = NaiveDateTime::parse_from_str(value, "%Y%m%dT%H%M%S").ok()?;
    let tz = match prop.param("TZID") {
        Some(name) => resolve_tz(name)?,
        None => DEFAULT_TZ,
    };
    // `earliest` kiest bij het terugzetten van de klok (dubbel uur) het eerste moment.
    // Een tijd die niet bestaat (klok vooruit) geeft None: dat event slaan we over.
    let local = tz.from_local_datetime(&naive).earliest()?;
    Some(EventTime::At(local.with_timezone(&Utc)))
}

/// Accepteert zowel Windows-namen ("Romance Standard Time") als IANA-namen ("Europe/Brussels").
/// Alleen Europese zones en UTC zitten in de build (filter in `.cargo/config.toml`):
/// een andere zone geeft `None` en dat event wordt overgeslagen.
fn resolve_tz(name: &str) -> Option<Tz> {
    let iana = windows_tz_to_iana(name).unwrap_or(name);
    iana.parse::<Tz>().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    // Verzonnen feeds die de vorm van de echte feeds nabootsen. Nooit echte data in tests.
    const CANVAS_LIKE: &str = "BEGIN:VCALENDAR\r\n\
VERSION:2.0\r\n\
BEGIN:VEVENT\r\n\
UID:event-assignment-1\r\n\
DTSTART;VALUE=DATE;VALUE=DATE:20261108\r\n\
SUMMARY:Opdracht hoofdstuk 5 [Testvak\\, 2026]\r\n\
DESCRIPTION:Lees de\\ninstructies\r\n \u{20}goed.\r\n\
URL;VALUE=URI:https://canvas.example.com/calendar#1\r\n\
END:VEVENT\r\n\
BEGIN:VEVENT\r\n\
UID:event-assignment-2\r\n\
DTSTART:20261115T170000Z\r\n\
DTEND:20261115T170000Z\r\n\
SUMMARY:Upload project\r\n\
END:VEVENT\r\n\
END:VCALENDAR\r\n";

    const OUTLOOK_LIKE: &str = "BEGIN:VCALENDAR\r\n\
BEGIN:VTIMEZONE\r\n\
TZID:Romance Standard Time\r\n\
BEGIN:STANDARD\r\n\
DTSTART:16010101T030000\r\n\
END:STANDARD\r\n\
END:VTIMEZONE\r\n\
BEGIN:VEVENT\r\n\
UID:les-winter\r\n\
DTSTART;TZID=Romance Standard Time:20261208T083000\r\n\
DTEND;TZID=Romance Standard Time:20261208T103000\r\n\
SUMMARY:Testvak A\r\n\
LOCATION:Lokaal X.01\r\n\
BEGIN:VALARM\r\n\
DESCRIPTION:Herinnering\r\n\
END:VALARM\r\n\
END:VEVENT\r\n\
BEGIN:VEVENT\r\n\
UID:les-zomer\r\n\
DTSTART;TZID=Romance Standard Time:20260615T083000\r\n\
DTEND;TZID=Romance Standard Time:20260615T103000\r\n\
SUMMARY:Testvak B\r\n\
END:VEVENT\r\n\
END:VCALENDAR\r\n";

    fn utc(text: &str) -> EventTime {
        EventTime::At(text.parse().unwrap())
    }

    #[test]
    fn canvas_all_day_with_double_value_param() {
        let result = parse_events(CANVAS_LIKE);
        assert_eq!(result.skipped, 0);
        let first = &result.events[0];
        assert_eq!(first.key, "event-assignment-1");
        assert_eq!(first.start, EventTime::AllDay(NaiveDate::from_ymd_opt(2026, 11, 8).unwrap()));
        assert_eq!(first.end, first.start, "zonder DTEND is einde gelijk aan start");
        assert_eq!(first.url.as_deref(), Some("https://canvas.example.com/calendar#1"));
    }

    #[test]
    fn canvas_text_is_unescaped_and_unfolded() {
        let first = &parse_events(CANVAS_LIKE).events[0];
        assert_eq!(first.title, "Opdracht hoofdstuk 5 [Testvak, 2026]");
        assert_eq!(first.description.as_deref(), Some("Lees de\ninstructies goed."));
    }

    #[test]
    fn canvas_utc_time() {
        let second = &parse_events(CANVAS_LIKE).events[1];
        assert_eq!(second.start, utc("2026-11-15T17:00:00Z"));
    }

    #[test]
    fn outlook_windows_zone_in_winter_and_summer() {
        let result = parse_events(OUTLOOK_LIKE);
        assert_eq!(result.events.len(), 2);
        // Winter: Brussel is UTC+1. Zomer: UTC+2.
        assert_eq!(result.events[0].start, utc("2026-12-08T07:30:00Z"));
        assert_eq!(result.events[0].end, utc("2026-12-08T09:30:00Z"));
        assert_eq!(result.events[1].start, utc("2026-06-15T06:30:00Z"));
    }

    #[test]
    fn alarm_block_inside_event_is_ignored() {
        let lesson = &parse_events(OUTLOOK_LIKE).events[0];
        assert_eq!(lesson.description, None, "DESCRIPTION uit VALARM hoort niet bij het event");
        assert_eq!(lesson.location.as_deref(), Some("Lokaal X.01"));
    }

    #[test]
    fn events_without_uid_or_with_rrule_are_skipped() {
        let raw = "BEGIN:VEVENT\nDTSTART:20261201T100000Z\nSUMMARY:Geen UID\nEND:VEVENT\n\
BEGIN:VEVENT\nUID:herhaling\nDTSTART:20261201T100000Z\nRRULE:FREQ=WEEKLY\nEND:VEVENT\n\
BEGIN:VEVENT\nUID:ok\nDTSTART:20261201T100000Z\nEND:VEVENT\n";
        let result = parse_events(raw);
        assert_eq!(result.events.len(), 1);
        assert_eq!(result.skipped, 2);
    }

    #[test]
    fn broken_date_is_skipped_not_crashing() {
        let raw = "BEGIN:VEVENT\nUID:kapot\nDTSTART:morgen\nEND:VEVENT\n";
        let result = parse_events(raw);
        assert!(result.events.is_empty());
        assert_eq!(result.skipped, 1);
    }

    #[test]
    fn recurrence_id_makes_key_unique() {
        let raw = "BEGIN:VEVENT\nUID:reeks\nRECURRENCE-ID:20261201T100000Z\nDTSTART:20261202T100000Z\nEND:VEVENT\n";
        assert_eq!(parse_events(raw).events[0].key, "reeks|20261201T100000Z");
    }

    #[test]
    fn floating_time_uses_brussels() {
        let raw = "BEGIN:VEVENT\nUID:x\nDTSTART:20261208T083000\nEND:VEVENT\n";
        assert_eq!(parse_events(raw).events[0].start, utc("2026-12-08T07:30:00Z"));
    }

    #[test]
    fn iana_zone_name_also_works() {
        let raw = "BEGIN:VEVENT\nUID:x\nDTSTART;TZID=Europe/Brussels:20261208T083000\nEND:VEVENT\n";
        assert_eq!(parse_events(raw).events[0].start, utc("2026-12-08T07:30:00Z"));
    }

    // De exe bevat alleen de tijdzones uit `.cargo/config.toml`. Deze test faalt als dat
    // filter een zone weglaat waar `windows_tz_to_iana` naar verwijst.
    #[test]
    fn every_mapped_windows_zone_is_in_the_build() {
        let names = ["Romance Standard Time", "W. Europe Standard Time", "GMT Standard Time", "UTC"];
        for name in names {
            assert!(resolve_tz(name).is_some(), "tijdzone ontbreekt in de build: {name}");
        }
    }

    #[test]
    fn unknown_zone_skips_event() {
        let raw = "BEGIN:VEVENT\nUID:x\nDTSTART;TZID=Mars Standard Time:20261208T083000\nEND:VEVENT\n";
        assert_eq!(parse_events(raw).skipped, 1);
    }

    #[test]
    fn empty_or_garbage_input_gives_nothing() {
        assert!(parse_events("").events.is_empty());
        assert!(parse_events("<html>not a calendar</html>").events.is_empty());
    }

    #[test]
    fn unfold_joins_continuation_lines() {
        let raw = "SUMMARY:Test opdracht voor\n  een verzonnen vak\nUID:abc";
        let lines = unfold_lines(raw);
        assert_eq!(lines, vec!["SUMMARY:Test opdracht voor een verzonnen vak", "UID:abc"]);
    }

    #[test]
    fn unfold_handles_crlf_and_tabs() {
        let raw = "DESCRIPTION:deel een\r\n\tdeel twee\r\nEND:VEVENT\r\n";
        let lines = unfold_lines(raw);
        assert_eq!(lines, vec!["DESCRIPTION:deel eendeel twee", "END:VEVENT"]);
    }

    #[test]
    fn maps_outlook_brussels_zone() {
        assert_eq!(windows_tz_to_iana("Romance Standard Time"), Some("Europe/Brussels"));
        assert_eq!(windows_tz_to_iana("Mars Standard Time"), None);
    }
}
