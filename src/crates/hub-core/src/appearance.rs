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

/// Wat de gebruiker koos in Instellingen.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct Appearance {
    pub background: BackgroundMode,
    pub photo_style: PhotoStyle,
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
