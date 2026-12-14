//! Kaart "Feed" op Home: de laatste titels van een RSS- of Atom-feed die de gebruiker zelf kiest,
//! bv. de blog van een prof of de site van de sportclub. Er mogen meerdere zulke kaarten zijn.
//!
//! De feed wordt gelezen door dezelfde lezer als het nieuws (`news::parse_feed`). De link blijft
//! in Rust: het venster krijgt alleen de naam van de site, zoals bij eigen nieuwsbronnen.

use std::time::Duration;

use chrono::{DateTime, Utc};
use serde::Serialize;

use crate::fetch;
use crate::links;
use crate::news::{self, FeedItem};
use crate::store::{CardFeedRow, FeedItemRow, Store};

const TIMEOUT: Duration = Duration::from_secs(10);
/// Een feed van een blog is zelden groter dan een halve MB.
const MAX_FEED_BYTES: u64 = 3 * 1024 * 1024;
/// Zoals het nieuws: niet vaker dan om de 50 minuten.
const REFRESH_MINUTES: i64 = 50;
/// Meer titels past niet op de grootste kaart.
const KEEP_ITEMS: usize = 8;
const MAX_URL: usize = 2000;
const MAX_NAME: usize = 40;

/// Een stuk uit de feed zoals de kaart het toont.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CardFeedItem {
    pub title: String,
    pub link: String,
    /// UTC, bv. "2026-12-14T09:00:00Z", of None als de feed geen datum gaf.
    pub published: Option<String>,
}

/// Een feed zoals het venster hem krijgt: zonder de link.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CardFeedView {
    pub id: i64,
    pub name: String,
    /// Alleen de naam van de site, bv. "blog.example.com".
    pub host: String,
    pub items: Vec<CardFeedItem>,
    /// True als het laatste ophalen mislukte: de titels zijn dan van eerder.
    pub failed: bool,
}

fn view(store: &Store, row: &CardFeedRow) -> Result<CardFeedView, String> {
    let items = store
        .card_feed_items(row.id)?
        .into_iter()
        .map(|(title, link, published)| CardFeedItem { title, link, published })
        .collect();
    Ok(CardFeedView { id: row.id, name: row.name.clone(), host: news::host(&row.url), items, failed: row.failed })
}

/// Alle feeds met hun bewaarde titels.
pub fn feeds(store: &Store) -> Result<Vec<CardFeedView>, String> {
    store.card_feeds()?.iter().map(|row| view(store, row)).collect()
}

/// Controleert de link, haalt de feed een eerste keer op en bewaart hem.
/// Zo weet de gebruiker meteen of de link werkt, en staat de kaart niet leeg.
pub fn add(store: &mut Store, name: &str, url: &str, now: DateTime<Utc>) -> Result<CardFeedView, String> {
    let url = links::normalize_url(url)?;
    if url.len() > MAX_URL {
        return Err("die link is te lang".to_string());
    }
    let (url, items) = find_feed(&fetch::new_agent(TIMEOUT), &url).ok_or("die link geeft geen feed. Zoek op de site naar RSS")?;
    if url.len() > MAX_URL {
        return Err("die link is te lang".to_string());
    }
    let name = clean_name(name, &url);
    let id = store.add_card_feed(&name, &url)?;
    store.save_card_feed_items(id, &rows(items), &time_text(now))?;
    let row = store.card_feeds()?.into_iter().find(|row| row.id == id).ok_or("feed bewaren mislukte")?;
    view(store, &row)
}

/// Zonder naam: de naam van de site. Te lang: ingekort.
fn clean_name(name: &str, url: &str) -> String {
    let typed = name.trim();
    let chosen = if typed.is_empty() { news::host(url) } else { typed.to_string() };
    chosen.chars().take(MAX_NAME).collect()
}

/// Haalt de feeds `ids` opnieuw op, elk hoogstens om de 50 minuten (met `force` meteen).
/// Alleen de feeds die als kaart op Home staan: het venster geeft die nummers mee.
/// Geeft true als er iets opgehaald werd.
pub fn refresh(store: &mut Store, ids: &[i64], force: bool, now: DateTime<Utc>) -> Result<bool, String> {
    let due: Vec<CardFeedRow> = store
        .card_feeds()?
        .into_iter()
        .filter(|row| ids.contains(&row.id) && (force || !recently(row.checked.as_deref(), now)))
        .collect();
    if due.is_empty() {
        return Ok(false);
    }
    let agent = fetch::new_agent(TIMEOUT);
    let checked = time_text(now);
    for row in &due {
        match fetch_items(&agent, &row.url) {
            Ok(items) => store.save_card_feed_items(row.id, &rows(items), &checked)?,
            Err(_) => store.mark_card_feed_failed(row.id, &checked)?,
        }
    }
    Ok(true)
}

/// De feed achter een link. Is de link een gewone webpagina, dan zoeken we in de kop naar
/// `<link rel="alternate" type="application/rss+xml" href="...">`: zo werkt ook de link van de
/// site zelf. Geeft de link van de feed en de stukken, of None.
fn find_feed(agent: &ureq::Agent, url: &str) -> Option<(String, Vec<FeedItem>)> {
    let text = fetch::fetch_text(agent, url, MAX_FEED_BYTES).ok()?;
    let items = news::parse_feed(&text);
    if !items.is_empty() {
        return Some((url.to_string(), items));
    }
    let feed_url = feed_link(&text, url)?;
    fetch_items(agent, &feed_url).ok().map(|items| (feed_url, items))
}

/// Zoekt in een webpagina de link naar haar RSS- of Atom-feed, als volledige https-link.
fn feed_link(html: &str, page: &str) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    let mut rest = lower.as_str();
    let mut offset = 0;
    while let Some(start) = rest.find("<link") {
        let tag_start = offset + start;
        let tag_end = tag_start + lower[tag_start..].find('>')?;
        let tag = &lower[tag_start..tag_end];
        let feed_type = tag.contains("application/rss+xml") || tag.contains("application/atom+xml");
        if feed_type && tag.contains("alternate") {
            // De href uit de originele tekst: een link kan hoofdletters hebben.
            let href = attribute(&html[tag_start..tag_end], "href")?;
            return resolve(&href, page);
        }
        offset = tag_end;
        rest = &lower[offset..];
    }
    None
}

/// De waarde van een attribuut in een tag, tussen " of '.
fn attribute(tag: &str, name: &str) -> Option<String> {
    let lower = tag.to_ascii_lowercase();
    let at = lower.find(&format!("{name}="))? + name.len() + 1;
    let quote = tag[at..].chars().next().filter(|c| *c == '"' || *c == '\'')?;
    let value = &tag[at + 1..];
    let end = value.find(quote)?;
    Some(value[..end].trim().replace("&amp;", "&"))
}

/// Maakt van een link in een pagina een volledige link. Alleen http en https.
fn resolve(href: &str, page: &str) -> Option<String> {
    let scheme_end = page.find("://")? + 3;
    let host_end = page[scheme_end..].find('/').map_or(page.len(), |at| scheme_end + at);
    let full = if href.starts_with("https://") || href.starts_with("http://") {
        href.to_string()
    } else if let Some(rest) = href.strip_prefix("//") {
        format!("https://{rest}")
    } else if href.starts_with('/') {
        format!("{}{href}", &page[..host_end])
    } else {
        let folder_end = page.rfind('/').filter(|at| *at >= host_end).map_or(page.len(), |at| at);
        format!("{}/{href}", &page[..folder_end])
    };
    links::normalize_url(&full).ok()
}

fn fetch_items(agent: &ureq::Agent, url: &str) -> Result<Vec<FeedItem>, String> {
    let items = news::parse_feed(&fetch::fetch_text(agent, url, MAX_FEED_BYTES)?);
    if items.is_empty() {
        return Err("geen feed".to_string());
    }
    Ok(items)
}

/// De nieuwste stukken eerst, zonder datum achteraan in de volgorde van de feed.
fn rows(mut items: Vec<FeedItem>) -> Vec<FeedItemRow> {
    items.sort_by_key(|item| std::cmp::Reverse(item.published));
    items
        .into_iter()
        .take(KEEP_ITEMS)
        // Alleen webadressen: het venster opent de link in de browser, nooit een ander soort link.
        .map(|item| {
            let link = if item.link.starts_with("https://") || item.link.starts_with("http://") { item.link } else { String::new() };
            (item.title, link, item.published.map(time_text))
        })
        .collect()
}

fn recently(checked: Option<&str>, now: DateTime<Utc>) -> bool {
    let Some(Ok(time)) = checked.map(DateTime::parse_from_rfc3339) else { return false };
    let minutes = now.signed_duration_since(time.with_timezone(&Utc)).num_minutes();
    (0..REFRESH_MINUTES).contains(&minutes)
}

fn time_text(time: DateTime<Utc>) -> String {
    time.format("%Y-%m-%dT%H:%M:%SZ").to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn at(hour: u32, minute: u32) -> DateTime<Utc> {
        Utc.with_ymd_and_hms(2026, 12, 14, hour, minute, 0).unwrap()
    }

    fn item(title: &str, published: Option<DateTime<Utc>>) -> FeedItem {
        FeedItem {
            title: title.to_string(),
            link: format!("https://blog.example.com/{title}"),
            summary: String::new(),
            image: None,
            published,
            words: 0,
        }
    }

    #[test]
    fn a_site_link_leads_to_its_feed() {
        let page = r#"<html><head><LINK rel="stylesheet" href="/x.css">
            <link rel="alternate" type="application/rss+xml" title="Blog" href="/Feed.xml?a=1&amp;b=2"></head></html>"#;
        assert_eq!(feed_link(page, "https://blog.example.com/posts/een").as_deref(), Some("https://blog.example.com/Feed.xml?a=1&b=2"));
        let atom = "<link type='application/atom+xml' rel='alternate' href='atom.xml'>";
        assert_eq!(feed_link(atom, "https://example.com/club/nieuws").as_deref(), Some("https://example.com/club/atom.xml"));
        assert_eq!(feed_link("<link rel=\"alternate\" type=\"application/rss+xml\" href=\"//cdn.example.com/rss\">", "https://example.com").as_deref(), Some("https://cdn.example.com/rss"));
        assert_eq!(feed_link("<p>geen feed</p>", "https://example.com"), None);
        // Een andere soort link (javascript:) wordt gewoon een pad op dezelfde site, nooit iets anders.
        let odd = feed_link("<link rel=\"alternate\" type=\"application/rss+xml\" href=\"javascript:alert(1)\">", "https://example.com").unwrap();
        assert!(odd.starts_with("https://example.com/"));
    }

    #[test]
    fn only_web_links_reach_the_window() {
        let mut odd = item("raar", None);
        odd.link = "file:///C:/geheim.txt".to_string();
        assert_eq!(rows(vec![odd])[0].1, "");
    }

    #[test]
    fn newest_items_first_and_at_most_eight() {
        let mut items: Vec<FeedItem> = (0..10).map(|n| item(&format!("stuk{n}"), Some(at(8, n)))).collect();
        items.push(item("zonder-datum", None));
        let kept = rows(items);
        assert_eq!(kept.len(), KEEP_ITEMS);
        assert_eq!(kept[0].0, "stuk9");
        assert_eq!(kept[0].2.as_deref(), Some("2026-12-14T08:09:00Z"));
    }

    #[test]
    fn a_feed_is_fetched_again_only_after_fifty_minutes() {
        assert!(!recently(None, at(10, 0)));
        assert!(recently(Some("2026-12-14T09:30:00Z"), at(10, 0)));
        assert!(!recently(Some("2026-12-14T09:00:00Z"), at(10, 0)));
        // Een tijd in de toekomst (klok verzet) telt niet als "pas nog".
        assert!(!recently(Some("2026-12-14T11:00:00Z"), at(10, 0)));
    }

    #[test]
    fn the_name_falls_back_to_the_site() {
        assert_eq!(clean_name("  ", "https://www.example.com/feed.xml"), "example.com");
        assert_eq!(clean_name("Blog van de prof", "https://example.com/feed"), "Blog van de prof");
        assert_eq!(clean_name(&"a".repeat(60), "https://example.com").chars().count(), MAX_NAME);
    }

    #[test]
    fn the_window_never_gets_the_link_and_items_are_replaced() {
        let mut store = Store::open_in_memory().unwrap();
        let id = store.add_card_feed("Blog", "https://blog.example.com/feed?token=geheim").unwrap();
        // Dezelfde link nog eens: dezelfde feed, geen dubbel.
        assert_eq!(store.add_card_feed("Blog 2", "https://blog.example.com/feed?token=geheim").unwrap(), id);
        let first = vec![("Een".to_string(), "https://blog.example.com/1".to_string(), None)];
        store.save_card_feed_items(id, &first, "2026-12-14T08:00:00Z").unwrap();
        let second = vec![("Twee".to_string(), "https://blog.example.com/2".to_string(), Some("2026-12-14T09:00:00Z".to_string()))];
        store.save_card_feed_items(id, &second, "2026-12-14T09:00:00Z").unwrap();

        let shown = feeds(&store).unwrap();
        assert_eq!(shown.len(), 1);
        assert_eq!(shown[0].host, "blog.example.com");
        assert_eq!(shown[0].items.len(), 1);
        assert_eq!(shown[0].items[0].title, "Twee");
        assert!(!format!("{shown:?}").contains("token"));

        store.mark_card_feed_failed(id, "2026-12-14T10:00:00Z").unwrap();
        let failed = feeds(&store).unwrap();
        assert!(failed[0].failed);
        assert_eq!(failed[0].items[0].title, "Twee");

        // Weg met de feed: ook de stukken gaan mee (ON DELETE CASCADE).
        store.delete_card_feed(id).unwrap();
        assert!(feeds(&store).unwrap().is_empty());
        assert!(store.card_feed_items(id).unwrap().is_empty());
    }

    #[test]
    fn nothing_is_fetched_for_feeds_that_are_not_on_home() {
        let mut store = Store::open_in_memory().unwrap();
        store.add_card_feed("Blog", "https://blog.example.com/feed").unwrap();
        // Geen enkele kaart op Home: geen verzoek naar buiten.
        assert!(!refresh(&mut store, &[], true, at(10, 0)).unwrap());
    }
}
