//! Elk uur bijwerken, ook als het venster dicht is.
//!
//! Het systeem zelf start de app elk uur met `--sync`: Taakplanner op Windows,
//! launchd op macOS. Zo draait er niets in de achtergrond tussen twee syncs.
//! De teksten voor die taken (XML en plist) zijn losse functies, zodat we ze op
//! elke computer kunnen testen. Het echte aanmelden gebeurt per systeem onderaan.

use std::path::Path;

/// Met dit argument haalt de app alleen de feeds op en sluit meteen, zonder venster.
pub const SYNC_ARG: &str = "--sync";

/// Naam van de taak in de Windows Taakplanner.
pub const TASK_NAME: &str = "Student Hub bijwerken";

/// Naam van de LaunchAgent op macOS: de app-identifier met ".sync" erachter.
pub const LAUNCH_AGENT_LABEL: &str = "be.zschaeken.studenthub.sync";

/// Taak voor de Windows Taakplanner.
///
/// - Elk uur, zonder einddatum.
/// - `StartWhenAvailable`: stond de pc uit of sliep hij, dan volgt de sync zodra hij weer aan is.
///   Daarom is een aparte trigger "bij aanmelden" niet nodig.
/// - Ook op batterij: de standaard van Windows slaat de taak dan over, en een laptop zit vaak op batterij.
/// - Na 5 minuten stopt Windows hem: een sync duurt normaal een paar seconden.
pub fn task_xml(exe: &Path) -> String {
    let command = escape_xml(&exe.display().to_string());
    format!(
        r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>Haalt elk uur je agenda's op voor Student Hub. Uitzetten kan in de app bij Instellingen.</Description>
  </RegistrationInfo>
  <Triggers>
    <TimeTrigger>
      <Repetition>
        <Interval>PT1H</Interval>
        <StopAtDurationEnd>false</StopAtDurationEnd>
      </Repetition>
      <StartBoundary>2026-01-01T00:00:00</StartBoundary>
      <Enabled>true</Enabled>
    </TimeTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>true</RunOnlyIfNetworkAvailable>
    <ExecutionTimeLimit>PT5M</ExecutionTimeLimit>
    <Enabled>true</Enabled>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>{command}</Command>
      <Arguments>{SYNC_ARG}</Arguments>
    </Exec>
  </Actions>
</Task>
"#
    )
}

/// LaunchAgent voor macOS: elk uur, en een keer bij het aanmelden (`RunAtLoad`).
/// Na slaap haalt launchd een gemiste run zelf in.
pub fn launch_agent_plist(exe: &Path) -> String {
    let program = escape_xml(&exe.display().to_string());
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>{LAUNCH_AGENT_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>{program}</string>
    <string>{SYNC_ARG}</string>
  </array>
  <key>StartInterval</key>
  <integer>3600</integer>
  <key>RunAtLoad</key>
  <true/>
</dict>
</plist>
"#
    )
}

/// Een pad als "C:\Mijn & jouw\app.exe" zou de XML breken zonder deze vervanging.
fn escape_xml(text: &str) -> String {
    let mut result = String::with_capacity(text.len());
    for character in text.chars() {
        match character {
            '&' => result.push_str("&amp;"),
            '<' => result.push_str("&lt;"),
            '>' => result.push_str("&gt;"),
            '"' => result.push_str("&quot;"),
            '\'' => result.push_str("&apos;"),
            other => result.push(other),
        }
    }
    result
}

/// De Taakplanner leest een XML-bestand dat "UTF-16" belooft als UTF-16 met BOM.
pub fn utf16_with_bom(text: &str) -> Vec<u8> {
    let mut bytes = vec![0xFF, 0xFE];
    for unit in text.encode_utf16() {
        bytes.extend_from_slice(&unit.to_le_bytes());
    }
    bytes
}

/// Staat de achtergrond-sync aan op deze computer?
pub fn is_enabled() -> Result<bool, String> {
    system::is_enabled()
}

/// Meldt de taak aan, of vervangt hem als hij al bestond (bijvoorbeeld met een nieuw pad).
pub fn enable(exe: &Path) -> Result<(), String> {
    system::enable(exe)
}

/// Haalt de taak weg. Geen fout als hij er niet was.
pub fn disable() -> Result<(), String> {
    system::disable()
}

#[cfg(windows)]
mod system {
    use std::ffi::OsStr;
    use std::fs;
    use std::os::windows::process::CommandExt;
    use std::path::{Path, PathBuf};
    use std::process::{Command, Output};

    use super::{TASK_NAME, task_xml, utf16_with_bom};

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

    pub fn is_enabled() -> Result<bool, String> {
        let output = schtasks(&["/Query".as_ref(), "/TN".as_ref(), TASK_NAME.as_ref()])?;
        Ok(output.status.success())
    }

    pub fn enable(exe: &Path) -> Result<(), String> {
        // schtasks leest de XML alleen uit een bestand.
        let file = std::env::temp_dir().join("studenthub-taak.xml");
        fs::write(&file, utf16_with_bom(&task_xml(exe))).map_err(|err| format!("taakbestand schrijven mislukt: {err}"))?;
        let output = schtasks(&["/Create".as_ref(), "/TN".as_ref(), TASK_NAME.as_ref(), "/XML".as_ref(), file.as_os_str(), "/F".as_ref()]);
        let _ = fs::remove_file(&file);
        check(output?, "taak aanmaken")
    }

    pub fn disable() -> Result<(), String> {
        if !is_enabled()? {
            return Ok(());
        }
        let output = schtasks(&["/Delete".as_ref(), "/TN".as_ref(), TASK_NAME.as_ref(), "/F".as_ref()])?;
        check(output, "taak weghalen")
    }
}

#[cfg(target_os = "macos")]
mod system {
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::process::Command;

    use super::{LAUNCH_AGENT_LABEL, launch_agent_plist};

    fn plist_path() -> Result<PathBuf, String> {
        let home = std::env::var_os("HOME").ok_or("geen thuismap gevonden")?;
        Ok(PathBuf::from(home).join("Library").join("LaunchAgents").join(format!("{LAUNCH_AGENT_LABEL}.plist")))
    }

    fn launchctl(action: &str, path: &Path) -> Result<bool, String> {
        let status = Command::new("/bin/launchctl")
            .args([action, "-w"])
            .arg(path)
            .status()
            .map_err(|err| format!("launchctl starten mislukt: {err}"))?;
        Ok(status.success())
    }

    pub fn is_enabled() -> Result<bool, String> {
        Ok(plist_path()?.exists())
    }

    pub fn enable(exe: &Path) -> Result<(), String> {
        let path = plist_path()?;
        if let Some(folder) = path.parent() {
            fs::create_dir_all(folder).map_err(|err| format!("map LaunchAgents maken mislukt: {err}"))?;
        }
        // Een al geladen agent eerst stoppen, anders weigert "load" het nieuwe bestand.
        if path.exists() {
            let _ = launchctl("unload", &path);
        }
        fs::write(&path, launch_agent_plist(exe)).map_err(|err| format!("plist schrijven mislukt: {err}"))?;
        if !launchctl("load", &path)? {
            return Err("launchctl kon de taak niet laden".to_string());
        }
        Ok(())
    }

    pub fn disable() -> Result<(), String> {
        let path = plist_path()?;
        if !path.exists() {
            return Ok(());
        }
        let _ = launchctl("unload", &path);
        fs::remove_file(&path).map_err(|err| format!("plist weghalen mislukt: {err}"))
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
mod system {
    use std::path::Path;

    const NOT_SUPPORTED: &str = "bijwerken op de achtergrond werkt alleen op Windows en macOS";

    pub fn is_enabled() -> Result<bool, String> {
        Ok(false)
    }

    pub fn enable(_exe: &Path) -> Result<(), String> {
        Err(NOT_SUPPORTED.to_string())
    }

    pub fn disable() -> Result<(), String> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn task_runs_the_app_with_sync_every_hour() {
        let xml = task_xml(Path::new(r"C:\Program Files\Student Hub\hub-app.exe"));
        assert!(xml.contains(r"<Command>C:\Program Files\Student Hub\hub-app.exe</Command>"));
        assert!(xml.contains("<Arguments>--sync</Arguments>"));
        assert!(xml.contains("<Interval>PT1H</Interval>"));
        assert!(xml.contains("<DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>"));
        assert!(xml.contains("<StartWhenAvailable>true</StartWhenAvailable>"));
    }

    #[test]
    fn special_characters_in_the_path_are_escaped() {
        let xml = task_xml(Path::new(r"C:\Tom & Jerry\<app>.exe"));
        assert!(xml.contains(r"<Command>C:\Tom &amp; Jerry\&lt;app&gt;.exe</Command>"));
        let plist = launch_agent_plist(Path::new("/Applications/Tom & Jerry.app/Contents/MacOS/hub-app"));
        assert!(plist.contains("<string>/Applications/Tom &amp; Jerry.app/Contents/MacOS/hub-app</string>"));
    }

    #[test]
    fn plist_runs_every_hour_and_at_login() {
        let plist = launch_agent_plist(Path::new("/Applications/Student Hub.app/Contents/MacOS/hub-app"));
        assert!(plist.contains("<string>be.zschaeken.studenthub.sync</string>"));
        assert!(plist.contains("<string>--sync</string>"));
        assert!(plist.contains("<integer>3600</integer>"));
        assert!(plist.contains("<key>RunAtLoad</key>\n  <true/>"));
    }

    #[test]
    fn utf16_file_starts_with_bom() {
        assert_eq!(utf16_with_bom("<a"), vec![0xFF, 0xFE, b'<', 0, b'a', 0]);
    }
}
