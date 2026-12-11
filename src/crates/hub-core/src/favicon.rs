//! Logo's (favicons) van opgeslagen links ophalen.
//!
//! We vragen alleen de hoofdpagina van de website op, nooit de volledige link.
//! Een link kan een token bevatten (zoals de agenda-links), en die hoort niet bij
//! een website terecht te komen die we alleen om een logo vragen.

use std::time::Duration;

use ureq::ResponseExt;

use crate::fetch;

/// Een logo is klein. Lang wachten op een trage site houdt de andere logo's op.
const TIMEOUT: Duration = Duration::from_secs(8);
/// De <link>-tags staan in de <head>, helemaal bovenaan. Meer lezen is niet nodig.
const MAX_HTML_BYTES: u64 = 512 * 1024;
/// Een gewoon favicon is een paar KB. Groter is geen logo maar iets anders.
const MAX_ICON_BYTES: u64 = 300 * 1024;
/// Hoeveel kandidaten uit de HTML we proberen voor we /favicon.ico nemen.
const MAX_CANDIDATES: usize = 3;

/// Een opgehaald logo: de bytes en het soort afbeelding.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Icon {
    pub bytes: Vec<u8>,
    pub mime: &'static str,
}

/// "https://canvas.school.be/courses/1?token=x" wordt "https://canvas.school.be/".
/// Geen pad, geen query en geen gebruikersnaam: daar kan iets geheims in staan.
pub fn site_root(url: &str) -> Option<String> {
    let (scheme, rest) = url.trim().split_once("://")?;
    let scheme = scheme.to_ascii_lowercase();
    if scheme != "http" && scheme != "https" {
        return None;
    }
    let authority = rest.split(['/', '?', '#']).next()?;
    // "naam:wachtwoord@host" komt zelden voor, maar dan laten we het deel voor de @ weg.
    let host = authority.rsplit('@').next()?.to_ascii_lowercase();
    if host.is_empty() {
        return None;
    }
    Some(format!("{scheme}://{host}/"))
}

/// Sites waarvan de hoofdpagina doorstuurt naar een aanmeldpagina van een ander merk.
/// Een schoolportaal op SharePoint kreeg zo het logo van Microsoft, of geen. Voor die sites
/// kennen we het juiste logo zelf: (einde van de hostnaam, adres van het logo).
/// Het adres is van Microsoft zelf en is nagekeken op 2026-12-11.
const KNOWN_ICONS: [(&str, &str); 1] = [(
    ".sharepoint.com",
    "https://static2.sharepointonline.com/files/fabric/assets/brand-icons/product/png/sharepoint_48x1.png",
)];

/// Het vaste logo voor een site uit `KNOWN_ICONS`. `root` komt uit `site_root`.
fn known_icon(root: &str) -> Option<&'static str> {
    let host = root.split_once("://").map(|(_, rest)| rest)?.trim_end_matches('/');
    // Zonder poort: "school.sharepoint.com:443" is dezelfde site.
    let host = host.split(':').next()?;
    KNOWN_ICONS.iter().find(|(ending, _)| host.ends_with(ending)).map(|(_, address)| *address)
}

/// Haalt het logo van de website achter een link op.
///
/// Eerst de logo's die de site zelf in zijn HTML noemt (het grootste eerst),
/// daarna het klassieke /favicon.ico. Foutmeldingen bevatten nooit de link.
pub fn fetch_icon(url: &str) -> Result<Icon, String> {
    let root = site_root(url).ok_or("geen geldige weblink")?;
    let agent = fetch::new_agent(TIMEOUT);

    // Lukt het vaste logo niet (geen internet, adres veranderd), dan gewoon de site zelf proberen.
    if let Some(address) = known_icon(&root)
        && let Some(icon) = download_icon(&agent, address)
    {
        return Ok(icon);
    }

    // De hoofdpagina kan doorsturen (bv. naar www. of een loginpagina):
    // relatieve logo-adressen horen bij de pagina waar we uitkomen.
    let (page_url, candidates) = match read_page(&agent, &root) {
        Some((final_url, html)) => {
            let candidates = icon_candidates(&html)
                .into_iter()
                .filter_map(|href| resolve(&final_url, &href))
                .take(MAX_CANDIDATES)
                .collect();
            (final_url, candidates)
        }
        None => (root.clone(), Vec::new()),
    };

    for candidate in candidates {
        if let Some(icon) = download_icon(&agent, &candidate) {
            return Ok(icon);
        }
    }
    let fallback = resolve(&page_url, "/favicon.ico").ok_or("geen logo gevonden")?;
    download_icon(&agent, &fallback).ok_or_else(|| "geen logo gevonden".to_string())
}

fn read_page(agent: &ureq::Agent, url: &str) -> Option<(String, String)> {
    let mut response = agent.get(url).call().ok()?;
    let final_url = response.get_uri().to_string();
    let bytes = response.body_mut().with_config().limit(MAX_HTML_BYTES).read_to_vec().ok()?;
    // Lossy: een pagina in een andere tekenset mag de rest niet doen mislukken.
    Some((final_url, String::from_utf8_lossy(&bytes).into_owned()))
}

fn download_icon(agent: &ureq::Agent, url: &str) -> Option<Icon> {
    let mut response = agent.get(url).call().ok()?;
    let bytes = response.body_mut().with_config().limit(MAX_ICON_BYTES).read_to_vec().ok()?;
    // We vertrouwen het Content-Type niet: sommige servers sturen een HTML-foutpagina
    // met status 200. De eerste bytes zeggen wat het echt is.
    let mime = sniff_image(&bytes)?;
    Some(Icon { bytes, mime })
}

/// Logo-adressen uit de <link>-tags, het beste eerst.
pub fn icon_candidates(html: &str) -> Vec<String> {
    let mut found: Vec<(u32, String)> = Vec::new();
    let lower = html.to_ascii_lowercase();
    let mut start = 0;
    while let Some(offset) = lower[start..].find("<link") {
        let tag_start = start + offset;
        let Some(tag_len) = lower[tag_start..].find('>') else { break };
        let tag = &html[tag_start..tag_start + tag_len];
        start = tag_start + tag_len;

        let attrs = attributes(tag);
        let get = |name: &str| attrs.iter().find(|(key, _)| key == name).map(|(_, value)| value.as_str());
        let (Some(rel), Some(href)) = (get("rel"), get("href")) else { continue };
        if href.trim().is_empty() {
            continue;
        }
        if let Some(score) = icon_score(rel, get("sizes"), href) {
            found.push((score, decode_entities(href)));
        }
    }
    // Stabiel sorteren: bij gelijke score blijft de volgorde van de pagina.
    found.sort_by_key(|(score, _)| std::cmp::Reverse(*score));
    found.into_iter().map(|(_, href)| href).collect()
}

/// Hoe groot (dus scherp) een logo is. None als de tag geen logo is.
/// Een apple-touch-icon is bijna altijd 180 px en dus de scherpste keuze.
fn icon_score(rel: &str, sizes: Option<&str>, href: &str) -> Option<u32> {
    let rel = rel.to_ascii_lowercase();
    let tokens: Vec<&str> = rel.split_whitespace().collect();
    if href.trim_start().to_ascii_lowercase().starts_with("data:") {
        return None;
    }
    if tokens.iter().any(|t| t.starts_with("apple-touch-icon")) {
        return Some(180);
    }
    if !tokens.contains(&"icon") {
        return None;
    }
    let size = sizes
        .and_then(|value| {
            if value.trim().eq_ignore_ascii_case("any") {
                return Some(256);
            }
            value
                .split_whitespace()
                .filter_map(|size| size.to_ascii_lowercase().split('x').next()?.parse::<u32>().ok())
                .max()
        })
        .unwrap_or(16);
    Some(size.min(512))
}

/// Attributen van een HTML-tag als (naam in kleine letters, waarde).
/// Werkt met "dubbele", 'enkele' en geen aanhalingstekens.
fn attributes(tag: &str) -> Vec<(String, String)> {
    let mut result = Vec::new();
    let chars: Vec<char> = tag.chars().collect();
    // Sla "<link" zelf over.
    let mut i = chars.iter().position(|c| c.is_whitespace()).unwrap_or(chars.len());
    while i < chars.len() {
        while i < chars.len() && (chars[i].is_whitespace() || chars[i] == '/') {
            i += 1;
        }
        let name_start = i;
        while i < chars.len() && !chars[i].is_whitespace() && chars[i] != '=' && chars[i] != '/' {
            i += 1;
        }
        let name: String = chars[name_start..i].iter().collect::<String>().to_ascii_lowercase();
        if name.is_empty() {
            i += 1;
            continue;
        }
        while i < chars.len() && chars[i].is_whitespace() {
            i += 1;
        }
        if i >= chars.len() || chars[i] != '=' {
            result.push((name, String::new()));
            continue;
        }
        i += 1;
        while i < chars.len() && chars[i].is_whitespace() {
            i += 1;
        }
        let value = read_value(&chars, &mut i);
        result.push((name, value));
    }
    result
}

fn read_value(chars: &[char], i: &mut usize) -> String {
    let Some(&quote) = chars.get(*i) else { return String::new() };
    if quote == '"' || quote == '\'' {
        *i += 1;
        let start = *i;
        while *i < chars.len() && chars[*i] != quote {
            *i += 1;
        }
        let value = chars[start..*i].iter().collect();
        *i += 1;
        return value;
    }
    let start = *i;
    while *i < chars.len() && !chars[*i].is_whitespace() {
        *i += 1;
    }
    chars[start..*i].iter().collect()
}

/// In HTML staat "&" in een adres vaak als "&amp;".
fn decode_entities(text: &str) -> String {
    text.trim().replace("&amp;", "&").replace("&#38;", "&")
}

/// Maakt van een href uit de pagina een volledig adres, zoals een browser dat doet.
pub fn resolve(page_url: &str, href: &str) -> Option<String> {
    let href = href.trim();
    let lower = href.to_ascii_lowercase();
    if lower.starts_with("https://") || lower.starts_with("http://") {
        return Some(href.to_string());
    }
    let (scheme, rest) = page_url.split_once("://")?;
    if href.contains("://") || lower.starts_with("javascript:") || lower.starts_with("data:") {
        return None;
    }
    if let Some(no_scheme) = href.strip_prefix("//") {
        return Some(format!("{scheme}://{no_scheme}"));
    }
    let authority = rest.split(['/', '?', '#']).next()?;
    let origin = format!("{scheme}://{authority}");
    if href.starts_with('/') {
        return Some(format!("{origin}{href}"));
    }
    // Relatief adres: naast de pagina zelf, dus tot en met de laatste "/" van het pad.
    let path = rest[authority.len()..].split(['?', '#']).next().unwrap_or("");
    let folder = match path.rfind('/') {
        Some(end) => &path[..=end],
        None => "/",
    };
    Some(format!("{origin}{folder}{href}"))
}

/// Het soort afbeelding volgens de eerste bytes. None als het geen afbeelding is.
pub fn sniff_image(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
        return Some("image/png");
    }
    if bytes.starts_with(&[0, 0, 1, 0]) {
        return Some("image/x-icon");
    }
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some("image/jpeg");
    }
    if bytes.starts_with(b"GIF8") {
        return Some("image/gif");
    }
    if bytes.len() >= 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP" {
        return Some("image/webp");
    }
    // SVG is tekst. In een <img> voert de WebView geen scripts uit, dus dit is veilig.
    let head = String::from_utf8_lossy(&bytes[..bytes.len().min(1024)]).to_ascii_lowercase();
    if head.contains("<svg") && !head.contains("<html") {
        return Some("image/svg+xml");
    }
    None
}

/// Een logo als data-URL, zodat de pagina het kan tonen zonder zelf iets te downloaden.
pub fn data_url(bytes: &[u8], mime: &str) -> String {
    format!("data:{mime};base64,{}", base64(bytes))
}

/// Gewone base64 (RFC 4648). Zelf geschreven: het zijn 20 regels, geen extra library waard.
pub fn base64(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        // Drie bytes = 24 bits = vier stukjes van 6 bits.
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = (u32::from(b[0]) << 16) | (u32::from(b[1]) << 8) | u32::from(b[2]);
        out.push(ALPHABET[(n >> 18) as usize & 63] as char);
        out.push(ALPHABET[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { ALPHABET[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { ALPHABET[n as usize & 63] as char } else { '=' });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sharepoint_gets_its_own_logo() {
        let root = site_root("https://school.sharepoint.com/sites/portaal?x=1").unwrap();
        assert!(known_icon(&root).unwrap().starts_with("https://"));
        assert!(known_icon("https://school.sharepoint.com:443/").is_some());
        assert_eq!(known_icon("https://sharepoint.com.example.org/"), None);
        assert_eq!(known_icon("https://canvas.school.be/"), None);
    }

    #[test]
    fn only_the_site_root_is_used() {
        assert_eq!(
            site_root("https://Canvas.School.be/courses/1?token=GEHEIM#x").unwrap(),
            "https://canvas.school.be/"
        );
        assert_eq!(site_root("http://localhost:3000/a").unwrap(), "http://localhost:3000/");
        assert_eq!(site_root("https://naam:GEHEIM@host.example.com/").unwrap(), "https://host.example.com/");
        assert!(site_root("file:///C:/x.exe").is_none());
        assert!(site_root("https:///pad").is_none());
    }

    #[test]
    fn the_sharpest_icon_comes_first() {
        let html = r#"<html><head>
            <link rel="stylesheet" href="/style.css">
            <LINK REL="icon" href="/favicon-16.png" sizes="16x16">
            <link rel='icon' type='image/png' sizes='32x32' href='/favicon-32.png'>
            <link href="/touch.png" rel="apple-touch-icon">
            <link rel="shortcut icon" href=/old.ico>
            <link rel="icon" href="data:image/png;base64,AAAA">
        </head></html>"#;
        assert_eq!(icon_candidates(html), vec!["/touch.png", "/favicon-32.png", "/favicon-16.png", "/old.ico"]);
    }

    #[test]
    fn page_without_icons_gives_nothing() {
        assert!(icon_candidates("<html><link rel=stylesheet href=a.css></html>").is_empty());
        assert!(icon_candidates("<link rel=icon href=").is_empty());
    }

    #[test]
    fn hrefs_become_full_addresses() {
        let page = "https://www.voorbeeld.be/nl/start?x=1";
        assert_eq!(resolve(page, "/favicon.ico").unwrap(), "https://www.voorbeeld.be/favicon.ico");
        assert_eq!(resolve(page, "img/logo.png").unwrap(), "https://www.voorbeeld.be/nl/img/logo.png");
        assert_eq!(resolve(page, "//cdn.voorbeeld.be/i.png").unwrap(), "https://cdn.voorbeeld.be/i.png");
        assert_eq!(resolve(page, "https://cdn.example.com/i.png").unwrap(), "https://cdn.example.com/i.png");
        assert_eq!(resolve("https://voorbeeld.be", "logo.png").unwrap(), "https://voorbeeld.be/logo.png");
        assert!(resolve(page, "javascript:alert(1)").is_none());
        assert!(resolve(page, "ftp://x.be/i.png").is_none());
    }

    #[test]
    fn amp_in_an_address_is_decoded() {
        let html = r#"<link rel="icon" href="/icon?v=2&amp;s=32">"#;
        assert_eq!(icon_candidates(html), vec!["/icon?v=2&s=32"]);
    }

    #[test]
    fn image_types_are_recognised_by_their_first_bytes() {
        assert_eq!(sniff_image(&[0x89, b'P', b'N', b'G', 13, 10]), Some("image/png"));
        assert_eq!(sniff_image(&[0, 0, 1, 0, 1, 0]), Some("image/x-icon"));
        assert_eq!(sniff_image(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("image/jpeg"));
        assert_eq!(sniff_image(b"GIF89a"), Some("image/gif"));
        assert_eq!(sniff_image(b"RIFF\0\0\0\0WEBPVP8 "), Some("image/webp"));
        assert_eq!(sniff_image(br#"<?xml version="1.0"?><svg xmlns="x"></svg>"#), Some("image/svg+xml"));
        // Een HTML-foutpagina met status 200 is geen logo.
        assert_eq!(sniff_image(b"<!DOCTYPE html><html><body>404</body></html>"), None);
        assert_eq!(sniff_image(b""), None);
    }

    #[test]
    fn base64_matches_the_standard() {
        // Voorbeelden uit RFC 4648, paragraaf 10.
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foo"), "Zm9v");
        assert_eq!(base64(b"foob"), "Zm9vYg==");
        assert_eq!(base64(b"foobar"), "Zm9vYmFy");
        assert_eq!(base64(&[0xFF, 0xEF]), "/+8=");
        assert_eq!(data_url(b"foo", "image/png"), "data:image/png;base64,Zm9v");
    }
}
