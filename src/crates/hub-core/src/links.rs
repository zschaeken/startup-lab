//! Opgeslagen links (Canvas, rooster, werk, tools) voor het links-dashboard.

use serde::Serialize;

use crate::{colors, favicon};

/// Groep voor een link waarbij de gebruiker niets invult.
pub const DEFAULT_GROUP: &str = "Overig";
const MAX_NAME: usize = 60;
const MAX_GROUP: usize = 30;

/// Een link zoals de UI hem toont.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Link {
    pub id: i64,
    pub name: String,
    pub url: String,
    pub group: String,
    /// Ook tonen in de zijbalk onder "Favorieten".
    pub favorite: bool,
    /// Kleur van het tegeltje, vast per naam.
    pub color: String,
    /// Letter op het tegeltje als er (nog) geen logo is.
    pub letter: String,
    /// Logo van de website als data-URL, of None zolang het niet opgehaald is.
    pub icon: Option<String>,
}

impl Link {
    pub fn new(id: i64, name: String, url: String, group: String, favorite: bool) -> Self {
        let color = colors::default_color(&name).to_string();
        let letter = letter(&name);
        Link { id, name, url, group, favorite, color, letter, icon: None }
    }

    /// Zet het opgeslagen logo erbij. Zonder bytes of type blijft het tegeltje een letter.
    pub fn with_icon(mut self, bytes: Option<Vec<u8>>, mime: Option<String>) -> Self {
        if let (Some(bytes), Some(mime)) = (bytes, mime) {
            self.icon = Some(favicon::data_url(&bytes, &mime));
        }
        self
    }
}

/// Maakt van wat de gebruiker typt een veilige link.
///
/// Alleen http en https mogen. Een link als "file:///C:/..." of "javascript:..."
/// zou bij een klik iets op de computer kunnen starten in plaats van een website openen.
/// Zonder schema ("canvas.school.be") zetten we er https:// voor.
pub fn normalize_url(input: &str) -> Result<String, String> {
    let text = input.trim();
    if text.is_empty() {
        return Err("vul een link in".to_string());
    }
    if text.chars().any(char::is_whitespace) {
        return Err("een link mag geen spaties bevatten".to_string());
    }
    let lower = text.to_ascii_lowercase();
    let full = if lower.starts_with("https://") || lower.starts_with("http://") {
        text.to_string()
    } else if text.contains("://") {
        return Err("alleen links die met http:// of https:// beginnen zijn toegelaten".to_string());
    } else {
        format!("https://{text}")
    };

    let after_scheme = full.split_once("://").map(|(_, rest)| rest).unwrap_or_default();
    let host = after_scheme.split(['/', '?', '#']).next().unwrap_or_default();
    if host.is_empty() {
        return Err("de link heeft geen website-adres".to_string());
    }
    Ok(full)
}

pub fn clean_name(input: &str) -> Result<String, String> {
    let name = input.trim();
    if name.is_empty() {
        return Err("geef de link een naam".to_string());
    }
    if name.chars().count() > MAX_NAME {
        return Err(format!("de naam mag maximaal {MAX_NAME} tekens lang zijn"));
    }
    Ok(name.to_string())
}

/// Lege groep wordt "Overig", een te lange groep wordt afgekapt.
pub fn clean_group(input: &str) -> String {
    let group = input.trim();
    if group.is_empty() {
        return DEFAULT_GROUP.to_string();
    }
    group.chars().take(MAX_GROUP).collect()
}

/// Eerste letter of cijfer van de naam, in hoofdletter. "?" als er geen is.
pub fn letter(name: &str) -> String {
    name.chars()
        .find(|c| c.is_alphanumeric())
        .map(|c| c.to_uppercase().collect())
        .unwrap_or_else(|| "?".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn url_without_scheme_gets_https() {
        assert_eq!(normalize_url(" canvas.school.be ").unwrap(), "https://canvas.school.be");
        assert_eq!(normalize_url("localhost:3000/test").unwrap(), "https://localhost:3000/test");
    }

    #[test]
    fn http_and_https_are_kept() {
        assert_eq!(normalize_url("http://voorbeeld.be").unwrap(), "http://voorbeeld.be");
        assert_eq!(normalize_url("HTTPS://Voorbeeld.be/a?b=1").unwrap(), "HTTPS://Voorbeeld.be/a?b=1");
    }

    #[test]
    fn dangerous_or_broken_urls_are_refused() {
        assert!(normalize_url("file:///C:/Windows/system32/calc.exe").is_err());
        assert!(normalize_url("ftp://voorbeeld.be").is_err());
        assert!(normalize_url("").is_err());
        assert!(normalize_url("https://").is_err());
        assert!(normalize_url("https:///pad").is_err());
        assert!(normalize_url("mijn site.be").is_err());
    }

    #[test]
    fn javascript_link_cannot_run_code() {
        // Zonder "://" krijgt hij https:// ervoor: dan is het een gewone (kapotte) weblink.
        let url = normalize_url("javascript:alert(1)").unwrap();
        assert!(url.starts_with("https://"));
    }

    #[test]
    fn names_and_groups_are_cleaned() {
        assert_eq!(clean_name("  GitHub ").unwrap(), "GitHub");
        assert!(clean_name("   ").is_err());
        assert!(clean_name(&"a".repeat(61)).is_err());
        assert_eq!(clean_group(""), "Overig");
        assert_eq!(clean_group(" School "), "School");
        assert_eq!(clean_group(&"x".repeat(40)).chars().count(), 30);
    }

    #[test]
    fn letter_tile() {
        assert_eq!(letter("github"), "G");
        assert_eq!(letter("  #1 planning"), "1");
        assert_eq!(letter("élan"), "É");
        assert_eq!(letter("--"), "?");
    }
}
