//! Taken aanmelden bij het systeem: de Taakplanner op Windows, LaunchAgents op macOS.
//!
//! Gedeeld door `schedule` (elk uur bijwerken) en `login` (openen bij aanmelden).
//! Alleen het aanmelden zit hier. Wat een taak doet, staat in die twee modules.

/// De Taakplanner leest een XML-bestand dat "UTF-16" belooft als UTF-16 met BOM.
pub fn utf16_with_bom(text: &str) -> Vec<u8> {
    let mut bytes = vec![0xFF, 0xFE];
    for unit in text.encode_utf16() {
        bytes.extend_from_slice(&unit.to_le_bytes());
    }
    bytes
}

#[cfg(windows)]
pub use windows::{create_task, delete_task, task_exists};

#[cfg(target_os = "macos")]
pub use macos::{agent_exists, install_agent, remove_agent};

#[cfg(windows)]
mod windows {
    use std::ffi::OsStr;
    use std::fs;
    use std::os::windows::process::CommandExt;
    use std::path::PathBuf;
    use std::process::{Command, Output};

    use super::utf16_with_bom;

    /// Zonder deze vlag flitst bij elke aanroep een zwart consolevenster op.
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    /// Het volledige pad, zodat een ander "schtasks.exe" in de huidige map nooit gestart wordt.
    fn schtasks_path() -> PathBuf {
        let root = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
        PathBuf::from(root).join("System32").join("schtasks.exe")
    }

    fn schtasks(args: &[&OsStr]) -> Result<Output, String> {
        Command::new(schtasks_path())
            .args(args)
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|err| format!("Taakplanner starten mislukt: {err}"))
    }

    fn check(output: Output, what: &str) -> Result<(), String> {
        if output.status.success() {
            return Ok(());
        }
        let reason = String::from_utf8_lossy(&output.stderr).trim().to_string();
        Err(format!("{what} mislukt: {reason}"))
    }

    pub fn task_exists(name: &str) -> Result<bool, String> {
        let output = schtasks(&["/Query".as_ref(), "/TN".as_ref(), name.as_ref()])?;
        Ok(output.status.success())
    }

    /// Maakt de taak, of vervangt hem als hij al bestond (bijvoorbeeld met een nieuw pad).
    pub fn create_task(name: &str, xml: &str) -> Result<(), String> {
        // schtasks leest de XML alleen uit een bestand. Een bestand per taak, zodat twee
        // schakelaars tegelijk elkaars bestand niet overschrijven.
        let file = std::env::temp_dir().join(format!("{}.xml", name.replace(' ', "-")));
        fs::write(&file, utf16_with_bom(xml)).map_err(|err| format!("taakbestand schrijven mislukt: {err}"))?;
        let output = schtasks(&["/Create".as_ref(), "/TN".as_ref(), name.as_ref(), "/XML".as_ref(), file.as_os_str(), "/F".as_ref()]);
        let _ = fs::remove_file(&file);
        check(output?, "taak aanmaken")
    }

    /// Geen fout als de taak er niet was.
    pub fn delete_task(name: &str) -> Result<(), String> {
        if !task_exists(name)? {
            return Ok(());
        }
        let output = schtasks(&["/Delete".as_ref(), "/TN".as_ref(), name.as_ref(), "/F".as_ref()])?;
        check(output, "taak weghalen")
    }
}

#[cfg(target_os = "macos")]
mod macos {
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::process::Command;

    fn plist_path(label: &str) -> Result<PathBuf, String> {
        let home = std::env::var_os("HOME").ok_or("geen thuismap gevonden")?;
        Ok(PathBuf::from(home).join("Library").join("LaunchAgents").join(format!("{label}.plist")))
    }

    fn launchctl(action: &str, path: &Path) -> Result<bool, String> {
        let status = Command::new("/bin/launchctl")
            .args([action, "-w"])
            .arg(path)
            .status()
            .map_err(|err| format!("launchctl starten mislukt: {err}"))?;
        Ok(status.success())
    }

    pub fn agent_exists(label: &str) -> Result<bool, String> {
        Ok(plist_path(label)?.exists())
    }

    /// Schrijft de plist. `load`: meteen starten. Zonder load leest macOS hem pas bij de
    /// volgende aanmelding, wat nodig is voor "openen bij aanmelden": laden zou de app nu
    /// een tweede keer openen.
    pub fn install_agent(label: &str, plist: &str, load: bool) -> Result<(), String> {
        let path = plist_path(label)?;
        if let Some(folder) = path.parent() {
            fs::create_dir_all(folder).map_err(|err| format!("map LaunchAgents maken mislukt: {err}"))?;
        }
        // Een al geladen agent eerst stoppen, anders weigert "load" het nieuwe bestand.
        if load && path.exists() {
            let _ = launchctl("unload", &path);
        }
        fs::write(&path, plist).map_err(|err| format!("plist schrijven mislukt: {err}"))?;
        if load && !launchctl("load", &path)? {
            return Err("launchctl kon de taak niet laden".to_string());
        }
        Ok(())
    }

    /// Geen fout als de agent er niet was.
    pub fn remove_agent(label: &str) -> Result<(), String> {
        let path = plist_path(label)?;
        if !path.exists() {
            return Ok(());
        }
        let _ = launchctl("unload", &path);
        fs::remove_file(&path).map_err(|err| format!("plist weghalen mislukt: {err}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn utf16_file_starts_with_bom() {
        assert_eq!(utf16_with_bom("<a"), vec![0xFF, 0xFE, b'<', 0, b'a', 0]);
    }
}
