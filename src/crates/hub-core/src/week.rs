//! Week- en maandweergave: de events per dag, in lokale tijd, klaar voor het tijdrooster.
//!
//! De database bewaart tijden in UTC. Pas hier rekenen we om naar de tijdzone
//! van de computer, zodat een les om 07:30 UTC als 08:30 in Brussel verschijnt.

use std::collections::HashMap;

use chrono::{Datelike, Days, Months, NaiveDate, NaiveDateTime, TimeZone, Timelike};
use serde::Serialize;

use crate::colors;
use crate::model::EventTime;
use crate::store::StoredEvent;
use crate::titles;

/// Standaard zichtbare uren van het tijdrooster. Vroegere of latere events maken het rooster groter.
const GRID_FIRST_HOUR: u32 = 8;
const GRID_LAST_HOUR: u32 = 18;
const MINUTES_PER_DAY: u32 = 24 * 60;

/// De maandag van de week waarin `day` valt. Weken beginnen op maandag, zoals in België.
pub fn week_start(day: NaiveDate) -> NaiveDate {
    day - Days::new(u64::from(day.weekday().num_days_from_monday()))
}

/// Een week, klaar om te tonen. Datums als "2026-12-07", zodat de UI ze zelf in het Nederlands zet.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct WeekView {
    pub start: String,
    /// ISO-weeknummer, zoals in Outlook ("week 50").
    pub week_number: u32,
    /// Eerste en laatste uur van het tijdrooster (standaard 8 tot 18).
    pub first_hour: u32,
    pub last_hour: u32,
    pub days: Vec<DayView>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DayView {
    pub date: String,
    pub is_today: bool,
    /// Bovenaan de dag: hele-dag-events en deadlines zonder duur (een deadline om
    /// 23:59 zou anders buiten het rooster vallen).
    pub top: Vec<WeekItem>,
    /// Events met een duur, gesorteerd op begintijd, voor het tijdrooster.
    pub timed: Vec<WeekItem>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct WeekItem {
    pub source: String,
    pub kind: String,
    /// Sleutel voor de kleur: het vak als we het herkennen, anders de titel.
    pub course: String,
    /// Naam van het vak om te tonen, als de titel die bevatte (Canvas).
    pub course_name: Option<String>,
    /// Een van `colors::COURSE_COLORS`.
    pub color: String,
    /// Opgekuiste titel: voor Canvas zonder "[Assignment]" en zonder het vak tussen haken.
    pub title: String,
    pub description: Option<String>,
    pub location: Option<String>,
    pub url: Option<String>,
    /// Outlook-les: docent en soort les uit de beschrijving.
    pub teacher: Option<String>,
    pub activity: Option<String>,
    /// True voor een Canvas-opdracht of een event zonder duur: de UI toont dan een vlagje.
    pub is_deadline: bool,
    /// "08:30" in lokale tijd, leeg bij een hele dag.
    pub start_time: Option<String>,
    /// Leeg als het event geen duur heeft, zoals een Canvas-deadline.
    pub end_time: Option<String>,
    /// Minuten sinds middernacht, voor de plaats in het rooster.
    pub start_minute: Option<u32>,
    /// Hoogstens 1440: een event over middernacht stopt onderaan de dag.
    pub end_minute: Option<u32>,
    /// Overlappende events staan naast elkaar: kolom `lane` van `lanes`.
    pub lane: u32,
    pub lanes: u32,
    /// Alleen bij een eigen activiteit: nodig om hem aan te passen of te verwijderen.
    pub activity_id: Option<i64>,
    /// True als de activiteit bij een wekelijkse reeks hoort.
    pub repeats: bool,
    /// Sleutel om voorrang te geven, zie `store::feed_item_key`.
    pub item_key: String,
    /// De gebruiker koos dit event boven wat ermee overlapt.
    pub priority: bool,
    /// Overlapt met een event dat voorrang heeft: de UI toont het vager.
    pub yielded: bool,
    /// De gebruiker duidde aan dat het niet doorgaat: vager en doorstreept.
    pub cancelled: bool,
    /// Een gesyncte les die de gebruiker zelf op een ander uur zette.
    pub moved: bool,
    /// De events op dezelfde dag die echt overlappen in tijd (niet via via).
    pub overlaps: Vec<Overlap>,
}

/// Een event dat overlapt, met genoeg om het in de popover te noemen en voorrang te verplaatsen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Overlap {
    pub key: String,
    pub title: String,
    pub priority: bool,
}

/// Een maand als reeks volledige weken (maandag tot zondag), zoals een maandkalender.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct MonthView {
    /// Eerste dag van de maand, bv. "2026-12-01". Dagen buiten deze maand toont de UI grijs.
    pub month: String,
    pub weeks: Vec<WeekView>,
}

/// Verdeelt events over de 7 dagen vanaf `start`.
///
/// `tz` is de tijdzone van de computer (in de app `chrono::Local`), in tests vast Brussel.
/// `chosen` zijn de kleuren die de gebruiker per vak koos.
/// Een event met een uur staat alleen op de dag waarop het begint. Dat is genoeg
/// voor lessen en shifts; events over middernacht zijn zeldzaam.
pub fn build_week<Tz: TimeZone>(
    start: NaiveDate,
    today: NaiveDate,
    events: &[StoredEvent],
    tz: &Tz,
    chosen: &HashMap<String, String>,
) -> WeekView {
    let mut days: Vec<DayView> = (0..7)
        .map(|offset| {
            let date = start + Days::new(offset);
            DayView { date: date_text(date), is_today: date == today, top: Vec::new(), timed: Vec::new() }
        })
        .collect();

    for event in events {
        match event.start {
            EventTime::AllDay(first) => add_all_day(&mut days, start, first, event, chosen),
            EventTime::At(moment) => {
                let local = moment.with_timezone(tz).naive_local();
                let Some(index) = day_index(start, local.date()) else { continue };
                let item = timed_item(event, local, tz, chosen);
                if item.end_minute.is_some() {
                    days[index].timed.push(item);
                } else {
                    days[index].top.push(item);
                }
            }
        }
    }

    for day in &mut days {
        // Bij hetzelfde beginuur staat het event met voorrang links.
        day.timed.sort_by_key(|item| (item.start_minute, !item.priority));
        assign_lanes(&mut day.timed);
        mark_overlaps(&mut day.timed);
    }
    let (first_hour, last_hour) = grid_hours(&days);
    WeekView { start: date_text(start), week_number: start.iso_week().week(), first_hour, last_hour, days }
}

/// Eerste en laatste dag (niet inbegrepen) van het maandrooster rond de maand van `day`.
pub fn month_range(day: NaiveDate) -> Option<(NaiveDate, NaiveDate)> {
    let first = day.with_day(1)?;
    let last = first.checked_add_months(Months::new(1))? - Days::new(1);
    Some((week_start(first), week_start(last) + Days::new(7)))
}

/// Bouwt de maand van `day` uit weken, met dezelfde regels als de weekweergave.
pub fn build_month<Tz: TimeZone>(
    day: NaiveDate,
    today: NaiveDate,
    events: &[StoredEvent],
    tz: &Tz,
    chosen: &HashMap<String, String>,
) -> Option<MonthView> {
    let (start, end) = month_range(day)?;
    let mut weeks = Vec::new();
    let mut monday = start;
    while monday < end {
        weeks.push(build_week(monday, today, events, tz, chosen));
        monday = monday + Days::new(7);
    }
    Some(MonthView { month: date_text(day.with_day(1)?), weeks })
}

/// Een hele-dag-event kan meerdere dagen duren. In ICS is de einddatum
/// "niet inbegrepen": een event van 7 tot 10 december staat op 7, 8 en 9.
fn add_all_day(
    days: &mut [DayView],
    week_start: NaiveDate,
    first: NaiveDate,
    event: &StoredEvent,
    chosen: &HashMap<String, String>,
) {
    let after_last = match event.end {
        EventTime::AllDay(end) if end > first => end,
        // Canvas zet soms begin en einde op dezelfde dag: dan is het een dag.
        _ => first + Days::new(1),
    };
    for (index, day) in days.iter_mut().enumerate() {
        let date = week_start + Days::new(index as u64);
        if date >= first && date < after_last {
            let mut item = item(event, chosen);
            item.is_deadline = event.kind == "canvas";
            day.top.push(item);
        }
    }
}

fn timed_item<Tz: TimeZone>(
    event: &StoredEvent,
    local_start: NaiveDateTime,
    tz: &Tz,
    chosen: &HashMap<String, String>,
) -> WeekItem {
    let start_minute = minutes(local_start);
    let mut item = item(event, chosen);
    item.start_time = Some(local_start.format("%H:%M").to_string());
    item.start_minute = Some(start_minute);

    if let (EventTime::At(start), EventTime::At(end)) = (event.start, event.end)
        && end > start
    {
        let local_end = end.with_timezone(tz).naive_local();
        item.end_time = Some(local_end.format("%H:%M").to_string());
        let end_minute = if local_end.date() > local_start.date() { MINUTES_PER_DAY } else { minutes(local_end) };
        // Minstens een minuut, zodat een blok nooit hoogte 0 krijgt.
        item.end_minute = Some(end_minute.max(start_minute + 1));
    }
    item.is_deadline = item.end_minute.is_none();
    item
}

fn item(event: &StoredEvent, chosen: &HashMap<String, String>) -> WeekItem {
    let (title, course_name) = if event.kind == "canvas" {
        let split = titles::split_canvas_title(&event.title);
        (split.title, split.course)
    } else {
        // Een eigen activiteit toont de naam van zijn template, zoals een deadline zijn vak.
        (event.title.clone(), event.group.clone())
    };
    // Canvas noemt het vak zelf, een activiteit zijn template. Voor Outlook halen we de
    // vakcode van de titel, zodat de les dezelfde kleur krijgt als de deadline van dat vak.
    let course = match &course_name {
        Some(name) => colors::course_key(name),
        None if event.activity_id.is_some() => colors::course_key(&title),
        None => colors::course_key(&titles::outlook_course(&title)),
    };
    let color = colors::color_for(&course, chosen);

    // Een Outlook-les met vaste regels: titel zonder vakcode, en de regels als aparte velden
    // in plaats van de ruwe beschrijving. Een gewone afspraak blijft zoals hij is.
    let details = match (&event.description, event.kind.as_str()) {
        (Some(text), "outlook") => titles::lesson_details(text),
        _ => titles::LessonDetails::default(),
    };
    let is_lesson = !details.is_empty();
    let title = if is_lesson { titles::clean_lesson_title(&title) } else { title };
    let description = if is_lesson { None } else { event.description.clone() };
    let location = event.location.clone().or(details.room);
    WeekItem {
        source: event.source.clone(),
        kind: event.kind.clone(),
        course,
        course_name,
        color,
        title,
        description,
        location,
        url: event.url.clone(),
        teacher: details.teacher,
        activity: details.activity,
        is_deadline: false,
        start_time: None,
        end_time: None,
        start_minute: None,
        end_minute: None,
        lane: 0,
        lanes: 1,
        activity_id: event.activity_id,
        repeats: event.repeats,
        item_key: event.item_key.clone(),
        priority: event.priority,
        yielded: false,
        cancelled: event.cancelled,
        moved: event.moved,
        overlaps: Vec::new(),
    }
}

/// Zoekt per event wat er echt mee overlapt, en of het moet wijken voor een event met voorrang.
/// Een les van 8:30 tot 10:30 en een shift van 10:30 tot 14:00 overlappen niet.
/// Een event dat niet doorgaat, telt niet mee: daar moet je niets voor kiezen.
fn mark_overlaps(items: &mut [WeekItem]) {
    let spans: Vec<(u32, u32)> = items
        .iter()
        .map(|item| {
            let start = item.start_minute.unwrap_or(0);
            (start, item.end_minute.unwrap_or(start))
        })
        .collect();
    for index in 0..items.len() {
        let (start, end) = spans[index];
        if items[index].cancelled {
            continue;
        }
        let others: Vec<usize> = (0..items.len())
            .filter(|&other| other != index && !items[other].cancelled)
            .filter(|&other| start < spans[other].1 && spans[other].0 < end)
            .collect();
        let yielded = !items[index].priority && others.iter().any(|&other| items[other].priority);
        let overlaps = others
            .iter()
            .map(|&other| Overlap {
                key: items[other].item_key.clone(),
                title: items[other].title.clone(),
                priority: items[other].priority,
            })
            .collect();
        items[index].yielded = yielded;
        items[index].overlaps = overlaps;
    }
}

/// Zet overlappende events naast elkaar.
///
/// Events die elkaar (via via) overlappen vormen een groep. Elk event krijgt de eerste
/// vrije kolom in zijn groep, en de hele groep deelt de breedte door het aantal kolommen.
/// `items` moet gesorteerd zijn op begintijd.
fn assign_lanes(items: &mut [WeekItem]) {
    let mut group_start = 0;
    let mut group_end = 0;
    // Per kolom: wanneer het laatste event in die kolom stopt.
    let mut lane_ends: Vec<u32> = Vec::new();

    for index in 0..items.len() {
        let start = items[index].start_minute.unwrap_or(0);
        let end = items[index].end_minute.unwrap_or(start);
        if index > 0 && start >= group_end {
            set_lane_count(&mut items[group_start..index], lane_ends.len());
            group_start = index;
            lane_ends.clear();
        }
        let lane = match lane_ends.iter().position(|&lane_end| lane_end <= start) {
            Some(free) => {
                lane_ends[free] = end;
                free
            }
            None => {
                lane_ends.push(end);
                lane_ends.len() - 1
            }
        };
        items[index].lane = lane as u32;
        group_end = group_end.max(end);
    }
    if !items.is_empty() {
        set_lane_count(&mut items[group_start..], lane_ends.len());
    }
}

fn set_lane_count(group: &mut [WeekItem], lanes: usize) {
    for item in group {
        item.lanes = lanes as u32;
    }
}

/// Het rooster toont standaard 8 tot 18 uur en groeit mee met vroegere of latere events.
fn grid_hours(days: &[DayView]) -> (u32, u32) {
    let mut first = GRID_FIRST_HOUR;
    let mut last = GRID_LAST_HOUR;
    for item in days.iter().flat_map(|day| &day.timed) {
        if let (Some(start), Some(end)) = (item.start_minute, item.end_minute) {
            first = first.min(start / 60);
            last = last.max(end.div_ceil(60));
        }
    }
    (first, last)
}

fn minutes(moment: NaiveDateTime) -> u32 {
    moment.hour() * 60 + moment.minute()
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
            activity_id: None,
            group: None,
            repeats: false,
            item_key: format!("feed:Test:{title}"),
            priority: false,
            cancelled: false,
            moved: false,
        }
    }

    fn week(start: &str, events: &[StoredEvent]) -> WeekView {
        build_week(date(start), date(start), events, &Brussels, &HashMap::new())
    }

    fn titles(items: &[WeekItem]) -> Vec<&str> {
        items.iter().map(|item| item.title.as_str()).collect()
    }

    fn lanes(items: &[WeekItem]) -> Vec<(u32, u32)> {
        items.iter().map(|item| (item.lane, item.lanes)).collect()
    }

    #[test]
    fn week_starts_on_monday() {
        assert_eq!(week_start(date("2026-12-08")), date("2026-12-07")); // dinsdag
        assert_eq!(week_start(date("2026-12-07")), date("2026-12-07")); // maandag zelf
        assert_eq!(week_start(date("2026-12-13")), date("2026-12-07")); // zondag hoort bij dezelfde week
        assert_eq!(week_start(date("2027-01-01")), date("2026-12-28")); // over de jaargrens
    }

    #[test]
    fn week_has_seven_days_marks_today_and_has_a_number() {
        let week = build_week(date("2026-12-07"), date("2026-12-09"), &[], &Brussels, &HashMap::new());
        assert_eq!(week.days.len(), 7);
        assert_eq!(week.days[6].date, "2026-12-13");
        let today: Vec<bool> = week.days.iter().map(|day| day.is_today).collect();
        assert_eq!(today, vec![false, false, true, false, false, false, false]);
        assert_eq!(week.week_number, 50);
        assert_eq!((week.first_hour, week.last_hour), (8, 18));
    }

    #[test]
    fn times_are_shown_in_local_time() {
        let winter = event("Winterles", "2026-12-08T07:30:00Z", "2026-12-08T09:30:00Z");
        let view = week("2026-12-07", &[winter]);
        let lesson = &view.days[1].timed[0];
        assert_eq!(lesson.start_time.as_deref(), Some("08:30"));
        assert_eq!(lesson.end_time.as_deref(), Some("10:30"));
        assert_eq!((lesson.start_minute, lesson.end_minute), (Some(510), Some(630)));

        // Zomertijd: UTC+2 in plaats van UTC+1.
        let summer = event("Zomerles", "2026-07-01T06:30:00Z", "2026-07-01T08:00:00Z");
        assert_eq!(week("2026-06-29", &[summer]).days[2].timed[0].start_time.as_deref(), Some("08:30"));
    }

    #[test]
    fn late_utc_time_lands_on_the_next_local_day() {
        // 23:30 UTC is al 00:30 de volgende dag in Brussel.
        let late = event("Laat", "2026-12-08T23:30:00Z", "2026-12-09T00:30:00Z");
        let week = week("2026-12-07", &[late]);
        assert!(week.days[1].timed.is_empty());
        assert_eq!(titles(&week.days[2].timed), vec!["Laat"]);
        assert_eq!(week.first_hour, 0, "het rooster groeit mee naar boven");
    }

    #[test]
    fn deadline_without_duration_goes_to_the_top_strip() {
        let deadline = event("Opdracht", "2026-12-10T22:59:00Z", "2026-12-10T22:59:00Z");
        let week = week("2026-12-07", &[deadline]);
        assert!(week.days[3].timed.is_empty());
        let item = &week.days[3].top[0];
        assert_eq!(item.start_time.as_deref(), Some("23:59"));
        assert_eq!(item.end_time, None);
        assert!(item.is_deadline);
        assert_eq!(week.last_hour, 18, "een deadline maakt het rooster niet groter");
    }

    #[test]
    fn all_day_events_span_days_with_exclusive_end() {
        let trip = event("Uitstap", "2026-12-07", "2026-12-10");
        let mut single = event("Deadline", "2026-12-11", "2026-12-11");
        single.kind = "canvas".to_string();
        let week = week("2026-12-07", &[trip, single]);
        let per_day: Vec<usize> = week.days.iter().map(|day| day.top.len()).collect();
        assert_eq!(per_day, vec![1, 1, 1, 0, 1, 0, 0]);
        assert_eq!(week.days[4].top[0].start_time, None);
        assert!(!week.days[0].top[0].is_deadline, "een uitstap is geen deadline");
        assert!(week.days[4].top[0].is_deadline, "een Canvas-item zonder uur wel");
    }

    #[test]
    fn events_outside_the_week_are_left_out() {
        let before = event("Vorige week", "2026-12-06T10:00:00Z", "2026-12-06T11:00:00Z");
        let after = event("Volgende week", "2026-12-14", "2026-12-14");
        let week = week("2026-12-07", &[before, after]);
        assert!(week.days.iter().all(|day| day.top.is_empty() && day.timed.is_empty()));
    }

    #[test]
    fn event_over_midnight_stops_at_the_end_of_the_day() {
        let party = event("Feest", "2026-12-11T21:00:00Z", "2026-12-12T01:00:00Z");
        let week = week("2026-12-07", &[party]);
        let item = &week.days[4].timed[0];
        assert_eq!(item.end_minute, Some(1440));
        assert_eq!(item.end_time.as_deref(), Some("02:00"));
        assert_eq!(week.last_hour, 24);
    }

    #[test]
    fn overlapping_events_are_placed_side_by_side() {
        // In Brussel: A 08:30-10:30 en B 09:00-10:00 overlappen, C 10:30-11:00 en D 13:00-14:00 staan alleen.
        let events = [
            event("A", "2026-12-08T07:30:00Z", "2026-12-08T09:30:00Z"),
            event("B", "2026-12-08T08:00:00Z", "2026-12-08T09:00:00Z"),
            event("C", "2026-12-08T09:30:00Z", "2026-12-08T10:00:00Z"),
            event("D", "2026-12-08T12:00:00Z", "2026-12-08T13:00:00Z"),
        ];
        let view = week("2026-12-07", &events);
        let timed = &view.days[1].timed;
        assert_eq!(titles(timed), vec!["A", "B", "C", "D"]);
        // C begint als A stopt: dat is geen overlap, dus een nieuwe groep op volle breedte.
        assert_eq!(lanes(timed), vec![(0, 2), (1, 2), (0, 1), (0, 1)]);
    }

    #[test]
    fn free_lane_is_reused_within_a_group() {
        // A 08:00-12:00 loopt lang; B 08:00-09:00 en daarna C 09:00-10:00 in dezelfde tweede kolom.
        let events = [
            event("A", "2026-12-08T07:00:00Z", "2026-12-08T11:00:00Z"),
            event("B", "2026-12-08T07:00:00Z", "2026-12-08T08:00:00Z"),
            event("C", "2026-12-08T08:00:00Z", "2026-12-08T09:00:00Z"),
        ];
        let view = week("2026-12-07", &events);
        let timed = &view.days[1].timed;
        assert_eq!(lanes(timed), vec![(0, 2), (1, 2), (1, 2)]);
    }

    #[test]
    fn chosen_color_is_used_for_every_lesson_of_that_course() {
        let mut chosen = HashMap::new();
        chosen.insert("Web Development".to_string(), "teal".to_string());
        let events = [
            event("Web Development", "2026-12-07T07:30:00Z", "2026-12-07T09:30:00Z"),
            event("Web Development", "2026-12-10T12:45:00Z", "2026-12-10T14:45:00Z"),
        ];
        let week = build_week(date("2026-12-07"), date("2026-12-07"), &events, &Brussels, &chosen);
        assert_eq!(week.days[0].timed[0].color, "teal");
        assert_eq!(week.days[3].timed[0].color, "teal");
    }

    #[test]
    fn canvas_deadline_and_lesson_of_the_same_course_share_a_color() {
        let mut deadline = event("[Assignment] Verslag [1ABC - Voorbeeldvak (Z11111 | 2026)]", "2026-12-10", "2026-12-10");
        deadline.kind = "canvas".to_string();
        let lesson = event("Z12345 Voorbeeldvak (V)", "2026-12-08T07:30:00Z", "2026-12-08T09:30:00Z");
        let mut chosen = HashMap::new();
        chosen.insert("Voorbeeldvak".to_string(), "pink".to_string());
        let week = build_week(date("2026-12-07"), date("2026-12-07"), &[deadline, lesson], &Brussels, &chosen);

        let deadline = &week.days[3].top[0];
        assert_eq!(deadline.title, "Verslag");
        assert_eq!(deadline.course_name.as_deref(), Some("Voorbeeldvak"));
        assert_eq!(deadline.color, "pink");
        let lesson = &week.days[1].timed[0];
        assert_eq!(lesson.title, "Z12345 Voorbeeldvak (V)", "Outlook-titels blijven voorlopig volledig");
        assert_eq!(lesson.course, "Voorbeeldvak");
        assert_eq!(lesson.color, "pink");
    }

    #[test]
    fn event_with_priority_makes_overlapping_events_yield() {
        // In Brussel: A 08:30-10:30 met voorrang, B 09:00-10:00 overlapt, C 10:30-11:00 sluit gewoon aan.
        let mut first = event("A", "2026-12-08T07:30:00Z", "2026-12-08T09:30:00Z");
        first.priority = true;
        let events = [
            first,
            event("B", "2026-12-08T08:00:00Z", "2026-12-08T09:00:00Z"),
            event("C", "2026-12-08T09:30:00Z", "2026-12-08T10:00:00Z"),
        ];
        let view = week("2026-12-07", &events);
        let timed = &view.days[1].timed;
        let overlap_titles: Vec<Vec<&str>> =
            timed.iter().map(|item| item.overlaps.iter().map(|o| o.title.as_str()).collect()).collect();
        assert_eq!(overlap_titles, vec![vec!["B"], vec!["A"], vec![]]);
        let yielded: Vec<bool> = timed.iter().map(|item| item.yielded).collect();
        assert_eq!(yielded, vec![false, true, false]);
        assert_eq!(timed[1].overlaps[0].key, "feed:Test:A");
    }

    #[test]
    fn cancelled_event_does_not_count_as_overlap() {
        let mut lesson = event("Les", "2026-12-08T13:00:00Z", "2026-12-08T15:00:00Z");
        lesson.cancelled = true;
        let shift = event("Shift", "2026-12-08T14:00:00Z", "2026-12-08T17:00:00Z");
        let view = week("2026-12-07", &[lesson, shift]);
        let timed = &view.days[1].timed;
        assert!(timed[0].cancelled);
        assert!(timed.iter().all(|item| item.overlaps.is_empty() && !item.yielded));
    }

    #[test]
    fn event_with_priority_goes_left_when_both_start_together() {
        let mut shift = event("Shift", "2026-12-08T13:00:00Z", "2026-12-08T17:00:00Z");
        shift.priority = true;
        let lesson = event("Les", "2026-12-08T13:00:00Z", "2026-12-08T15:00:00Z");
        let view = week("2026-12-07", &[lesson, shift]);
        assert_eq!(titles(&view.days[1].timed), vec!["Shift", "Les"]);
        assert_eq!(lanes(&view.days[1].timed), vec![(0, 2), (1, 2)]);
    }

    #[test]
    fn activity_shows_its_template_and_uses_its_color() {
        let mut shift = event("Testjob", "2026-12-12T08:00:00Z", "2026-12-12T16:00:00Z");
        shift.kind = "work".to_string();
        shift.activity_id = Some(7);
        shift.group = Some("Testjob".to_string());
        let mut chosen = HashMap::new();
        chosen.insert("Testjob".to_string(), "orange".to_string());
        let week = build_week(date("2026-12-07"), date("2026-12-07"), &[shift], &Brussels, &chosen);

        let item = &week.days[5].timed[0];
        assert_eq!(item.course_name.as_deref(), Some("Testjob"));
        assert_eq!(item.color, "orange");
        assert_eq!(item.activity_id, Some(7));
        assert!(!item.is_deadline);
        assert_eq!(item.start_time.as_deref(), Some("09:00"));
    }

    #[test]
    fn outlook_lesson_gets_a_clean_title_and_separate_fields() {
        let mut lesson = event("Z12345 Voorbeeldvak (V)", "2026-12-08T07:30:00Z", "2026-12-08T09:30:00Z");
        lesson.description = Some("OLA Z12345 Voorbeeldvak
Docent Test Persoon
Activiteitstype Les / Class".into());
        lesson.location = Some("A 101".to_string());
        let view = week("2026-12-07", &[lesson]);
        let item = &view.days[1].timed[0];
        assert_eq!(item.title, "Voorbeeldvak");
        assert_eq!(item.teacher.as_deref(), Some("Test Persoon"));
        assert_eq!(item.activity.as_deref(), Some("Les"));
        assert_eq!(item.description, None);
        assert_eq!(item.course, "Voorbeeldvak", "zelfde kleursleutel als voorheen");
    }

    #[test]
    fn month_grid_uses_full_weeks() {
        // December 2026 begint op dinsdag en eindigt op donderdag: 5 weken.
        assert_eq!(month_range(date("2026-12-15")), Some((date("2026-11-30"), date("2027-01-04"))));
        // Februari 2027 begint op maandag en eindigt op zondag: precies 4 weken.
        assert_eq!(month_range(date("2027-02-10")), Some((date("2027-02-01"), date("2027-03-01"))));
    }

    #[test]
    fn month_view_contains_its_weeks_and_events() {
        let lesson = event("Les", "2026-12-08T07:30:00Z", "2026-12-08T09:30:00Z");
        let month = build_month(date("2026-12-20"), date("2026-12-08"), &[lesson], &Brussels, &HashMap::new()).unwrap();
        assert_eq!(month.month, "2026-12-01");
        assert_eq!(month.weeks.len(), 5);
        assert_eq!(month.weeks[0].start, "2026-11-30");
        assert_eq!(titles(&month.weeks[1].days[1].timed), vec!["Les"]);
        assert!(month.weeks[1].days[1].is_today);
    }
}
