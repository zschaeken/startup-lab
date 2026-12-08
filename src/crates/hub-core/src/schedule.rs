//! Bijwerken op de achtergrond, ook als het venster dicht is.
//!
//! Het systeem zelf start de app om de zoveel minuten met `--sync`: Taakplanner op Windows,
//! launchd op macOS. Zo draait er niets in de achtergrond tussen twee syncs.
//! De teksten voor die taken (XML en plist) zijn losse functies, zodat we ze op
//! elke computer kunnen testen. Het echte aanmelden gebeurt per systeem onderaan.

use std::path::Path;

/// Met dit argument haalt de app alleen de feeds op en sluit meteen, zonder venster.
pub const SYNC_ARG: &str = "--sync";

/// Naam van de taak in de Windows Taakplanner.
pub const TASK_NAME: &str = "Blok bijwerken";

/// Naam van de taak voor de app "Blok" heette (beslissing 0006). Wie de schakelaar
/// al aan had, krijgt bij de volgende start de nieuwe taak en de oude verdwijnt.
pub const LEGACY_TASK_NAME: &str = "Student Hub bijwerken";

/// Naam van de LaunchAgent op macOS: de app-identifier met ".sync" erachter.
pub const LAUNCH_AGENT_LABEL: &str = "be.zschaeken.studenthub.sync";

/// Wat de app bewaart over de aangemelde taak. Verandert het pad of het interval,
/// dan verandert deze tekst en meldt de app de taak opnieuw aan.
/// De taaknaam staat erin, zodat ook een nieuwe naam een nieuwe aanmelding geeft.
pub fn registration_key(exe: &Path, minutes: u32) -> String {
    format!("{TASK_NAME}|{}|{minutes}", exe.display())
}

/// Minuten als ISO 8601-duur, zoals de Taakplanner die wil: 90 wordt "PT1H30M".
fn iso_duration(minutes: u32) -> String {
    let (hours, rest) = (minutes / 60, minutes % 60);
    match (hours, rest) {
        (0, _) => format!("PT{rest}M"),
        (_, 0) => format!("PT{hours}H"),
        _ => format!("PT{hours}H{rest}M"),
    }
}

/// Taak voor de Windows Taakplanner.
///
/// - Om de `minutes` minuten (`sync_interval_minutes` uit de instellingen), zonder einddatum.
/// - `StartWhenAvailable`: stond de pc uit of sliep hij, dan volgt de sync zodra hij weer aan is.
///   Daarom is een aparte trigger "bij aanmelden" niet nodig.
/// - Ook op batterij: de standaard van Windows slaat de taak dan over, en een laptop zit vaak op batterij.
/// - Na 5 minuten stopt Windows hem: een sync duurt normaal een paar seconden.
pub fn task_xml(exe: &Path, minutes: u32) -> String {
    let command = escape_xml(&exe.display().to_string());
    let interval = iso_duration(minutes);
    format!(
        r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>Haalt je agenda's op voor Blok, ook als de app dicht is. Uitzetten kan in de app bij Instellingen.</Description>
  </RegistrationInfo>
  <Triggers>
    <TimeTrigger>
      <Repetition>
        <Interval>{interval}</Interval>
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

/// LaunchAgent voor macOS: om de `minutes` minuten, en een keer bij het aanmelden (`RunAtLoad`).
/// Na slaap haalt launchd een gemiste run zelf in.
pub fn launch_agent_plist(exe: &Path, minutes: u32) -> String {
    let program = escape_xml(&exe.display().to_string());
    let seconds = minutes * 60;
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
  <integer>{seconds}</integer>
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
pub fn enable(exe: &Path, minutes: u32) -> Result<(), String> {
    system::enable(exe, minutes)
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

    use super::{LEGACY_TASK_NAME, TASK_NAME, task_xml, utf16_with_bom};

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

    fn task_exists(name: &str) -> Result<bool, String> {
        let output = schtasks(&["/Query".as_ref(), "/TN".as_ref(), name.as_ref()])?;
        Ok(output.status.success())
    }

    fn delete_task(name: &str) -> Result<(), String> {
        if !task_exists(name)? {
            return Ok(());
        }
        let output = schtasks(&["/Delete".as_ref(), "/TN".as_ref(), name.as_ref(), "/F".as_ref()])?;
        check(output, "taak weghalen")
    }

    /// De oude taak telt mee: anders staat de schakelaar uit terwijl er nog een taak draait.
    pub fn is_enabled() -> Result<bool, String> {
        Ok(task_exists(TASK_NAME)? || task_exists(LEGACY_TASK_NAME)?)
    }

    pub fn enable(exe: &Path, minutes: u32) -> Result<(), String> {
        // schtasks leest de XML alleen uit een bestand.
        let file = std::env::temp_dir().join("blok-taak.xml");
        fs::write(&file, utf16_with_bom(&task_xml(exe, minutes))).map_err(|err| format!("taakbestand schrijven mislukt: {err}"))?;
        let output = schtasks(&["/Create".as_ref(), "/TN".as_ref(), TASK_NAME.as_ref(), "/XML".as_ref(), file.as_os_str(), "/F".as_ref()]);
        let _ = fs::remove_file(&file);
        check(output?, "taak aanmaken")?;
        // Pas weghalen als de nieuwe taak er staat: zo is er nooit een moment zonder sync.
        delete_task(LEGACY_TASK_NAME)
    }

    pub fn disable() -> Result<(), String> {
        delete_task(TASK_NAME)?;
        delete_task(LEGACY_TASK_NAME)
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

    pub fn enable(exe: &Path, minutes: u32) -> Result<(), String> {
        let path = plist_path()?;
        if let Some(folder) = path.parent() {
            fs::create_dir_all(folder).map_err(|err| format!("map LaunchAgents maken mislukt: {err}"))?;
        }
        // Een al geladen agent eerst stoppen, anders weigert "load" het nieuwe bestand.
        if path.exists() {
            let _ = launchctl("unload", &path);
        }
        fs::write(&path, launch_agent_plist(exe, minutes)).map_err(|err| format!("plist schrijven mislukt: {err}"))?;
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

    pub fn enable(_exe: &Path, _minutes: u32) -> Result<(), String> {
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
        let xml = task_xml(Path::new(r"C:\Program Files\Blok\hub-app.exe"), 60);
        assert!(xml.contains(r"<Command>C:\Program Files\Blok\hub-app.exe</Command>"));
        assert!(xml.contains("<Arguments>--sync</Arguments>"));
        assert!(xml.contains("<Interval>PT1H</Interval>"));
        assert!(xml.contains("<DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>"));
        assert!(xml.contains("<StartWhenAvailable>true</StartWhenAvailable>"));
    }

    #[test]
    fn special_characters_in_the_path_are_escaped() {
        let xml = task_xml(Path::new(r"C:\Tom & Jerry\<app>.exe"), 60);
        assert!(xml.contains(r"<Command>C:\Tom &amp; Jerry\&lt;app&gt;.exe</Command>"));
        let plist = launch_agent_plist(Path::new("/Applications/Tom & Jerry.app/Contents/MacOS/hub-app"), 60);
        assert!(plist.contains("<string>/Applications/Tom &amp; Jerry.app/Contents/MacOS/hub-app</string>"));
    }

    #[test]
    fn plist_runs_every_hour_and_at_login() {
        let plist = launch_agent_plist(Path::new("/Applications/Blok.app/Contents/MacOS/hub-app"), 60);
        assert!(plist.contains("<string>be.zschaeken.studenthub.sync</string>"));
        assert!(plist.contains("<string>--sync</string>"));
        assert!(plist.contains("<integer>3600</integer>"));
        assert!(plist.contains("<key>RunAtLoad</key>\n  <true/>"));
    }

    #[test]
    fn interval_comes_from_the_settings() {
        let exe = Path::new("hub-app");
        assert!(task_xml(exe, 30).contains("<Interval>PT30M</Interval>"));
        assert!(task_xml(exe, 90).contains("<Interval>PT1H30M</Interval>"));
        assert!(task_xml(exe, 1440).contains("<Interval>PT24H</Interval>"));
        assert!(launch_agent_plist(exe, 30).contains("<integer>1800</integer>"));
    }

    #[test]
    fn registration_changes_with_path_or_interval() {
        let key = registration_key(Path::new("a/hub-app"), 60);
        assert_eq!(key, registration_key(Path::new("a/hub-app"), 60));
        assert_ne!(key, registration_key(Path::new("b/hub-app"), 60));
        assert_ne!(key, registration_key(Path::new("a/hub-app"), 30));
        assert!(key.starts_with(TASK_NAME));
    }

    #[test]
    fn utf16_file_starts_with_bom() {
        assert_eq!(utf16_with_bom("<a"), vec![0xFF, 0xFE, b'<', 0, b'a', 0]);
    }
}
