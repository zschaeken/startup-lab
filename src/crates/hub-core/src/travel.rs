//! Kaart "Openbaar vervoer": een reis plannen van een plaats naar een andere, met bus, tram,
//! metro en trein samen.
//!
//! De app vraagt onze eigen Worker op onefold.zschaeken.com (worker/index.js) en die vraagt
//! Transitous, een gratis routeplanner voor heel Europa. Zo ziet Transitous het IP-adres van de
//! gebruiker niet. Naar buiten gaan alleen de zoekterm voor een plaats, of de twee punten van de
//! reis (breedte en lengte, afgerond). De Worker geeft een klein eigen antwoord (JSON) en het
//! venster leest het zelf, zie lib/travel.ts.

use std::time::Duration;

use crate::fetch;

const API: &str = "https://onefold.zschaeken.com/api/reis";
const USER_AGENT: &str = concat!("Onefold/", env!("CARGO_PKG_VERSION"));
const TIMEOUT: Duration = Duration::from_secs(15);
/// Vijf reizen met al hun stukken zijn ongeveer 10 kB.
const MAX_BYTES: u64 = 512 * 1024;
const MAX_QUERY: usize = 60;
const MAX_CURSOR: usize = 400;

/// Kijkt een zoekterm na: minstens twee tekens, niet te lang, geen vreemde tekens.
pub fn check_query(query: &str) -> Result<String, String> {
    let query = query.trim();
    if query.chars().count() < 2 {
        return Err("typ minstens twee letters".to_string());
    }
    if query.chars().count() > MAX_QUERY || query.chars().any(char::is_control) {
        return Err("dat is geen plaats".to_string());
    }
    Ok(query.to_string())
}

/// Een punt als "50.88104,4.67294": breedte en lengte, hoogstens zes cijfers na de komma.
pub fn check_point(lat: f64, lon: f64) -> Result<String, String> {
    if !lat.is_finite() || !lon.is_finite() || !(-90.0..=90.0).contains(&lat) || !(-180.0..=180.0).contains(&lon) {
        return Err("dat is geen geldige plaats".to_string());
    }
    // Vijf cijfers is ongeveer een meter: genoeg, en niet preciezer dan nodig.
    Ok(format!("{lat:.5},{lon:.5}"))
}

/// De cursor van Transitous voor de volgende reizen: alleen tekens die base64 gebruikt.
fn check_cursor(cursor: &str) -> Result<(), String> {
    let allowed = |c: char| c.is_ascii_alphanumeric() || "+/=_|:-".contains(c);
    if cursor.len() <= MAX_CURSOR && cursor.chars().all(allowed) {
        Ok(())
    } else {
        Err("ongeldige vraag voor latere reizen".to_string())
    }
}

pub fn places_url(query: &str) -> Result<String, String> {
    Ok(format!("{API}/zoek?q={}", fetch::encode_query(&check_query(query)?)))
}

pub fn plan_url(from: (f64, f64), to: (f64, f64), cursor: Option<&str>) -> Result<String, String> {
    let from = check_point(from.0, from.1)?;
    let to = check_point(to.0, to.1)?;
    if from == to {
        return Err("vertrek en bestemming zijn dezelfde plaats".to_string());
    }
    let mut url = format!("{API}/plan?van={from}&naar={to}");
    if let Some(cursor) = cursor.map(str::trim).filter(|cursor| !cursor.is_empty()) {
        check_cursor(cursor)?;
        url.push_str("&verder=");
        url.push_str(&fetch::encode_query(cursor));
    }
    Ok(url)
}

/// Zoekt plaatsen: `{"plaatsen":[{naam,gemeente,soort,lat,lon}]}`.
pub fn search_places(query: &str) -> Result<String, String> {
    ask(&places_url(query)?)
}

/// Plant een reis: `{"reizen":[{vertrek,aankomst,overstappen,stukken:[...]}],"later":cursor}`.
pub fn plan(from: (f64, f64), to: (f64, f64), cursor: Option<&str>) -> Result<String, String> {
    ask(&plan_url(from, to, cursor)?)
}

fn ask(url: &str) -> Result<String, String> {
    let headers = [("User-Agent", USER_AGENT), ("Accept", "application/json")];
    fetch::fetch_api(&fetch::new_agent(TIMEOUT), url, &headers, MAX_BYTES).map_err(|status| describe(status).to_string())
}

fn describe(status: Option<u16>) -> &'static str {
    match status {
        Some(400 | 404) => "die plaats kent de routeplanner niet. Kies een andere",
        Some(429) => "de routeplanner krijgt even te veel vragen. Probeer het zo opnieuw",
        Some(_) => "de routeplanner geeft nu geen antwoord. Probeer het later opnieuw",
        None => "de reis plannen lukte niet. Is er internet?",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_urls_hold_only_the_query_or_the_two_points() {
        assert_eq!(places_url(" Leuven station ").unwrap(), "https://onefold.zschaeken.com/api/reis/zoek?q=Leuven%20station");
        assert_eq!(
            plan_url((50.881_04, 4.672_94), (50.931, 5.3268), None).unwrap(),
            "https://onefold.zschaeken.com/api/reis/plan?van=50.88104,4.67294&naar=50.93100,5.32680"
        );
        assert_eq!(
            plan_url((50.0, 4.0), (51.0, 5.0), Some("abc+/=")).unwrap(),
            "https://onefold.zschaeken.com/api/reis/plan?van=50.00000,4.00000&naar=51.00000,5.00000&verder=abc%2B%2F%3D"
        );
    }

    #[test]
    fn bad_input_is_refused_before_anything_is_sent() {
        assert!(places_url("a").is_err());
        assert!(places_url(&"x".repeat(61)).is_err());
        assert!(places_url("pla\u{7}ats").is_err());
        assert!(plan_url((95.0, 4.0), (51.0, 5.0), None).is_err());
        assert!(plan_url((f64::NAN, 4.0), (51.0, 5.0), None).is_err());
        assert!(plan_url((50.0, 4.0), (50.0, 4.0), None).is_err());
        assert!(plan_url((50.0, 4.0), (51.0, 5.0), Some("x&y=1")).is_err());
        assert!(plan_url((50.0, 4.0), (51.0, 5.0), Some(&"a".repeat(401))).is_err());
    }

    #[test]
    fn errors_are_sentences() {
        assert!(describe(Some(404)).contains("kent de routeplanner niet"));
        assert!(describe(None).contains("internet"));
    }
}
