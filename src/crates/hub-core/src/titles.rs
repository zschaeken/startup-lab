//! Titels opkuisen, zodat de UI kort kan tonen over welk vak het gaat.
//!
//! Canvas zet het vak tussen haken achter de opdracht, bijvoorbeeld
//! "[Assignment] Verslag [1ABC - Voorbeeldvak (Z11111, Z22222 | 2026)]".
//! Outlook zet een vakcode voor de les, bijvoorbeeld "Z12345 Voorbeeldvak (V)".
//! Dit zijn vuistregels op basis van onze feeds: een titel die er anders uitziet,
//! blijft gewoon zoals hij is.

/// Een Canvas-titel, opgesplitst in de opdracht en het vak.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CanvasTitle {
    pub title: String,
    pub course: Option<String>,
}

/// "[Assignment] Verslag [1ABC - Voorbeeldvak (Z11111 | 2026)]" wordt
/// titel "Verslag" en vak "Voorbeeldvak".
pub fn split_canvas_title(raw: &str) -> CanvasTitle {
    let mut text = raw.trim();

    // Het soort vooraan ("[Assignment]", "[Quiz]") zegt het vlagje in de UI al.
    if text.starts_with('[')
        && let Some(end) = text.find(']')
    {
        let rest = text[end + 1..].trim_start();
        if !rest.is_empty() {
            text = rest;
        }
    }

    let mut course = None;
    if text.ends_with(']')
        && let Some(open) = text.rfind(" [")
    {
        let inside = &text[open + 2..text.len() - 1];
        let before = text[..open].trim_end();
        if !before.is_empty() && !inside.trim().is_empty() {
            course = Some(clean_course(inside));
            text = before;
        }
    }
    CanvasTitle { title: text.to_string(), course }
}

/// Het vak uit een Outlook-titel, alleen voor de kleur: "Z12345 Voorbeeldvak (V)" wordt "Voorbeeldvak".
/// Zo krijgen de les en de Canvas-deadline van hetzelfde vak dezelfde kleur.
pub fn outlook_course(raw: &str) -> String {
    let mut name = raw.trim();
    if let Some((code, rest)) = name.split_once(' ')
        && is_course_code(code)
        && !rest.trim().is_empty()
    {
        name = rest.trim();
    }
    strip_short_tag(name).to_string()
}

/// Titel van een Outlook-les om te tonen: alle vakcodes weg, ook midden in de titel.
/// "Presentatie - Z11111 Vak, Z22222 Vak" wordt "Presentatie - Vak": stukken die al in
/// een eerder stuk staan, laten we weg. Blijft er niets over, dan de oude titel.
pub fn clean_lesson_title(raw: &str) -> String {
    let mut parts: Vec<String> = Vec::new();
    for part in raw.split(", ") {
        let words: Vec<&str> = part.split_whitespace().filter(|word| !is_course_code(word)).collect();
        let cleaned = strip_short_tag(&words.join(" ")).to_string();
        if !cleaned.is_empty() && !parts.iter().any(|kept| kept.contains(&cleaned)) {
            parts.push(cleaned);
        }
    }
    if parts.is_empty() { raw.trim().to_string() } else { parts.join(", ") }
}

/// "Voorbeeldvak (V)" wordt "Voorbeeldvak". Een langere tekst tussen haken blijft staan.
fn strip_short_tag(name: &str) -> &str {
    if let Some(open) = name.rfind(" (") {
        let letters = name[open + 2..].strip_suffix(')').unwrap_or_default();
        if (1..=3).contains(&letters.len()) && letters.chars().all(|c| c.is_ascii_alphabetic()) {
            return name[..open].trim_end();
        }
    }
    name
}

/// Vaste regels uit de beschrijving van een Outlook-les (MVP stap 6).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LessonDetails {
    pub teacher: Option<String>,
    pub room: Option<String>,
    /// Soort les, bv. "Hoorcollege". Alleen het deel voor " / " (de Engelse vertaling laten we weg).
    pub activity: Option<String>,
}

impl LessonDetails {
    pub fn is_empty(&self) -> bool {
        self.teacher.is_none() && self.room.is_none() && self.activity.is_none()
    }
}

/// Leest regels als "Docent Naam", "Ruimte(s) Lokaal" en "Activiteitstype Hoorcollege / Lecture".
/// Een beschrijving zonder die regels geeft een lege `LessonDetails`: dan is het geen les.
pub fn lesson_details(description: &str) -> LessonDetails {
    let mut details = LessonDetails::default();
    for line in description.lines().map(str::trim) {
        if let Some(teacher) = field(line, "Docent") {
            details.teacher = Some(teacher.to_string());
        } else if let Some(room) = field(line, "Ruimte(s)") {
            details.room = Some(room.to_string());
        } else if let Some(activity) = field(line, "Activiteitstype") {
            let dutch = activity.split(" / ").next().unwrap_or(activity).trim();
            details.activity = Some(dutch.to_string());
        }
    }
    details
}

/// De tekst na "Label " op een regel, of `None` als de regel niet zo begint of leeg is.
fn field<'a>(line: &'a str, label: &str) -> Option<&'a str> {
    let rest = line.strip_prefix(label)?.strip_prefix(' ')?.trim();
    (!rest.is_empty()).then_some(rest)
}

/// "1ABC - Voorbeeldvak (Z11111, Z22222 | 2026)" wordt "Voorbeeldvak".
fn clean_course(inside: &str) -> String {
    let mut name = inside.trim();
    // Codes en academiejaar achteraan.
    if name.ends_with(')')
        && let Some(open) = name.rfind(" (")
    {
        let before = name[..open].trim_end();
        if !before.is_empty() {
            name = before;
        }
    }
    // Klasgroep vooraan, zoals "1ABC - ": begint met een cijfer, daarna letters of cijfers.
    if let Some((group, rest)) = name.split_once(" - ")
        && is_class_group(group)
        && !rest.trim().is_empty()
    {
        name = rest.trim();
    }
    name.to_string()
}

fn is_class_group(word: &str) -> bool {
    word.len() <= 8
        && word.starts_with(|c: char| c.is_ascii_digit())
        && word.chars().all(|c| c.is_ascii_alphanumeric())
}

/// Een vakcode zoals "Z12345": een hoofdletter en minstens 4 cijfers.
fn is_course_code(word: &str) -> bool {
    let mut chars = word.chars();
    let first_is_letter = chars.next().is_some_and(|c| c.is_ascii_uppercase());
    let digits: Vec<char> = chars.collect();
    first_is_letter && digits.len() >= 4 && digits.iter().all(char::is_ascii_digit)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn split(raw: &str) -> (String, Option<String>) {
        let result = split_canvas_title(raw);
        (result.title, result.course)
    }

    #[test]
    fn canvas_title_with_kind_group_and_codes() {
        assert_eq!(
            split("[Assignment] Verslag deel 1 [1ABC - Voorbeeldvak 2 (Z11111, Z22222, Z33333 | 2026)]"),
            ("Verslag deel 1".to_string(), Some("Voorbeeldvak 2".to_string()))
        );
    }

    #[test]
    fn canvas_title_without_kind() {
        assert_eq!(
            split("Groepsproject [2XYZ - Testvak (Z44444 | 2026)]"),
            ("Groepsproject".to_string(), Some("Testvak".to_string()))
        );
    }

    #[test]
    fn course_with_a_dash_in_its_name_keeps_it() {
        // "Web - en appontwikkeling" begint niet met een kort groepswoord.
        assert_eq!(
            split("Taak [Web - en appontwikkeling (Z55555 | 2026)]").1,
            Some("Web - en appontwikkeling".to_string())
        );
    }

    #[test]
    fn other_titles_stay_as_they_are() {
        assert_eq!(split("Gewone deadline"), ("Gewone deadline".to_string(), None));
        assert_eq!(split("[Assignment]"), ("[Assignment]".to_string(), None));
        assert_eq!(split("[Testvak]"), ("[Testvak]".to_string(), None));
    }

    #[test]
    fn lesson_details_are_read_from_fixed_lines() {
        let description = "OLA Z12345 Voorbeeldvak
Docent Test Persoon
            Ruimte(s) A 101 - Testlokaal
Activiteitstype Hoorcollege / Lecture

Gesynchroniseerd op : 2026/09/18";
        let details = lesson_details(description);
        assert_eq!(details.teacher.as_deref(), Some("Test Persoon"));
        assert_eq!(details.room.as_deref(), Some("A 101 - Testlokaal"));
        assert_eq!(details.activity.as_deref(), Some("Hoorcollege"));
        assert!(lesson_details("Gewone afspraak
Docenten vergadering").is_empty());
    }

    #[test]
    fn lesson_title_loses_codes_everywhere() {
        assert_eq!(clean_lesson_title("Z12345 Voorbeeldvak (V)"), "Voorbeeldvak");
        assert_eq!(clean_lesson_title("Gesprek - Z12345 Testvak 3 (V)"), "Gesprek - Testvak 3");
        assert_eq!(
            clean_lesson_title("Presentatie - Z11111 Testvak 3, Z22222 Testvak 3, Z33333 Testvak 3"),
            "Presentatie - Testvak 3"
        );
        assert_eq!(clean_lesson_title("Z11111 Vak A, Z22222 Vak B"), "Vak A, Vak B");
        assert_eq!(clean_lesson_title("Z12345"), "Z12345", "niets over: oude titel");
    }

    #[test]
    fn outlook_course_drops_code_and_short_tag() {
        assert_eq!(outlook_course("Z12345 Voorbeeldvak (V)"), "Voorbeeldvak");
        assert_eq!(outlook_course("Voorbeeldvak"), "Voorbeeldvak");
        assert_eq!(outlook_course("Z12 Kort"), "Z12 Kort", "te weinig cijfers: geen vakcode");
        assert_eq!(outlook_course("Gastles (online sessie)"), "Gastles (online sessie)");
    }
}
