//! Nieuws voor de kaart op Start.
//!
//! De gebruiker kiest onderwerpen. Achter elk onderwerp zitten vaste bronnen (RSS of Atom),
//! en hij kan eigen bronnen toevoegen. De app haalt alleen de koppen op: titel, link, een korte
//! samenvatting en het adres van een beeld. Zolang er niets gekozen is, gaat er geen enkel
//! verzoek naar een nieuwssite.
//!
//! Het lezen van de feeds is hier zelf geschreven (geen XML-pakket): feeds in het wild zijn
//! vaak slordig, en een lezer die alleen naar de paar velden zoekt die wij nodig hebben, struikelt
//! daar minder over dan een strenge.

use std::time::Duration;

use chrono::{DateTime, Days, Utc};
use serde::Serialize;

use crate::favicon;
use crate::fetch;
use crate::links;
use crate::store::Store;

/// Een trage nieuwssite mag de rest niet lang ophouden.
const TIMEOUT: Duration = Duration::from_secs(10);
/// De grootste feed uit de lijst is ongeveer 0,9 MB. Meer lezen is niet nodig.
const MAX_FEED_BYTES: u64 = 3 * 1024 * 1024;
/// Zo vaak halen we hoogstens op, ook als de app vaker bijwerkt.
const REFRESH_MINUTES: i64 = 50;
/// Per bron bewaren we alleen de nieuwste stukken.
const MAX_PER_SOURCE: usize = 10;
/// Zoveel items lezen we hoogstens uit een feed (sommige geven er meer dan duizend).
const MAX_PARSED: usize = 60;
/// Ouder nieuws gaat weg.
const KEEP_DAYS: u64 = 30;
/// Na zoveel mislukte bronnen na elkaar is er wellicht geen internet: stop dan met proberen.
const MAX_MISSES: usize = 3;
/// Zoveel stukken krijgt het venster hoogstens.
const MAX_SHOWN: usize = 80;

const MAX_TITLE: usize = 160;
const MAX_SUMMARY: usize = 280;
const MAX_URL: usize = 2000;
/// Vanaf zoveel woorden gaf de feed de hele tekst en kunnen we de leestijd schatten.
const FULL_TEXT_WORDS: usize = 150;
/// Vanaf zoveel woorden noemen we een stuk "diepgang".
const DEEP_WORDS: usize = 600;
/// Leestempo voor de leestijd.
const WORDS_PER_MINUTE: usize = 220;

/// Onderwerp van eigen bronnen, zoals de kaart het toont.
const CUSTOM_TOPIC: &str = "Eigen bron";

/// Een onderwerp dat de gebruiker kan kiezen.
pub struct Topic {
    pub id: &'static str,
    pub label: &'static str,
}

pub static TOPICS: [Topic; 8] = [
    Topic { id: "ai", label: "AI" },
    Topic { id: "security", label: "Security" },
    Topic { id: "dev", label: "Programmeren" },
    Topic { id: "startups", label: "Startups" },
    Topic { id: "science", label: "Wetenschap" },
    Topic { id: "society", label: "Tech en samenleving" },
    Topic { id: "tech-nl", label: "Tech in het Nederlands" },
    Topic { id: "belgie", label: "Belgi\u{eb}" },
];

/// Een vaste bron bij een onderwerp.
struct CatalogSource {
    topic: &'static str,
    name: &'static str,
    url: &'static str,
    /// Brengt deze bron vooral lange stukken? Telt alleen als de feed de tekst zelf niet geeft:
    /// anders beslist het aantal woorden.
    deep: bool,
}

const fn source(topic: &'static str, name: &'static str, url: &'static str, deep: bool) -> CatalogSource {
    CatalogSource { topic, name, url, deep }
}

/// Alle adressen zijn op 2026-12-09 nagekeken: ze gaven toen een feed met items.
static CATALOG: [CatalogSource; 33] = [
    source("ai", "MIT Technology Review", "https://www.technologyreview.com/feed/", true),
    source("ai", "Ars Technica AI", "https://arstechnica.com/ai/feed/", true),
    source("ai", "Wired AI", "https://www.wired.com/feed/tag/ai/latest/rss", true),
    source("ai", "Berkeley AI Research", "https://bair.berkeley.edu/blog/feed.xml", true),
    source("ai", "Google DeepMind", "https://deepmind.google/blog/rss.xml", false),
    source("ai", "The Decoder", "https://the-decoder.com/feed/", false),
    source("ai", "The Verge AI", "https://www.theverge.com/rss/ai-artificial-intelligence/index.xml", false),
    source("ai", "TechCrunch AI", "https://techcrunch.com/category/artificial-intelligence/feed/", false),
    source("security", "Krebs on Security", "https://krebsonsecurity.com/feed/", true),
    source("security", "Schneier on Security", "https://www.schneier.com/feed/atom/", false),
    source("security", "BleepingComputer", "https://www.bleepingcomputer.com/feed/", false),
    source("security", "The Hacker News", "https://feeds.feedburner.com/TheHackersNews", false),
    source("security", "Security.NL", "https://www.security.nl/rss/headlines.xml", false),
    source("dev", "GitHub Blog", "https://github.blog/feed/", true),
    source("dev", "Cloudflare Blog", "https://blog.cloudflare.com/rss/", true),
    source("dev", "Simon Willison", "https://simonwillison.net/atom/everything/", false),
    source("dev", "Stack Overflow Blog", "https://stackoverflow.blog/feed/", false),
    source("dev", "Hacker News", "https://news.ycombinator.com/rss", false),
    source("startups", "Stratechery", "https://stratechery.com/feed/", true),
    source("startups", "Y Combinator", "https://www.ycombinator.com/blog/rss/", true),
    source("startups", "EU-Startups", "https://www.eu-startups.com/feed/", false),
    source("startups", "Tech.eu", "https://tech.eu/feed/", false),
    source("startups", "Sifted", "https://sifted.eu/feed", false),
    source("startups", "TechCrunch Startups", "https://techcrunch.com/category/startups/feed/", false),
    source("science", "Quanta Magazine", "https://www.quantamagazine.org/feed/", true),
    source("science", "Nature", "https://www.nature.com/nature.rss", false),
    source("society", "404 Media", "https://www.404media.co/rss/", true),
    source("society", "Rest of World", "https://restofworld.org/feed/latest/", true),
    source("tech-nl", "Tweakers", "https://tweakers.net/feeds/mixed.xml", false),
    source("tech-nl", "NOS Tech", "https://feeds.nos.nl/nosnieuwstech", false),
    source("tech-nl", "Data News", "https://datanews.knack.be/feed/", false),
    source("belgie", "VRT NWS", "https://www.vrt.be/vrtnws/nl.rss.articles.xml", false),
    source("society", "MIT Technology Review", "https://www.technologyreview.com/feed/", true),
];

/// Een eigen bron van de gebruiker, zoals ze bewaard is.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewsSource {
    pub id: i64,
    pub name: String,
    pub url: String,
    pub deep: bool,
}

/// Een stuk zoals het bewaard wordt en zoals de kaart het krijgt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct NewsItem {
    pub link: String,
    pub source: String,
    /// Het onderwerp in woorden, bv. "AI".
    pub topic: String,
    pub title: String,
    pub summary: String,
    /// Adres van een beeld (altijd https), of None.
    pub image: Option<String>,
    /// UTC, "2026-12-09T19:14:55Z". Als tekst gesorteerd is dat ook op tijd gesorteerd.
    pub published: String,
    /// Geschatte leestijd, alleen als de feed de hele tekst gaf.
    pub minutes: Option<u32>,
    pub deep: bool,
}

/// Een onderwerp voor het venster "Nieuws aanpassen".
#[derive(Debug, Serialize)]
pub struct TopicView {
    pub id: &'static str,
    pub label: &'static str,
    pub chosen: bool,
    pub sources: Vec<&'static str>,
}

/// Een eigen bron voor het venster. Alleen de naam van de site, nooit de hele link:
/// daar kan een sleutel in zitten.
#[derive(Debug, Serialize)]
pub struct SourceView {
    pub id: i64,
    pub name: String,
    pub host: String,
    pub deep: bool,
}

#[derive(Debug, Serialize)]
pub struct NewsSettings {
    pub topics: Vec<TopicView>,
    pub custom: Vec<SourceView>,
    /// Wanneer er het laatst opgehaald is (UTC), of None.
    pub checked: Option<String>,
    /// Bronnen die toen niet antwoordden.
    pub failed: Vec<String>,
}

/// Wat de kaart op Start krijgt.
#[derive(Debug, Serialize)]
pub struct NewsFeed {
    /// De nieuwste stukken eerst.
    pub items: Vec<NewsItem>,
    /// Er is een onderwerp of een eigen bron gekozen. Anders vraagt de kaart om te kiezen.
    pub active: bool,
}

/// Het bewaarde nieuws. Leest alleen de database, er gaat niets naar buiten.
pub fn feed(store: &Store) -> Result<NewsFeed, String> {
    Ok(NewsFeed { items: store.news(MAX_SHOWN)?, active: !active_sources(store)?.is_empty() })
}

/// Wat het venster nodig heeft om onderwerpen en eigen bronnen te tonen.
pub fn settings(store: &Store) -> Result<NewsSettings, String> {
    let chosen = store.news_topics()?;
    let topics = TOPICS
        .iter()
        .map(|topic| TopicView {
            id: topic.id,
            label: topic.label,
            chosen: chosen.iter().any(|id| id == topic.id),
            sources: CATALOG.iter().filter(|entry| entry.topic == topic.id).map(|entry| entry.name).collect(),
        })
        .collect();
    let custom = store
        .news_sources()?
        .into_iter()
        .map(|entry| SourceView { id: entry.id, host: host(&entry.url), name: entry.name, deep: entry.deep })
        .collect();
    Ok(NewsSettings { topics, custom, checked: store.news_checked()?, failed: store.news_failed()? })
}

/// Bewaart de gekozen onderwerpen. Onbekende namen vallen weg.
pub fn set_topics(store: &Store, topics: &[String]) -> Result<(), String> {
    let known: Vec<&str> = TOPICS.iter().map(|topic| topic.id).filter(|id| topics.iter().any(|chosen| chosen == id)).collect();
    store.set_news_topics(&known)
}

/// Controleert en bewaart een eigen bron.
pub fn add_source(store: &Store, name: &str, url: &str, deep: bool) -> Result<(), String> {
    let name = links::clean_name(name).map_err(|_| "geef de bron een korte naam".to_string())?;
    let url = links::normalize_url(url)?;
    if url.len() > MAX_URL {
        return Err("die link is te lang".to_string());
    }
    store.add_news_source(&name, &url, deep)
}

/// Zoekfeed van Google Nieuws, in het Nederlands voor Belgie. Het woord van de gebruiker komt
/// erachter. Google laat deze feed toe "in een persoonlijke feedlezer, voor persoonlijk en
/// niet-commercieel gebruik" (staat in de feed zelf, nagekeken op 2026-12-11): opnieuw
/// bekijken voor de app verkocht wordt.
const SEARCH_FEED: &str = "https://news.google.com/rss/search?hl=nl&gl=BE&ceid=BE:nl&q=";
/// Langer dan dit is geen onderwerp meer maar een zin.
const MAX_TOPIC: usize = 40;

/// Maakt van een los woord ("gezondheid") een eigen bron: de zoekfeed voor dat woord.
/// Zo kan de gebruiker elk onderwerp volgen zonder zelf een feed te zoeken.
pub fn add_topic(store: &Store, word: &str) -> Result<(), String> {
    let topic = clean_topic(word)?;
    store.add_news_source(&capitalized(&topic), &search_url(&topic), false)
}

/// Spaties netjes, niet te lang, en alleen tekens die in een zoekwoord thuishoren.
fn clean_topic(input: &str) -> Result<String, String> {
    let topic = input.split_whitespace().collect::<Vec<&str>>().join(" ");
    if topic.is_empty() {
        return Err("typ een onderwerp, bv. gezondheid".to_string());
    }
    if topic.chars().count() > MAX_TOPIC {
        return Err(format!("een onderwerp mag maximaal {MAX_TOPIC} tekens lang zijn"));
    }
    if !topic.chars().all(|letter| letter.is_alphanumeric() || " -'&+.".contains(letter)) {
        return Err("gebruik alleen letters, cijfers en spaties voor een onderwerp".to_string());
    }
    Ok(topic)
}

fn capitalized(text: &str) -> String {
    let mut letters = text.chars();
    match letters.next() {
        Some(first) => first.to_uppercase().chain(letters).collect(),
        None => String::new(),
    }
}

/// Het adres van de zoekfeed. Alles behalve gewone letters en cijfers wordt %XX, zodat een
/// spatie of een & in het woord het adres niet breekt.
fn search_url(topic: &str) -> String {
    let mut url = String::from(SEARCH_FEED);
    for byte in topic.bytes() {
        if byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'.' {
            url.push(char::from(byte));
        } else {
            url.push_str(&format!("%{byte:02X}"));
        }
    }
    url
}

/// De zoekfeed van een eigen woord geeft geen foto's mee: Google Nieuws stuurt alleen titels.
/// Voor woorden die veel gekozen worden kennen we een gewone feed over hetzelfde onderwerp
/// die wel bij elk stuk een foto geeft. Die komt er vanzelf bij, zodat de kaart een beeld heeft.
/// (woorden, naam van de bron, adres). Alle adressen gaven op 2026-12-12 een feed met foto's.
static PICTURE_FEEDS: [(&[&str], &str, &str); 9] = [
    (&["voetbal"], "HLN Voetbal", "https://www.hln.be/sport/voetbal/rss.xml"),
    (&["voetbal"], "NOS Voetbal", "https://feeds.nos.nl/nosvoetbal"),
    (&["sport"], "NOS Sport", "https://feeds.nos.nl/nossportalgemeen"),
    (&["wielrennen", "koers"], "NOS Wielrennen", "https://feeds.nos.nl/nossportwielrennen"),
    (&["formule 1", "f1"], "NOS Formule 1", "https://feeds.nos.nl/nossportformule1"),
    (&["tennis"], "NOS Tennis", "https://feeds.nos.nl/nossporttennis"),
    (&["politiek"], "NOS Politiek", "https://feeds.nos.nl/nosnieuwspolitiek"),
    (&["economie"], "NOS Economie", "https://feeds.nos.nl/nosnieuwseconomie"),
    (&["buitenland"], "NOS Buitenland", "https://feeds.nos.nl/nosnieuwsbuitenland"),
];

/// De feeds met foto's die bij een eigen bron horen: (naam, adres). Leeg als de bron geen
/// zoekfeed is van een woord uit `PICTURE_FEEDS`.
fn picture_feeds(source_url: &str) -> Vec<(&'static str, &'static str)> {
    PICTURE_FEEDS
        .iter()
        // Het woord staat in het adres zoals de gebruiker het typte: "Voetbal" of "voetbal".
        .filter(|(words, _, _)| words.iter().any(|word| source_url.eq_ignore_ascii_case(&search_url(word))))
        .map(|(_, name, url)| (*name, *url))
        .collect()
}

/// "https://www.example.com/feed?x=1" wordt "example.com".
pub(crate) fn host(url: &str) -> String {
    let root = favicon::site_root(url).unwrap_or_default();
    let host = root.split_once("://").map(|(_, rest)| rest).unwrap_or_default().trim_end_matches('/');
    host.strip_prefix("www.").unwrap_or(host).to_string()
}

/// Een bron die deze ronde opgehaald wordt.
struct ActiveSource {
    name: String,
    url: String,
    topic: String,
    deep: bool,
}

/// De bronnen van de gekozen onderwerpen en de eigen bronnen. Elk adres een keer.
fn active_sources(store: &Store) -> Result<Vec<ActiveSource>, String> {
    let chosen = store.news_topics()?;
    let mut sources: Vec<ActiveSource> = Vec::new();
    for entry in CATALOG.iter().filter(|entry| chosen.iter().any(|id| id == entry.topic)) {
        if sources.iter().any(|known| known.url == entry.url) {
            continue;
        }
        let topic = TOPICS.iter().find(|topic| topic.id == entry.topic).map(|topic| topic.label).unwrap_or_default();
        sources.push(ActiveSource {
            name: entry.name.to_string(),
            url: entry.url.to_string(),
            topic: topic.to_string(),
            deep: entry.deep,
        });
    }
    for entry in store.news_sources()? {
        if sources.iter().any(|known| known.url == entry.url) {
            continue;
        }
        let extra = picture_feeds(&entry.url);
        // De feed met foto's toont het woord van de gebruiker als onderwerp ("Voetbal").
        let word = entry.name.clone();
        sources.push(ActiveSource { name: entry.name, url: entry.url, topic: CUSTOM_TOPIC.to_string(), deep: entry.deep });
        for (name, url) in extra {
            if sources.iter().any(|known| known.url == url || known.name == name) {
                continue;
            }
            sources.push(ActiveSource { name: name.to_string(), url: url.to_string(), topic: word.clone(), deep: false });
        }
    }
    Ok(sources)
}

/// Wat een ronde ophalen deed.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Refresh {
    /// False: er was niets te doen (geen bronnen, of pas nog opgehaald).
    pub fetched: bool,
    pub failed: Vec<String>,
}

/// Haalt het nieuws van alle gekozen bronnen op en bewaart het.
///
/// Zonder `force` hoogstens een keer per 50 minuten. Een bron die mislukt, stopt de andere niet.
pub fn refresh(store: &mut Store, force: bool, now: DateTime<Utc>) -> Result<Refresh, String> {
    let sources = active_sources(store)?;
    // Nieuws van een bron die niet meer gekozen is, gaat meteen weg. Daar is geen internet voor nodig.
    let names: Vec<&str> = sources.iter().map(|entry| entry.name.as_str()).collect();
    store.keep_news_sources(&names)?;
    if sources.is_empty() || (!force && checked_recently(store, now)?) {
        return Ok(Refresh::default());
    }

    let agent = fetch::new_agent(TIMEOUT);
    let cutoff = time_text(now.checked_sub_days(Days::new(KEEP_DAYS)).unwrap_or(now));
    let mut failed = Vec::new();
    let mut misses = 0;
    for entry in &sources {
        if misses >= MAX_MISSES {
            failed.push(entry.name.clone());
            continue;
        }
        let parsed = fetch::fetch_text(&agent, &entry.url, MAX_FEED_BYTES).map(|xml| parse_feed(&xml));
        match parsed {
            Ok(items) if !items.is_empty() => {
                misses = 0;
                let rows: Vec<NewsItem> = rows(items, entry, now).into_iter().filter(|row| row.published >= cutoff).collect();
                store.save_news(&rows)?;
            }
            _ => {
                misses += 1;
                failed.push(entry.name.clone());
            }
        }
    }
    store.prune_news(&cutoff)?;
    store.set_news_checked(&time_text(now), &failed)?;
    Ok(Refresh { fetched: true, failed })
}

fn checked_recently(store: &Store, now: DateTime<Utc>) -> Result<bool, String> {
    let Some(text) = store.news_checked()? else { return Ok(false) };
    let Ok(checked) = DateTime::parse_from_rfc3339(&text) else { return Ok(false) };
    let minutes = now.signed_duration_since(checked.with_timezone(&Utc)).num_minutes();
    // Een tijd in de toekomst (klok verzet) telt niet als "pas nog".
    Ok((0..REFRESH_MINUTES).contains(&minutes))
}

fn time_text(time: DateTime<Utc>) -> String {
    time.format("%Y-%m-%dT%H:%M:%SZ").to_string()
}

/// De nieuwste stukken van een bron, klaar om te bewaren.
fn rows(mut items: Vec<FeedItem>, entry: &ActiveSource, now: DateTime<Utc>) -> Vec<NewsItem> {
    // Zonder datum nemen we het moment van ophalen. Een datum in de toekomst ook: anders blijft
    // zo'n stuk altijd bovenaan staan.
    let when = |item: &FeedItem| item.published.filter(|date| *date <= now).unwrap_or(now);
    items.sort_by_key(|item| std::cmp::Reverse(when(item)));
    items
        .into_iter()
        .take(MAX_PER_SOURCE)
        .map(|item| {
            // Eerst wat het hele item nodig heeft: daarna geven we zijn velden een voor een weg.
            let published = time_text(when(&item));
            let summary = if repeats_title(&item.summary, &item.title) { String::new() } else { item.summary };
            NewsItem {
                published,
                minutes: reading_minutes(item.words),
                deep: is_deep(item.words, entry.deep),
                link: item.link,
                source: entry.name.clone(),
                topic: entry.topic.clone(),
                title: item.title,
                summary,
                image: item.image,
            }
        })
        .collect()
}

/// Een zoekfeed geeft als samenvatting alleen de titel nog eens ("Titel - Krant" en dan
/// "Titel Krant"). Dat twee keer tonen zegt niets: dan liever geen samenvatting.
fn repeats_title(summary: &str, title: &str) -> bool {
    let headline = title.rsplit_once(" - ").map_or(title, |(headline, _)| headline).trim();
    !headline.is_empty() && summary.trim_start().starts_with(headline)
}

/// Met de hele tekst beslist het aantal woorden. Zonder tekst geloven we de bron.
fn is_deep(words: usize, source_deep: bool) -> bool {
    if words == 0 { source_deep } else { words >= DEEP_WORDS }
}

fn reading_minutes(words: usize) -> Option<u32> {
    if words == 0 {
        return None;
    }
    let minutes = (words + WORDS_PER_MINUTE / 2) / WORDS_PER_MINUTE;
    Some(u32::try_from(minutes.max(1)).unwrap_or(u32::MAX))
}

// ---- Een feed lezen ----

/// Een stuk uit een feed, nog zonder bron.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FeedItem {
    pub title: String,
    pub link: String,
    pub summary: String,
    pub image: Option<String>,
    pub published: Option<DateTime<Utc>>,
    /// Aantal woorden van de tekst, of 0 als de feed alleen een korte samenvatting gaf.
    pub words: usize,
}

/// Leest de items uit een RSS- of Atom-feed. Wat niet te lezen is, valt weg.
pub fn parse_feed(xml: &str) -> Vec<FeedItem> {
    let mut items = Vec::new();
    let mut draft: Option<Draft> = None;
    // Het veld van het item dat we nu lezen: de naam van de tag en de tekst tot nu toe.
    let mut field: Option<(String, String)> = None;

    for token in (Scanner { rest: xml }) {
        match token {
            Token::Open { name, attrs, empty } => {
                let name = name.to_ascii_lowercase();
                if draft.is_none() {
                    if name == "item" || name == "entry" {
                        draft = Some(Draft::default());
                        field = None;
                    }
                    continue;
                }
                if let Some(current) = draft.as_mut() {
                    current.read_attributes(&name, attrs);
                }
                if let Some((_, value)) = field.as_mut() {
                    // Een tag binnen een veld is HTML: die blijft staan, zodat we er later
                    // de tekst en het eerste beeld uit kunnen halen.
                    value.push('<');
                    value.push_str(&name);
                    value.push_str(attrs);
                    value.push('>');
                } else if !empty {
                    field = Some((name, String::new()));
                }
            }
            Token::Text { text, raw } => {
                if let Some((_, value)) = field.as_mut() {
                    if raw {
                        value.push_str(text);
                    } else {
                        value.push_str(&decode_entities(text));
                    }
                }
            }
            Token::Close(name) => {
                let name = name.to_ascii_lowercase();
                if name == "item" || name == "entry" {
                    if let Some(item) = draft.take().and_then(Draft::finish) {
                        items.push(item);
                    }
                    field = None;
                } else if field.as_ref().is_some_and(|(open, _)| *open == name) {
                    // Sluiten op naam, niet op diepte: HTML in een veld sluit zijn tags niet altijd.
                    let closed = field.take();
                    if let (Some(current), Some((open, value))) = (draft.as_mut(), closed) {
                        current.set(&open, &value);
                    }
                } else if let Some((_, value)) = field.as_mut() {
                    value.push_str("</");
                    value.push_str(&name);
                    value.push('>');
                }
            }
        }
        if items.len() >= MAX_PARSED {
            break;
        }
    }
    items
}

/// Een item terwijl we het lezen: de ruwe velden.
#[derive(Default)]
struct Draft {
    title: String,
    link: String,
    summary: String,
    content: String,
    image: Option<String>,
    published: Option<String>,
    updated: Option<String>,
}

impl Draft {
    /// Sommige velden staan in attributen: de link bij Atom en het beeld bij bijna iedereen.
    fn read_attributes(&mut self, name: &str, attrs: &str) {
        match name {
            "link" => {
                let Some(href) = attribute(attrs, "href") else { return };
                let rel = attribute(attrs, "rel").unwrap_or_else(|| "alternate".to_string());
                let kind = attribute(attrs, "type").unwrap_or_default();
                if rel == "alternate" && self.link.is_empty() {
                    self.link = href;
                } else if rel == "enclosure" && kind.starts_with("image/") {
                    self.offer_image(&href);
                }
            }
            "enclosure" => {
                let kind = attribute(attrs, "type").unwrap_or_default();
                if kind.starts_with("image/") {
                    self.offer_image(&attribute(attrs, "url").unwrap_or_default());
                }
            }
            "media:content" => {
                let medium = attribute(attrs, "medium").unwrap_or_default();
                let kind = attribute(attrs, "type").unwrap_or_default();
                // Zonder soort is het bijna altijd een beeld. Video en geluid zeggen het erbij.
                if medium == "image" || kind.starts_with("image/") || (medium.is_empty() && kind.is_empty()) {
                    self.offer_image(&attribute(attrs, "url").unwrap_or_default());
                }
            }
            "media:thumbnail" => self.offer_image(&attribute(attrs, "url").unwrap_or_default()),
            _ => {}
        }
    }

    /// Het eerste bruikbare beeld wint: dat is bij de meeste feeds het grootste.
    fn offer_image(&mut self, url: &str) {
        if self.image.is_none() {
            self.image = image_url(url);
        }
    }

    fn set(&mut self, name: &str, value: &str) {
        let value = value.trim();
        if value.is_empty() {
            return;
        }
        match name {
            "title" => self.title = value.to_string(),
            "link" if self.link.is_empty() => self.link = value.to_string(),
            "description" | "summary" => self.summary = value.to_string(),
            "content:encoded" | "content" => self.content = value.to_string(),
            "pubdate" | "published" | "dc:date" => self.published = Some(value.to_string()),
            "updated" => self.updated = Some(value.to_string()),
            _ => {}
        }
    }

    /// Maakt er een net stuk van, of None als de titel of een gewone weblink ontbreekt.
    fn finish(self) -> Option<FeedItem> {
        let Draft { title, link, summary, content, image, published, updated } = self;
        let title = shorten(&html_to_text(&title), MAX_TITLE);
        let link = link.trim().to_string();
        let lower = link.to_ascii_lowercase();
        let web_link = lower.starts_with("https://") || lower.starts_with("http://");
        if title.is_empty() || !web_link || link.len() > MAX_URL || link.contains(char::is_whitespace) {
            return None;
        }

        let body = html_to_text(if content.is_empty() { &summary } else { &content });
        let count = body.split_whitespace().count();
        let words = if count >= FULL_TEXT_WORDS { count } else { 0 };
        let teaser = if summary.is_empty() { body } else { html_to_text(&summary) };
        let image = image.or_else(|| first_image(&content)).or_else(|| first_image(&summary));
        let published = [published, updated].into_iter().flatten().find_map(|text| parse_date(&text));

        Some(FeedItem { title, link, summary: shorten(&without_footer(&teaser), MAX_SUMMARY), image, published, words })
    }
}

/// RSS gebruikt de datum van e-mail ("Wed, 09 Dec 2026 19:14:55 +0000"), Atom die van ISO.
fn parse_date(text: &str) -> Option<DateTime<Utc>> {
    let text = text.trim();
    DateTime::parse_from_rfc3339(text)
        .or_else(|_| DateTime::parse_from_rfc2822(text))
        .ok()
        .map(|date| date.with_timezone(&Utc))
}

/// Alleen https: het venster laadt het beeld zelf en laat niets anders toe.
fn image_url(url: &str) -> Option<String> {
    let url = url.trim();
    let safe = !url.contains(|c: char| c.is_whitespace() || c == '"' || c == '<' || c == '>');
    if url.len() > MAX_URL || !safe || !url.to_ascii_lowercase().starts_with("https://") {
        return None;
    }
    Some(url.to_string())
}

/// Het eerste beeld in een stuk HTML. Beeldjes van 1 pixel (tellers) slaan we over.
fn first_image(html: &str) -> Option<String> {
    // Zelfde lengte als het origineel, dus de posities kloppen in beide.
    let lower = html.to_ascii_lowercase();
    let mut start = 0;
    while let Some(offset) = lower[start..].find("<img") {
        let attrs_start = start + offset + "<img".len();
        let attrs_end = tag_end(&html[attrs_start..]).map_or(html.len(), |end| attrs_start + end);
        let attrs = &html[attrs_start..attrs_end];
        start = attrs_end;

        let tiny = ["width", "height"].iter().any(|side| attribute(attrs, side).is_some_and(|size| size.trim() == "1"));
        if tiny {
            continue;
        }
        if let Some(url) = attribute(attrs, "src").and_then(|src| image_url(&src)) {
            return Some(url);
        }
    }
    None
}

/// WordPress plakt achter elke samenvatting "The post ... appeared first on ...". Dat hoort er niet bij.
fn without_footer(text: &str) -> String {
    match text.rfind("The post ") {
        Some(start) if text[start..].contains(" appeared first on ") => text[..start].trim_end().to_string(),
        _ => text.to_string(),
    }
}

/// Kort een tekst in op een woordgrens.
fn shorten(text: &str, max_chars: usize) -> String {
    if text.chars().count() <= max_chars {
        return text.to_string();
    }
    let cut: String = text.chars().take(max_chars).collect();
    let cut = match cut.rfind(' ') {
        Some(space) if space > cut.len() / 2 => &cut[..space],
        _ => cut.as_str(),
    };
    format!("{}\u{2026}", cut.trim_end_matches([',', '.', ';', ':', ' ']))
}

/// Tags die een nieuwe regel beginnen: daar hoort een spatie in de platte tekst.
const BLOCK_TAGS: [&str; 14] = ["p", "br", "div", "li", "ul", "ol", "h1", "h2", "h3", "h4", "figure", "figcaption", "blockquote", "td"];

/// Maakt van HTML gewone tekst op een regel: tags weg, entiteiten vertaald.
fn html_to_text(html: &str) -> String {
    let mut plain = String::with_capacity(html.len());
    let mut rest = html;
    while let Some(start) = rest.find('<') {
        plain.push_str(&rest[..start]);
        let tail = &rest[start + 1..];
        let looks_like_tag = tail.starts_with(|c: char| c.is_ascii_alphabetic() || c == '/' || c == '!');
        match tail.find('>') {
            Some(end) if looks_like_tag => {
                let name: String = tail[..end].trim_start_matches('/').chars().take_while(char::is_ascii_alphanumeric).collect();
                if BLOCK_TAGS.contains(&name.to_ascii_lowercase().as_str()) {
                    plain.push(' ');
                }
                rest = &tail[end + 1..];
            }
            _ => {
                // Een los "<" in gewone tekst, bv. "a < b".
                plain.push('<');
                rest = tail;
            }
        }
    }
    plain.push_str(rest);
    decode_entities(&plain).split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Vertaalt "&amp;", "&#8217;" en de andere entiteiten die in feeds voorkomen.
fn decode_entities(text: &str) -> String {
    if !text.contains('&') {
        return text.to_string();
    }
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find('&') {
        out.push_str(&rest[..start]);
        let tail = &rest[start + 1..];
        // Een entiteit is kort en eindigt op ";". Anders is het een gewone "&".
        let end = tail.char_indices().take(10).find(|(_, c)| *c == ';').map(|(index, _)| index);
        match end.and_then(|end| entity(&tail[..end]).map(|decoded| (end, decoded))) {
            Some((end, decoded)) => {
                out.push(decoded);
                rest = &tail[end + 1..];
            }
            None => {
                out.push('&');
                rest = tail;
            }
        }
    }
    out.push_str(rest);
    out
}

fn entity(name: &str) -> Option<char> {
    if let Some(number) = name.strip_prefix('#') {
        let code = match number.strip_prefix(['x', 'X']) {
            Some(hex) => u32::from_str_radix(hex, 16).ok()?,
            None => number.parse().ok()?,
        };
        return char::from_u32(code);
    }
    Some(match name {
        "amp" => '&',
        "lt" => '<',
        "gt" => '>',
        "quot" => '"',
        "apos" => '\'',
        "nbsp" => ' ',
        "lsquo" => '\u{2018}',
        "rsquo" => '\u{2019}',
        "ldquo" => '\u{201c}',
        "rdquo" => '\u{201d}',
        "ndash" => '\u{2013}',
        "mdash" => '\u{2014}',
        "hellip" => '\u{2026}',
        "euro" => '\u{20ac}',
        "eacute" => '\u{e9}',
        "egrave" => '\u{e8}',
        "euml" => '\u{eb}',
        "iuml" => '\u{ef}',
        "ouml" => '\u{f6}',
        "uuml" => '\u{fc}',
        "agrave" => '\u{e0}',
        "ccedil" => '\u{e7}',
        _ => return None,
    })
}

/// De waarde van een attribuut uit het stuk na de naam van de tag, bv. ` href="..." rel="self"`.
fn attribute(attrs: &str, wanted: &str) -> Option<String> {
    let mut rest = attrs;
    loop {
        let equals = rest.find('=')?;
        // Voor de "=" kunnen ook attributen zonder waarde staan: het laatste woord is de naam.
        let name = rest[..equals].split_whitespace().next_back().unwrap_or_default();
        let after = rest[equals + 1..].trim_start();
        let quote = after.chars().next()?;
        let (value, next) = if quote == '"' || quote == '\'' {
            let body = &after[1..];
            let end = body.find(quote)?;
            (&body[..end], &body[end + 1..])
        } else {
            let end = after.find(char::is_whitespace).unwrap_or(after.len());
            (&after[..end], &after[end..])
        };
        if name.eq_ignore_ascii_case(wanted) {
            return Some(decode_entities(value));
        }
        rest = next;
    }
}

/// Een stukje van de feed: een tag die opent, een tag die sluit, of tekst.
enum Token<'a> {
    Open { name: &'a str, attrs: &'a str, empty: bool },
    Close(&'a str),
    /// `raw`: uit een CDATA-blok, dus letterlijk te nemen (geen entiteiten).
    Text { text: &'a str, raw: bool },
}

/// Loopt door de feed en geeft de stukjes een voor een. Commentaar en de regels
/// bovenaan (`<?xml ...?>`, `<!DOCTYPE ...>`) slaat hij over.
struct Scanner<'a> {
    rest: &'a str,
}

impl<'a> Iterator for Scanner<'a> {
    type Item = Token<'a>;

    fn next(&mut self) -> Option<Token<'a>> {
        loop {
            let rest = self.rest;
            if rest.is_empty() {
                return None;
            }
            if let Some(after) = rest.strip_prefix("<![CDATA[") {
                let end = after.find("]]>").unwrap_or(after.len());
                self.rest = after.get(end + 3..).unwrap_or_default();
                return Some(Token::Text { text: &after[..end], raw: true });
            }
            if let Some(after) = rest.strip_prefix("<!--") {
                self.rest = skip_past(after, "-->");
                continue;
            }
            if let Some(after) = rest.strip_prefix("<?") {
                self.rest = skip_past(after, "?>");
                continue;
            }
            if let Some(after) = rest.strip_prefix("<!") {
                self.rest = skip_past(after, ">");
                continue;
            }
            if let Some(after) = rest.strip_prefix("</") {
                let end = after.find('>').unwrap_or(after.len());
                self.rest = after.get(end + 1..).unwrap_or_default();
                return Some(Token::Close(after[..end].trim()));
            }
            if let Some(after) = rest.strip_prefix('<') {
                // Een tag die nooit sluit: de feed is afgebroken, we stoppen.
                let Some(end) = tag_end(after) else {
                    self.rest = "";
                    return None;
                };
                self.rest = &after[end + 1..];
                let inner = &after[..end];
                let empty = inner.ends_with('/');
                let inner = inner.trim_end_matches('/');
                let split = inner.find(char::is_whitespace).unwrap_or(inner.len());
                let (name, attrs) = inner.split_at(split);
                if name.is_empty() {
                    continue;
                }
                return Some(Token::Open { name, attrs, empty });
            }
            let end = rest.find('<').unwrap_or(rest.len());
            self.rest = &rest[end..];
            return Some(Token::Text { text: &rest[..end], raw: false });
        }
    }
}

fn skip_past<'a>(text: &'a str, end: &str) -> &'a str {
    match text.find(end) {
        Some(index) => &text[index + end.len()..],
        None => "",
    }
}

/// Waar de tag eindigt: de eerste ">" die niet tussen aanhalingstekens staat.
fn tag_end(text: &str) -> Option<usize> {
    let mut quote: Option<u8> = None;
    for (index, byte) in text.bytes().enumerate() {
        match quote {
            Some(open) if byte == open => quote = None,
            Some(_) => {}
            None if byte == b'"' || byte == b'\'' => quote = Some(byte),
            None if byte == b'>' => return Some(index),
            None => {}
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    const RSS: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:media="http://search.yahoo.com/mrss/">
<channel>
  <title>Voorbeeldblad</title>
  <link>https://voorbeeld.example.com/</link>
  <!-- een item met alles erop en eraan -->
  <item>
    <title><![CDATA[Kleine modellen op je laptop & wat ze kunnen]]></title>
    <link>https://voorbeeld.example.com/kleine-modellen</link>
    <dc:creator><![CDATA[Een Schrijver]]></dc:creator>
    <pubDate>Wed, 09 Dec 2026 19:14:55 +0100</pubDate>
    <description><![CDATA[<p>Een <b>lang</b> stuk over modellen zonder cloud.</p> <p>The post Kleine modellen appeared first on Voorbeeldblad.</p>]]></description>
    <media:content url="https://img.example.com/a.jpg?w=800&amp;h=450" type="image/jpeg" medium="image" width="800" height="450">
      <media:credit>Fotograaf</media:credit>
    </media:content>
  </item>
  <item>
    <title>Tweede &amp; laatste stuk</title>
    <link>https://voorbeeld.example.com/tweede</link>
    <description>Korte tekst met &lt;em&gt;nadruk&lt;/em&gt; en een apostrof: &#8217;t is waar.</description>
    <enclosure url="https://img.example.com/b.png" type="image/png" length="0"/>
    <pubDate>Tue, 8 Dec 2026 08:00:00 GMT</pubDate>
  </item>
  <item>
    <title>Zonder gewone link</title>
    <link>javascript:alert(1)</link>
  </item>
</channel>
</rss>"#;

    const ATOM: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Voorbeeldblog</title>
  <link href="https://blog.example.com/" rel="alternate"/>
  <entry>
    <title type="html"><![CDATA[Een bericht in Atom]]></title>
    <link href="https://blog.example.com/feed/1" rel="self" type="application/atom+xml"></link>
    <link href="https://blog.example.com/bericht" rel="alternate" type="text/html"></link>
    <link href="https://img.example.com/c.jpg" rel="enclosure" type="image/jpeg"></link>
    <published>2026-12-09T05:52:48+00:00</published>
    <updated>2026-12-09T09:00:00+00:00</updated>
    <summary type="html">&lt;p&gt;Samenvatting.&lt;/p&gt;</summary>
    <content type="html"><![CDATA[<figure><img alt="" width="1" height="1" src="https://teller.example.com/p.gif"><img alt="x" src="https://img.example.com/d.jpg"></figure><p>Tekst.</p>]]></content>
  </entry>
</feed>"#;

    #[test]
    fn rss_items_are_read() {
        let items = parse_feed(RSS);
        assert_eq!(items.len(), 2, "het item zonder weblink valt weg");

        let first = &items[0];
        assert_eq!(first.title, "Kleine modellen op je laptop & wat ze kunnen");
        assert_eq!(first.link, "https://voorbeeld.example.com/kleine-modellen");
        assert_eq!(first.summary, "Een lang stuk over modellen zonder cloud.");
        assert_eq!(first.image.as_deref(), Some("https://img.example.com/a.jpg?w=800&h=450"));
        assert_eq!(first.published, Some(Utc.with_ymd_and_hms(2026, 12, 9, 18, 14, 55).unwrap()));
        assert_eq!(first.words, 0, "een korte samenvatting is geen hele tekst");

        let second = &items[1];
        assert_eq!(second.title, "Tweede & laatste stuk");
        assert_eq!(second.summary, "Korte tekst met nadruk en een apostrof: \u{2019}t is waar.");
        assert_eq!(second.image.as_deref(), Some("https://img.example.com/b.png"));
        assert_eq!(second.published, Some(Utc.with_ymd_and_hms(2026, 12, 8, 8, 0, 0).unwrap()));
    }

    #[test]
    fn atom_entries_are_read() {
        let items = parse_feed(ATOM);
        assert_eq!(items.len(), 1);
        let entry = &items[0];
        assert_eq!(entry.title, "Een bericht in Atom");
        assert_eq!(entry.link, "https://blog.example.com/bericht", "de link naar de feed zelf telt niet");
        assert_eq!(entry.summary, "Samenvatting.");
        assert_eq!(entry.image.as_deref(), Some("https://img.example.com/c.jpg"));
        assert_eq!(entry.published, Some(Utc.with_ymd_and_hms(2026, 12, 9, 5, 52, 48).unwrap()));
    }

    #[test]
    fn image_comes_from_the_text_when_the_feed_names_none() {
        let html = r#"<p>Intro</p><img width="1" height="1" src="https://teller.example.com/p.gif"/><img class="groot" src='https://img.example.com/d.jpg' />"#;
        assert_eq!(first_image(html).as_deref(), Some("https://img.example.com/d.jpg"));
        assert_eq!(first_image(r#"<img src="http://img.example.com/onveilig.jpg">"#), None, "alleen https");
        assert_eq!(first_image("geen beeld"), None);
    }

    #[test]
    fn long_text_counts_as_depth_and_gets_a_reading_time() {
        let long = "woord ".repeat(880);
        let xml = format!(
            "<rss><channel><item><title>Lang</title><link>https://a.example.com/1</link>\
             <description>Kort.</description><content:encoded><![CDATA[<p>{long}</p>]]></content:encoded></item></channel></rss>"
        );
        let items = parse_feed(&xml);
        assert_eq!(items[0].words, 880);
        assert_eq!(items[0].summary, "Kort.");
        assert_eq!(reading_minutes(880), Some(4));
        assert!(is_deep(880, false), "de woorden beslissen, ook bij een bron van korte berichten");
        assert!(!is_deep(300, true));
        assert!(is_deep(0, true), "zonder tekst geloven we de bron");
        assert_eq!(reading_minutes(0), None);
    }

    #[test]
    fn sloppy_feeds_do_not_break_the_reader() {
        // HTML zonder CDATA met een tag die niet sluit, en een feed die midden in een tag stopt.
        let xml = "<rss><channel><item><title>Een</title><link>https://a.example.com/1</link>\
                   <description>Regel een<br>regel twee</description></item>\
                   <item><title>Twee</title><link>https://a.example.com/2</link></item>\
                   <item><title>Drie</title><link>https://a.example.com/3</li";
        let items = parse_feed(xml);
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].summary, "Regel een regel twee");
        assert_eq!(items[1].title, "Twee");
        assert!(parse_feed("").is_empty());
        assert!(parse_feed("<html><body>Geen feed</body></html>").is_empty());
    }

    #[test]
    fn text_helpers_clean_up() {
        assert_eq!(html_to_text("<p>Een&nbsp;twee</p><p>drie <a href=\"x\">vier</a>.</p>"), "Een twee drie vier.");
        assert_eq!(html_to_text("a < b &amp; c &onbekend; d"), "a < b & c &onbekend; d");
        assert_eq!(decode_entities("&#x41;&#66;&quot;"), "AB\"");
        assert_eq!(shorten("een twee drie vier vijf", 14), "een twee drie\u{2026}");
        assert_eq!(shorten("kort", 14), "kort");
        assert_eq!(without_footer("Tekst. The post X appeared first on Y."), "Tekst.");
        assert_eq!(attribute(r#" async data-x="1" SRC='a.png' "#, "src").as_deref(), Some("a.png"));
        assert_eq!(attribute(" width=40 height=30", "height").as_deref(), Some("30"));
        assert_eq!(attribute(" alt", "src"), None);
        assert_eq!(host("https://www.example.com/feed?sleutel=geheim"), "example.com");
    }

    #[test]
    fn a_search_word_brings_a_feed_with_pictures() {
        let store = Store::open_in_memory().unwrap();
        add_topic(&store, "Voetbal").unwrap();
        add_topic(&store, "gezondheid").unwrap();
        let sources = active_sources(&store).unwrap();
        let names: Vec<&str> = sources.iter().map(|entry| entry.name.as_str()).collect();
        assert_eq!(names, vec!["Voetbal", "HLN Voetbal", "NOS Voetbal", "Gezondheid"]);
        // De extra bron hoort bij het woord van de gebruiker, niet bij "Eigen bron".
        assert_eq!(sources[1].topic, "Voetbal");
        assert_eq!(sources[0].topic, CUSTOM_TOPIC);

        // Een woord met een spatie, zoals het in het adres staat.
        assert_eq!(picture_feeds(&search_url("Formule 1")), vec![("NOS Formule 1", "https://feeds.nos.nl/nossportformule1")]);
        // Een gewone eigen feed krijgt niets extra.
        assert!(picture_feeds("https://www.example.com/feed.xml").is_empty());
        for (words, name, url) in &PICTURE_FEEDS {
            assert!(url.starts_with("https://") && !words.is_empty(), "{name}");
            assert!(words.iter().all(|word| *word == word.to_lowercase()), "{name}");
        }
    }

    #[test]
    fn every_catalog_source_has_a_known_topic_and_a_safe_address() {
        for entry in &CATALOG {
            assert!(TOPICS.iter().any(|topic| topic.id == entry.topic), "onbekend onderwerp bij {}", entry.name);
            assert!(entry.url.starts_with("https://"), "{} moet https zijn", entry.name);
        }
        for topic in &TOPICS {
            assert!(CATALOG.iter().any(|entry| entry.topic == topic.id), "geen bron voor {}", topic.label);
        }
    }

    fn feed_item(link: &str, published: Option<DateTime<Utc>>) -> FeedItem {
        FeedItem { title: "Titel".to_string(), link: link.to_string(), summary: String::new(), image: None, published, words: 0 }
    }

    #[test]
    fn rows_take_the_newest_and_never_a_future_date() {
        let now = Utc.with_ymd_and_hms(2026, 12, 9, 12, 0, 0).unwrap();
        let entry = ActiveSource { name: "Bron".to_string(), url: "https://a.example.com/feed".to_string(), topic: "AI".to_string(), deep: true };
        let mut items: Vec<FeedItem> = (1..=12)
            .map(|day| feed_item(&format!("https://a.example.com/{day}"), Some(Utc.with_ymd_and_hms(2026, 11, day, 9, 0, 0).unwrap())))
            .collect();
        items.push(feed_item("https://a.example.com/toekomst", Some(Utc.with_ymd_and_hms(2027, 1, 1, 0, 0, 0).unwrap())));
        items.push(feed_item("https://a.example.com/zonder", None));

        let rows = rows(items, &entry, now);
        assert_eq!(rows.len(), MAX_PER_SOURCE);
        assert!(rows.iter().all(|row| row.published.as_str() <= "2026-12-09T12:00:00Z"));
        assert_eq!(rows[2].link, "https://a.example.com/12", "na de twee van 'nu' komt het nieuwste met een datum");
        assert!(rows.iter().all(|row| row.deep && row.source == "Bron" && row.topic == "AI"));
    }

    #[test]
    fn a_summary_that_only_repeats_the_title_is_dropped() {
        assert!(repeats_title("Nieuw museum opent  De Krant", "Nieuw museum opent - De Krant"));
        assert!(repeats_title("Nieuw museum opent", "Nieuw museum opent"));
        assert!(!repeats_title("Het museum toont oude toestellen.", "Nieuw museum opent - De Krant"));
        assert!(!repeats_title("iets", ""));
    }

    #[test]
    fn a_typed_topic_becomes_a_search_feed() {
        assert_eq!(clean_topic("  machine   learning ").unwrap(), "machine learning");
        assert!(clean_topic("   ").is_err());
        assert!(clean_topic(&"x".repeat(MAX_TOPIC + 1)).is_err());
        assert!(clean_topic("a/b?c=d").is_err(), "geen tekens die een adres kunnen veranderen");
        assert_eq!(capitalized("gezondheid"), "Gezondheid");
        assert_eq!(capitalized("\u{e9}\u{e9}n"), "\u{c9}\u{e9}n");
        assert_eq!(search_url("AI & zorg"), format!("{SEARCH_FEED}AI%20%26%20zorg"));
        assert_eq!(search_url("belgi\u{eb}"), format!("{SEARCH_FEED}belgi%C3%AB"));

        let store = Store::open_in_memory().unwrap();
        add_topic(&store, "gezondheid").unwrap();
        let sources = store.news_sources().unwrap();
        assert_eq!(sources[0].name, "Gezondheid");
        assert_eq!(sources[0].url, format!("{SEARCH_FEED}gezondheid"));
        assert!(add_topic(&store, "gezondheid").is_err(), "hetzelfde onderwerp geen twee keer");
    }

    #[test]
    fn topics_and_own_sources_decide_what_is_fetched() {
        let store = Store::open_in_memory().unwrap();
        assert!(active_sources(&store).unwrap().is_empty(), "zonder keuze gaat er niets naar buiten");

        set_topics(&store, &["security".to_string(), "bestaat-niet".to_string()]).unwrap();
        assert_eq!(store.news_topics().unwrap(), vec!["security".to_string()]);
        add_source(&store, "Mijn blog", "blog.example.com/feed.xml", true).unwrap();
        assert!(add_source(&store, " ", "blog.example.com/feed", false).is_err());
        assert!(add_source(&store, "Fout", "ftp://blog.example.com/feed", false).is_err());

        let sources = active_sources(&store).unwrap();
        assert!(sources.iter().any(|entry| entry.name == "Krebs on Security" && entry.topic == "Security"));
        assert!(sources.iter().any(|entry| entry.url == "https://blog.example.com/feed.xml" && entry.topic == CUSTOM_TOPIC));
        assert!(!sources.iter().any(|entry| entry.name == "Tweakers"));

        let view = settings(&store).unwrap();
        assert!(view.topics.iter().any(|topic| topic.id == "security" && topic.chosen && topic.sources.contains(&"Krebs on Security")));
        assert_eq!(view.custom[0].host, "blog.example.com");
    }

    #[test]
    fn nothing_is_fetched_without_sources_or_right_after_a_round() {
        let mut store = Store::open_in_memory().unwrap();
        let now = Utc.with_ymd_and_hms(2026, 12, 9, 12, 0, 0).unwrap();
        assert_eq!(refresh(&mut store, true, now).unwrap(), Refresh::default());

        set_topics(&store, &["ai".to_string()]).unwrap();
        store.set_news_checked("2026-12-09T11:30:00Z", &[]).unwrap();
        assert!(checked_recently(&store, now).unwrap());
        assert_eq!(refresh(&mut store, false, now).unwrap(), Refresh::default(), "pas nog opgehaald: geen verzoeken");
        store.set_news_checked("2026-12-09T10:00:00Z", &[]).unwrap();
        assert!(!checked_recently(&store, now).unwrap());
    }
}
