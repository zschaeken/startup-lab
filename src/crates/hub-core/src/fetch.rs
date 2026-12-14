//! Feeds downloaden via HTTPS.

use std::time::Duration;

use ureq::tls::{RootCerts, TlsConfig, TlsProvider};

/// Langer wachten heeft geen zin: de sync draait toch elk uur opnieuw.
const TIMEOUT: Duration = Duration::from_secs(30);
/// Een Outlook-feed van 2,5 maanden is ongeveer 0,5 MB. 20 MB is ruim en
/// beschermt tegen een server die eindeloos data stuurt.
const MAX_FEED_BYTES: u64 = 20 * 1024 * 1024;

/// Haalt een feed op en controleert dat het echt een kalender is.
///
/// Foutmeldingen bevatten nooit de link zelf, want die bevat een geheime token.
pub fn fetch_feed(url: &str) -> Result<String, String> {
    let agent = new_agent(TIMEOUT);

    let mut response = agent.get(&https_url(url)).call().map_err(describe_error)?;
    let body = response
        .body_mut()
        .with_config()
        .limit(MAX_FEED_BYTES)
        .read_to_string()
        .map_err(describe_error)?;

    // Een verlopen link geeft soms een HTML-foutpagina met status 200.
    if !body.trim_start().starts_with("BEGIN:VCALENDAR") {
        return Err("het antwoord is geen kalender. Is de link nog geldig?".to_string());
    }
    Ok(body)
}

/// Haalt een gewone tekstpagina op (bv. een nieuwsfeed), tot een maximum aantal bytes.
///
/// De foutmelding zegt alleen dat het niet lukte: de link zelf komt er nooit in.
pub(crate) fn fetch_text(agent: &ureq::Agent, url: &str, max_bytes: u64) -> Result<String, String> {
    let failed = |_| "ophalen lukte niet".to_string();
    let mut response = agent.get(url).call().map_err(failed)?;
    let bytes = response.body_mut().with_config().limit(max_bytes).read_to_vec().map_err(failed)?;
    // Lossy: een feed in een andere tekenset mag niet helemaal mislukken om een paar letters.
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

/// Haalt het antwoord van een API op (JSON als tekst), met eigen headers.
///
/// Bij een fout komt alleen de HTTP-status terug (None zonder antwoord, bv. geen internet):
/// de module zelf kiest een zin die de gebruiker begrijpt.
pub(crate) fn fetch_api(agent: &ureq::Agent, url: &str, headers: &[(&str, &str)], max_bytes: u64) -> Result<String, Option<u16>> {
    let mut request = agent.get(url);
    for (name, value) in headers {
        request = request.header(*name, *value);
    }
    let mut response = request.call().map_err(|err| match err {
        ureq::Error::StatusCode(code) => Some(code),
        _ => None,
    })?;
    let bytes = response.body_mut().with_config().limit(max_bytes).read_to_vec().map_err(|_| None)?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

/// Tekst veilig in een link zetten: alles behalve letters, cijfers en "-._~" wordt %XX.
pub(crate) fn encode_query(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || b"-._~".contains(&byte) {
            out.push(char::from(byte));
        } else {
            const HEX: &[u8; 16] = b"0123456789ABCDEF";
            out.push('%');
            out.push(char::from(HEX[usize::from(byte >> 4)]));
            out.push(char::from(HEX[usize::from(byte & 0x0F)]));
        }
    }
    out
}

/// HTTP-client met de TLS en certificaten van het systeem zelf: niets extra te
/// compileren en dezelfde vertrouwde certificaten als de browser.
pub(crate) fn new_agent(timeout: Duration) -> ureq::Agent {
    ureq::Agent::config_builder()
        .tls_config(
            TlsConfig::builder()
                .provider(TlsProvider::NativeTls)
                .root_certs(RootCerts::PlatformVerifier)
                .build(),
        )
        .timeout_global(Some(timeout))
        .user_agent(concat!("Onefold/", env!("CARGO_PKG_VERSION")))
        .build()
        .new_agent()
}

/// webcal:// is gewoon https:// met een andere naam, zodat agenda-apps hem herkennen.
fn https_url(url: &str) -> String {
    match url.trim().strip_prefix("webcal://") {
        Some(rest) => format!("https://{rest}"),
        None => url.trim().to_string(),
    }
}

/// Vertaalt een technische fout naar een zin die een gebruiker begrijpt.
/// We tonen bewust nooit de originele foutmelding: die kan de link bevatten.
fn describe_error(err: ureq::Error) -> String {
    match err {
        ureq::Error::StatusCode(401 | 403 | 404 | 410) => {
            "de link werkt niet meer (ingetrokken of fout gekopieerd)".to_string()
        }
        ureq::Error::StatusCode(code) => format!("de server gaf een fout (status {code})"),
        ureq::Error::Timeout(_) => format!("geen antwoord binnen {} seconden", TIMEOUT.as_secs()),
        ureq::Error::HostNotFound | ureq::Error::ConnectionFailed => {
            "geen verbinding met de server (geen internet?)".to_string()
        }
        ureq::Error::BodyExceedsLimit(_) => "de feed is te groot (meer dan 20 MB)".to_string(),
        ureq::Error::Io(io_err) => describe_io(io_err.kind()),
        _ => "onbekende fout bij het ophalen".to_string(),
    }
}

/// Een fout van het netwerk zelf. Alleen de soort telt: de tekst van de fout tonen we niet.
fn describe_io(kind: std::io::ErrorKind) -> String {
    use std::io::ErrorKind;
    match kind {
        ErrorKind::TimedOut => format!("geen antwoord binnen {} seconden", TIMEOUT.as_secs()),
        ErrorKind::ConnectionRefused
        | ErrorKind::ConnectionReset
        | ErrorKind::ConnectionAborted
        | ErrorKind::NotConnected => "de verbinding met de server viel weg".to_string(),
        _ => "het ophalen lukte niet door een netwerkfout".to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn query_text_is_encoded() {
        assert_eq!(encode_query("Brussel-Zuid"), "Brussel-Zuid");
        assert_eq!(encode_query("Sint-Niklaas & co"), "Sint-Niklaas%20%26%20co");
        assert_eq!(encode_query("Liège"), "Li%C3%A8ge");
        assert_eq!(encode_query("a/b?c=d"), "a%2Fb%3Fc%3Dd");
    }

    #[test]
    fn network_errors_are_plain_dutch() {
        assert!(describe_io(std::io::ErrorKind::TimedOut).starts_with("geen antwoord binnen"));
        assert_eq!(describe_io(std::io::ErrorKind::ConnectionReset), "de verbinding met de server viel weg");
        // Geen Engelse naam van de fout meer, zoals vroeger "netwerkfout (TimedOut)".
        assert!(!describe_io(std::io::ErrorKind::Other).contains('('));
    }

    #[test]
    fn webcal_becomes_https() {
        assert_eq!(https_url("webcal://host.example.com/a.ics"), "https://host.example.com/a.ics");
        assert_eq!(https_url(" https://host.example.com/a.ics "), "https://host.example.com/a.ics");
    }

    #[test]
    fn errors_never_contain_the_link() {
        let message = describe_error(ureq::Error::BadUri("https://x.example.com/SECRET".to_string()));
        assert!(!message.contains("SECRET"));
        assert!(describe_error(ureq::Error::StatusCode(404)).contains("link"));
    }
}
