//! Kaart "Trein naar huis": de volgende treinen tussen twee stations, met vertraging.
//!
//! De gegevens komen van iRail (api.irail.be), een gratis open API van Open Knowledge Belgium.
//! Hun regels (docs.irail.be, nagekeken op 2026-12-14): hoogstens 3 vragen per seconde per
//! IP-adres, een User-Agent met de naam van de app en een manier om ons te bereiken, en niet
//! onnodig vaak vragen. Alleen de twee stationsnamen gaan naar buiten, verder niets.
//! Het venster leest het antwoord (JSON) zelf, zie lib/train.ts.

use std::time::Duration;

use crate::fetch;

const API: &str = "https://api.irail.be/v1/connections/";
/// Zoals iRail vraagt: de naam van de app, de versie en waar ze ons vinden.
const USER_AGENT: &str = concat!("Onefold/", env!("CARGO_PKG_VERSION"), " (onefold.zschaeken.com)");
const TIMEOUT: Duration = Duration::from_secs(10);
/// Een antwoord met vier verbindingen is ongeveer 15 kB.
const MAX_BYTES: u64 = 1024 * 1024;
/// Vier verbindingen: de kaart toont er hoogstens drie, een extra voor als de eerste al vertrok.
const RESULTS: u32 = 4;
const MAX_STATION: usize = 60;

/// Kijkt een stationsnaam na: niet leeg, niet te lang, geen vreemde tekens.
pub fn check_station(name: &str) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("vul beide stations in".to_string());
    }
    if name.chars().count() > MAX_STATION || name.chars().any(char::is_control) {
        return Err("dat is geen stationsnaam".to_string());
    }
    Ok(name.to_string())
}

/// De vraag aan iRail. `date` als "141226" (ddmmjj) en `time` als "1730" (uumm), zoals iRail wil.
pub fn connections_url(from: &str, to: &str, date: &str, time: &str) -> Result<String, String> {
    let from = check_station(from)?;
    let to = check_station(to)?;
    let digits = |text: &str, len: usize| text.len() == len && text.bytes().all(|byte| byte.is_ascii_digit());
    if !digits(date, 6) || !digits(time, 4) {
        return Err("ongeldige datum of uur".to_string());
    }
    Ok(format!(
        "{API}?from={}&to={}&date={date}&time={time}&timesel=departure&format=json&lang=nl&results={RESULTS}",
        fetch::encode_query(&from),
        fetch::encode_query(&to)
    ))
}

/// Haalt de verbindingen op en geeft het antwoord van iRail ongewijzigd terug.
pub fn fetch_connections(from: &str, to: &str, date: &str, time: &str) -> Result<String, String> {
    let url = connections_url(from, to, date, time)?;
    let headers = [("User-Agent", USER_AGENT), ("Accept", "application/json")];
    fetch::fetch_api(&fetch::new_agent(TIMEOUT), &url, &headers, MAX_BYTES).map_err(|status| describe(status).to_string())
}

/// Een fout van iRail in een zin. 400 en 404: een station dat iRail niet kent.
fn describe(status: Option<u16>) -> &'static str {
    match status {
        Some(400 | 404) => "station niet gevonden. Kijk de naam na, bv. Leuven of Brussel-Centraal",
        Some(429) => "iRail krijgt even te veel vragen. Probeer het zo opnieuw",
        Some(_) => "iRail geeft nu geen treinen. Probeer het later opnieuw",
        None => "treinen ophalen lukte niet. Is er internet?",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_url_holds_only_the_stations_date_and_time() {
        let url = connections_url(" Leuven ", "Sint-Niklaas", "141226", "1730").unwrap();
        assert_eq!(
            url,
            "https://api.irail.be/v1/connections/?from=Leuven&to=Sint-Niklaas&date=141226&time=1730&timesel=departure&format=json&lang=nl&results=4"
        );
    }

    #[test]
    fn bad_input_is_refused_before_anything_is_sent() {
        assert!(connections_url("", "Gent", "141226", "1730").is_err());
        assert!(connections_url("Leuven", &"x".repeat(61), "141226", "1730").is_err());
        assert!(connections_url("Leuven", "Gent", "14-12", "1730").is_err());
        assert!(connections_url("Leuven", "Gent", "141226", "17:30").is_err());
        assert!(check_station("Leuven\n").is_ok());
        assert!(check_station("Leu\u{7}ven").is_err());
    }

    #[test]
    fn errors_are_sentences() {
        assert!(describe(Some(400)).contains("station niet gevonden"));
        assert!(describe(None).contains("internet"));
    }

    /// Vraagt iRail echt. Niet bij elke test: `cargo test -p hub-core real_irail -- --ignored`.
    #[test]
    #[ignore]
    fn real_irail_answers() {
        let body = fetch_connections("Leuven", "Hasselt", &chrono::Local::now().format("%d%m%y").to_string(), "1200").unwrap();
        assert!(body.contains("\"connection\""));
    }
}
