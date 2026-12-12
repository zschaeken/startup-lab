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

/// Logo's van Microsoft zelf (Fluent) en van Google zelf. Alle adressen hieronder gaven op
/// 2026-12-12 een afbeelding terug.
const MICROSOFT: &str = "https://static2.sharepointonline.com/files/fabric/assets/brand-icons/product/png/";
const GOOGLE: &str = "https://ssl.gstatic.com/images/branding/product/2x/";

/// Sites die ons geen eigen logo geven. Ze sturen door naar een aanmeldpagina van een ander
/// merk (een schoolportaal op SharePoint kreeg zo het logo van Microsoft), of ze weigeren een
/// programma dat geen browser is (Outlook antwoordt met fout 417). Voor die sites kennen we
/// het juiste logo zelf: (host, begin van het pad, map, bestand).
///
/// Host: begint hij met "." of "-", dan telt het einde van de hostnaam. Anders moet het de
/// host zelf zijn of een subdomein ervan. De eerste regel die past wint, dus de preciezere
/// regel staat boven de algemene. Het pad lezen we alleen hier, op deze computer: het gaat
/// nooit naar een website.
const KNOWN_ICONS: [(&str, &str, &str, &str); 24] = [
    // OneDrive van school of werk woont op "<naam>-my.sharepoint.com".
    ("-my.sharepoint.com", "", MICROSOFT, "onedrive_48x1.png"),
    (".sharepoint.com", "", MICROSOFT, "sharepoint_48x1.png"),
    ("outlook.office.com", "", MICROSOFT, "outlook_96x1.png"),
    ("outlook.office365.com", "", MICROSOFT, "outlook_96x1.png"),
    ("outlook.live.com", "", MICROSOFT, "outlook_96x1.png"),
    ("outlook.cloud.microsoft", "", MICROSOFT, "outlook_96x1.png"),
    ("outlook.com", "", MICROSOFT, "outlook_96x1.png"),
    ("hotmail.com", "", MICROSOFT, "outlook_96x1.png"),
    ("onedrive.live.com", "", MICROSOFT, "onedrive_48x1.png"),
    ("onedrive.com", "", MICROSOFT, "onedrive_48x1.png"),
    ("onenote.com", "", MICROSOFT, "onenote_48x1.png"),
    ("forms.office.com", "", MICROSOFT, "forms_48x1.png"),
    ("forms.cloud.microsoft", "", MICROSOFT, "forms_48x1.png"),
    ("mail.google.com", "", GOOGLE, "gmail_2020q4_48dp.png"),
    ("calendar.google.com", "", GOOGLE, "calendar_2020q4_48dp.png"),
    ("drive.google.com", "", GOOGLE, "drive_2020q4_48dp.png"),
    ("docs.google.com", "/spreadsheets", GOOGLE, "sheets_2020q4_48dp.png"),
    ("docs.google.com", "/presentation", GOOGLE, "slides_2020q4_48dp.png"),
    ("docs.google.com", "/forms", GOOGLE, "forms_2020q4_48dp.png"),
    ("docs.google.com", "", GOOGLE, "docs_2020q4_48dp.png"),
    ("meet.google.com", "", GOOGLE, "meet_2020q4_48dp.png"),
    ("classroom.google.com", "", GOOGLE, "classroom_48dp.png"),
    ("keep.google.com", "", GOOGLE, "keep_2020q4_48dp.png"),
    ("forms.gle", "", GOOGLE, "forms_2020q4_48dp.png"),
];

/// Aanmeldpagina's die duizenden sites delen. Hun logo zegt niets over de site waar de link
/// heen gaat: liever een letter dan het logo van Microsoft of Google bij elke link.
const SHARED_LOGINS: [&str; 6] = [
    "login.microsoftonline.com",
    "login.live.com",
    "login.microsoft.com",
    "login.windows.net",
    "accounts.google.com",
    "appleid.apple.com",
];

/// De hostnaam (kleine letters, zonder poort) en het pad van een weblink.
fn host_and_path(url: &str) -> Option<(String, String)> {
    let root = site_root(url)?;
    let host = root.split_once("://")?.1.trim_end_matches('/').split(':').next()?.to_string();
    // Eerst de query en het anker eraf: daar kan ook een "/" in staan.
    let rest = url.trim().split_once("://")?.1.split(['?', '#']).next().unwrap_or("");
    let path = rest.find('/').map_or("", |start| &rest[start..]);
    Some((host, path.to_ascii_lowercase()))
}

fn host_matches(host: &str, pattern: &str) -> bool {
    if pattern.starts_with('.') || pattern.starts_with('-') {
        return host.ends_with(pattern);
    }
    // "outlook.com" past op "outlook.com" en "www.outlook.com", niet op "nietoutlook.com".
    host == pattern || host.strip_suffix(pattern).is_some_and(|before| before.ends_with('.'))
}

/// Het vaste logo voor een link naar een site uit `KNOWN_ICONS`.
fn known_icon(url: &str) -> Option<String> {
    let (host, path) = host_and_path(url)?;
    KNOWN_ICONS
        .iter()
        .find(|(pattern, start, _, _)| host_matches(&host, pattern) && path.starts_with(start))
        .map(|(_, _, folder, file)| format!("{folder}{file}"))
}

/// Twee links met dezelfde sleutel krijgen hetzelfde logo: dan vragen we het maar een keer.
/// Meestal is dat de site. Voor een site uit de vaste lijst is het het logo zelf, want
/// Google Documenten en Google Spreadsheets wonen op dezelfde site.
pub fn icon_key(url: &str) -> String {
    known_icon(url).or_else(|| site_root(url)).unwrap_or_default()
}

/// De laatste twee delen van de hostnaam: "www.voorbeeld.be" en "login.voorbeeld.be" zijn
/// dezelfde site, "outlook.office.com" en "login.microsoftonline.com" niet.
fn site_name(url: &str) -> Option<String> {
    let (host, _) = host_and_path(url)?;
    let parts: Vec<&str> = host.split('.').collect();
    Some(parts[parts.len().saturating_sub(2)..].join("."))
}

fn same_site(a: &str, b: &str) -> bool {
    match (site_name(a), site_name(b)) {
        (Some(a), Some(b)) => a == b,
        _ => false,
    }
}

fn is_shared_login(url: &str) -> bool {
    host_and_path(url).is_some_and(|(host, _)| SHARED_LOGINS.contains(&host.as_str()))
}

/// De adressen die we na elkaar proberen, het beste eerst. `page` is de pagina waar de
/// hoofdpagina van de site uitkwam (na doorsturen) en haar HTML, of None als ze niet laadde.
fn icon_tries(root: &str, page: Option<(&str, &str)>) -> Vec<String> {
    let own_favicon = format!("{root}favicon.ico");
    let mut tries: Vec<String> = Vec::new();
    match page {
        None => tries.push(own_favicon),
        Some((final_url, html)) => {
            let named = icon_candidates(html)
                .into_iter()
                .filter_map(|href| resolve(final_url, &href))
                .take(MAX_CANDIDATES);
            if same_site(root, final_url) {
                // Gewone site: de logo's die ze zelf noemt zijn het scherpst.
                tries.extend(named);
                if let Some(address) = resolve(final_url, "/favicon.ico") {
                    tries.push(address);
                }
                tries.push(own_favicon);
            } else {
                // We kwamen op een andere site uit, meestal een aanmeldpagina. Het logo daar is
                // dat van de aanmelddienst. Eerst dus het logo van de site zelf proberen.
                tries.push(own_favicon);
                if !is_shared_login(final_url) {
                    tries.extend(named);
                    if let Some(address) = resolve(final_url, "/favicon.ico") {
                        tries.push(address);
                    }
                }
            }
        }
    }
    // Hetzelfde adres geen twee keer vragen.
    let mut unique: Vec<String> = Vec::new();
    for address in tries {
        if !unique.contains(&address) {
            unique.push(address);
        }
    }
    unique
}

/// Haalt het logo van de website achter een link op.
///
/// Eerst het vaste logo als we de site kennen (`KNOWN_ICONS`). Anders de logo's die de site
/// zelf in zijn HTML noemt (het grootste eerst) en het klassieke /favicon.ico, in de volgorde
/// van `icon_tries`. Foutmeldingen bevatten nooit de link.
pub fn fetch_icon(url: &str) -> Result<Icon, String> {
    let root = site_root(url).ok_or("geen geldige weblink")?;
    let agent = fetch::new_agent(TIMEOUT);

    // Lukt het vaste logo niet (geen internet, adres veranderd), dan gewoon de site zelf proberen.
    if let Some(address) = known_icon(url)
        && let Some(icon) = download_icon(&agent, &address)
    {
        return Ok(icon);
    }

    // De hoofdpagina kan doorsturen (bv. naar www. of een aanmeldpagina):
    // relatieve logo-adressen horen bij de pagina waar we uitkomen.
    let page = read_page(&agent, &root);
    let tries = icon_tries(&root, page.as_ref().map(|(final_url, html)| (final_url.as_str(), html.as_str())));
    tries
        .iter()
        .find_map(|address| download_icon(&agent, address))
        .ok_or_else(|| "geen logo gevonden".to_string())
}

fn read_page(agent: &ureq::Agent, url: &str) -> Option<(String, String)> {
    // Ook een foutpagina (403, 404) lezen we: daar staat vaak gewoon het logo van de site in.
    let mut response = agent.get(url).config().http_status_as_error(false).build().call().ok()?;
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

    fn known(url: &str) -> Option<String> {
        known_icon(url).map(|address| address.rsplit('/').next().unwrap().to_string())
    }

    #[test]
    fn sharepoint_gets_its_own_logo() {
        assert_eq!(known("https://school.sharepoint.com/sites/portaal?x=1").as_deref(), Some("sharepoint_48x1.png"));
        assert!(known_icon("https://school.sharepoint.com/").unwrap().starts_with("https://"));
        assert!(known_icon("https://school.sharepoint.com:443/").is_some());
        assert_eq!(known_icon("https://sharepoint.com.example.org/"), None);
        assert_eq!(known_icon("https://canvas.school.be/"), None);
        // OneDrive van school staat op SharePoint, maar is voor de gebruiker OneDrive.
        assert_eq!(known("https://school-my.sharepoint.com/personal/x").as_deref(), Some("onedrive_48x1.png"));
    }

    #[test]
    fn outlook_gets_its_own_logo_on_every_address() {
        for url in [
            "https://outlook.office.com/mail/",
            "https://outlook.office365.com/calendar/view/week",
            "https://outlook.live.com/mail/0/",
            "https://outlook.cloud.microsoft/",
            "https://Outlook.com",
            "https://www.outlook.com/",
        ] {
            assert_eq!(known(url).as_deref(), Some("outlook_96x1.png"), "{url}");
        }
        // Lijkt erop, maar is een andere site.
        assert_eq!(known_icon("https://nietoutlook.com/"), None);
        assert_eq!(known_icon("https://outlook.com.example.org/"), None);
        assert_eq!(known_icon("geen link"), None);
    }

    #[test]
    fn google_docs_logo_follows_the_kind_of_document() {
        assert_eq!(known("https://docs.google.com/document/d/abc/edit").as_deref(), Some("docs_2020q4_48dp.png"));
        assert_eq!(known("https://docs.google.com/Spreadsheets/d/abc").as_deref(), Some("sheets_2020q4_48dp.png"));
        assert_eq!(known("https://docs.google.com/presentation/d/abc").as_deref(), Some("slides_2020q4_48dp.png"));
        assert_eq!(known("https://docs.google.com").as_deref(), Some("docs_2020q4_48dp.png"));
        assert_eq!(known("https://mail.google.com/mail/u/0/#inbox").as_deref(), Some("gmail_2020q4_48dp.png"));
        // Google zelf heeft gewoon zijn eigen logo: niet in de lijst.
        assert_eq!(known_icon("https://www.google.com/"), None);
    }

    #[test]
    fn every_known_icon_is_a_full_https_address() {
        for (pattern, start, folder, file) in KNOWN_ICONS {
            assert!(folder.starts_with("https://") && folder.ends_with('/'), "{pattern}");
            assert!(file.ends_with(".png") && !file.contains('/'), "{pattern}");
            assert!(start.is_empty() || start.starts_with('/'), "{pattern}");
            assert_eq!(pattern, pattern.to_ascii_lowercase());
        }
    }

    #[test]
    fn links_to_the_same_logo_share_one_request() {
        assert_eq!(icon_key("https://voorbeeld.be/a?x=1"), icon_key("https://voorbeeld.be/b"));
        assert_ne!(icon_key("https://docs.google.com/document/d/1"), icon_key("https://docs.google.com/spreadsheets/d/1"));
        assert_eq!(icon_key("https://outlook.office.com/mail/"), icon_key("https://outlook.live.com/"));
        // Nooit het pad of de token van een gewone link in de sleutel.
        assert_eq!(icon_key("https://canvas.school.be/feed?token=GEHEIM"), "https://canvas.school.be/");
    }

    #[test]
    fn same_site_looks_at_the_last_two_parts() {
        assert!(same_site("https://voorbeeld.be/", "https://www.voorbeeld.be/nl/start"));
        assert!(same_site("https://portaal.school.be/", "https://login.school.be/aanmelden"));
        assert!(!same_site("https://outlook.office.com/", "https://login.microsoftonline.com/common/oauth2"));
        assert!(!same_site("https://voorbeeld.be/", "geen link"));
        assert!(is_shared_login("https://login.microsoftonline.com/common/oauth2?x=1"));
        assert!(is_shared_login("https://accounts.google.com/v3/signin/identifier"));
        assert!(!is_shared_login("https://login.school.be/"));
    }

    #[test]
    fn a_normal_site_tries_its_named_icons_first() {
        let html = r#"<link rel="icon" href="/favicon-32.png" sizes="32x32"><link rel="apple-touch-icon" href="touch.png">"#;
        let tries = icon_tries("https://voorbeeld.be/", Some(("https://www.voorbeeld.be/nl/", html)));
        assert_eq!(
            tries,
            vec![
                "https://www.voorbeeld.be/nl/touch.png",
                "https://www.voorbeeld.be/favicon-32.png",
                "https://www.voorbeeld.be/favicon.ico",
                "https://voorbeeld.be/favicon.ico",
            ]
        );
        // Kwam de site niet door, dan blijft alleen het klassieke adres over.
        assert_eq!(icon_tries("https://voorbeeld.be/", None), vec!["https://voorbeeld.be/favicon.ico"]);
        // Geen doorsturen en geen logo in de HTML: het adres komt er maar een keer in.
        assert_eq!(icon_tries("https://voorbeeld.be/", Some(("https://voorbeeld.be/", ""))), vec!["https://voorbeeld.be/favicon.ico"]);
    }

    #[test]
    fn a_login_page_of_another_brand_does_not_give_its_logo() {
        let html = r#"<link rel="icon" href="/login-logo.png">"#;
        // Een aanmelddienst van de school zelf, op een ander domein: eerst de eigen site, dan die.
        let tries = icon_tries("https://rooster.school.be/", Some(("https://idp.scholengroep.be/login?x=1", html)));
        assert_eq!(
            tries,
            vec![
                "https://rooster.school.be/favicon.ico",
                "https://idp.scholengroep.be/login-logo.png",
                "https://idp.scholengroep.be/favicon.ico",
            ]
        );
        // De aanmeldpagina van Microsoft of Google: nooit haar logo, alleen dat van de site zelf.
        let tries = icon_tries("https://app.example.com/", Some(("https://login.microsoftonline.com/common/oauth2", html)));
        assert_eq!(tries, vec!["https://app.example.com/favicon.ico"]);
    }

    /// Proef met het echte internet: krijgt elke link een logo, en het vaste logo waar dat hoort?
    /// Staat uit bij een gewone testronde (geen internet nodig). Draaien met:
    /// `cargo test -p hub-core real_sites -- --ignored --nocapture`.
    #[test]
    #[ignore = "heeft internet nodig"]
    fn real_sites_give_a_logo() {
        let links = [
            "https://outlook.office.com/mail/",
            "https://outlook.office365.com/calendar/",
            "https://outlook.live.com/",
            "https://school-my.sharepoint.com/personal/x",
            "https://school.sharepoint.com/sites/portaal",
            "https://onedrive.live.com/",
            "https://teams.microsoft.com/",
            "https://www.office.com/",
            "https://mail.google.com/mail/u/0/",
            "https://calendar.google.com/",
            "https://drive.google.com/drive/my-drive",
            "https://docs.google.com/spreadsheets/d/abc",
            "https://classroom.google.com/",
            "https://github.com/",
            "https://www.youtube.com/",
            "https://canvas.instructure.com/",
            "https://www.wikipedia.org/",
            "https://www.vrt.be/vrtnws/nl/",
        ];
        let mut missing = Vec::new();
        for link in links {
            match fetch_icon(link) {
                Ok(icon) => println!("OK    {link}  {} {} bytes", icon.mime, icon.bytes.len()),
                Err(reason) => {
                    println!("GEEN  {link}  {reason}");
                    missing.push(link);
                }
            }
        }
        // Elk vast adres apart: een adres dat verhuisd is, valt hier meteen op.
        let agent = fetch::new_agent(TIMEOUT);
        for (pattern, _, folder, file) in KNOWN_ICONS {
            if download_icon(&agent, &format!("{folder}{file}")).is_none() {
                println!("VAST LOGO WEG  {pattern}  {file}");
                missing.push(pattern);
            }
        }
        assert!(missing.is_empty(), "zonder logo: {missing:?}");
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
