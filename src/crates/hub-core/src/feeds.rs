//! Agenda's (feeds) die de gebruiker in de app koppelt: controle van naam en link.
//!
//! De links staan in de database (beslissing 0007). Een link bevat een geheime token:
//! toon hem nooit volledig, behalve als de gebruiker zelf op "Toon" klikt.

use serde::Serialize;

use crate::settings::{FeedKind, redact_url};

const MAX_NAME: usize = 40;

/// Een gekoppelde agenda zoals de database hem bewaart.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Feed {
    pub id: i64,
    pub name: String,
    pub kind: FeedKind,
    pub url: String,
}

/// Een agenda zoals het venster hem krijgt: zonder de volledige link.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FeedSummary {
    pub id: i64,
    pub name: String,
    pub kind: &'static str,
    /// Alleen het begin van de link, bv. "https://thomasmore.instructure.com/...".
    pub url_hint: String,
}

impl Feed {
    pub fn summary(&self) -> FeedSummary {
        FeedSummary { id: self.id, name: self.name.clone(), kind: self.kind.as_str(), url_hint: redact_url(&self.url) }
    }
}

/// Naam voor een nieuwe agenda als de gebruiker er geen kiest: "Canvas", en
/// "Canvas 2" als die al bestaat. De naam is de sleutel van de sync-status, dus uniek.
pub fn default_name(kind: FeedKind, taken: &[String]) -> String {
    let base = match kind {
        FeedKind::Canvas => "Canvas",
        FeedKind::Outlook => "Outlook",
        FeedKind::Other => "Agenda",
    };
    let is_taken = |name: &str| taken.iter().any(|existing| existing.eq_ignore_ascii_case(name));
    if !is_taken(base) {
        return base.to_string();
    }
    (2..).map(|n| format!("{base} {n}")).find(|name| !is_taken(name)).unwrap_or_default()
}

pub fn clean_name(input: &str) -> Result<String, String> {
    let name = input.trim();
    if name.is_empty() {
        return Err("geef de agenda een naam".to_string());
    }
    if name.chars().count() > MAX_NAME {
        return Err(format!("de naam mag maximaal {MAX_NAME} tekens lang zijn"));
    }
    // De naam staat in de sleutels voor voorrang ("feed:Canvas:..."). Met een ":" erin
    // zou "A" ook de keuzes van een agenda "A:b" raken.
    if name.contains(':') {
        return Err("een naam mag geen : bevatten".to_string());
    }
    Ok(name.to_string())
}

/// Maakt van een geplakte link een link die de sync kan ophalen.
///
/// - Spaties en aanhalingstekens rond de link (vaak mee gekopieerd) gaan weg.
/// - webcal:// wordt https://: het is dezelfde link met een andere naam.
/// - Een Outlook-link die op calendar.html eindigt, wordt calendar.ics. Outlook toont
///   beide links onder elkaar en de HTML-link is een veelgemaakte vergissing.
/// - Alleen https: de link geeft toegang tot persoonlijke gegevens.
pub fn normalize_url(input: &str, kind: FeedKind) -> Result<String, String> {
    let text = input.trim().trim_matches(|c| c == '"' || c == '\'' || c == '<' || c == '>').trim();
    if text.is_empty() {
        return Err("plak eerst de link".to_string());
    }
    if text.chars().any(char::is_whitespace) {
        return Err("de link mag geen spaties bevatten. Kopieer hem opnieuw in een keer".to_string());
    }
    let lower = text.to_ascii_lowercase();
    let url = if let Some(rest) = strip_prefix_ignore_case(text, "webcal://") {
        format!("https://{rest}")
    } else if lower.starts_with("https://") {
        text.to_string()
    } else if lower.starts_with("http://") {
        return Err("de link moet met https:// beginnen, niet met http://".to_string());
    } else {
        return Err("dit is geen link. Een agenda-link begint met https:// of webcal://".to_string());
    };

    let host = url[8..].split(['/', '?', '#']).next().unwrap_or_default();
    if host.is_empty() {
        return Err("de link heeft geen website-adres".to_string());
    }
    let url = fix_outlook_html(&url);
    check_kind(&url, kind)?;
    Ok(url)
}

fn strip_prefix_ignore_case<'a>(text: &'a str, prefix: &str) -> Option<&'a str> {
    let head = text.get(..prefix.len())?;
    head.eq_ignore_ascii_case(prefix).then(|| &text[prefix.len()..])
}

/// Outlook geeft een HTML-link (bekijken in de browser) en een ICS-link (abonneren).
/// Ze verschillen alleen in het einde, getest op 2026-12-07.
fn fix_outlook_html(url: &str) -> String {
    let lower = url.to_ascii_lowercase();
    if lower.contains("/owa/calendar/") && lower.ends_with("/calendar.html") {
        return format!("{}calendar.ics", &url[..url.len() - "calendar.html".len()]);
    }
    url.to_string()
}

/// Vangt de duidelijkste vergissingen op: een link van de verkeerde soort, of een
/// gewone webpagina in plaats van de agenda-link.
fn check_kind(url: &str, kind: FeedKind) -> Result<(), String> {
    let lower = url.to_ascii_lowercase();
    let path = lower[8..].split(['?', '#']).next().unwrap_or_default();
    let looks_outlook = lower.contains("/owa/calendar/");
    let looks_canvas = path.contains("/feeds/calendars/");
    match kind {
        FeedKind::Canvas if looks_outlook => Err("dit is een Outlook-link. Kies bij Agenda toevoegen voor Outlook".to_string()),
        FeedKind::Canvas if !looks_canvas => Err(
            "dit is niet de link van de kalenderfeed. Klik in Canvas bij Kalender op Kalenderfeed en kopieer de link uit dat venster"
                .to_string(),
        ),
        FeedKind::Outlook if looks_canvas => Err("dit is een Canvas-link. Kies bij Agenda toevoegen voor Canvas".to_string()),
        FeedKind::Outlook if !looks_outlook || !path.ends_with(".ics") => {
            Err("dit is niet de ICS-link van Outlook. Neem de link naast ICS bij Agenda publiceren".to_string())
        }
        _ if path.ends_with(".html") || path.ends_with(".htm") => {
            Err("dit is een webpagina. Zoek de link die op .ics eindigt".to_string())
        }
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const CANVAS: &str = "https://school.example.com/feeds/calendars/user_GEHEIM.ics";
    const OUTLOOK: &str = "https://outlook.office365.com/owa/calendar/abc@school.example/GEHEIM/calendar.ics";

    #[test]
    fn good_links_are_kept() {
        assert_eq!(normalize_url(CANVAS, FeedKind::Canvas).unwrap(), CANVAS);
        assert_eq!(normalize_url(OUTLOOK, FeedKind::Outlook).unwrap(), OUTLOOK);
        assert_eq!(normalize_url("https://club.example.com/agenda.ics", FeedKind::Other).unwrap(), "https://club.example.com/agenda.ics");
    }

    #[test]
    fn pasted_extras_are_cleaned() {
        assert_eq!(normalize_url(&format!("  \"{CANVAS}\"\n"), FeedKind::Canvas).unwrap(), CANVAS);
        assert_eq!(
            normalize_url("webcal://school.example.com/feeds/calendars/user_x.ics", FeedKind::Canvas).unwrap(),
            "https://school.example.com/feeds/calendars/user_x.ics"
        );
        assert_eq!(normalize_url("WEBCAL://club.example.com/a.ics", FeedKind::Other).unwrap(), "https://club.example.com/a.ics");
    }

    #[test]
    fn outlook_html_link_becomes_ics() {
        let html = OUTLOOK.replace("calendar.ics", "calendar.html");
        assert_eq!(normalize_url(&html, FeedKind::Outlook).unwrap(), OUTLOOK);
    }

    #[test]
    fn wrong_links_get_a_clear_reason() {
        assert!(normalize_url("", FeedKind::Canvas).unwrap_err().contains("plak"));
        assert!(normalize_url("http://school.example.com/feeds/calendars/a.ics", FeedKind::Canvas).unwrap_err().contains("https"));
        assert!(normalize_url("school.example.com", FeedKind::Other).unwrap_err().contains("geen link"));
        assert!(normalize_url("https://a b.ics", FeedKind::Other).unwrap_err().contains("spaties"));
        assert!(normalize_url(OUTLOOK, FeedKind::Canvas).unwrap_err().contains("Outlook-link"));
        assert!(normalize_url(CANVAS, FeedKind::Outlook).unwrap_err().contains("Canvas-link"));
        assert!(normalize_url("https://school.example.com/calendar", FeedKind::Canvas).unwrap_err().contains("Kalenderfeed"));
        assert!(normalize_url("https://club.example.com/agenda.html", FeedKind::Other).unwrap_err().contains("webpagina"));
        assert!(normalize_url("https:///a.ics", FeedKind::Other).is_err());
    }

    #[test]
    fn errors_never_repeat_the_link() {
        for (url, kind) in [(OUTLOOK, FeedKind::Canvas), (CANVAS, FeedKind::Outlook)] {
            assert!(!normalize_url(url, kind).unwrap_err().contains("GEHEIM"));
        }
    }

    #[test]
    fn default_names_are_unique() {
        assert_eq!(default_name(FeedKind::Canvas, &[]), "Canvas");
        let taken = vec!["canvas".to_string(), "Canvas 2".to_string()];
        assert_eq!(default_name(FeedKind::Canvas, &taken), "Canvas 3");
        assert_eq!(default_name(FeedKind::Other, &taken), "Agenda");
        assert!(clean_name("School: les").is_err());
        assert!(clean_name("  ").is_err());
        assert_eq!(clean_name(" Voetbal ").unwrap(), "Voetbal");
    }

    #[test]
    fn summary_hides_the_token() {
        let feed = Feed { id: 1, name: "Canvas".into(), kind: FeedKind::Canvas, url: CANVAS.into() };
        let summary = feed.summary();
        assert_eq!(summary.url_hint, "https://school.example.com/...");
        assert_eq!(summary.kind, "canvas");
    }
}
