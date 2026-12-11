//! Eigen activiteiten: shifts van een studentenjob, trainingen, matchen en de rest.
//!
//! Een template bewaart wat elke keer hetzelfde is (naam, locatie, gewone uren).
//! Iets toevoegen is dan: template kiezen, datum kiezen, klaar.
//! Na het toevoegen is een activiteit een gewoon event. Je kan er een verzetten
//! of schrappen zonder dat de andere activiteiten of het template meeveranderen.

use chrono::{DateTime, Days, Duration, NaiveDate, NaiveDateTime, NaiveTime, TimeZone, Utc};
use serde::{Deserialize, Serialize};

use crate::model::EventTime;

/// Naam van de bron in de UI ("Bron: Eigen").
pub const SOURCE_NAME: &str = "Eigen";
const MAX_NAME: usize = 60;
const MAX_LOCATION: usize = 120;
const MAX_NOTE: usize = 2000;
/// Meer dan 4 uur pauze is bijna zeker een typfout.
const MAX_BREAK: u32 = 240;
/// Wekelijks herhalen kan tot ongeveer een jaar ver. Zo maakt een typfout
/// in het jaartal geen duizenden activiteiten.
pub const MAX_REPEATS: usize = 53;

/// Soort activiteit. Het soort bepaalt welke velden de UI vraagt.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum ActivityKind {
    /// Shift van een studentenjob: vaste uren en een pauze.
    Work,
    /// Training: komt elke week terug.
    Training,
    /// Match: tegenstander en thuis of uit verschillen elke keer.
    Match,
    /// Al de rest.
    #[default]
    Free,
}

impl ActivityKind {
    pub fn as_str(self) -> &'static str {
        match self {
            ActivityKind::Work => "work",
            ActivityKind::Training => "training",
            ActivityKind::Match => "match",
            ActivityKind::Free => "free",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "work" => Some(ActivityKind::Work),
            "training" => Some(ActivityKind::Training),
            "match" => Some(ActivityKind::Match),
            "free" => Some(ActivityKind::Free),
            _ => None,
        }
    }
}

/// Een template zoals de UI het toont.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Template {
    pub id: i64,
    pub kind: ActivityKind,
    pub name: String,
    pub location: Option<String>,
    /// Gewone uren als "09:00", leeg als het template geen vaste uren heeft.
    pub start_time: Option<String>,
    pub end_time: Option<String>,
    /// Alleen voor een shift.
    pub break_minutes: u32,
    /// Kleur van alle activiteiten van dit template (zelfde systeem als de vakkleuren).
    pub color: String,
}

/// Wat de gebruiker in het templateformulier invult. Lege velden zijn lege tekst.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct TemplateInput {
    pub kind: ActivityKind,
    pub name: String,
    pub location: String,
    pub start_time: String,
    pub end_time: String,
    pub break_minutes: u32,
    /// Een van `colors::COURSE_COLORS`. Leeg laat de kleur zoals hij is.
    pub color: Option<String>,
}

/// Een gecontroleerd template, klaar om op te slaan.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CleanTemplate {
    pub kind: ActivityKind,
    pub name: String,
    pub location: Option<String>,
    pub start_time: Option<String>,
    pub end_time: Option<String>,
    pub break_minutes: u32,
}

/// Wat de gebruiker invult om een of meer activiteiten toe te voegen.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct ActivityInput {
    /// Leeg voor een losse activiteit zonder template.
    pub template_id: Option<i64>,
    /// Verplicht zonder template. Met template mag het leeg blijven: dan wordt het de naam van het template.
    pub title: String,
    /// "2026-12-12".
    pub date: String,
    /// "09:00". Begin en einde allebei leeg = hele dag.
    pub start_time: String,
    pub end_time: String,
    /// Leeg = de locatie van het template.
    pub location: String,
    pub note: String,
    /// Shift: pauze in minuten.
    pub break_minutes: u32,
    /// Leeg = geen herhaling. Anders: elke week tot en met deze datum.
    pub repeat_until: String,
    /// Match: naam van de tegenstander.
    pub opponent: String,
    /// Match: true = uitmatch. Dan is de locatie het adres van de andere club.
    pub away: bool,
    /// Match: uur om te verzamelen, bv. "13:30".
    pub meet_time: String,
}

/// Een bestaande activiteit aanpassen. Na het toevoegen is het een gewoon event,
/// dus hier zijn alle velden gewone tekst.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct ActivityEdit {
    pub title: String,
    pub date: String,
    pub start_time: String,
    pub end_time: String,
    pub location: String,
    pub description: String,
}

/// Een activiteit die klaar is om op te slaan, met tijden in UTC.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlannedActivity {
    pub title: String,
    pub location: Option<String>,
    pub description: Option<String>,
    pub start: EventTime,
    pub end: EventTime,
}

/// Controleert een template.
pub fn clean_template(input: &TemplateInput) -> Result<CleanTemplate, String> {
    let name = required_text(&input.name, MAX_NAME, "de naam")?;
    let location = optional_text(&input.location, MAX_LOCATION, "de locatie")?;
    // Uren zijn nooit verplicht, ook niet voor een shift: zonder uren komt de activiteit
    // op de dag te staan en sleep je ze in de agenda naar haar uur.
    let times = time_pair(&input.start_time, &input.end_time)?;

    // Een pauze hoort alleen bij een shift. Bij de rest negeren we wat er toevallig staat.
    let break_minutes = if input.kind == ActivityKind::Work { input.break_minutes } else { 0 };
    check_break(break_minutes, times)?;

    Ok(CleanTemplate {
        kind: input.kind,
        name,
        location,
        start_time: times.map(|(start, _)| time_text(start)),
        end_time: times.map(|(_, end)| time_text(end)),
        break_minutes,
    })
}

/// Maakt van een ingevuld formulier de activiteiten om op te slaan: een, of een per week bij herhalen.
///
/// `tz` is de tijdzone van de computer (in de app `chrono::Local`). De gebruiker typt
/// lokale uren; de database bewaart UTC, net als bij de feeds.
pub fn plan_activities<Tz: TimeZone>(
    input: &ActivityInput,
    template: Option<&Template>,
    tz: &Tz,
) -> Result<(ActivityKind, Vec<PlannedActivity>), String> {
    let kind = template.map_or(ActivityKind::Free, |template| template.kind);
    let first = parse_date(&input.date)?;
    let times = time_pair(&input.start_time, &input.end_time)?;

    let title = activity_title(kind, input, template)?;
    let location = activity_location(kind, input, template)?;
    let description = activity_description(kind, input, times)?;

    let mut planned = Vec::new();
    for day in repeat_dates(first, &input.repeat_until)? {
        let (start, end) = event_times(day, times, tz)?;
        planned.push(PlannedActivity {
            title: title.clone(),
            location: location.clone(),
            description: description.clone(),
            start,
            end,
        });
    }
    Ok((kind, planned))
}

/// Controleert een aangepaste activiteit.
pub fn plan_edit<Tz: TimeZone>(edit: &ActivityEdit, tz: &Tz) -> Result<PlannedActivity, String> {
    let title = required_text(&edit.title, MAX_NAME, "de titel")?;
    let day = parse_date(&edit.date)?;
    let times = time_pair(&edit.start_time, &edit.end_time)?;
    let (start, end) = event_times(day, times, tz)?;
    Ok(PlannedActivity {
        title,
        location: optional_text(&edit.location, MAX_LOCATION, "de locatie")?,
        description: optional_text(&edit.description, MAX_NOTE, "de notitie")?,
        start,
        end,
    })
}

/// Zo lang duurt iets dat van "hele dag" naar een uur gesleept wordt.
const DROPPED_MINUTES: i64 = 60;

/// Waar een versleept event terechtkomt: een nieuwe dag en een nieuw beginuur (lokale tijd).
/// Geldt voor eigen activiteiten en voor gesyncte lessen.
///
/// Zonder `end_time` blijft de duur wat ze was (verslepen). Iets dat een hele dag duurde,
/// krijgt dan een uur. Met `end_time` kies je ook het einde (langer of korter trekken).
pub fn plan_move<Tz: TimeZone>(
    start: EventTime,
    end: EventTime,
    date: &str,
    start_time: &str,
    end_time: Option<&str>,
    tz: &Tz,
) -> Result<(EventTime, EventTime), String> {
    let day = parse_date(date)?;
    let Some(time) = parse_time(start_time)? else {
        return Err("kies een beginuur".to_string());
    };
    let new_start = to_utc(day.and_time(time), tz)?;
    let Some(end_time) = end_time else {
        // De duur in echte minuten: een les van twee uur blijft twee uur, ook rond de zomertijd.
        let length = match (start, end) {
            (EventTime::At(old_start), EventTime::At(old_end)) => old_end - old_start,
            _ => Duration::minutes(DROPPED_MINUTES),
        };
        return Ok((EventTime::At(new_start), EventTime::At(new_start + length)));
    };
    let Some(end_time) = parse_time(end_time)? else {
        return Err("kies een einduur".to_string());
    };
    let new_end = to_utc(day.and_time(end_time), tz)?;
    if new_end <= new_start {
        return Err("het einduur moet na het beginuur liggen".to_string());
    }
    Ok((EventTime::At(new_start), EventTime::At(new_end)))
}

/// Shift en training heten zoals hun template. Een match krijgt de tegenstander in de titel,
/// want die verschilt elke week. Een eigen titel gaat altijd voor.
fn activity_title(kind: ActivityKind, input: &ActivityInput, template: Option<&Template>) -> Result<String, String> {
    if kind == ActivityKind::Match {
        let opponent = required_text(&input.opponent, MAX_NAME, "de tegenstander")?;
        return Ok(if input.away { format!("Uitmatch bij {opponent}") } else { format!("Thuismatch tegen {opponent}") });
    }
    if !input.title.trim().is_empty() {
        return required_text(&input.title, MAX_NAME, "de titel");
    }
    template.map(|template| template.name.clone()).ok_or_else(|| "vul de titel in".to_string())
}

/// Wat de gebruiker invult gaat voor. Anders de locatie van het template,
/// behalve bij een uitmatch: dan klopt het adres van de eigen club niet.
fn activity_location(
    kind: ActivityKind,
    input: &ActivityInput,
    template: Option<&Template>,
) -> Result<Option<String>, String> {
    let typed = optional_text(&input.location, MAX_LOCATION, "de locatie")?;
    if typed.is_some() || (kind == ActivityKind::Match && input.away) {
        return Ok(typed);
    }
    Ok(template.and_then(|template| template.location.clone()))
}

/// Pauze, verzameluur en notitie als gewone tekstregels. Zo kan de gebruiker ze
/// achteraf aanpassen in een veld, zonder aparte kolommen per soort activiteit.
fn activity_description(
    kind: ActivityKind,
    input: &ActivityInput,
    times: Option<(NaiveTime, NaiveTime)>,
) -> Result<Option<String>, String> {
    let mut lines = Vec::new();
    if kind == ActivityKind::Work {
        check_break(input.break_minutes, times)?;
        if input.break_minutes > 0 {
            lines.push(format!("Pauze: {} min", input.break_minutes));
        }
    }
    if kind == ActivityKind::Match
        && let Some(meet) = parse_time(&input.meet_time)?
    {
        lines.push(format!("Verzamelen om {}", time_text(meet)));
    }
    if let Some(note) = optional_text(&input.note, MAX_NOTE, "de notitie")? {
        lines.push(note);
    }
    Ok((!lines.is_empty()).then(|| lines.join("\n")))
}

/// De eerste datum, en bij herhalen elke week dezelfde weekdag tot en met `until`.
fn repeat_dates(first: NaiveDate, until: &str) -> Result<Vec<NaiveDate>, String> {
    if until.trim().is_empty() {
        return Ok(vec![first]);
    }
    let last = parse_date(until)?;
    if last < first {
        return Err("de herhaling stopt voor de eerste datum".to_string());
    }
    let mut dates = Vec::new();
    let mut day = first;
    while day <= last {
        if dates.len() == MAX_REPEATS {
            return Err(format!("herhalen kan voor maximaal {MAX_REPEATS} weken"));
        }
        dates.push(day);
        day = day + Days::new(7);
    }
    Ok(dates)
}

/// Begin en einde als `EventTime`. Zonder uren is het een hele dag (einde niet inbegrepen, zoals in ICS).
/// Een einduur voor het beginuur betekent de volgende dag: een nachtshift van 22:00 tot 06:00.
fn event_times<Tz: TimeZone>(
    day: NaiveDate,
    times: Option<(NaiveTime, NaiveTime)>,
    tz: &Tz,
) -> Result<(EventTime, EventTime), String> {
    let Some((start, end)) = times else {
        return Ok((EventTime::AllDay(day), EventTime::AllDay(day + Days::new(1))));
    };
    let end_day = if end > start { day } else { day + Days::new(1) };
    Ok((EventTime::At(to_utc(day.and_time(start), tz)?), EventTime::At(to_utc(end_day.and_time(end), tz)?)))
}

/// Lokale tijd naar UTC. In de nacht van de zomertijd bestaat 02:30 niet: dat melden we
/// in plaats van stil een uur te verschuiven. Bij de wintertijd bestaat 02:30 twee keer:
/// dan nemen we de eerste.
fn to_utc<Tz: TimeZone>(local: NaiveDateTime, tz: &Tz) -> Result<DateTime<Utc>, String> {
    tz.from_local_datetime(&local)
        .earliest()
        .map(|moment| moment.with_timezone(&Utc))
        .ok_or_else(|| format!("{} bestaat niet op {} door de zomertijd", local.format("%H:%M"), local.format("%d/%m")))
}

fn check_break(break_minutes: u32, times: Option<(NaiveTime, NaiveTime)>) -> Result<(), String> {
    if break_minutes == 0 {
        return Ok(());
    }
    if break_minutes > MAX_BREAK {
        return Err(format!("een pauze duurt maximaal {MAX_BREAK} minuten"));
    }
    if let Some((start, end)) = times
        && break_minutes >= shift_minutes(start, end)
    {
        return Err("de pauze is langer dan de shift".to_string());
    }
    Ok(())
}

/// Lengte van een shift in minuten, ook over middernacht.
pub fn shift_minutes(start: NaiveTime, end: NaiveTime) -> u32 {
    let minutes = (end - start).num_minutes();
    let minutes = if minutes > 0 { minutes } else { minutes + 24 * 60 };
    minutes as u32
}

/// Begin- en einduur samen, of geen van beide.
fn time_pair(start: &str, end: &str) -> Result<Option<(NaiveTime, NaiveTime)>, String> {
    match (parse_time(start)?, parse_time(end)?) {
        (None, None) => Ok(None),
        (Some(start), Some(end)) if start == end => Err("begin- en einduur zijn hetzelfde".to_string()),
        (Some(start), Some(end)) => Ok(Some((start, end))),
        _ => Err("vul zowel een begin- als een einduur in, of geen van beide voor een hele dag".to_string()),
    }
}

/// "09:00" (zoals een tijdveld in HTML het geeft) of leeg.
pub fn parse_time(text: &str) -> Result<Option<NaiveTime>, String> {
    let text = text.trim();
    if text.is_empty() {
        return Ok(None);
    }
    NaiveTime::parse_from_str(text, "%H:%M")
        .or_else(|_| NaiveTime::parse_from_str(text, "%H:%M:%S"))
        .map(Some)
        .map_err(|_| format!("geen geldig uur: {text}"))
}

fn parse_date(text: &str) -> Result<NaiveDate, String> {
    let text = text.trim();
    if text.is_empty() {
        return Err("kies een datum".to_string());
    }
    NaiveDate::parse_from_str(text, "%Y-%m-%d").map_err(|_| format!("geen geldige datum: {text}"))
}

fn time_text(time: NaiveTime) -> String {
    time.format("%H:%M").to_string()
}

/// `what` noemt het veld in de foutmelding, bv. "de titel".
fn required_text(input: &str, max: usize, what: &str) -> Result<String, String> {
    optional_text(input, max, what)?.ok_or_else(|| format!("vul {what} in"))
}

fn optional_text(input: &str, max: usize, what: &str) -> Result<Option<String>, String> {
    let text = input.trim();
    if text.chars().count() > max {
        return Err(format!("{what} mag maximaal {max} tekens lang zijn"));
    }
    Ok((!text.is_empty()).then(|| text.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono_tz::Europe::Brussels;

    #[test]
    fn a_dragged_event_keeps_its_length() {
        let start = EventTime::from_db_text("2026-12-09T08:00:00Z").unwrap();
        let end = EventTime::from_db_text("2026-12-09T10:00:00Z").unwrap();
        // 14:15 in Brussel is 13:15 UTC in de winter.
        let (new_start, new_end) = plan_move(start, end, "2026-12-11", "14:15", None, &Brussels).unwrap();
        assert_eq!(new_start, EventTime::from_db_text("2026-12-11T13:15:00Z").unwrap());
        assert_eq!(new_end, EventTime::from_db_text("2026-12-11T15:15:00Z").unwrap());
    }

    #[test]
    fn a_whole_day_gets_an_hour_when_dragged_to_a_time() {
        let day = EventTime::from_db_text("2026-12-09").unwrap();
        let (new_start, new_end) = plan_move(day, day, "2026-12-11", "14:15", None, &Brussels).unwrap();
        assert_eq!(new_start, EventTime::from_db_text("2026-12-11T13:15:00Z").unwrap());
        assert_eq!(new_end, EventTime::from_db_text("2026-12-11T14:15:00Z").unwrap());
    }

    #[test]
    fn a_resized_event_gets_the_chosen_end() {
        let start = EventTime::from_db_text("2026-12-09T08:00:00Z").unwrap();
        let end = EventTime::from_db_text("2026-12-09T10:00:00Z").unwrap();
        let (new_start, new_end) = plan_move(start, end, "2026-12-09", "09:00", Some("12:30"), &Brussels).unwrap();
        assert_eq!(new_start, EventTime::from_db_text("2026-12-09T08:00:00Z").unwrap());
        assert_eq!(new_end, EventTime::from_db_text("2026-12-09T11:30:00Z").unwrap());
        assert!(plan_move(start, end, "2026-12-09", "09:00", Some("09:00"), &Brussels).is_err());
        assert!(plan_move(start, end, "2026-12-09", "09:00", Some("08:00"), &Brussels).is_err());
        assert!(plan_move(start, end, "2026-12-09", "09:00", Some(""), &Brussels).is_err());
    }

    #[test]
    fn a_move_needs_a_day_and_a_start() {
        let start = EventTime::from_db_text("2026-12-09T08:00:00Z").unwrap();
        assert!(plan_move(start, start, "2026-12-11", "", None, &Brussels).is_err());
        assert!(plan_move(start, start, "geen datum", "14:15", None, &Brussels).is_err());
    }

    fn template(kind: ActivityKind) -> Template {
        Template {
            id: 1,
            kind,
            name: "Testjob".to_string(),
            location: Some("Magazijn 3".to_string()),
            start_time: Some("09:00".to_string()),
            end_time: Some("17:00".to_string()),
            break_minutes: 30,
            color: "blue".to_string(),
        }
    }

    fn input(date: &str, start: &str, end: &str) -> ActivityInput {
        ActivityInput {
            template_id: Some(1),
            date: date.to_string(),
            start_time: start.to_string(),
            end_time: end.to_string(),
            ..ActivityInput::default()
        }
    }

    fn plan(input: &ActivityInput, template: Option<&Template>) -> Result<Vec<PlannedActivity>, String> {
        plan_activities(input, template, &Brussels).map(|(_, planned)| planned)
    }

    /// "2026-12-12" voor een hele dag, "2026-12-12T08:00:00Z" voor een moment.
    fn at(text: &str) -> EventTime {
        EventTime::from_db_text(text).unwrap()
    }

    #[test]
    fn work_template_takes_optional_hours_and_a_sensible_break() {
        let mut form = TemplateInput {
            kind: ActivityKind::Work,
            name: " Testjob ".to_string(),
            ..TemplateInput::default()
        };
        // Zonder uren mag: de shift komt dan op de dag te staan en je sleept ze naar haar uur.
        assert_eq!(clean_template(&form).unwrap().start_time, None);

        form.start_time = "09:00".to_string();
        form.end_time = "17:00".to_string();
        form.break_minutes = 30;
        let clean = clean_template(&form).unwrap();
        assert_eq!(clean.name, "Testjob");
        assert_eq!((clean.start_time.as_deref(), clean.break_minutes), (Some("09:00"), 30));

        form.break_minutes = 480;
        assert!(clean_template(&form).is_err(), "pauze langer dan de shift");
    }

    #[test]
    fn night_shift_template_is_fine() {
        let form = TemplateInput {
            kind: ActivityKind::Work,
            name: "Nachtjob".to_string(),
            start_time: "22:00".to_string(),
            end_time: "06:00".to_string(),
            break_minutes: 30,
            ..TemplateInput::default()
        };
        assert!(clean_template(&form).is_ok());
        assert_eq!(shift_minutes(NaiveTime::from_hms_opt(22, 0, 0).unwrap(), NaiveTime::from_hms_opt(6, 0, 0).unwrap()), 480);
    }

    #[test]
    fn template_checks_name_and_time_pairs() {
        let mut form = TemplateInput { kind: ActivityKind::Training, ..TemplateInput::default() };
        assert!(clean_template(&form).is_err(), "geen naam");
        form.name = "Voetbal".to_string();
        form.start_time = "19:00".to_string();
        assert!(clean_template(&form).is_err(), "alleen een beginuur");
        form.end_time = "20:30".to_string();
        form.break_minutes = 15;
        assert_eq!(clean_template(&form).unwrap().break_minutes, 0, "pauze hoort alleen bij een shift");
        form.start_time = "25:00".to_string();
        assert!(clean_template(&form).is_err());
    }

    #[test]
    fn shift_from_template_is_stored_in_utc() {
        let template = template(ActivityKind::Work);
        let mut form = input("2026-12-12", "09:00", "17:00");
        form.break_minutes = 30;
        let planned = plan(&form, Some(&template)).unwrap();
        assert_eq!(planned.len(), 1);
        let shift = &planned[0];
        assert_eq!(shift.title, "Testjob");
        assert_eq!(shift.location.as_deref(), Some("Magazijn 3"));
        assert_eq!(shift.description.as_deref(), Some("Pauze: 30 min"));
        // Winter in Brussel: UTC+1.
        assert_eq!(shift.start, at("2026-12-12T08:00:00Z"));
        assert_eq!(shift.end, at("2026-12-12T16:00:00Z"));
    }

    #[test]
    fn night_shift_ends_the_next_day() {
        let planned = plan(&input("2026-12-12", "22:00", "06:00"), Some(&template(ActivityKind::Work))).unwrap();
        assert_eq!(planned[0].start, at("2026-12-12T21:00:00Z"));
        assert_eq!(planned[0].end, at("2026-12-13T05:00:00Z"));
    }

    #[test]
    fn shift_without_hours_is_a_whole_day() {
        let planned = plan(&input("2026-12-12", "", ""), Some(&template(ActivityKind::Work))).unwrap();
        assert_eq!(planned[0].start, at("2026-12-12"));
        // Alleen een begin- of alleen een einduur blijft een fout.
        assert!(plan(&input("2026-12-12", "09:00", ""), Some(&template(ActivityKind::Work))).is_err());
    }

    #[test]
    fn free_activity_without_hours_is_a_whole_day() {
        let mut form = input("2026-12-24", "", "");
        form.template_id = None;
        form.title = "Kerstavond".to_string();
        let planned = plan(&form, None).unwrap();
        assert_eq!((planned[0].start, planned[0].end), (at("2026-12-24"), at("2026-12-25")));
        assert_eq!(planned[0].location, None);

        form.title = "  ".to_string();
        assert!(plan(&form, None).is_err(), "zonder template is een titel nodig");
    }

    #[test]
    fn training_repeats_every_week_and_keeps_its_local_hour_over_summer_time() {
        let mut form = input("2027-03-17", "19:00", "20:30");
        form.repeat_until = "2027-03-31".to_string();
        let planned = plan(&form, Some(&template(ActivityKind::Training))).unwrap();
        let starts: Vec<EventTime> = planned.iter().map(|activity| activity.start).collect();
        // 28 maart 2027 gaat de klok vooruit: 19:00 blijft 19:00, dus een uur vroeger in UTC.
        assert_eq!(
            starts,
            vec![at("2027-03-17T18:00:00Z"), at("2027-03-24T18:00:00Z"), at("2027-03-31T17:00:00Z")]
        );
    }

    #[test]
    fn repeating_has_limits() {
        let training = template(ActivityKind::Training);
        let mut form = input("2026-12-10", "19:00", "20:30");
        form.repeat_until = "2026-12-01".to_string();
        assert!(plan(&form, Some(&training)).is_err(), "einde voor het begin");
        form.repeat_until = "2028-12-01".to_string();
        assert!(plan(&form, Some(&training)).is_err(), "langer dan een jaar");
        form.repeat_until = "2026-12-10".to_string();
        assert_eq!(plan(&form, Some(&training)).unwrap().len(), 1, "zelfde dag = een keer");
    }

    #[test]
    fn match_title_and_location_depend_on_home_or_away() {
        let mut club = template(ActivityKind::Match);
        club.location = Some("Sportpark Test".to_string());
        let mut form = input("2026-12-13", "15:00", "16:45");
        assert!(plan(&form, Some(&club)).is_err(), "tegenstander ontbreekt");

        form.opponent = "FC Voorbeeld".to_string();
        form.meet_time = "13:45".to_string();
        let home = &plan(&form, Some(&club)).unwrap()[0];
        assert_eq!(home.title, "Thuismatch tegen FC Voorbeeld");
        assert_eq!(home.location.as_deref(), Some("Sportpark Test"));
        assert_eq!(home.description.as_deref(), Some("Verzamelen om 13:45"));

        form.away = true;
        let away = &plan(&form, Some(&club)).unwrap()[0];
        assert_eq!(away.title, "Uitmatch bij FC Voorbeeld");
        assert_eq!(away.location, None, "niet het adres van de eigen club");
        form.location = "Teststraat 1".to_string();
        assert_eq!(plan(&form, Some(&club)).unwrap()[0].location.as_deref(), Some("Teststraat 1"));
    }

    #[test]
    fn hour_that_does_not_exist_is_reported() {
        let mut form = input("2027-03-28", "02:30", "03:30");
        form.template_id = None;
        form.title = "Nachtwandeling".to_string();
        assert!(plan(&form, None).unwrap_err().contains("zomertijd"));
    }

    #[test]
    fn edit_checks_the_fields() {
        let edit = ActivityEdit {
            title: "Verzet".to_string(),
            date: "2026-12-14".to_string(),
            start_time: "10:00".to_string(),
            end_time: "12:00".to_string(),
            location: " ".to_string(),
            description: "Andere zaal".to_string(),
        };
        let planned = plan_edit(&edit, &Brussels).unwrap();
        assert_eq!(planned.start, at("2026-12-14T09:00:00Z"));
        assert_eq!(planned.location, None);
        assert_eq!(planned.description.as_deref(), Some("Andere zaal"));
        assert!(plan_edit(&ActivityEdit { title: String::new(), ..edit }, &Brussels).is_err());
    }

    #[test]
    fn kind_text_round_trip() {
        for kind in [ActivityKind::Work, ActivityKind::Training, ActivityKind::Match, ActivityKind::Free] {
            assert_eq!(ActivityKind::parse(kind.as_str()), Some(kind));
        }
        assert_eq!(ActivityKind::parse("feest"), None);
    }
}
