//! Kaart "Bus": de volgende bussen van De Lijn aan een halte die de gebruiker kiest.
//!
//! De Lijn geeft open data alleen met een persoonlijke sleutel. Die mag niet in de app (de repo is
//! publiek), dus de app vraagt onze eigen Worker op onefold.zschaeken.com (worker/index.js), en
//! die vraagt De Lijn met de sleutel. Naar buiten gaat alleen de zoekterm of het haltenummer.
//! De Worker geeft een klein eigen antwoord (JSON); het venster leest het zelf, zie lib/bus.ts.

use std::time::Duration;

use crate::fetch;

const API: &str = "https://onefold.zschaeken.com/api/bus";
const USER_AGENT: &str = concat!("Onefold/", env!("CARGO_PKG_VERSION"));
const TIMEOUT: Duration = Duration::from_secs(10);
/// Twaalf vertrekken zijn ongeveer 2 kB.
const MAX_BYTES: u64 = 256 * 1024;
const MAX_QUERY: usize = 40;

/// Kijkt een zoekterm voor een halte na: minstens twee tekens, niet te lang, geen vreemde tekens.
pub fn check_query(query: &str) -> Result<String, String> {
    let query = query.trim();
    if query.chars().count() < 2 {
        return Err("typ minstens twee letters van de halte".to_string());
    }
    if query.chars().count() > MAX_QUERY || query.chars().any(char::is_control) {
        return Err("dat is geen naam van een halte".to_string());
    }
    Ok(query.to_string())
}

/// Een haltenummer van De Lijn: vijf of zes cijfers (staat ook op het bordje aan de halte).
pub fn check_stop(stop: &str) -> Result<String, String> {
    let stop = stop.trim();
    if (5..=6).contains(&stop.len()) && stop.bytes().all(|byte| byte.is_ascii_digit()) {
        Ok(stop.to_string())
    } else {
        Err("dat is geen haltenummer".to_string())
    }
}

pub fn stops_url(query: &str) -> Result<String, String> {
    Ok(format!("{API}/haltes?q={}", fetch::encode_query(&check_query(query)?)))
}

/// Met `to` krijgt elke bus ook zijn aankomst aan die tweede halte (kaart Route).
pub fn departures_url(stop: &str, to: Option<&str>) -> Result<String, String> {
    let stop = check_stop(stop)?;
    match to.map(str::trim).filter(|to| !to.is_empty()) {
        Some(to) => Ok(format!("{API}/vertrek?halte={stop}&naar={}", check_stop(to)?)),
        None => Ok(format!("{API}/vertrek?halte={stop}")),
    }
}

/// Zoekt haltes op naam. Geeft het antwoord van de Worker: `{"haltes":[{nummer,naam,gemeente}]}`.
pub fn search_stops(query: &str) -> Result<String, String> {
    ask(&stops_url(query)?)
}

/// De volgende vertrekken aan een halte: `{"vertrek":[{lijn,bestemming,gepland,verwacht,geschrapt}]}`,
/// met `to` ook `aankomst` aan die halte (of null als de bus daar niet langskomt).
pub fn fetch_departures(stop: &str, to: Option<&str>) -> Result<String, String> {
    ask(&departures_url(stop, to)?)
}

fn ask(url: &str) -> Result<String, String> {
    let headers = [("User-Agent", USER_AGENT), ("Accept", "application/json")];
    fetch::fetch_api(&fetch::new_agent(TIMEOUT), url, &headers, MAX_BYTES).map_err(|status| describe(status).to_string())
}

/// Een fout in een zin. 503: de Worker heeft (nog) geen werkende sleutel van De Lijn.
fn describe(status: Option<u16>) -> &'static str {
    match status {
        Some(400) => "dat is geen halte. Kijk de naam na",
        Some(404) => "halte niet gevonden. Kijk de naam of het nummer na",
        Some(429) => "De Lijn krijgt even te veel vragen. Probeer het zo opnieuw",
        Some(503) => "de busdienst van Onefold werkt nog niet. Probeer het later opnieuw",
        Some(_) => "De Lijn geeft nu geen bussen. Probeer het later opnieuw",
        None => "bussen ophalen lukte niet. Is er internet?",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_urls_hold_only_the_query_or_the_stop() {
        assert_eq!(stops_url(" Leuven station ").unwrap(), "https://onefold.zschaeken.com/api/bus/haltes?q=Leuven%20station");
        assert_eq!(departures_url("200552", None).unwrap(), "https://onefold.zschaeken.com/api/bus/vertrek?halte=200552");
        assert_eq!(departures_url("200552", Some(" ")).unwrap(), "https://onefold.zschaeken.com/api/bus/vertrek?halte=200552");
        assert_eq!(
            departures_url("303126", Some("310468")).unwrap(),
            "https://onefold.zschaeken.com/api/bus/vertrek?halte=303126&naar=310468"
        );
    }

    #[test]
    fn bad_input_is_refused_before_anything_is_sent() {
        assert!(stops_url("a").is_err());
        assert!(stops_url(&"x".repeat(41)).is_err());
        assert!(stops_url("hal\u{7}te").is_err());
        assert!(departures_url("1234", None).is_err());
        assert!(departures_url("2005521", None).is_err());
        assert!(departures_url("20055a", None).is_err());
        assert!(departures_url("../../x", None).is_err());
        assert!(departures_url("200552", Some("x&y=1")).is_err());
    }

    #[test]
    fn errors_are_sentences() {
        assert!(describe(Some(404)).contains("niet gevonden"));
        assert!(describe(Some(503)).contains("werkt nog niet"));
        assert!(describe(None).contains("internet"));
    }
}
