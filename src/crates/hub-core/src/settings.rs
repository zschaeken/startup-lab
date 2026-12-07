//! Lokale instellingen: welke feeds gesynct worden en hoe vaak.
//!
//! Het bestand staat in %APPDATA%\be.zschaeken.studenthub\settings.toml,
//! dus buiten de repo. Feed-links bevatten een geheime token en mogen nooit
//! in git, logs of screenshots belanden.

use std::fmt;
use std::fs;
use std::path::{Path, PathBuf};

use serde::Deserialize;

/// Zelfde naam als de Tauri-identifier, zodat app en hub-sync dezelfde map gebruiken.
pub const APP_ID: &str = "be.zschaeken.studenthub";
const FILE_NAME: &str = "settings.toml";

/// Vaker dan elk kwartier heeft geen zin: lessen en deadlines veranderen zelden.
const MIN_INTERVAL_MINUTES: u32 = 15;
/// Minder dan een keer per dag maakt de data te oud.
const MAX_INTERVAL_MINUTES: u32 = 24 * 60;
const DEFAULT_INTERVAL_MINUTES: u32 = 60;

/// Inhoud van een nieuw instellingenbestand. Lege links worden overgeslagen,
/// zodat dit bestand meteen geldig is.
const TEMPLATE: &str = r#"# Student Hub instellingen
# Dit bestand blijft alleen op deze pc. Deel het nooit: de links bevatten een geheime code.

# Hoe vaak de achtergrond-sync draait, in minuten (15 tot 1440).
sync_interval_minutes = 60

# Canvas: Calendar, rechtsonder "Calendar Feed", kopieer de link.
[[feeds]]
name = "Canvas"
kind = "canvas"
url = ""

# Outlook op het web: Settings, Calendar, Shared calendars, "Publish a calendar".
# Gebruik de ICS-link (eindigt op calendar.ics), niet de HTML-link.
[[feeds]]
name = "Outlook school"
kind = "outlook"
url = ""
"#;

/// Soort feed. Bepaalt later hoe de events gelezen worden.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FeedKind {
    Canvas,
    Outlook,
}

impl FeedKind {
    /// Tekst voor de database, gelijk aan wat de gebruiker in het bestand schrijft.
    pub fn as_str(&self) -> &'static str {
        match self {
            FeedKind::Canvas => "canvas",
            FeedKind::Outlook => "outlook",
        }
    }
}

/// Een feed zoals de gebruiker hem invult.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FeedSettings {
    pub name: String,
    pub kind: FeedKind,
    #[serde(default)]
    pub url: String,
}

/// Alle instellingen. `deny_unknown_fields` vangt tikfouten op,
/// zoals "sync_intervall_minutes", in plaats van ze stil te negeren.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Settings {
    #[serde(default = "default_interval")]
    pub sync_interval_minutes: u32,
    #[serde(default)]
    pub feeds: Vec<FeedSettings>,
}

fn default_interval() -> u32 {
    DEFAULT_INTERVAL_MINUTES
}

impl Settings {
    /// Feeds met een ingevulde link. Lege links uit de template tellen niet mee.
    pub fn active_feeds(&self) -> impl Iterator<Item = &FeedSettings> {
        self.feeds.iter().filter(|feed| !feed.url.trim().is_empty())
    }
}

/// Wat er mis kan gaan bij het lezen van de instellingen.
#[derive(Debug)]
pub enum SettingsError {
    /// %APPDATA% bestaat niet (zou op Windows niet mogen gebeuren).
    NoConfigDir,
    Io(std::io::Error),
    /// Het bestand is geen geldige TOML of heeft onbekende velden.
    Parse(String),
    /// Geldige TOML, maar een waarde klopt niet.
    Invalid(String),
}

impl fmt::Display for SettingsError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SettingsError::NoConfigDir => write!(f, "de map %APPDATA% werd niet gevonden"),
            SettingsError::Io(err) => write!(f, "bestand lezen of schrijven mislukt: {err}"),
            SettingsError::Parse(msg) => write!(f, "fout in het bestand: {msg}"),
            SettingsError::Invalid(msg) => write!(f, "ongeldige instelling: {msg}"),
        }
    }
}

impl std::error::Error for SettingsError {}

impl From<std::io::Error> for SettingsError {
    fn from(err: std::io::Error) -> Self {
        SettingsError::Io(err)
    }
}

/// Standaardlocatie van het instellingenbestand.
pub fn default_path() -> Result<PathBuf, SettingsError> {
    let app_data = std::env::var_os("APPDATA").ok_or(SettingsError::NoConfigDir)?;
    Ok(PathBuf::from(app_data).join(APP_ID).join(FILE_NAME))
}

/// Standaardlocatie van de database.
///
/// In %LOCALAPPDATA% en niet in %APPDATA%: de database is een kopie van
/// online data en hoeft niet mee te "roamen" naar een andere pc.
pub fn default_db_path() -> Result<PathBuf, SettingsError> {
    let local_data = std::env::var_os("LOCALAPPDATA").ok_or(SettingsError::NoConfigDir)?;
    Ok(PathBuf::from(local_data).join(APP_ID).join("hub.db"))
}

/// Leest de instellingen. Bestaat het bestand nog niet, dan wordt eerst
/// de template aangemaakt, zodat de gebruiker weet wat hij moet invullen.
pub fn load_or_create(path: &Path) -> Result<Settings, SettingsError> {
    if !path.exists() {
        if let Some(folder) = path.parent() {
            fs::create_dir_all(folder)?;
        }
        fs::write(path, TEMPLATE)?;
    }
    let text = fs::read_to_string(path)?;
    parse(&text)
}

/// Zet TOML-tekst om naar gecontroleerde instellingen.
pub fn parse(text: &str) -> Result<Settings, SettingsError> {
    let settings: Settings =
        toml::from_str(text).map_err(|err| SettingsError::Parse(err.message().to_string()))?;
    validate(&settings)?;
    Ok(settings)
}

fn validate(settings: &Settings) -> Result<(), SettingsError> {
    let interval = settings.sync_interval_minutes;
    if !(MIN_INTERVAL_MINUTES..=MAX_INTERVAL_MINUTES).contains(&interval) {
        return Err(SettingsError::Invalid(format!(
            "sync_interval_minutes is {interval}, moet tussen {MIN_INTERVAL_MINUTES} en {MAX_INTERVAL_MINUTES} liggen"
        )));
    }

    let mut seen_names: Vec<&str> = Vec::new();
    for feed in &settings.feeds {
        let name = feed.name.trim();
        if name.is_empty() {
            return Err(SettingsError::Invalid("een feed heeft geen naam".to_string()));
        }
        // De naam is de sleutel voor de sync-status, dus hij moet uniek zijn.
        if seen_names.contains(&name) {
            return Err(SettingsError::Invalid(format!("de naam \"{name}\" komt twee keer voor")));
        }
        seen_names.push(name);
        validate_url(name, feed.url.trim())?;
    }
    Ok(())
}

fn validate_url(name: &str, url: &str) -> Result<(), SettingsError> {
    if url.is_empty() {
        return Ok(());
    }
    // Feeds bevatten persoonlijke data: alleen versleutelde verbindingen.
    if !url.starts_with("https://") && !url.starts_with("webcal://") {
        return Err(SettingsError::Invalid(format!(
            "de link van \"{name}\" moet beginnen met https:// of webcal://"
        )));
    }
    // Veelgemaakte fout: Outlook geeft ook een HTML-link om de agenda te bekijken.
    if url.ends_with(".html") {
        return Err(SettingsError::Invalid(format!(
            "de link van \"{name}\" is een webpagina (.html). Gebruik de link die eindigt op .ics"
        )));
    }
    Ok(())
}

/// Toont alleen het begin van een link, zonder de geheime token.
/// Gebruik dit overal waar een link in een log of op het scherm komt.
pub fn redact_url(url: &str) -> String {
    let Some(scheme_end) = url.find("://") else {
        return "<ongeldige link>".to_string();
    };
    let host_start = scheme_end + 3;
    let host_end = url[host_start..]
        .find('/')
        .map(|offset| host_start + offset)
        .unwrap_or(url.len());
    format!("{}/...", &url[..host_end])
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Eigen tijdelijke map per test, zodat tests elkaar niet storen.
    fn temp_settings_path(test_name: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("hub-test-{}-{test_name}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        folder.join(FILE_NAME)
    }

    #[test]
    fn template_is_valid_and_has_no_active_feeds() {
        let settings = parse(TEMPLATE).expect("template moet geldig zijn");
        assert_eq!(settings.sync_interval_minutes, 60);
        assert_eq!(settings.feeds.len(), 2);
        assert_eq!(settings.active_feeds().count(), 0);
    }

    #[test]
    fn missing_file_is_created_from_template() {
        let path = temp_settings_path("create");
        let settings = load_or_create(&path).expect("aanmaken moet lukken");
        assert!(path.exists());
        assert_eq!(settings.feeds.len(), 2);
        let _ = fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn existing_file_is_not_overwritten() {
        let path = temp_settings_path("keep");
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, "sync_interval_minutes = 30\n").unwrap();
        let settings = load_or_create(&path).unwrap();
        assert_eq!(settings.sync_interval_minutes, 30);
        assert!(settings.feeds.is_empty());
        let _ = fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn filled_feed_is_active() {
        let text = r#"
            [[feeds]]
            name = "Canvas"
            kind = "canvas"
            url = "https://canvas.example.com/feeds/test.ics"
        "#;
        let settings = parse(text).unwrap();
        assert_eq!(settings.sync_interval_minutes, 60);
        let active: Vec<_> = settings.active_feeds().collect();
        assert_eq!(active.len(), 1);
        assert_eq!(active[0].kind, FeedKind::Canvas);
    }

    #[test]
    fn interval_out_of_range_is_rejected() {
        let result = parse("sync_interval_minutes = 5");
        assert!(matches!(result, Err(SettingsError::Invalid(_))));
    }

    #[test]
    fn http_link_is_rejected() {
        let text = r#"
            [[feeds]]
            name = "Canvas"
            kind = "canvas"
            url = "http://canvas.example.com/feed.ics"
        "#;
        assert!(matches!(parse(text), Err(SettingsError::Invalid(_))));
    }

    #[test]
    fn html_link_gets_a_clear_error() {
        let text = r#"
            [[feeds]]
            name = "Outlook"
            kind = "outlook"
            url = "https://mail.example.com/calendar/abc/calendar.html"
        "#;
        let error = parse(text).unwrap_err().to_string();
        assert!(error.contains(".ics"));
    }

    #[test]
    fn duplicate_names_are_rejected() {
        let text = r#"
            [[feeds]]
            name = "School"
            kind = "canvas"
            [[feeds]]
            name = "School"
            kind = "outlook"
        "#;
        assert!(matches!(parse(text), Err(SettingsError::Invalid(_))));
    }

    #[test]
    fn unknown_kind_and_typos_are_rejected() {
        let wrong_kind = "[[feeds]]\nname = \"X\"\nkind = \"google\"\n";
        let typo = "sync_intervall_minutes = 60\n";
        assert!(matches!(parse(wrong_kind), Err(SettingsError::Parse(_))));
        assert!(matches!(parse(typo), Err(SettingsError::Parse(_))));
    }

    #[test]
    fn redact_hides_the_token() {
        let url = "https://calendar.example.com/feeds/user_SECRET123.ics";
        let shown = redact_url(url);
        assert_eq!(shown, "https://calendar.example.com/...");
        assert!(!shown.contains("SECRET"));
    }

    #[test]
    fn redact_handles_bad_input() {
        assert_eq!(redact_url("geen link"), "<ongeldige link>");
        assert_eq!(redact_url("https://host.example.com"), "https://host.example.com/...");
    }
}
