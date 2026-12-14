//! Achtergrond van het venster: effen, of een eigen foto met glas erover.
//!
//! De foto wordt naar de data-map van de app gekopieerd. Zo blijft de achtergrond
//! staan als de gebruiker het origineel verplaatst of wist, en gaat hij nergens anders heen.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// Grote foto's maken het venster traag bij het openen. 15 MB is ruim genoeg voor een gsm-foto.
pub const MAX_PHOTO_BYTES: usize = 15 * 1024 * 1024;

const PHOTO_STEM: &str = "background";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BackgroundMode {
    #[default]
    Plain,
    Photo,
}

impl BackgroundMode {
    pub fn as_str(self) -> &'static str {
        match self {
            BackgroundMode::Plain => "plain",
            BackgroundMode::Photo => "photo",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "plain" => Some(BackgroundMode::Plain),
            "photo" => Some(BackgroundMode::Photo),
            _ => None,
        }
    }
}

/// Hoeveel je van de foto ziet. Twee vaste standen in plaats van een schuifregelaar:
/// elke stand is apart nagekeken op leesbaarheid (Zjef, 2026-12-08).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PhotoStyle {
    /// Sterke blur en een lichte laag: rustig, ook bij een drukke foto.
    #[default]
    Soft,
    /// Minder blur en minder wit: je herkent wat er op de foto staat.
    Clear,
}

impl PhotoStyle {
    pub fn as_str(self) -> &'static str {
        match self {
            PhotoStyle::Soft => "soft",
            PhotoStyle::Clear => "clear",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "soft" => Some(PhotoStyle::Soft),
            "clear" => Some(PhotoStyle::Clear),
            _ => None,
        }
    }
}

/// Kleur van knoppen, de selectie en kleine accenten. Een vaste lijst: elke kleur is
/// nagekeken op contrast (witte tekst erop en kleine tekst in die kleur, zie theme.css).
/// Het logo blijft altijd oranje.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Accent {
    #[default]
    Orange,
    Blue,
    Green,
    Teal,
    Indigo,
    Purple,
    Pink,
    Graphite,
}

const ACCENTS: [Accent; 8] = [
    Accent::Orange,
    Accent::Blue,
    Accent::Green,
    Accent::Teal,
    Accent::Indigo,
    Accent::Purple,
    Accent::Pink,
    Accent::Graphite,
];

impl Accent {
    pub fn as_str(self) -> &'static str {
        match self {
            Accent::Orange => "orange",
            Accent::Blue => "blue",
            Accent::Green => "green",
            Accent::Teal => "teal",
            Accent::Indigo => "indigo",
            Accent::Purple => "purple",
            Accent::Pink => "pink",
            Accent::Graphite => "graphite",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        ACCENTS.into_iter().find(|accent| accent.as_str() == text)
    }
}

/// Tekstgrootte. Groot zoomt het hele venster een stap in, zoals Ctrl en + in een browser.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TextSize {
    #[default]
    Normal,
    Large,
}

impl TextSize {
    pub fn as_str(self) -> &'static str {
        match self {
            TextSize::Normal => "normal",
            TextSize::Large => "large",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "normal" => Some(TextSize::Normal),
            "large" => Some(TextSize::Large),
            _ => None,
        }
    }
}

/// Licht of donker. Licht is de standaard, ook als Windows donker staat (keuze van Zjef):
/// de app volgt het systeem dus niet, je kiest het zelf in Instellingen.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    #[default]
    Light,
    Dark,
}

impl Theme {
    pub fn as_str(self) -> &'static str {
        match self {
            Theme::Light => "light",
            Theme::Dark => "dark",
        }
    }

    pub fn parse(text: &str) -> Option<Self> {
        match text {
            "light" => Some(Theme::Light),
            "dark" => Some(Theme::Dark),
            _ => None,
        }
    }
}

/// Wat de gebruiker koos in Instellingen.
/// `serde(default)`: een venster dat een veld nog niet kent, zet het niet per ongeluk terug.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Appearance {
    pub background: BackgroundMode,
    pub photo_style: PhotoStyle,
    pub accent: Accent,
    pub text_size: TextSize,
    pub theme: Theme,
}

/// De soorten foto die de WebView zeker kan tonen.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PhotoKind {
    Jpeg,
    Png,
    Webp,
}

const ALL_KINDS: [PhotoKind; 3] = [PhotoKind::Jpeg, PhotoKind::Png, PhotoKind::Webp];

impl PhotoKind {
    pub fn extension(self) -> &'static str {
        match self {
            PhotoKind::Jpeg => "jpg",
            PhotoKind::Png => "png",
            PhotoKind::Webp => "webp",
        }
    }
}

/// Herkent de soort aan de eerste bytes, niet aan de bestandsnaam: een hernoemd
/// .exe-bestand wordt zo nooit als "foto" in de app-map gezet.
pub fn detect_photo(bytes: &[u8]) -> Result<PhotoKind, String> {
    if bytes.is_empty() {
        return Err("het bestand is leeg".to_string());
    }
    if bytes.len() > MAX_PHOTO_BYTES {
        return Err("de foto is groter dan 15 MB".to_string());
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Ok(PhotoKind::Jpeg);
    }
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Ok(PhotoKind::Png);
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Ok(PhotoKind::Webp);
    }
    Err("kies een JPG-, PNG- of WebP-foto".to_string())
}

fn photo_path(dir: &Path, kind: PhotoKind) -> PathBuf {
    dir.join(format!("{PHOTO_STEM}.{}", kind.extension()))
}

/// Bewaart de foto in `dir` en geeft de soort terug. Een oude foto van een
/// andere soort wordt weggehaald, zodat er altijd maar een achtergrond is.
pub fn save_photo(dir: &Path, bytes: &[u8]) -> Result<PhotoKind, String> {
    let kind = detect_photo(bytes)?;
    fs::create_dir_all(dir).map_err(|err| format!("map voor de foto maken mislukt: {err}"))?;
    // Eerst naar een tijdelijk bestand: valt de pc uit tijdens het schrijven,
    // dan blijft de vorige foto heel.
    let temp = dir.join(format!("{PHOTO_STEM}.tmp"));
    fs::write(&temp, bytes).map_err(|err| format!("foto bewaren mislukt: {err}"))?;
    fs::rename(&temp, photo_path(dir, kind)).map_err(|err| format!("foto bewaren mislukt: {err}"))?;
    for other in ALL_KINDS.into_iter().filter(|other| *other != kind) {
        remove_if_exists(&photo_path(dir, other))?;
    }
    Ok(kind)
}

/// De bewaarde foto, of `None` als er geen is.
pub fn load_photo(dir: &Path) -> Result<Option<(Vec<u8>, PhotoKind)>, String> {
    for kind in ALL_KINDS {
        let path = photo_path(dir, kind);
        if !path.exists() {
            continue;
        }
        let bytes = fs::read(&path).map_err(|err| format!("foto lezen mislukt: {err}"))?;
        // Een kapot of vervangen bestand slaan we over in plaats van het te tonen.
        if detect_photo(&bytes) == Ok(kind) {
            return Ok(Some((bytes, kind)));
        }
    }
    Ok(None)
}

pub fn has_photo(dir: &Path) -> Result<bool, String> {
    Ok(load_photo(dir)?.is_some())
}

pub fn remove_photo(dir: &Path) -> Result<(), String> {
    for kind in ALL_KINDS {
        remove_if_exists(&photo_path(dir, kind))?;
    }
    Ok(())
}

// ---- Fotorol: de foto's van de kaart op Start ----

/// Map onder de app-gegevens waarin de foto's van de fotorol staan.
const ROLL_DIR: &str = "fotorol";
/// Meer foto's maakt de map groot zonder dat de kaart er beter van wordt.
pub const MAX_ROLL_PHOTOS: usize = 12;
/// Het venster verkleint een foto eerst (lib/photo.ts). Groter dan dit is dus een fout.
const MAX_ROLL_BYTES: usize = 4 * 1024 * 1024;

fn roll_dir(dir: &Path) -> PathBuf {
    dir.join(ROLL_DIR)
}

fn roll_file(dir: &Path, id: u32, kind: PhotoKind) -> PathBuf {
    roll_dir(dir).join(format!("{id}.{}", kind.extension()))
}

/// Het nummer van een bestand in de fotorol ("7.jpg" wordt 7). Iets anders in de map telt niet.
fn roll_id(path: &Path) -> Option<u32> {
    let extension = path.extension()?.to_str()?;
    if !ALL_KINDS.iter().any(|kind| kind.extension() == extension) {
        return None;
    }
    path.file_stem()?.to_str()?.parse().ok()
}

/// De nummers van de foto's in de fotorol, in de volgorde waarin ze toegevoegd zijn.
pub fn roll_photos(dir: &Path) -> Result<Vec<u32>, String> {
    let entries = match fs::read_dir(roll_dir(dir)) {
        Ok(entries) => entries,
        // Nog geen map: er is nog nooit een foto toegevoegd.
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(err) => return Err(format!("fotorol lezen mislukt: {err}")),
    };
    let mut ids: Vec<u32> = entries.filter_map(|entry| roll_id(&entry.ok()?.path())).collect();
    ids.sort_unstable();
    ids.dedup();
    Ok(ids)
}

/// Zet een foto achteraan in de fotorol en geeft haar nummer terug.
pub fn add_roll_photo(dir: &Path, bytes: &[u8]) -> Result<u32, String> {
    let kind = detect_photo(bytes)?;
    if bytes.len() > MAX_ROLL_BYTES {
        return Err("de foto is te groot voor de fotorol".to_string());
    }
    let known = roll_photos(dir)?;
    if known.len() >= MAX_ROLL_PHOTOS {
        return Err(format!("de fotorol is vol ({MAX_ROLL_PHOTOS} foto's). Haal er eerst een weg"));
    }
    // Een nummer hoger dan het hoogste: zo blijft de volgorde die van het toevoegen.
    let id = known.last().map_or(1, |last| last + 1);
    let folder = roll_dir(dir);
    fs::create_dir_all(&folder).map_err(|err| format!("map voor de fotorol maken mislukt: {err}"))?;
    let temp = folder.join(format!("{id}.tmp"));
    fs::write(&temp, bytes).map_err(|err| format!("foto bewaren mislukt: {err}"))?;
    fs::rename(&temp, roll_file(dir, id, kind)).map_err(|err| format!("foto bewaren mislukt: {err}"))?;
    Ok(id)
}

/// Een foto uit de fotorol, of `None` als ze er niet (meer) is of geen foto blijkt.
pub fn load_roll_photo(dir: &Path, id: u32) -> Result<Option<Vec<u8>>, String> {
    let Some(path) = ALL_KINDS.into_iter().map(|kind| roll_file(dir, id, kind)).find(|path| path.exists()) else {
        return Ok(None);
    };
    let bytes = fs::read(&path).map_err(|err| format!("foto lezen mislukt: {err}"))?;
    Ok(detect_photo(&bytes).is_ok().then_some(bytes))
}

pub fn remove_roll_photo(dir: &Path, id: u32) -> Result<(), String> {
    for kind in ALL_KINDS {
        remove_if_exists(&roll_file(dir, id, kind))?;
    }
    Ok(())
}

fn remove_if_exists(path: &Path) -> Result<(), String> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(format!("oude foto weghalen mislukt: {err}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const JPEG: &[u8] = &[0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3];
    const PNG: &[u8] = b"\x89PNG\r\n\x1a\nrest";
    const WEBP: &[u8] = b"RIFF\x10\x00\x00\x00WEBPVP8 ";

    /// Eigen lege map per test, zodat tests elkaar niet storen.
    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("hub-core-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn roll_keeps_photos_in_the_order_they_were_added() {
        let dir = temp_dir("roll");
        assert!(roll_photos(&dir).unwrap().is_empty(), "zonder map is de rol leeg");
        assert_eq!(add_roll_photo(&dir, JPEG).unwrap(), 1);
        assert_eq!(add_roll_photo(&dir, PNG).unwrap(), 2);
        assert_eq!(add_roll_photo(&dir, WEBP).unwrap(), 3);
        assert!(add_roll_photo(&dir, b"GIF89a").is_err());
        // Een vreemd bestand in de map telt niet mee.
        fs::write(dir.join(ROLL_DIR).join("notities.txt"), "x").unwrap();
        assert_eq!(roll_photos(&dir).unwrap(), vec![1, 2, 3]);
        assert_eq!(load_roll_photo(&dir, 2).unwrap().as_deref(), Some(PNG));
        assert_eq!(load_roll_photo(&dir, 9).unwrap(), None);

        remove_roll_photo(&dir, 3).unwrap();
        remove_roll_photo(&dir, 1).unwrap();
        assert_eq!(roll_photos(&dir).unwrap(), vec![2]);
        assert_eq!(add_roll_photo(&dir, JPEG).unwrap(), 3);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_full_roll_refuses_more_photos() {
        let dir = temp_dir("roll-full");
        for _ in 0..MAX_ROLL_PHOTOS {
            add_roll_photo(&dir, JPEG).unwrap();
        }
        assert!(add_roll_photo(&dir, JPEG).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn photo_kind_comes_from_the_first_bytes() {
        assert_eq!(detect_photo(JPEG), Ok(PhotoKind::Jpeg));
        assert_eq!(detect_photo(PNG), Ok(PhotoKind::Png));
        assert_eq!(detect_photo(WEBP), Ok(PhotoKind::Webp));
    }

    #[test]
    fn other_files_are_refused() {
        assert!(detect_photo(b"MZ\x90\x00 een programma").is_err());
        assert!(detect_photo(b"GIF89a").is_err());
        assert!(detect_photo(b"RIFF\x10\x00\x00\x00WAVE").is_err());
        assert_eq!(detect_photo(&[]), Err("het bestand is leeg".to_string()));
    }

    #[test]
    fn too_large_photo_is_refused() {
        let mut big = vec![0u8; MAX_PHOTO_BYTES + 1];
        big[..3].copy_from_slice(&[0xFF, 0xD8, 0xFF]);
        assert_eq!(detect_photo(&big), Err("de foto is groter dan 15 MB".to_string()));
    }

    #[test]
    fn saved_photo_can_be_loaded_and_removed() {
        let dir = temp_dir("roundtrip");
        assert_eq!(load_photo(&dir), Ok(None));
        assert_eq!(save_photo(&dir, PNG), Ok(PhotoKind::Png));
        assert_eq!(load_photo(&dir), Ok(Some((PNG.to_vec(), PhotoKind::Png))));
        assert!(!dir.join("background.tmp").exists());
        remove_photo(&dir).unwrap();
        assert_eq!(load_photo(&dir), Ok(None));
        // Twee keer weghalen is geen fout.
        remove_photo(&dir).unwrap();
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn new_photo_replaces_old_one_of_other_kind() {
        let dir = temp_dir("replace");
        save_photo(&dir, PNG).unwrap();
        save_photo(&dir, JPEG).unwrap();
        assert!(!dir.join("background.png").exists());
        assert_eq!(load_photo(&dir), Ok(Some((JPEG.to_vec(), PhotoKind::Jpeg))));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn refused_file_keeps_the_old_photo() {
        let dir = temp_dir("refused");
        save_photo(&dir, PNG).unwrap();
        assert!(save_photo(&dir, b"geen foto").is_err());
        assert_eq!(load_photo(&dir), Ok(Some((PNG.to_vec(), PhotoKind::Png))));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn mode_text_round_trips() {
        for mode in [BackgroundMode::Plain, BackgroundMode::Photo] {
            assert_eq!(BackgroundMode::parse(mode.as_str()), Some(mode));
        }
        assert_eq!(BackgroundMode::parse("glas"), None);
        for style in [PhotoStyle::Soft, PhotoStyle::Clear] {
            assert_eq!(PhotoStyle::parse(style.as_str()), Some(style));
        }
        assert_eq!(PhotoStyle::parse("helder"), None);
    }
}
