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
pub const TASK_NAME: &str = "Onefold bijwerken";

/// Namen van de taak onder de vorige namen van de app (beslissingen 0006 en 0009).
/// Wie de schakelaar al aan had, krijgt bij de volgende start de nieuwe taak en de oude verdwijnt.
pub const LEGACY_TASK_NAMES: [&str; 2] = ["Blok bijwerken", "Student Hub bijwerken"];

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
    <Description>Haalt je agenda's op voor Onefold, ook als de app dicht is. Uitzetten kan in de app bij Instellingen.</Description>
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
pub(crate) fn escape_xml(text: &str) -> String {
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
    use super::{LEGACY_TASK_NAMES, TASK_NAME, task_xml};
    use crate::tasks;
    use std::path::Path;

    /// Een oude taak telt mee: anders staat de schakelaar uit terwijl er nog een taak draait.
    pub fn is_enabled() -> Result<bool, String> {
        if tasks::task_exists(TASK_NAME)? {
            return Ok(true);
        }
        for name in LEGACY_TASK_NAMES {
            if tasks::task_exists(name)? {
                return Ok(true);
            }
        }
        Ok(false)
    }

    pub fn enable(exe: &Path, minutes: u32) -> Result<(), String> {
        tasks::create_task(TASK_NAME, &task_xml(exe, minutes))?;
        // Pas weghalen als de nieuwe taak er staat: zo is er nooit een moment zonder sync.
        delete_legacy_tasks()
    }

    pub fn disable() -> Result<(), String> {
        tasks::delete_task(TASK_NAME)?;
        delete_legacy_tasks()
    }

    fn delete_legacy_tasks() -> Result<(), String> {
        for name in LEGACY_TASK_NAMES {
            tasks::delete_task(name)?;
        }
        Ok(())
    }
}

#[cfg(target_os = "macos")]
mod system {
    use super::{LAUNCH_AGENT_LABEL, launch_agent_plist};
    use crate::tasks;
    use std::path::Path;

    pub fn is_enabled() -> Result<bool, String> {
        tasks::agent_exists(LAUNCH_AGENT_LABEL)
    }

    pub fn enable(exe: &Path, minutes: u32) -> Result<(), String> {
        // Meteen laden: de eerste sync mag nu al gebeuren.
        tasks::install_agent(LAUNCH_AGENT_LABEL, &launch_agent_plist(exe, minutes), true)
    }

    pub fn disable() -> Result<(), String> {
        tasks::remove_agent(LAUNCH_AGENT_LABEL)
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
        let xml = task_xml(Path::new(r"C:\Program Files\Onefold\hub-app.exe"), 60);
        assert!(xml.contains(r"<Command>C:\Program Files\Onefold\hub-app.exe</Command>"));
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
        let plist = launch_agent_plist(Path::new("/Applications/Onefold.app/Contents/MacOS/hub-app"), 60);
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
    fn old_task_names_differ_from_the_new_one() {
        // Stond de nieuwe naam ook in de lijst met oude namen, dan haalde `enable` de taak
        // meteen weer weg nadat hij was aangemaakt.
        assert!(!LEGACY_TASK_NAMES.contains(&TASK_NAME));
    }
}
