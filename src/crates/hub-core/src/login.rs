//! Het venster openen als de gebruiker zich aanmeldt. Een schakelaar in Instellingen,
//! standaard uit: niet iedereen wil dat een app vanzelf opent.
//!
//! Windows: een taak in de Taakplanner met een trigger "bij aanmelden", net zoals de
//! achtergrond-sync (`schedule`). macOS: een LaunchAgent met `RunAtLoad`.

use std::path::Path;

use crate::schedule::escape_xml;

/// Naam van de taak in de Windows Taakplanner.
pub const LOGIN_TASK_NAME: &str = "Onefold openen bij aanmelden";

/// Naam van de taak toen de app nog "Blok" heette (beslissing 0009). Wie de schakelaar
/// al aan had, krijgt bij de volgende start de nieuwe taak en de oude verdwijnt.
pub const LEGACY_LOGIN_TASK_NAME: &str = "Blok openen bij aanmelden";

/// Naam van de LaunchAgent op macOS.
pub const LOGIN_AGENT_LABEL: &str = "be.zschaeken.studenthub.open";

/// Taak voor de Windows Taakplanner.
///
/// - Alleen bij het aanmelden van `user` ("DOMEIN\naam"): een taak voor elke gebruiker
///   vraagt beheerdersrechten, en een andere gebruiker hoort zijn eigen keuze te maken.
/// - 30 seconden wachten: net na het aanmelden is het netwerk er soms nog niet, en dan
///   zou de sync bij het openen mislukken.
/// - Prioriteit 4 (normaal): taken krijgen standaard 7, en dan voelt het venster traag aan.
/// - Geen tijdslimiet en niet stoppen op batterij: anders sluit Windows de app zelf,
///   standaard na 3 dagen of als je de lader uittrekt.
pub fn login_task_xml(exe: &Path, user: &str) -> String {
    let command = escape_xml(&exe.display().to_string());
    let user = escape_xml(user);
    format!(
        r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>Opent Onefold als je je aanmeldt. Uitzetten kan in de app bij Instellingen.</Description>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <UserId>{user}</UserId>
      <Delay>PT30S</Delay>
      <Enabled>true</Enabled>
    </LogonTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>{user}</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>4</Priority>
    <Enabled>true</Enabled>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>{command}</Command>
    </Exec>
  </Actions>
</Task>
"#
    )
}

/// LaunchAgent voor macOS: een keer bij het aanmelden, alleen in een sessie met scherm
/// (`Aqua`), niet bij bijvoorbeeld een aanmelding via SSH.
pub fn login_agent_plist(exe: &Path) -> String {
    let program = escape_xml(&exe.display().to_string());
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>{LOGIN_AGENT_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>{program}</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>LimitLoadToSessionType</key>
  <string>Aqua</string>
</dict>
</plist>
"#
    )
}

/// Staat "openen bij aanmelden" aan op deze computer?
pub fn is_enabled() -> Result<bool, String> {
    system::is_enabled()
}

/// Meldt de taak aan, of vervangt hem (bijvoorbeeld als de app verhuisde).
pub fn enable(exe: &Path) -> Result<(), String> {
    system::enable(exe)
}

/// Haalt de taak weg. Geen fout als hij er niet was.
pub fn disable() -> Result<(), String> {
    system::disable()
}

#[cfg(windows)]
mod system {
    use super::{LEGACY_LOGIN_TASK_NAME, LOGIN_TASK_NAME, login_task_xml};
    use crate::tasks;
    use std::path::Path;

    /// "DOMEIN\naam" van wie nu aangemeld is, zoals de Taakplanner het wil.
    fn current_user() -> Result<String, String> {
        let name = std::env::var("USERNAME").map_err(|_| "gebruikersnaam niet gevonden".to_string())?;
        Ok(match std::env::var("USERDOMAIN") {
            Ok(domain) if !domain.is_empty() => format!("{domain}\\{name}"),
            _ => name,
        })
    }

    /// De oude taak telt mee: anders staat de schakelaar uit terwijl de app toch nog opent.
    pub fn is_enabled() -> Result<bool, String> {
        Ok(tasks::task_exists(LOGIN_TASK_NAME)? || tasks::task_exists(LEGACY_LOGIN_TASK_NAME)?)
    }

    pub fn enable(exe: &Path) -> Result<(), String> {
        tasks::create_task(LOGIN_TASK_NAME, &login_task_xml(exe, &current_user()?))?;
        // Pas weghalen als de nieuwe taak er staat. Bleven ze allebei, dan opende de app twee keer.
        tasks::delete_task(LEGACY_LOGIN_TASK_NAME)
    }

    pub fn disable() -> Result<(), String> {
        tasks::delete_task(LOGIN_TASK_NAME)?;
        tasks::delete_task(LEGACY_LOGIN_TASK_NAME)
    }
}

#[cfg(target_os = "macos")]
mod system {
    use super::{LOGIN_AGENT_LABEL, login_agent_plist};
    use crate::tasks;
    use std::path::Path;

    pub fn is_enabled() -> Result<bool, String> {
        tasks::agent_exists(LOGIN_AGENT_LABEL)
    }

    pub fn enable(exe: &Path) -> Result<(), String> {
        // Niet laden: dat zou de app nu meteen een tweede keer openen.
        tasks::install_agent(LOGIN_AGENT_LABEL, &login_agent_plist(exe), false)
    }

    pub fn disable() -> Result<(), String> {
        tasks::remove_agent(LOGIN_AGENT_LABEL)
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
mod system {
    use std::path::Path;

    pub fn is_enabled() -> Result<bool, String> {
        Ok(false)
    }

    pub fn enable(_exe: &Path) -> Result<(), String> {
        Err("openen bij aanmelden werkt alleen op Windows en macOS".to_string())
    }

    pub fn disable() -> Result<(), String> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn task_opens_the_app_at_logon_of_this_user() {
        let xml = login_task_xml(Path::new(r"C:\Users\test\AppData\Local\Onefold\hub-app.exe"), r"PC\test");
        assert!(xml.contains("<LogonTrigger>"));
        assert!(xml.contains(r"<UserId>PC\test</UserId>"));
        assert!(xml.contains(r"<Command>C:\Users\test\AppData\Local\Onefold\hub-app.exe</Command>"));
        // Zonder argumenten: het venster opent, geen sync zonder venster.
        assert!(!xml.contains("<Arguments>"));
        assert!(xml.contains("<Delay>PT30S</Delay>"));
    }

    #[test]
    fn windows_never_closes_the_opened_app() {
        let xml = login_task_xml(Path::new("hub-app.exe"), "test");
        assert!(xml.contains("<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>"));
        assert!(xml.contains("<StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>"));
        assert!(xml.contains("<Priority>4</Priority>"));
    }

    #[test]
    fn special_characters_are_escaped() {
        let xml = login_task_xml(Path::new(r"C:\Tom & Jerry\hub-app.exe"), "R&D\\tom");
        assert!(xml.contains(r"<Command>C:\Tom &amp; Jerry\hub-app.exe</Command>"));
        assert!(xml.contains(r"<UserId>R&amp;D\tom</UserId>"));
    }

    #[test]
    fn plist_opens_the_app_once_at_login() {
        let plist = login_agent_plist(Path::new("/Applications/Onefold.app/Contents/MacOS/hub-app"));
        assert!(plist.contains("<string>be.zschaeken.studenthub.open</string>"));
        assert!(plist.contains("<string>/Applications/Onefold.app/Contents/MacOS/hub-app</string>"));
        assert!(plist.contains("<key>RunAtLoad</key>\n  <true/>"));
        assert!(!plist.contains("StartInterval"));
        assert!(!plist.contains("--sync"));
    }
}
