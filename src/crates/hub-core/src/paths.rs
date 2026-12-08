//! Waar de app zijn bestanden bewaart, per besturingssysteem.
//!
//! Windows en macOS hebben elk hun eigen vaste plek voor app-gegevens.
//! De mapnaam is de Tauri-identifier, zodat de app en `hub-sync` dezelfde map vinden.

use std::ffi::OsString;
use std::path::PathBuf;

/// Zelfde naam als de Tauri-identifier in `tauri.conf.json`.
pub const APP_ID: &str = "be.zschaeken.studenthub";

/// De twee mappen die de app gebruikt.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AppDirs {
    /// Instellingen die de gebruiker zelf invult (feed-links).
    pub config: PathBuf,
    /// De database: een kopie van online data, mag opnieuw opgebouwd worden.
    pub data: PathBuf,
}

/// Mappen voor het systeem waarop het programma nu draait.
/// `None` als de nodige omgevingsvariabele ontbreekt.
pub fn app_dirs() -> Option<AppDirs> {
    dirs_for(std::env::consts::OS, |name| std::env::var_os(name))
}

/// Losse functie met het systeem en de variabelen als parameter,
/// zodat we de Mac-paden ook op Windows kunnen testen.
fn dirs_for(os: &str, env: impl Fn(&str) -> Option<OsString>) -> Option<AppDirs> {
    let (config_base, data_base) = match os {
        // Windows: instellingen "roamen" mee naar een andere pc, de database niet.
        "windows" => (PathBuf::from(env("APPDATA")?), PathBuf::from(env("LOCALAPPDATA")?)),
        // macOS: Apple raadt een map voor beide aan, net als Tauri zelf.
        "macos" => {
            let support = PathBuf::from(env("HOME")?).join("Library").join("Application Support");
            (support.clone(), support)
        }
        // Linux en andere: de XDG-standaard, met de gebruikelijke standaardmappen.
        _ => {
            let home = env("HOME").map(PathBuf::from);
            let config = env("XDG_CONFIG_HOME").map(PathBuf::from).or_else(|| Some(home.clone()?.join(".config")))?;
            let data = env("XDG_DATA_HOME").map(PathBuf::from).or_else(|| Some(home?.join(".local").join("share")))?;
            (config, data)
        }
    };
    Some(AppDirs { config: config_base.join(APP_ID), data: data_base.join(APP_ID) })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Nep-omgeving met vaste variabelen, los van de echte pc.
    fn fake_env(vars: &[(&str, &str)]) -> impl Fn(&str) -> Option<OsString> {
        let vars: Vec<(String, String)> = vars.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        move |name| vars.iter().find(|(k, _)| k == name).map(|(_, v)| OsString::from(v))
    }

    #[test]
    fn windows_uses_appdata_and_localappdata() {
        let env = fake_env(&[("APPDATA", r"C:\Users\test\AppData\Roaming"), ("LOCALAPPDATA", r"C:\Users\test\AppData\Local")]);
        let dirs = dirs_for("windows", env).unwrap();
        assert_eq!(dirs.config, PathBuf::from(r"C:\Users\test\AppData\Roaming").join(APP_ID));
        assert_eq!(dirs.data, PathBuf::from(r"C:\Users\test\AppData\Local").join(APP_ID));
    }

    #[test]
    fn macos_uses_application_support() {
        let dirs = dirs_for("macos", fake_env(&[("HOME", "/Users/test")])).unwrap();
        let expected = PathBuf::from("/Users/test/Library/Application Support").join(APP_ID);
        assert_eq!(dirs.config, expected);
        assert_eq!(dirs.data, expected);
    }

    #[test]
    fn linux_falls_back_to_home() {
        let dirs = dirs_for("linux", fake_env(&[("HOME", "/home/test")])).unwrap();
        assert_eq!(dirs.config, PathBuf::from("/home/test/.config").join(APP_ID));
        assert_eq!(dirs.data, PathBuf::from("/home/test/.local/share").join(APP_ID));
    }

    #[test]
    fn missing_variable_gives_none() {
        assert!(dirs_for("windows", fake_env(&[("APPDATA", "C:/x")])).is_none());
        assert!(dirs_for("macos", fake_env(&[])).is_none());
    }
}
