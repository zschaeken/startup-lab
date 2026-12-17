//! Lokale SQLite-database met de gesyncte events en de status per bron.
//!
//! De app leest altijd hieruit, nooit rechtstreeks van internet. Zo werkt hij offline.

use std::collections::HashMap;
use std::fs;
use std::path::Path;

use chrono::{Days, NaiveDate, Utc};
use rusqlite::{Connection, OptionalExtension, params};

use crate::activities::{self, ActivityKind, PlannedActivity, Template, TemplateInput};
use crate::appearance::{Accent, Appearance, BackgroundMode, PhotoStyle, TextSize, Theme};
use crate::colors;
use crate::favicon::Icon;
use crate::cards;
use crate::links::{self, Link};
use crate::model::{Event, EventTime};
use crate::news::{NewsItem, NewsSource};
use crate::phone::{PhoneRow, RecentCommand};
use crate::feeds::{self, Feed};
use crate::settings::{FeedKind, FeedSettings};

/// Verhoog dit bij elke wijziging aan de tabellen en voeg een migratiestap toe.
pub const SCHEMA_VERSION: i32 = 15;

const SCHEMA_V1: &str = "
CREATE TABLE sources (
    name         TEXT PRIMARY KEY,
    kind         TEXT NOT NULL,
    last_attempt TEXT,
    last_success TEXT,
    last_error   TEXT,
    event_count  INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE events (
    source      TEXT NOT NULL REFERENCES sources(name) ON DELETE CASCADE,
    key         TEXT NOT NULL,
    title       TEXT NOT NULL,
    description TEXT,
    location    TEXT,
    url         TEXT,
    all_day     INTEGER NOT NULL,
    start_at    TEXT NOT NULL,
    end_at      TEXT NOT NULL,
    PRIMARY KEY (source, key)
);
CREATE INDEX events_by_start ON events(start_at);
";

/// Versie 2: gegevens die de gebruiker zelf maakt. Die staan los van de events,
/// zodat een sync (die alle events van een bron vervangt) ze nooit wist.
const SCHEMA_V2: &str = "
CREATE TABLE course_colors (
    course TEXT PRIMARY KEY,
    color  TEXT NOT NULL
);
CREATE TABLE links (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    url        TEXT NOT NULL,
    grp        TEXT NOT NULL,
    favorite   INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
";

/// Versie 3: eigen activiteiten en hun templates (MVP stap 7).
/// Een activiteit bewaart zijn eigen titel, locatie en uren. Zo verandert een
/// aangepast template nooit iets aan activiteiten die al voorbij zijn.
const SCHEMA_V3: &str = "
CREATE TABLE templates (
    id            INTEGER PRIMARY KEY,
    kind          TEXT NOT NULL,
    name          TEXT NOT NULL,
    location      TEXT,
    start_time    TEXT,
    end_time      TEXT,
    break_minutes INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL
);
CREATE TABLE activities (
    id          INTEGER PRIMARY KEY,
    template_id INTEGER REFERENCES templates(id) ON DELETE SET NULL,
    series      INTEGER,
    kind        TEXT NOT NULL,
    title       TEXT NOT NULL,
    description TEXT,
    location    TEXT,
    all_day     INTEGER NOT NULL,
    start_at    TEXT NOT NULL,
    end_at      TEXT NOT NULL,
    created_at  TEXT NOT NULL
);
CREATE INDEX activities_by_start ON activities(start_at);
";

/// Versie 4: welk event voorrang krijgt als twee events overlappen.
/// `item` is een sleutel van `feed_item_key` of `activity_item_key`. Ook dit staat los
/// van de events, zodat een sync de keuze niet wist.
const SCHEMA_V4: &str = "
CREATE TABLE priorities (
    item       TEXT PRIMARY KEY,
    created_at TEXT NOT NULL
);
";

/// Versie 5: events die niet doorgaan, maar nog wel in de feed staan
/// (een les die geschrapt is terwijl Outlook hem nog toont). Zelfde sleutels als bij de voorrang.
const SCHEMA_V5: &str = "
CREATE TABLE cancellations (
    item       TEXT PRIMARY KEY,
    created_at TEXT NOT NULL
);
";

/// Versie 6: keuzes van de gebruiker in Instellingen (achtergrond, leesbaarheid).
/// Sleutel en waarde als tekst, zodat een nieuwe instelling geen nieuwe tabel nodig heeft.
const SCHEMA_V6: &str = "
CREATE TABLE preferences (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
";

/// Versie 7: logo (favicon) per link. icon_checked onthoudt wanneer we het geprobeerd
/// hebben, zodat een site zonder logo niet bij elke start opnieuw gevraagd wordt.
const SCHEMA_V7: &str = "
ALTER TABLE links ADD COLUMN icon BLOB;
ALTER TABLE links ADD COLUMN icon_type TEXT;
ALTER TABLE links ADD COLUMN icon_checked TEXT;
";

/// Versie 8: de agenda-links zelf (beslissing 0007). Stonden eerst in settings.toml.
/// De naam is ook de sleutel in `sources` en `events`, daarom uniek.
const SCHEMA_V8: &str = "
CREATE TABLE feeds (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL UNIQUE,
    kind       TEXT NOT NULL,
    url        TEXT NOT NULL,
    created_at TEXT NOT NULL
);
";

/// Versie 9: slepen en de prullenbak in de agenda.
/// Een eigen activiteit die je weghaalt krijgt `deleted_at` en blijft zo lang staan.
/// Een gesynct event kunnen we niet aanpassen: de volgende keer bijwerken zet het terug.
/// Daarom bewaren we apart wat de gebruiker ermee deed: `moves` (ander uur) en `hidden`
/// (weggehaald). `original_start` is het uur van de bron toen je het verplaatste: zet de
/// bron het event zelf op een ander uur, dan geldt jouw verplaatsing niet meer.
const SCHEMA_V9: &str = "
ALTER TABLE activities ADD COLUMN deleted_at TEXT;
CREATE TABLE moves (
    item           TEXT PRIMARY KEY,
    original_start TEXT NOT NULL,
    start_at       TEXT NOT NULL,
    end_at         TEXT NOT NULL,
    created_at     TEXT NOT NULL
);
CREATE TABLE hidden (
    item       TEXT PRIMARY KEY,
    source     TEXT NOT NULL,
    title      TEXT NOT NULL,
    start_at   TEXT NOT NULL,
    end_at     TEXT NOT NULL,
    deleted_at TEXT NOT NULL
);
";

/// Nieuws voor de kaart op Start: eigen bronnen van de gebruiker en de opgehaalde stukken.
/// De gekozen onderwerpen staan in `preferences`. De link van een stuk is zijn sleutel:
/// een stuk dat we al hebben wordt bijgewerkt en houdt zijn eerste datum.
const SCHEMA_V10: &str = "
CREATE TABLE news_sources (
    id   INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    url  TEXT NOT NULL UNIQUE,
    deep INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE news_items (
    link       TEXT PRIMARY KEY,
    source     TEXT NOT NULL,
    topic      TEXT NOT NULL,
    title      TEXT NOT NULL,
    summary    TEXT NOT NULL,
    image      TEXT,
    published  TEXT NOT NULL,
    minutes    INTEGER,
    deep       INTEGER NOT NULL,
    fetched_at TEXT NOT NULL
);
";

/// Versie 11: geen nieuwe tabel. Links naar SharePoint kregen het logo van de aanmeldpagina
/// van Microsoft, of geen. `favicon.rs` kent nu het echte logo: een keer opnieuw proberen.
const SCHEMA_V11: &str = "
UPDATE links SET icon_checked = NULL WHERE url LIKE '%.sharepoint.com%';
";

/// Versie 12: geen nieuwe tabel. `favicon.rs` kent nu het logo van Outlook, OneDrive, Gmail en
/// andere sites achter een aanmeldpagina, en neemt nooit meer het logo van de aanmeldpagina
/// van Microsoft of Google. Alle logo's een keer opnieuw proberen. Lukt dat niet (geen
/// internet), dan blijft het oude logo staan: zie `set_link_icon`.
const SCHEMA_V12: &str = "
UPDATE links SET icon_checked = NULL;
";

/// Versie 13: kaarten op Home die een eigen feed volgen (`cardfeed.rs`). De link staat alleen
/// hier: het venster krijgt de naam van de site, nooit de link zelf.
// IF NOT EXISTS: een stap die twee keer loopt (een oude test zet de versie terug) mag niets breken.
const SCHEMA_V13: &str = "
CREATE TABLE IF NOT EXISTS card_feeds (
    id      INTEGER PRIMARY KEY,
    name    TEXT NOT NULL,
    url     TEXT NOT NULL UNIQUE,
    checked TEXT,
    failed  INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS card_feed_items (
    feed_id   INTEGER NOT NULL REFERENCES card_feeds(id) ON DELETE CASCADE,
    position  INTEGER NOT NULL,
    title     TEXT NOT NULL,
    link      TEXT NOT NULL,
    published TEXT,
    PRIMARY KEY (feed_id, position)
);
";

/// Versie 14: Onefold op je gsm (decision 0019). `phones` houdt per gsm het koppelgeheim en het
/// pc-token: die verlaten Rust nooit, ook niet naar het venster. `phone_commands` onthoudt elke
/// opdracht met haar ontvangstbewijs, zodat geen opdracht twee keer wordt uitgevoerd.
const SCHEMA_V14: &str = "
CREATE TABLE IF NOT EXISTS phones (
    id               TEXT PRIMARY KEY,
    name             TEXT NOT NULL,
    secret           TEXT NOT NULL,
    pc_token         TEXT NOT NULL,
    paired_at        TEXT NOT NULL,
    claimed          INTEGER NOT NULL DEFAULT 0,
    last_seen        TEXT,
    last_seq         INTEGER NOT NULL DEFAULT 0,
    snapshot_hash    TEXT,
    snapshot_version INTEGER NOT NULL DEFAULT 0,
    retry_after      TEXT
);
CREATE TABLE IF NOT EXISTS phone_commands (
    phone       TEXT NOT NULL REFERENCES phones(id) ON DELETE CASCADE,
    id          TEXT NOT NULL,
    received_at TEXT NOT NULL,
    receipt     TEXT NOT NULL,
    sent        INTEGER NOT NULL DEFAULT 0,
    ok          INTEGER NOT NULL DEFAULT 0,
    summary     TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (phone, id)
);
";

/// Versie 15: wijzigingen vanaf de gsm (plan, stap 3). `undo` onthoudt per uitgevoerde opdracht hoe
/// de pc ze terugdraait (JSON, zie `phone::run_undo`). Leeg als er niets (meer) terug te draaien is.
const SCHEMA_V15: &str = "
ALTER TABLE phone_commands ADD COLUMN undo TEXT;
";

/// Zo lang blijft iets in de prullenbak staan.
pub const TRASH_DAYS: u64 = 30;

/// Meer feeds op Home maakt elke ronde ophalen te lang, en past toch niet op het scherm.
const MAX_CARD_FEEDS: usize = 12;

/// Meer eigen nieuwsbronnen maakt elke ronde ophalen te lang.
const MAX_NEWS_SOURCES: usize = 20;

/// Na zoveel dagen proberen we een ontbrekend logo opnieuw (de site kan er intussen een hebben).
const ICON_RETRY_DAYS: i64 = 7;

/// Grootste indeling van de startpagina die we bewaren, in bytes.
const MAX_START_LAYOUT: usize = 20_000;

/// Sleutel van een gesynct event voor de voorrang. De UID uit de feed blijft gelijk
/// tussen syncs, dus de keuze blijft bewaard.
pub fn feed_item_key(source: &str, key: &str) -> String {
    format!("feed:{source}:{key}")
}

pub fn activity_item_key(id: i64) -> String {
    format!("activity:{id}")
}

/// Status van een bron, voor de melding "bijgewerkt 5 min geleden" of "sync mislukt".
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SourceStatus {
    pub name: String,
    pub kind: String,
    pub last_attempt: Option<String>,
    pub last_success: Option<String>,
    pub last_error: Option<String>,
    pub event_count: i64,
}

/// Een event zoals het in de database staat, met de bron erbij.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StoredEvent {
    pub source: String,
    pub kind: String,
    pub title: String,
    pub description: Option<String>,
    pub location: Option<String>,
    pub url: Option<String>,
    pub start: EventTime,
    pub end: EventTime,
    /// Alleen bij een eigen activiteit: het nummer om hem aan te passen of te verwijderen.
    pub activity_id: Option<i64>,
    /// Naam van het template van een eigen activiteit, voor het label en de kleur.
    pub group: Option<String>,
    /// True als de activiteit bij een wekelijkse herhaling hoort.
    pub repeats: bool,
    /// Sleutel voor de voorrang, zie `feed_item_key` en `activity_item_key`.
    pub item_key: String,
    /// De gebruiker gaf dit event voorrang op wat ermee overlapt.
    pub priority: bool,
    /// De gebruiker duidde aan dat dit event niet doorgaat.
    pub cancelled: bool,
    /// Een gesynct event dat de gebruiker zelf op een ander uur zette.
    pub moved: bool,
}

/// Een stuk van een eigen feed: titel, link en datum (UTC-tekst, of None).
pub type FeedItemRow = (String, String, Option<String>);

/// Een feed van een kaart op Home, zoals hij bewaard is.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CardFeedRow {
    pub id: i64,
    pub name: String,
    pub url: String,
    /// Wanneer we het laatst probeerden op te halen (UTC), of None.
    pub checked: Option<String>,
    pub failed: bool,
}

/// Iets dat in de prullenbak ligt: een eigen activiteit of een gesynct event.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrashRow {
    pub item_key: String,
    pub source: String,
    /// "canvas", "outlook" of het soort activiteit. Leeg als de agenda intussen weg is.
    pub kind: String,
    pub title: String,
    pub start: EventTime,
    pub end: EventTime,
    /// UTC-tijd waarop het werd weggehaald, als tekst zoals `now_text`.
    pub deleted_at: String,
}

pub struct Store {
    conn: Connection,
}

impl Store {
    /// Opent (of maakt) de database en zet de tabellen klaar.
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(folder) = path.parent() {
            fs::create_dir_all(folder).map_err(|err| format!("map voor database maken mislukt: {err}"))?;
        }
        let conn = Connection::open(path).map_err(db_error)?;
        Self::init(conn)
    }

    /// Een volledige kopie van de database in een nieuw bestand, terwijl de app gewoon verder kan.
    /// `VACUUM INTO` schrijft een propere kopie zonder half geschreven transacties.
    pub fn copy_to(&self, target: &Path) -> Result<(), String> {
        let text = target.to_str().ok_or("de map van de kopie heeft een vreemde naam")?;
        self.conn.execute("VACUUM INTO ?1", params![text]).map_err(db_error)?;
        Ok(())
    }

    /// Database in het geheugen, voor tests.
    pub fn open_in_memory() -> Result<Self, String> {
        Self::init(Connection::open_in_memory().map_err(db_error)?)
    }

    fn init(conn: Connection) -> Result<Self, String> {
        // Foreign keys staan in SQLite standaard uit.
        conn.pragma_update(None, "foreign_keys", true).map_err(db_error)?;
        // De app en de achtergrond-sync kunnen tegelijk schrijven. Wacht dan
        // even op de andere in plaats van meteen "database is locked" te geven.
        conn.busy_timeout(std::time::Duration::from_secs(5)).map_err(db_error)?;
        let store = Store { conn };
        store.migrate()?;
        Ok(store)
    }

    fn migrate(&self) -> Result<(), String> {
        let version: i32 = self
            .conn
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(db_error)?;
        if version > SCHEMA_VERSION {
            return Err("de database is van een nieuwere versie van de app".to_string());
        }
        if version < 1 {
            self.conn.execute_batch(SCHEMA_V1).map_err(db_error)?;
        }
        if version < 2 {
            self.conn.execute_batch(SCHEMA_V2).map_err(db_error)?;
        }
        if version < 3 {
            self.conn.execute_batch(SCHEMA_V3).map_err(db_error)?;
        }
        if version < 4 {
            self.conn.execute_batch(SCHEMA_V4).map_err(db_error)?;
        }
        if version < 5 {
            self.conn.execute_batch(SCHEMA_V5).map_err(db_error)?;
        }
        if version < 6 {
            self.conn.execute_batch(SCHEMA_V6).map_err(db_error)?;
        }
        if version < 7 {
            self.conn.execute_batch(SCHEMA_V7).map_err(db_error)?;
        }
        if version < 8 {
            self.conn.execute_batch(SCHEMA_V8).map_err(db_error)?;
        }
        if version < 9 {
            self.conn.execute_batch(SCHEMA_V9).map_err(db_error)?;
        }
        if version < 10 {
            self.conn.execute_batch(SCHEMA_V10).map_err(db_error)?;
        }
        if version < 11 {
            self.conn.execute_batch(SCHEMA_V11).map_err(db_error)?;
        }
        if version < 12 {
            self.conn.execute_batch(SCHEMA_V12).map_err(db_error)?;
        }
        if version < 13 {
            self.conn.execute_batch(SCHEMA_V13).map_err(db_error)?;
        }
        if version < 14 {
            self.conn.execute_batch(SCHEMA_V14).map_err(db_error)?;
        }
        // Een kolom toevoegen kan maar één keer: daarom eerst kijken of ze er al is.
        if version < 15 && !self.has_column("phone_commands", "undo")? {
            self.conn.execute_batch(SCHEMA_V15).map_err(db_error)?;
        }
        // Alleen schrijven als er iets veranderde. Het venster opent de database bij elke vraag:
        // zonder deze test was elke vraag ook een kleine schrijfactie, die moest wachten als
        // de achtergrond net aan het bijwerken was.
        if version < SCHEMA_VERSION {
            self.conn.pragma_update(None, "user_version", SCHEMA_VERSION).map_err(db_error)?;
        }
        Ok(())
    }

    /// Vervangt alle events van een bron in een keer (transactie).
    ///
    /// Alles of niets: als iets misgaat, blijven de oude events staan.
    pub fn replace_events(&mut self, source: &str, kind: FeedKind, events: &[Event]) -> Result<(), String> {
        let now = now_text();
        let tx = self.conn.transaction().map_err(db_error)?;
        tx.execute(
            "INSERT INTO sources (name, kind, last_attempt, last_success, last_error, event_count)
             VALUES (?1, ?2, ?3, ?3, NULL, ?4)
             ON CONFLICT(name) DO UPDATE SET kind = ?2, last_attempt = ?3, last_success = ?3,
                                             last_error = NULL, event_count = ?4",
            params![source, kind.as_str(), now, events.len() as i64],
        )
        .map_err(db_error)?;
        tx.execute("DELETE FROM events WHERE source = ?1", params![source])
            .map_err(db_error)?;
        {
            let mut insert = tx
                .prepare(
                    "INSERT OR REPLACE INTO events
                     (source, key, title, description, location, url, all_day, start_at, end_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                )
                .map_err(db_error)?;
            for event in events {
                insert
                    .execute(params![
                        source,
                        event.key,
                        event.title,
                        event.description,
                        event.location,
                        event.url,
                        event.start.is_all_day(),
                        event.start.to_db_text(),
                        event.end.to_db_text(),
                    ])
                    .map_err(db_error)?;
            }
        }
        tx.commit().map_err(db_error)
    }

    /// Bewaart een mislukte sync. De oude events en `last_success` blijven staan.
    pub fn mark_failed(&self, source: &str, kind: FeedKind, reason: &str) -> Result<(), String> {
        self.conn
            .execute(
                "INSERT INTO sources (name, kind, last_attempt, last_error) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(name) DO UPDATE SET last_attempt = ?3, last_error = ?4",
                params![source, kind.as_str(), now_text(), reason],
            )
            .map(|_| ())
            .map_err(db_error)
    }

    /// Verwijdert bronnen (en hun events) die niet meer in de instellingen staan.
    pub fn remove_sources_except(&self, keep: &[&str]) -> Result<usize, String> {
        let existing = self.source_names()?;
        let mut removed = 0;
        for name in existing.iter().filter(|name| !keep.contains(&name.as_str())) {
            removed += self
                .conn
                .execute("DELETE FROM sources WHERE name = ?1", params![name])
                .map_err(db_error)?;
        }
        Ok(removed)
    }

    pub fn source_status(&self, name: &str) -> Result<Option<SourceStatus>, String> {
        self.conn
            .query_row(
                "SELECT name, kind, last_attempt, last_success, last_error, event_count
                 FROM sources WHERE name = ?1",
                params![name],
                |row| {
                    Ok(SourceStatus {
                        name: row.get(0)?,
                        kind: row.get(1)?,
                        last_attempt: row.get(2)?,
                        last_success: row.get(3)?,
                        last_error: row.get(4)?,
                        event_count: row.get(5)?,
                    })
                },
            )
            .optional()
            .map_err(db_error)
    }

    /// Events die ruwweg tussen twee datums vallen (`to` niet inbegrepen).
    ///
    /// Er staan hele dagen ("2026-12-08") en UTC-tijden ("2026-12-08T07:30:00Z")
    /// door elkaar. Daarom filtert de query met een dag marge aan elke kant
    /// en doet de weekweergave de precieze controle in lokale tijd.
    pub fn events_between(&self, from: NaiveDate, to: NaiveDate) -> Result<Vec<StoredEvent>, String> {
        let (from_text, to_text) = with_margin(from, to);
        let mut statement = self
            .conn
            .prepare(
                // Een verplaatsing telt alleen zolang de bron het event op hetzelfde uur laat staan.
                // Wat in de prullenbak ligt (hidden) tonen we niet.
                "SELECT e.source, s.kind, e.title, e.description, e.location, e.url,
                        COALESCE(m.start_at, e.start_at), COALESCE(m.end_at, e.end_at),
                        e.key, p.item IS NOT NULL, c.item IS NOT NULL, m.item IS NOT NULL
                 FROM events e JOIN sources s ON s.name = e.source
                 LEFT JOIN priorities p ON p.item = 'feed:' || e.source || ':' || e.key
                 LEFT JOIN cancellations c ON c.item = 'feed:' || e.source || ':' || e.key
                 LEFT JOIN moves m ON m.item = 'feed:' || e.source || ':' || e.key AND m.original_start = e.start_at
                 LEFT JOIN hidden h ON h.item = 'feed:' || e.source || ':' || e.key
                 WHERE h.item IS NULL
                   AND COALESCE(m.start_at, e.start_at) < ?2 AND COALESCE(m.end_at, e.end_at) >= ?1
                 ORDER BY COALESCE(m.start_at, e.start_at)",
            )
            .map_err(db_error)?;
        let rows = statement
            .query_map(params![from_text, to_text], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, Option<String>>(4)?,
                    row.get::<_, Option<String>>(5)?,
                    row.get::<_, String>(6)?,
                    row.get::<_, String>(7)?,
                    row.get::<_, String>(8)?,
                    row.get::<_, bool>(9)?,
                    row.get::<_, bool>(10)?,
                    row.get::<_, bool>(11)?,
                ))
            })
            .map_err(db_error)?;

        let mut events = Vec::new();
        for row in rows {
            let (source, kind, title, description, location, url, start, end, key, priority, cancelled, moved) =
                row.map_err(db_error)?;
            // Een rij met een kapotte datum slaan we over in plaats van de hele week te laten falen.
            let (Some(start), Some(end)) = (EventTime::from_db_text(&start), EventTime::from_db_text(&end)) else {
                continue;
            };
            let item_key = feed_item_key(&source, &key);
            events.push(StoredEvent {
                source,
                kind,
                title,
                description,
                location,
                url,
                start,
                end,
                activity_id: None,
                group: None,
                repeats: false,
                item_key,
                priority,
                cancelled,
                moved,
            });
        }
        Ok(events)
    }

    /// Aantal opgeslagen events van een bron.
    pub fn count_events(&self, source: &str) -> Result<i64, String> {
        self.conn
            .query_row("SELECT COUNT(*) FROM events WHERE source = ?1", params![source], |row| row.get(0))
            .map_err(db_error)
    }

    /// Alle kleuren die de gebruiker koos, per vak.
    pub fn course_colors(&self) -> Result<HashMap<String, String>, String> {
        let mut statement = self.conn.prepare("SELECT course, color FROM course_colors").map_err(db_error)?;
        let pairs = statement
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .map_err(db_error)?
            .collect::<Result<HashMap<String, String>, _>>()
            .map_err(db_error)?;
        Ok(pairs)
    }

    /// Kiest een kleur voor een vak. `None` zet het vak terug op de standaardkleur.
    pub fn set_course_color(&self, course: &str, color: Option<&str>) -> Result<(), String> {
        let course = colors::course_key(course);
        if course.is_empty() {
            return Err("geen vak gekozen".to_string());
        }
        match color {
            Some(color) if !colors::is_course_color(color) => Err(format!("onbekende kleur: {color}")),
            Some(color) => self
                .conn
                .execute(
                    "INSERT INTO course_colors (course, color) VALUES (?1, ?2)
                     ON CONFLICT(course) DO UPDATE SET color = ?2",
                    params![course, color],
                )
                .map(|_| ())
                .map_err(db_error),
            None => self
                .conn
                .execute("DELETE FROM course_colors WHERE course = ?1", params![course])
                .map(|_| ())
                .map_err(db_error),
        }
    }

    /// Alle links, per groep in de volgorde waarin ze toegevoegd zijn.
    pub fn links(&self) -> Result<Vec<Link>, String> {
        let mut statement = self
            .conn
            .prepare("SELECT id, name, url, grp, favorite, icon, icon_type FROM links ORDER BY id")
            .map_err(db_error)?;
        let links = statement
            .query_map([], |row| {
                let link = Link::new(row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?);
                Ok(link.with_icon(row.get(5)?, row.get(6)?))
            })
            .map_err(db_error)?
            .collect::<Result<Vec<Link>, _>>()
            .map_err(db_error)?;
        Ok(links)
    }

    /// Controleert en bewaart een nieuwe link. Geeft de opgeslagen link terug.
    pub fn add_link(&self, name: &str, url: &str, group: &str, favorite: bool) -> Result<Link, String> {
        let name = links::clean_name(name)?;
        let url = links::normalize_url(url)?;
        let group = links::clean_group(group);
        self.conn
            .execute(
                "INSERT INTO links (name, url, grp, favorite, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![name, url, group, favorite, now_text()],
            )
            .map_err(db_error)?;
        Ok(Link::new(self.conn.last_insert_rowid(), name, url, group, favorite))
    }

    pub fn delete_link(&self, id: i64) -> Result<(), String> {
        let removed = self.conn.execute("DELETE FROM links WHERE id = ?1", params![id]).map_err(db_error)?;
        if removed == 0 {
            return Err("die link bestaat niet meer".to_string());
        }
        Ok(())
    }

    /// Past naam, link en groep aan. Bij een andere link vergeten we het logo,
    /// zodat het logo van de nieuwe site opgehaald wordt.
    pub fn update_link(&self, id: i64, name: &str, url: &str, group: &str) -> Result<(), String> {
        let name = links::clean_name(name)?;
        let url = links::normalize_url(url)?;
        let group = links::clean_group(group);
        let changed = self
            .conn
            .execute(
                "UPDATE links SET name = ?2, grp = ?4,
                     icon = CASE WHEN url = ?3 THEN icon ELSE NULL END,
                     icon_type = CASE WHEN url = ?3 THEN icon_type ELSE NULL END,
                     icon_checked = CASE WHEN url = ?3 THEN icon_checked ELSE NULL END,
                     url = ?3
                 WHERE id = ?1",
                params![id, name, url, group],
            )
            .map_err(db_error)?;
        if changed == 0 {
            return Err("die link bestaat niet meer".to_string());
        }
        Ok(())
    }

    /// Volgorde van de kaarten op de startpagina, als JSON van de app. Leeg = de standaard.
    /// De app kent de vorm, de database bewaart alleen de tekst.
    pub fn start_layout(&self) -> Result<Option<String>, String> {
        self.preference("start_layout")
    }

    pub fn set_start_layout(&self, json: &str) -> Result<(), String> {
        // Een paar honderd kaarten passen ruim in 20 kB. Groter is een fout in de app.
        if json.len() > MAX_START_LAYOUT {
            return Err("de indeling van de startpagina is te groot".to_string());
        }
        set_preference(&self.conn, "start_layout", json)
    }

    pub fn set_link_favorite(&self, id: i64, favorite: bool) -> Result<(), String> {
        let changed = self
            .conn
            .execute("UPDATE links SET favorite = ?2 WHERE id = ?1", params![id, favorite])
            .map_err(db_error)?;
        if changed == 0 {
            return Err("die link bestaat niet meer".to_string());
        }
        Ok(())
    }

    /// Links waarvan we het logo nog moeten ophalen: nieuw, of zonder logo en
    /// langer dan een week niet meer geprobeerd. Geeft (id, link) terug.
    pub fn links_needing_icon(&self) -> Result<Vec<(i64, String)>, String> {
        let retry_before = (Utc::now() - chrono::Duration::days(ICON_RETRY_DAYS))
            .format("%Y-%m-%dT%H:%M:%SZ")
            .to_string();
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, url FROM links
                 WHERE icon_checked IS NULL OR (icon IS NULL AND icon_checked < ?1)
                 ORDER BY id",
            )
            .map_err(db_error)?;
        let rows = statement
            .query_map(params![retry_before], |row| Ok((row.get(0)?, row.get(1)?)))
            .map_err(db_error)?
            .collect::<Result<Vec<(i64, String)>, _>>()
            .map_err(db_error)?;
        Ok(rows)
    }

    /// Bewaart het logo van een link, of onthoudt dat er geen gevonden werd (None).
    /// Een logo dat er al was blijft dan staan: een mislukte poging (geen internet) mag een
    /// goed logo niet wissen. Bij een andere link wist `update_link` het logo zelf.
    pub fn set_link_icon(&self, id: i64, icon: Option<&Icon>) -> Result<(), String> {
        let (bytes, mime) = match icon {
            Some(icon) => (Some(icon.bytes.as_slice()), Some(icon.mime)),
            None => (None, None),
        };
        self.conn
            .execute(
                "UPDATE links SET icon = COALESCE(?2, icon), icon_type = COALESCE(?3, icon_type), icon_checked = ?4
                 WHERE id = ?1",
                params![id, bytes, mime, now_text()],
            )
            .map_err(db_error)?;
        Ok(())
    }

    /// Alles wat de agenda tussen twee datums toont: gesyncte events en eigen activiteiten.
    pub fn calendar_between(&self, from: NaiveDate, to: NaiveDate) -> Result<Vec<StoredEvent>, String> {
        let mut items = self.events_between(from, to)?;
        items.extend(self.activities_between(from, to)?);
        Ok(items)
    }

    /// Eigen activiteiten, met dezelfde marge als `events_between`.
    pub fn activities_between(&self, from: NaiveDate, to: NaiveDate) -> Result<Vec<StoredEvent>, String> {
        let (from_text, to_text) = with_margin(from, to);
        let mut statement = self
            .conn
            .prepare(
                "SELECT a.id, a.kind, a.title, a.description, a.location, a.start_at, a.end_at, t.name, a.series,
                        p.item IS NOT NULL, c.item IS NOT NULL
                 FROM activities a LEFT JOIN templates t ON t.id = a.template_id
                 LEFT JOIN priorities p ON p.item = 'activity:' || a.id
                 LEFT JOIN cancellations c ON c.item = 'activity:' || a.id
                 WHERE a.start_at < ?2 AND a.end_at >= ?1 AND a.deleted_at IS NULL
                 ORDER BY a.start_at",
            )
            .map_err(db_error)?;
        let rows = statement
            .query_map(params![from_text, to_text], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, Option<String>>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, String>(6)?,
                    row.get::<_, Option<String>>(7)?,
                    row.get::<_, Option<i64>>(8)?,
                    row.get::<_, bool>(9)?,
                    row.get::<_, bool>(10)?,
                ))
            })
            .map_err(db_error)?;

        let mut activities = Vec::new();
        for row in rows {
            let (id, kind, title, description, location, start, end, group, series, priority, cancelled) =
                row.map_err(db_error)?;
            let (Some(start), Some(end)) = (EventTime::from_db_text(&start), EventTime::from_db_text(&end)) else {
                continue;
            };
            activities.push(StoredEvent {
                source: activities::SOURCE_NAME.to_string(),
                kind,
                title,
                description,
                location,
                url: None,
                start,
                end,
                activity_id: Some(id),
                group,
                repeats: series.is_some(),
                item_key: activity_item_key(id),
                priority,
                cancelled,
                // Een eigen activiteit heeft geen bron om van af te wijken: slepen past ze gewoon aan.
                moved: false,
            });
        }
        Ok(activities)
    }

    /// Alle templates op naam, met hun kleur.
    pub fn templates(&self) -> Result<Vec<Template>, String> {
        let chosen = self.course_colors()?;
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, kind, name, location, start_time, end_time, break_minutes
                 FROM templates ORDER BY name COLLATE NOCASE",
            )
            .map_err(db_error)?;
        let rows = statement
            .query_map([], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, Option<String>>(3)?,
                    row.get::<_, Option<String>>(4)?,
                    row.get::<_, Option<String>>(5)?,
                    row.get::<_, u32>(6)?,
                ))
            })
            .map_err(db_error)?;

        let mut templates = Vec::new();
        for row in rows {
            let (id, kind, name, location, start_time, end_time, break_minutes) = row.map_err(db_error)?;
            // Een onbekend soort (van een nieuwere versie) tonen we als gewone activiteit.
            let kind = ActivityKind::parse(&kind).unwrap_or_default();
            let color = colors::color_for(&colors::course_key(&name), &chosen);
            templates.push(Template { id, kind, name, location, start_time, end_time, break_minutes, color });
        }
        Ok(templates)
    }

    pub fn template(&self, id: i64) -> Result<Template, String> {
        self.templates()?
            .into_iter()
            .find(|template| template.id == id)
            .ok_or_else(|| "dat sjabloon bestaat niet meer".to_string())
    }

    /// Maakt een template (`id` leeg) of past er een aan.
    ///
    /// Bij aanpassen volgen de toekomstige activiteiten die nog de oude naam of locatie
    /// hebben. Wat al voorbij is, of wat je met de hand aanpaste, blijft zoals het was.
    /// Uren veranderen nooit mee: een shift die je verzette, moet verzet blijven.
    pub fn save_template(&mut self, id: Option<i64>, input: &TemplateInput) -> Result<Template, String> {
        let clean = activities::clean_template(input)?;
        let old = id.map(|id| self.template(id)).transpose()?;
        let taken: i64 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM templates WHERE name = ?1 COLLATE NOCASE AND id != ?2",
                params![clean.name, id.unwrap_or(-1)],
                |row| row.get(0),
            )
            .map_err(db_error)?;
        if taken > 0 {
            // De kleur hangt aan de naam: twee templates met dezelfde naam zouden hun kleur delen.
            return Err(format!("er bestaat al een sjabloon \"{}\"", clean.name));
        }

        let now = now_text();
        let tx = self.conn.transaction().map_err(db_error)?;
        let id = match &old {
            None => {
                tx.execute(
                    "INSERT INTO templates (kind, name, location, start_time, end_time, break_minutes, created_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![
                        clean.kind.as_str(),
                        clean.name,
                        clean.location,
                        clean.start_time,
                        clean.end_time,
                        clean.break_minutes,
                        now
                    ],
                )
                .map_err(db_error)?;
                tx.last_insert_rowid()
            }
            Some(old) => {
                tx.execute(
                    "UPDATE templates SET kind = ?2, name = ?3, location = ?4, start_time = ?5, end_time = ?6,
                     break_minutes = ?7 WHERE id = ?1",
                    params![
                        old.id,
                        clean.kind.as_str(),
                        clean.name,
                        clean.location,
                        clean.start_time,
                        clean.end_time,
                        clean.break_minutes
                    ],
                )
                .map_err(db_error)?;
                tx.execute(
                    "UPDATE activities SET title = ?3 WHERE template_id = ?1 AND start_at >= ?2 AND title = ?4",
                    params![old.id, now, clean.name, old.name],
                )
                .map_err(db_error)?;
                tx.execute(
                    "UPDATE activities SET location = ?3 WHERE template_id = ?1 AND start_at >= ?2 AND location IS ?4",
                    params![old.id, now, clean.location, old.location],
                )
                .map_err(db_error)?;
                // De gekozen kleur verhuist mee met de nieuwe naam.
                tx.execute(
                    "UPDATE OR REPLACE course_colors SET course = ?2 WHERE course = ?1",
                    params![colors::course_key(&old.name), colors::course_key(&clean.name)],
                )
                .map_err(db_error)?;
                old.id
            }
        };
        tx.commit().map_err(db_error)?;

        if let Some(color) = input.color.as_deref().filter(|color| !color.is_empty()) {
            self.set_course_color(&clean.name, Some(color))?;
        }
        self.template(id)
    }

    /// Verwijdert een template. Activiteiten die al gepland zijn, blijven staan.
    pub fn delete_template(&self, id: i64) -> Result<(), String> {
        let removed = self.conn.execute("DELETE FROM templates WHERE id = ?1", params![id]).map_err(db_error)?;
        if removed == 0 {
            return Err("dat sjabloon bestaat niet meer".to_string());
        }
        Ok(())
    }

    /// Bewaart nieuwe activiteiten in een keer. Meer dan een = een wekelijkse reeks,
    /// zodat je later "deze en de volgende" in een keer kan schrappen.
    pub fn insert_activities(
        &mut self,
        template_id: Option<i64>,
        kind: ActivityKind,
        planned: &[PlannedActivity],
    ) -> Result<Vec<i64>, String> {
        let now = now_text();
        let tx = self.conn.transaction().map_err(db_error)?;
        let mut series: Option<i64> = None;
        // De nummers gaan terug naar het venster: zo kan "Ongedaan maken" precies deze weghalen.
        let mut ids = Vec::with_capacity(planned.len());
        for (index, activity) in planned.iter().enumerate() {
            tx.execute(
                "INSERT INTO activities
                 (template_id, series, kind, title, description, location, all_day, start_at, end_at, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![
                    template_id,
                    series,
                    kind.as_str(),
                    activity.title,
                    activity.description,
                    activity.location,
                    activity.start.is_all_day(),
                    activity.start.to_db_text(),
                    activity.end.to_db_text(),
                    now
                ],
            )
            .map_err(db_error)?;
            ids.push(tx.last_insert_rowid());
            // De reeks krijgt het nummer van de eerste activiteit.
            if index == 0 && planned.len() > 1 {
                let first = tx.last_insert_rowid();
                tx.execute("UPDATE activities SET series = ?1 WHERE id = ?1", params![first])
                    .map_err(db_error)?;
                series = Some(first);
            }
        }
        tx.commit().map_err(db_error)?;
        Ok(ids)
    }

    /// Past een activiteit aan. De andere activiteiten van de reeks blijven zoals ze waren.
    pub fn update_activity(&self, id: i64, activity: &PlannedActivity) -> Result<(), String> {
        let changed = self
            .conn
            .execute(
                "UPDATE activities SET title = ?2, description = ?3, location = ?4, all_day = ?5,
                 start_at = ?6, end_at = ?7 WHERE id = ?1",
                params![
                    id,
                    activity.title,
                    activity.description,
                    activity.location,
                    activity.start.is_all_day(),
                    activity.start.to_db_text(),
                    activity.end.to_db_text()
                ],
            )
            .map_err(db_error)?;
        if changed == 0 {
            return Err("die activiteit bestaat niet meer".to_string());
        }
        Ok(())
    }

    /// Verwijdert een activiteit. Met `following` ook de latere activiteiten van dezelfde reeks.
    /// Geeft het aantal verwijderde activiteiten terug.
    pub fn delete_activity(&self, id: i64, following: bool) -> Result<usize, String> {
        let found: Option<(Option<i64>, String)> = self
            .conn
            .query_row("SELECT series, start_at FROM activities WHERE id = ?1", params![id], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })
            .optional()
            .map_err(db_error)?;
        let Some((series, start)) = found else {
            return Err("die activiteit bestaat niet meer".to_string());
        };
        // Eerst voorrang en "gaat niet door" opruimen: SQLite kan het nummer van een verwijderde
        // activiteit later opnieuw gebruiken, en dan zou de nieuwe activiteit die keuzes erven.
        let tx = self.conn.unchecked_transaction().map_err(db_error)?;
        let removed = match series {
            Some(series) if following => {
                for table in MARK_TABLES {
                    tx.execute(
                        &format!(
                            "DELETE FROM {table} WHERE item IN
                             (SELECT 'activity:' || id FROM activities WHERE series = ?1 AND start_at >= ?2)"
                        ),
                        params![series, start],
                    )
                    .map_err(db_error)?;
                }
                tx.execute("DELETE FROM activities WHERE series = ?1 AND start_at >= ?2", params![series, start])
                    .map_err(db_error)?
            }
            _ => {
                for table in MARK_TABLES {
                    tx.execute(&format!("DELETE FROM {table} WHERE item = ?1"), params![activity_item_key(id)])
                        .map_err(db_error)?;
                }
                tx.execute("DELETE FROM activities WHERE id = ?1", params![id]).map_err(db_error)?
            }
        };
        tx.commit().map_err(db_error)?;
        Ok(removed)
    }

    /// Geeft een event voorrang (of haalt ze weg). `others` zijn de events die ermee
    /// overlappen: die verliezen hun voorrang, want van twee overlappende events kan er
    /// maar een voorgaan.
    pub fn set_priority(&mut self, item: &str, others: &[String], priority: bool) -> Result<(), String> {
        for key in std::iter::once(item).chain(others.iter().map(String::as_str)) {
            check_item_key(key)?;
        }
        let tx = self.conn.transaction().map_err(db_error)?;
        if priority {
            tx.execute(
                "INSERT OR IGNORE INTO priorities (item, created_at) VALUES (?1, ?2)",
                params![item, now_text()],
            )
            .map_err(db_error)?;
            for other in others {
                tx.execute("DELETE FROM priorities WHERE item = ?1", params![other]).map_err(db_error)?;
            }
        } else {
            tx.execute("DELETE FROM priorities WHERE item = ?1", params![item]).map_err(db_error)?;
        }
        tx.commit().map_err(db_error)
    }

    /// Duidt aan dat een event niet doorgaat (of toch wel). Het event blijft staan,
    /// want Outlook toont een geschrapte les vaak nog dagen.
    pub fn set_cancelled(&self, item: &str, cancelled: bool) -> Result<(), String> {
        check_item_key(item)?;
        let result = if cancelled {
            self.conn.execute(
                "INSERT OR IGNORE INTO cancellations (item, created_at) VALUES (?1, ?2)",
                params![item, now_text()],
            )
        } else {
            self.conn.execute("DELETE FROM cancellations WHERE item = ?1", params![item])
        };
        result.map(|_| ()).map_err(db_error)
    }

    /// Begin en einde van een event zoals de agenda het nu toont (een verplaatsing telt mee).
    pub fn item_times(&self, item: &str) -> Result<(EventTime, EventTime), String> {
        check_item_key(item)?;
        let found: Option<(String, String)> = match activity_id(item) {
            Some(id) => self
                .conn
                .query_row(
                    "SELECT start_at, end_at FROM activities WHERE id = ?1 AND deleted_at IS NULL",
                    params![id],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()
                .map_err(db_error)?,
            None => self
                .conn
                .query_row(
                    "SELECT COALESCE(m.start_at, e.start_at), COALESCE(m.end_at, e.end_at)
                     FROM events e
                     LEFT JOIN moves m ON m.item = ?1 AND m.original_start = e.start_at
                     WHERE 'feed:' || e.source || ':' || e.key = ?1",
                    params![item],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()
                .map_err(db_error)?,
        };
        let Some((start, end)) = found else {
            return Err(GONE.to_string());
        };
        match (EventTime::from_db_text(&start), EventTime::from_db_text(&end)) {
            (Some(start), Some(end)) => Ok((start, end)),
            _ => Err(GONE.to_string()),
        }
    }

    /// Zet een event op een ander uur. Een eigen activiteit passen we zelf aan. Voor een gesynct
    /// event onthouden we de verplaatsing apart, want bijwerken vervangt alle events van de bron.
    /// Een hele dag uit een gekoppelde agenda (een vakantie) blijft een hele dag: die verzet je niet.
    pub fn move_item(&self, item: &str, start: EventTime, end: EventTime) -> Result<(), String> {
        check_item_key(item)?;
        let (start, end) = (start.to_db_text(), end.to_db_text());
        let result = match activity_id(item) {
            Some(id) => self.conn.execute(
                "UPDATE activities SET all_day = 0, start_at = ?2, end_at = ?3
                 WHERE id = ?1 AND deleted_at IS NULL",
                params![id, start, end],
            ),
            None => self.conn.execute(
                "INSERT INTO moves (item, original_start, start_at, end_at, created_at)
                 SELECT ?1, e.start_at, ?2, ?3, ?4 FROM events e
                 WHERE 'feed:' || e.source || ':' || e.key = ?1 AND e.all_day = 0
                 ON CONFLICT(item) DO UPDATE SET original_start = excluded.original_start,
                                                 start_at = excluded.start_at, end_at = excluded.end_at",
                params![item, start, end, now_text()],
            ),
        };
        if result.map_err(db_error)? == 0 {
            return Err(GONE.to_string());
        }
        Ok(())
    }

    /// Zet een gesynct event terug op het uur van de bron.
    pub fn reset_move(&self, item: &str) -> Result<(), String> {
        check_item_key(item)?;
        self.conn.execute("DELETE FROM moves WHERE item = ?1", params![item]).map(|_| ()).map_err(db_error)
    }

    /// Legt een event in de prullenbak. Met `following` ook de latere activiteiten van dezelfde
    /// reeks. Geeft de sleutels terug van alles wat weg is, zodat de UI het kan terugzetten.
    pub fn trash_item(&self, item: &str, following: bool) -> Result<Vec<String>, String> {
        check_item_key(item)?;
        let now = now_text();
        let Some(id) = activity_id(item) else {
            // Titel en uur bewaren we erbij: de prullenbak moet het ook kunnen tonen als de
            // bron het event intussen zelf heeft weggehaald.
            let hidden = self
                .conn
                .execute(
                    "INSERT OR REPLACE INTO hidden (item, source, title, start_at, end_at, deleted_at)
                     SELECT ?1, e.source, e.title, COALESCE(m.start_at, e.start_at), COALESCE(m.end_at, e.end_at), ?2
                     FROM events e
                     LEFT JOIN moves m ON m.item = ?1 AND m.original_start = e.start_at
                     WHERE 'feed:' || e.source || ':' || e.key = ?1",
                    params![item, now],
                )
                .map_err(db_error)?;
            if hidden == 0 {
                return Err(GONE.to_string());
            }
            return Ok(vec![item.to_string()]);
        };

        let found: Option<(Option<i64>, String)> = self
            .conn
            .query_row(
                "SELECT series, start_at FROM activities WHERE id = ?1 AND deleted_at IS NULL",
                params![id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(db_error)?;
        let Some((series, start)) = found else {
            return Err(GONE.to_string());
        };
        let ids = match series {
            Some(series) if following => self.series_from(series, &start)?,
            _ => vec![id],
        };
        let tx = self.conn.unchecked_transaction().map_err(db_error)?;
        for id in &ids {
            tx.execute("UPDATE activities SET deleted_at = ?2 WHERE id = ?1", params![id, now])
                .map_err(db_error)?;
        }
        tx.commit().map_err(db_error)?;
        Ok(ids.into_iter().map(activity_item_key).collect())
    }

    /// De activiteiten van een reeks vanaf `start` die nog niet in de prullenbak liggen.
    fn series_from(&self, series: i64, start: &str) -> Result<Vec<i64>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id FROM activities
                 WHERE series = ?1 AND start_at >= ?2 AND deleted_at IS NULL ORDER BY start_at",
            )
            .map_err(db_error)?;
        let ids = statement
            .query_map(params![series, start], |row| row.get(0))
            .map_err(db_error)?
            .collect::<Result<Vec<i64>, _>>()
            .map_err(db_error)?;
        Ok(ids)
    }

    /// Haalt een event terug uit de prullenbak.
    pub fn restore_item(&self, item: &str) -> Result<(), String> {
        check_item_key(item)?;
        let result = match activity_id(item) {
            Some(id) => self.conn.execute(
                "UPDATE activities SET deleted_at = NULL WHERE id = ?1 AND deleted_at IS NOT NULL",
                params![id],
            ),
            None => self.conn.execute("DELETE FROM hidden WHERE item = ?1", params![item]),
        };
        if result.map_err(db_error)? == 0 {
            return Err("dat ligt niet meer in de prullenbak".to_string());
        }
        Ok(())
    }

    /// Wat er in de prullenbak ligt, het laatst weggehaalde eerst.
    pub fn trash_rows(&self) -> Result<Vec<TrashRow>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT 'activity:' || id, ?2, kind, title, start_at, end_at, deleted_at
                 FROM activities WHERE deleted_at >= ?1
                 UNION ALL
                 SELECT h.item, h.source, COALESCE(s.kind, ''), h.title, h.start_at, h.end_at, h.deleted_at
                 FROM hidden h LEFT JOIN sources s ON s.name = h.source
                 WHERE h.deleted_at >= ?1
                 ORDER BY 7 DESC",
            )
            .map_err(db_error)?;
        let rows = statement
            .query_map(params![trash_cutoff(), activities::SOURCE_NAME], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, String>(6)?,
                ))
            })
            .map_err(db_error)?;

        let mut trash = Vec::new();
        for row in rows {
            let (item_key, source, kind, title, start, end, deleted_at) = row.map_err(db_error)?;
            let (Some(start), Some(end)) = (EventTime::from_db_text(&start), EventTime::from_db_text(&end)) else {
                continue;
            };
            trash.push(TrashRow { item_key, source, kind, title, start, end, deleted_at });
        }
        Ok(trash)
    }

    /// Ruimt op wat langer dan `TRASH_DAYS` in de prullenbak ligt. Geeft het aantal eigen
    /// activiteiten terug dat nu echt weg is.
    ///
    /// Een weggehaald gesynct event blijft verborgen zolang de bron het nog aanbiedt, anders
    /// zou het na dertig dagen vanzelf terugkomen. Het verdwijnt alleen uit de lijst.
    pub fn purge_trash(&self) -> Result<usize, String> {
        let cutoff = trash_cutoff();
        let tx = self.conn.unchecked_transaction().map_err(db_error)?;
        // Eerst voorrang en "gaat niet door" opruimen, zie `delete_activity`.
        for table in MARK_TABLES {
            tx.execute(
                &format!(
                    "DELETE FROM {table} WHERE item IN
                     (SELECT 'activity:' || id FROM activities WHERE deleted_at < ?1)"
                ),
                params![cutoff],
            )
            .map_err(db_error)?;
        }
        let removed = tx
            .execute("DELETE FROM activities WHERE deleted_at < ?1", params![cutoff])
            .map_err(db_error)?;
        tx.execute(
            "DELETE FROM hidden WHERE deleted_at < ?1
             AND item NOT IN (SELECT 'feed:' || source || ':' || key FROM events)",
            params![cutoff],
        )
        .map_err(db_error)?;
        // Een verplaatsing van een event dat de bron niet meer kent en dat al lang voorbij is.
        tx.execute(
            "DELETE FROM moves WHERE start_at < ?1
             AND item NOT IN (SELECT 'feed:' || source || ':' || key FROM events)",
            params![cutoff],
        )
        .map_err(db_error)?;
        tx.commit().map_err(db_error)?;
        Ok(removed)
    }

    /// De keuze voor de achtergrond. Ontbreekt ze of is de waarde onbekend,
    /// dan geldt de standaard: een rare waarde mag het venster nooit breken.
    pub fn appearance(&self) -> Result<Appearance, String> {
        let background = self.preference("background")?.as_deref().and_then(BackgroundMode::parse).unwrap_or_default();
        let photo_style = self.preference("photo_style")?.as_deref().and_then(PhotoStyle::parse).unwrap_or_default();
        let accent = self.preference("accent")?.as_deref().and_then(Accent::parse).unwrap_or_default();
        let text_size = self.preference("text_size")?.as_deref().and_then(TextSize::parse).unwrap_or_default();
        let theme = self.preference("theme")?.as_deref().and_then(Theme::parse).unwrap_or_default();
        Ok(Appearance { background, photo_style, accent, text_size, theme })
    }

    pub fn set_appearance(&self, choice: &Appearance) -> Result<(), String> {
        // Alle waarden samen, zodat er nooit een half bewaarde keuze staat.
        let transaction = self.conn.unchecked_transaction().map_err(db_error)?;
        set_preference(&transaction, "background", choice.background.as_str())?;
        set_preference(&transaction, "photo_style", choice.photo_style.as_str())?;
        set_preference(&transaction, "accent", choice.accent.as_str())?;
        set_preference(&transaction, "text_size", choice.text_size.as_str())?;
        set_preference(&transaction, "theme", choice.theme.as_str())?;
        transaction.commit().map_err(db_error)
    }

    /// Alle gekoppelde agenda's, in de volgorde waarin ze toegevoegd zijn.
    pub fn feeds(&self) -> Result<Vec<Feed>, String> {
        let mut statement = self.conn.prepare("SELECT id, name, kind, url FROM feeds ORDER BY id").map_err(db_error)?;
        let feeds = statement
            .query_map([], feed_from_row)
            .map_err(db_error)?
            .collect::<Result<Vec<Feed>, _>>()
            .map_err(db_error)?;
        Ok(feeds)
    }

    pub fn feed(&self, id: i64) -> Result<Feed, String> {
        self.conn
            .query_row("SELECT id, name, kind, url FROM feeds WHERE id = ?1", params![id], feed_from_row)
            .optional()
            .map_err(db_error)?
            .ok_or_else(|| "deze agenda bestaat niet meer".to_string())
    }

    /// Controleert en bewaart een nieuwe agenda. Een lege naam wordt "Canvas", "Outlook 2", ...
    pub fn add_feed(&self, name: &str, kind: FeedKind, url: &str) -> Result<Feed, String> {
        let url = feeds::normalize_url(url, kind)?;
        let name = if name.trim().is_empty() {
            let taken: Vec<String> = self.feeds()?.into_iter().map(|feed| feed.name).collect();
            feeds::default_name(kind, &taken)
        } else {
            feeds::clean_name(name)?
        };
        self.check_unique_name(&name, None)?;
        self.conn
            .execute(
                "INSERT INTO feeds (name, kind, url, created_at) VALUES (?1, ?2, ?3, ?4)",
                params![name, kind.as_str(), url, now_text()],
            )
            .map_err(db_error)?;
        Ok(Feed { id: self.conn.last_insert_rowid(), name, kind, url })
    }

    /// Past naam en/of link aan. `url` is None als de gebruiker de link niet aanraakte.
    ///
    /// Bij een nieuwe naam verhuizen de events, de status en de keuzes (voorrang,
    /// gaat niet door) mee, zodat er niets verdwijnt tot de volgende sync.
    pub fn update_feed(&self, id: i64, name: &str, url: Option<&str>) -> Result<Feed, String> {
        let current = self.feed(id)?;
        let name = feeds::clean_name(name)?;
        let url = match url {
            Some(text) => feeds::normalize_url(text, current.kind)?,
            None => current.url.clone(),
        };
        self.check_unique_name(&name, Some(id))?;

        let tx = self.conn.unchecked_transaction().map_err(db_error)?;
        tx.execute("UPDATE feeds SET name = ?2, url = ?3 WHERE id = ?1", params![id, name, url])
            .map_err(db_error)?;
        if name != current.name {
            rename_source(&tx, &current.name, &name)?;
        }
        tx.commit().map_err(db_error)?;
        Ok(Feed { id, name, kind: current.kind, url })
    }

    /// Haalt een agenda weg, samen met zijn events, status en keuzes.
    pub fn delete_feed(&self, id: i64) -> Result<(), String> {
        let feed = self.feed(id)?;
        let tx = self.conn.unchecked_transaction().map_err(db_error)?;
        tx.execute("DELETE FROM feeds WHERE id = ?1", params![id]).map_err(db_error)?;
        // De events verdwijnen mee door ON DELETE CASCADE.
        tx.execute("DELETE FROM sources WHERE name = ?1", params![feed.name]).map_err(db_error)?;
        let prefix = feed_item_key(&feed.name, "");
        for table in FEED_KEY_TABLES {
            tx.execute(
                &format!("DELETE FROM {table} WHERE substr(item, 1, length(?1)) = ?1"),
                params![prefix],
            )
            .map_err(db_error)?;
        }
        tx.commit().map_err(db_error)
    }

    /// Neemt de links uit een oud settings.toml een keer over. Daarna telt alleen de database,
    /// ook als iemand de agenda in de app weghaalt (anders kwam hij bij elke start terug).
    pub fn import_feeds(&self, legacy: &[FeedSettings]) -> Result<usize, String> {
        if self.preference("feeds_imported")?.is_some() {
            return Ok(0);
        }
        let tx = self.conn.unchecked_transaction().map_err(db_error)?;
        let mut imported = 0;
        for feed in legacy.iter().filter(|feed| !feed.url.trim().is_empty()) {
            imported += tx
                .execute(
                    "INSERT OR IGNORE INTO feeds (name, kind, url, created_at) VALUES (?1, ?2, ?3, ?4)",
                    params![feed.name.trim(), feed.kind.as_str(), feed.url.trim(), now_text()],
                )
                .map_err(db_error)?;
        }
        set_preference(&tx, "feeds_imported", &now_text())?;
        tx.commit().map_err(db_error)?;
        Ok(imported)
    }

    /// Het welkomstscherm komt alleen zolang er geen agenda is en de gebruiker het niet
    /// weggeklikt heeft ("Later").
    pub fn needs_onboarding(&self) -> Result<bool, String> {
        Ok(self.preference("onboarding_done")?.is_none() && self.feeds()?.is_empty())
    }

    pub fn finish_onboarding(&self) -> Result<(), String> {
        set_preference(&self.conn, "onboarding_done", &now_text())
    }

    fn check_unique_name(&self, name: &str, except_id: Option<i64>) -> Result<(), String> {
        let clash = self.feeds()?.into_iter().any(|feed| Some(feed.id) != except_id && feed.name.eq_ignore_ascii_case(name));
        if clash {
            return Err(format!("er is al een agenda met de naam \"{name}\""));
        }
        Ok(())
    }

    /// Pad en interval van de achtergrondtaak, zoals de app hem het laatst aanmeldde
    /// (zie `schedule::registration_key`).
    pub fn sync_registration(&self) -> Result<Option<String>, String> {
        self.preference("sync_registration")
    }

    pub fn set_sync_registration(&self, key: &str) -> Result<(), String> {
        set_preference(&self.conn, "sync_registration", key)
    }

    // ---- Kaarten op Start met eigen gegevens ----

    /// Wat een kaart (aftellen, kladblok, werkuren) bewaard heeft, of None.
    pub fn card_data(&self, name: &str) -> Result<Option<String>, String> {
        cards::check_card_data(name, "")?;
        self.preference(&format!("card:{name}"))
    }

    pub fn set_card_data(&self, name: &str, data: &str) -> Result<(), String> {
        cards::check_card_data(name, data)?;
        set_preference(&self.conn, &format!("card:{name}"), data)
    }

    // ---- Nieuws ----

    /// De gekozen onderwerpen (namen uit `news::TOPICS`).
    pub fn news_topics(&self) -> Result<Vec<String>, String> {
        Ok(split_list(self.preference("news_topics")?, ','))
    }

    pub fn set_news_topics(&self, topics: &[&str]) -> Result<(), String> {
        set_preference(&self.conn, "news_topics", &topics.join(","))
    }

    /// Eigen bronnen, in de volgorde waarin ze toegevoegd zijn.
    pub fn news_sources(&self) -> Result<Vec<NewsSource>, String> {
        let mut statement = self
            .conn
            .prepare("SELECT id, name, url, deep FROM news_sources ORDER BY id")
            .map_err(db_error)?;
        let sources = statement
            .query_map([], |row| Ok(NewsSource { id: row.get(0)?, name: row.get(1)?, url: row.get(2)?, deep: row.get(3)? }))
            .map_err(db_error)?
            .collect::<Result<Vec<NewsSource>, _>>()
            .map_err(db_error)?;
        Ok(sources)
    }

    /// Bewaart een eigen bron. Naam en link zijn al nagekeken (zie `news::add_source`).
    pub fn add_news_source(&self, name: &str, url: &str, deep: bool) -> Result<(), String> {
        let known = self.news_sources()?;
        if known.iter().any(|source| source.url == url) {
            return Err("die bron staat er al".to_string());
        }
        if known.len() >= MAX_NEWS_SOURCES {
            return Err(format!("meer dan {MAX_NEWS_SOURCES} eigen bronnen kan niet"));
        }
        self.conn
            .execute("INSERT INTO news_sources (name, url, deep) VALUES (?1, ?2, ?3)", params![name, url, deep])
            .map(|_| ())
            .map_err(db_error)
    }

    pub fn delete_news_source(&self, id: i64) -> Result<(), String> {
        self.conn
            .execute("DELETE FROM news_sources WHERE id = ?1", params![id])
            .map(|_| ())
            .map_err(db_error)
    }

    /// Bewaart opgehaalde stukken. Een stuk dat er al is krijgt de nieuwe tekst, maar houdt
    /// zijn datum: anders springt een stuk zonder datum bij elke ronde weer naar boven.
    pub fn save_news(&mut self, items: &[NewsItem]) -> Result<(), String> {
        let now = now_text();
        let tx = self.conn.transaction().map_err(db_error)?;
        {
            let mut insert = tx
                .prepare(
                    "INSERT INTO news_items
                     (link, source, topic, title, summary, image, published, minutes, deep, fetched_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                     ON CONFLICT(link) DO UPDATE SET source = ?2, topic = ?3, title = ?4, summary = ?5,
                                                     image = ?6, minutes = ?8, deep = ?9",
                )
                .map_err(db_error)?;
            for item in items {
                insert
                    .execute(params![
                        item.link,
                        item.source,
                        item.topic,
                        item.title,
                        item.summary,
                        item.image,
                        item.published,
                        item.minutes,
                        item.deep,
                        now,
                    ])
                    .map_err(db_error)?;
            }
        }
        tx.commit().map_err(db_error)
    }

    /// Haalt het nieuws weg van bronnen die niet meer gekozen zijn. Geeft terug hoeveel stukken weg zijn.
    pub fn keep_news_sources(&self, keep: &[&str]) -> Result<usize, String> {
        let mut statement = self.conn.prepare("SELECT DISTINCT source FROM news_items").map_err(db_error)?;
        let stored = statement
            .query_map([], |row| row.get(0))
            .map_err(db_error)?
            .collect::<Result<Vec<String>, _>>()
            .map_err(db_error)?;
        let mut removed = 0;
        for source in stored.iter().filter(|name| !keep.contains(&name.as_str())) {
            removed += self
                .conn
                .execute("DELETE FROM news_items WHERE source = ?1", params![source])
                .map_err(db_error)?;
        }
        Ok(removed)
    }

    /// Gooit nieuws weg van voor `cutoff` (UTC-tekst zoals `published`).
    pub fn prune_news(&self, cutoff: &str) -> Result<usize, String> {
        self.conn
            .execute("DELETE FROM news_items WHERE published < ?1", params![cutoff])
            .map_err(db_error)
    }

    /// De nieuwste stukken eerst.
    pub fn news(&self, limit: usize) -> Result<Vec<NewsItem>, String> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT link, source, topic, title, summary, image, published, minutes, deep
                 FROM news_items ORDER BY published DESC, link LIMIT ?1",
            )
            .map_err(db_error)?;
        let items = statement
            .query_map(params![i64::try_from(limit).unwrap_or(i64::MAX)], |row| {
                Ok(NewsItem {
                    link: row.get(0)?,
                    source: row.get(1)?,
                    topic: row.get(2)?,
                    title: row.get(3)?,
                    summary: row.get(4)?,
                    image: row.get(5)?,
                    published: row.get(6)?,
                    minutes: row.get(7)?,
                    deep: row.get(8)?,
                })
            })
            .map_err(db_error)?
            .collect::<Result<Vec<NewsItem>, _>>()
            .map_err(db_error)?;
        Ok(items)
    }

    /// Wanneer het nieuws het laatst opgehaald is (UTC), of None.
    pub fn news_checked(&self) -> Result<Option<String>, String> {
        self.preference("news_checked")
    }

    /// Bronnen die bij de laatste ronde niet antwoordden.
    pub fn news_failed(&self) -> Result<Vec<String>, String> {
        Ok(split_list(self.preference("news_failed")?, '\n'))
    }

    pub fn set_news_checked(&self, when: &str, failed: &[String]) -> Result<(), String> {
        set_preference(&self.conn, "news_checked", when)?;
        set_preference(&self.conn, "news_failed", &failed.join("\n"))
    }

    // ---- Eigen feeds op Home ----

    pub fn card_feeds(&self) -> Result<Vec<CardFeedRow>, String> {
        let mut statement = self
            .conn
            .prepare("SELECT id, name, url, checked, failed FROM card_feeds ORDER BY id")
            .map_err(db_error)?;
        let rows = statement
            .query_map([], |row| {
                Ok(CardFeedRow {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    url: row.get(2)?,
                    checked: row.get(3)?,
                    failed: row.get(4)?,
                })
            })
            .map_err(db_error)?
            .collect::<Result<Vec<CardFeedRow>, _>>()
            .map_err(db_error)?;
        Ok(rows)
    }

    /// Bewaart een nieuwe feed en geeft zijn nummer terug. Naam en link zijn al nagekeken.
    pub fn add_card_feed(&self, name: &str, url: &str) -> Result<i64, String> {
        let known = self.card_feeds()?;
        if let Some(same) = known.iter().find(|feed| feed.url == url) {
            return Ok(same.id);
        }
        if known.len() >= MAX_CARD_FEEDS {
            return Err(format!("meer dan {MAX_CARD_FEEDS} feeds kan niet"));
        }
        self.conn
            .execute("INSERT INTO card_feeds (name, url) VALUES (?1, ?2)", params![name, url])
            .map_err(db_error)?;
        Ok(self.conn.last_insert_rowid())
    }

    pub fn delete_card_feed(&self, id: i64) -> Result<(), String> {
        self.conn.execute("DELETE FROM card_feeds WHERE id = ?1", params![id]).map(|_| ()).map_err(db_error)
    }

    /// Vervangt de stukken van een feed door de nieuwste. `items` = (titel, link, datum).
    pub fn save_card_feed_items(&mut self, id: i64, items: &[FeedItemRow], checked: &str) -> Result<(), String> {
        let tx = self.conn.transaction().map_err(db_error)?;
        tx.execute("DELETE FROM card_feed_items WHERE feed_id = ?1", params![id]).map_err(db_error)?;
        for (position, (title, link, published)) in items.iter().enumerate() {
            tx.execute(
                "INSERT INTO card_feed_items (feed_id, position, title, link, published) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![id, i64::try_from(position).unwrap_or(i64::MAX), title, link, published],
            )
            .map_err(db_error)?;
        }
        tx.execute("UPDATE card_feeds SET checked = ?2, failed = 0 WHERE id = ?1", params![id, checked]).map_err(db_error)?;
        tx.commit().map_err(db_error)
    }

    /// Ophalen lukte niet: de oude stukken blijven staan, de kaart zegt dat ze niet nieuw zijn.
    pub fn mark_card_feed_failed(&self, id: i64, checked: &str) -> Result<(), String> {
        self.conn
            .execute("UPDATE card_feeds SET checked = ?2, failed = 1 WHERE id = ?1", params![id, checked])
            .map(|_| ())
            .map_err(db_error)
    }

    pub fn card_feed_items(&self, id: i64) -> Result<Vec<FeedItemRow>, String> {
        let mut statement = self
            .conn
            .prepare("SELECT title, link, published FROM card_feed_items WHERE feed_id = ?1 ORDER BY position")
            .map_err(db_error)?;
        let items = statement
            .query_map(params![id], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
            .map_err(db_error)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_error)?;
        Ok(items)
    }

    fn preference(&self, key: &str) -> Result<Option<String>, String> {
        self.conn
            .query_row("SELECT value FROM preferences WHERE key = ?1", params![key], |row| row.get(0))
            .optional()
            .map_err(db_error)
    }

    fn source_names(&self) -> Result<Vec<String>, String> {
        let mut statement = self.conn.prepare("SELECT name FROM sources").map_err(db_error)?;
        let names = statement
            .query_map([], |row| row.get(0))
            .map_err(db_error)?
            .collect::<Result<Vec<String>, _>>()
            .map_err(db_error)?;
        Ok(names)
    }
}

/// Tabellen met een keuze per event (sleutel `item`). Een vaste lijst, dus veilig om in SQL te zetten.
const MARK_TABLES: [&str; 2] = ["priorities", "cancellations"];

/// Alle tabellen met een sleutel van een gesynct event. Die sleutel bevat de naam van de
/// agenda, dus bij een nieuwe naam moeten ze allemaal mee.
const FEED_KEY_TABLES: [&str; 4] = ["priorities", "cancellations", "moves", "hidden"];

/// Foutmelding als iemand iets wil doen met een event dat intussen weg is.
const GONE: &str = "dat staat niet meer in de agenda";

/// Het nummer uit de sleutel van een eigen activiteit, of `None` bij een gesynct event.
fn activity_id(item: &str) -> Option<i64> {
    item.strip_prefix("activity:")?.parse().ok()
}

/// Wat voor dit moment in de prullenbak kwam, is te oud.
fn trash_cutoff() -> String {
    (Utc::now() - Days::new(TRASH_DAYS)).format("%Y-%m-%dT%H:%M:%SZ").to_string()
}

fn check_item_key(key: &str) -> Result<(), String> {
    if key.starts_with("feed:") || key.starts_with("activity:") {
        Ok(())
    } else {
        Err(format!("onbekend event: {key}"))
    }
}

/// Grenzen voor een query op `start_at` en `end_at`, met een dag marge aan elke kant.
/// Hele dagen en UTC-tijden staan als tekst door elkaar; de weekweergave doet de precieze controle.
fn with_margin(from: NaiveDate, to: NaiveDate) -> (String, String) {
    let from_text = (from - Days::new(1)).format("%Y-%m-%d").to_string();
    let to_text = (to + Days::new(1)).format("%Y-%m-%d").to_string();
    (from_text, to_text)
}

fn feed_from_row(row: &rusqlite::Row) -> rusqlite::Result<Feed> {
    let kind: String = row.get(2)?;
    Ok(Feed {
        id: row.get(0)?,
        name: row.get(1)?,
        kind: FeedKind::parse(&kind).unwrap_or(FeedKind::Other),
        url: row.get(3)?,
    })
}

/// Zet events, status en keuzes over naar een nieuwe agendanaam. De foreign key van
/// events wijst naar sources(name), dus eerst de nieuwe bron, dan de events, dan de oude weg.
fn rename_source(conn: &Connection, old: &str, new: &str) -> Result<(), String> {
    conn.execute(
        "INSERT INTO sources (name, kind, last_attempt, last_success, last_error, event_count)
         SELECT ?2, kind, last_attempt, last_success, last_error, event_count FROM sources WHERE name = ?1",
        params![old, new],
    )
    .map_err(db_error)?;
    conn.execute("UPDATE events SET source = ?2 WHERE source = ?1", params![old, new]).map_err(db_error)?;
    conn.execute("DELETE FROM sources WHERE name = ?1", params![old]).map_err(db_error)?;
    conn.execute("UPDATE hidden SET source = ?2 WHERE source = ?1", params![old, new]).map_err(db_error)?;
    let (old_prefix, new_prefix) = (feed_item_key(old, ""), feed_item_key(new, ""));
    for table in FEED_KEY_TABLES {
        conn.execute(
            &format!(
                "UPDATE {table} SET item = ?2 || substr(item, length(?1) + 1) WHERE substr(item, 1, length(?1)) = ?1"
            ),
            params![old_prefix, new_prefix],
        )
        .map_err(db_error)?;
    }
    Ok(())
}

/// Een bewaarde lijst ("a,b,c") als losse namen. Niets bewaard of leeg: een lege lijst.
fn split_list(value: Option<String>, separator: char) -> Vec<String> {
    value
        .unwrap_or_default()
        .split(separator)
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .map(str::to_string)
        .collect()
}

/// Het schemanummer van een databasebestand, zonder het te openen om te schrijven.
/// Zo kan een kopie nagekeken worden zonder dat ze al bijgewerkt wordt.
pub fn schema_version_of(path: &Path) -> Result<i32, String> {
    let conn = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(db_error)?;
    conn.pragma_query_value(None, "user_version", |row| row.get(0)).map_err(db_error)
}

fn set_preference(conn: &Connection, key: &str, value: &str) -> Result<(), String> {
    conn.execute(
        "INSERT INTO preferences (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = ?2",
        params![key, value],
    )
    .map(|_| ())
    .map_err(db_error)
}

// ---- Onefold op je gsm (phone.rs) ----

const PHONE_COLUMNS: &str =
    "id, name, secret, pc_token, paired_at, claimed, last_seen, last_seq, snapshot_hash, snapshot_version, retry_after";

fn phone_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<PhoneRow> {
    Ok(PhoneRow {
        id: row.get(0)?,
        name: row.get(1)?,
        secret: row.get(2)?,
        pc_token: row.get(3)?,
        paired_at: row.get(4)?,
        claimed: row.get(5)?,
        last_seen: row.get(6)?,
        last_seq: row.get(7)?,
        snapshot_hash: row.get(8)?,
        snapshot_version: row.get(9)?,
        retry_after: row.get(10)?,
    })
}

impl Store {
    pub fn phones(&self) -> Result<Vec<PhoneRow>, String> {
        let mut statement = self
            .conn
            .prepare(&format!("SELECT {PHONE_COLUMNS} FROM phones ORDER BY paired_at, id"))
            .map_err(db_error)?;
        let rows = statement.query_map([], phone_row).map_err(db_error)?;
        rows.collect::<Result<_, _>>().map_err(db_error)
    }

    pub fn phone(&self, id: &str) -> Result<Option<PhoneRow>, String> {
        self.conn
            .query_row(&format!("SELECT {PHONE_COLUMNS} FROM phones WHERE id = ?1"), params![id], phone_row)
            .optional()
            .map_err(db_error)
    }

    pub fn add_phone(&self, row: &PhoneRow) -> Result<(), String> {
        self.conn
            .execute(
                "INSERT INTO phones (id, name, secret, pc_token, paired_at) VALUES (?1, ?2, ?3, ?4, ?5)",
                params![row.id, row.name, row.secret, row.pc_token, row.paired_at],
            )
            .map(|_| ())
            .map_err(db_error)
    }

    pub fn rename_phone(&self, id: &str, name: &str) -> Result<(), String> {
        let changed = self.conn.execute("UPDATE phones SET name = ?2 WHERE id = ?1", params![id, name]).map_err(db_error)?;
        if changed == 0 {
            return Err("die gsm is niet meer gekoppeld".to_string());
        }
        Ok(())
    }

    /// Weg met de gsm en zijn opdrachten (cascade).
    pub fn delete_phone(&self, id: &str) -> Result<(), String> {
        self.conn.execute("DELETE FROM phones WHERE id = ?1", params![id]).map(|_| ()).map_err(db_error)
    }

    /// Na een back-up terugzetten, en in elke back-up: alle koppelingen vergeten. Anders zouden
    /// twee pc's met dezelfde koppeling elke opdracht elk een keer uitvoeren. Geeft terug wat er
    /// was, zodat de app ze ook bij de Worker kan wissen.
    pub fn forget_phones(&self) -> Result<Vec<PhoneRow>, String> {
        let rows = self.phones()?;
        // secure_delete: SQLite overschrijft de gewiste rijen met nullen. Anders kon het geheim
        // nog in de vrije ruimte van een back-upbestand staan.
        self.conn
            .execute_batch("PRAGMA secure_delete = ON; DELETE FROM phone_commands; DELETE FROM phones;")
            .map_err(db_error)?;
        Ok(rows)
    }

    pub fn set_phone_seen(&self, id: &str, claimed: bool, last_seen: Option<&str>) -> Result<(), String> {
        self.conn
            .execute("UPDATE phones SET claimed = ?2, last_seen = ?3 WHERE id = ?1", params![id, claimed, last_seen])
            .map(|_| ())
            .map_err(db_error)
    }

    pub fn set_phone_retry(&self, id: &str, after: Option<&str>) -> Result<(), String> {
        self.conn
            .execute("UPDATE phones SET retry_after = ?2 WHERE id = ?1", params![id, after])
            .map(|_| ())
            .map_err(db_error)
    }

    fn has_column(&self, table: &str, column: &str) -> Result<bool, String> {
        let count: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM pragma_table_info(?1) WHERE name = ?2", params![table, column], |row| row.get(0))
            .map_err(db_error)?;
        Ok(count > 0)
    }

    pub fn set_phone_seq(&self, id: &str, last_seq: i64) -> Result<(), String> {
        self.conn
            .execute("UPDATE phones SET last_seq = ?2 WHERE id = ?1", params![id, last_seq])
            .map(|_| ())
            .map_err(db_error)
    }

    pub fn set_phone_snapshot(&self, id: &str, hash: &str, version: i64) -> Result<(), String> {
        self.conn
            .execute("UPDATE phones SET snapshot_hash = ?2, snapshot_version = ?3 WHERE id = ?1", params![id, hash, version])
            .map(|_| ())
            .map_err(db_error)
    }

    /// Neemt een opdracht in behandeling. False als ze al gekend was: dan niet opnieuw uitvoeren.
    pub fn claim_phone_command(&self, phone: &str, id: &str, received_at: &str, receipt: &str) -> Result<bool, String> {
        let added = self
            .conn
            .execute(
                "INSERT INTO phone_commands (phone, id, received_at, receipt) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT (phone, id) DO NOTHING",
                params![phone, id, received_at, receipt],
            )
            .map_err(db_error)?;
        Ok(added == 1)
    }

    /// `undo` is wat de pc nodig heeft om de opdracht terug te draaien, of None als dat niet kan.
    pub fn finish_phone_command(&self, phone: &str, id: &str, receipt: &str, ok: bool, summary: &str, undo: Option<&str>) -> Result<(), String> {
        self.conn
            .execute(
                "UPDATE phone_commands SET receipt = ?3, ok = ?4, summary = ?5, undo = ?6 WHERE phone = ?1 AND id = ?2",
                params![phone, id, receipt, ok, summary, undo],
            )
            .map(|_| ())
            .map_err(db_error)
    }

    /// Hoe een uitgevoerde opdracht terug te draaien is, met haar samenvatting. Wie het opvraagt,
    /// neemt het mee: een opdracht draai je maar één keer terug. None als de opdracht niet gekend
    /// is, mislukte, of al teruggedraaid werd.
    pub fn take_phone_undo(&self, phone: &str, id: &str) -> Result<Option<(String, String)>, String> {
        let found: Option<(Option<String>, String)> = self
            .conn
            .query_row(
                "SELECT undo, summary FROM phone_commands WHERE phone = ?1 AND id = ?2 AND ok = 1",
                params![phone, id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(db_error)?;
        let Some((Some(undo), summary)) = found else {
            return Ok(None);
        };
        self.conn
            .execute("UPDATE phone_commands SET undo = NULL WHERE phone = ?1 AND id = ?2", params![phone, id])
            .map_err(db_error)?;
        Ok(Some((undo, summary)))
    }

    /// Ligt dit event in de prullenbak?
    pub fn in_trash(&self, item: &str) -> Result<bool, String> {
        Ok(self.trash_rows()?.iter().any(|row| row.item_key == item))
    }

    /// Ontvangstbewijzen die nog niet bij de Worker zijn, de oudste eerst.
    pub fn unsent_receipts(&self, phone: &str, limit: usize) -> Result<Vec<(String, String)>, String> {
        let mut statement = self
            .conn
            .prepare("SELECT id, receipt FROM phone_commands WHERE phone = ?1 AND sent = 0 ORDER BY received_at, id LIMIT ?2")
            .map_err(db_error)?;
        let rows = statement.query_map(params![phone, limit as i64], |row| Ok((row.get(0)?, row.get(1)?))).map_err(db_error)?;
        rows.collect::<Result<_, _>>().map_err(db_error)
    }

    pub fn mark_receipts_sent(&self, phone: &str, ids: &[&str]) -> Result<(), String> {
        for id in ids {
            self.conn
                .execute("UPDATE phone_commands SET sent = 1 WHERE phone = ?1 AND id = ?2", params![phone, id])
                .map_err(db_error)?;
        }
        Ok(())
    }

    pub fn recent_phone_commands(&self, phone: &str, limit: usize) -> Result<Vec<RecentCommand>, String> {
        let mut statement = self
            .conn
            .prepare("SELECT received_at, ok, summary FROM phone_commands WHERE phone = ?1 ORDER BY received_at DESC, rowid DESC LIMIT ?2")
            .map_err(db_error)?;
        let rows = statement
            .query_map(params![phone, limit as i64], |row| Ok(RecentCommand { at: row.get(0)?, ok: row.get(1)?, summary: row.get(2)? }))
            .map_err(db_error)?;
        rows.collect::<Result<_, _>>().map_err(db_error)
    }

    /// Oude opdrachten vergeten, maar alleen als hun bewijs al weg is.
    pub fn prune_phone_commands(&self, before: &str) -> Result<(), String> {
        self.conn
            .execute("DELETE FROM phone_commands WHERE sent = 1 AND received_at < ?1", params![before])
            .map(|_| ())
            .map_err(db_error)
    }
}

fn now_text() -> String {
    Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string()
}

/// Een fout van SQLite als tekst voor de gebruiker. De fouten die iemand echt kan tegenkomen
/// krijgen gewone woorden. De rest houdt de technische tekst, om ze te kunnen opzoeken.
fn db_error(err: rusqlite::Error) -> String {
    use rusqlite::ErrorCode;
    let text = match err.sqlite_error_code() {
        Some(ErrorCode::DatabaseBusy | ErrorCode::DatabaseLocked) => {
            "de gegevens zijn even bezet, wellicht werkt de app net bij. Probeer het zo opnieuw"
        }
        Some(ErrorCode::DiskFull) => "de schijf is vol, bewaren lukt niet",
        Some(ErrorCode::ReadOnly | ErrorCode::CannotOpen | ErrorCode::PermissionDenied) => {
            "de app kan haar gegevens niet openen of bewaren (geen toegang tot de map)"
        }
        Some(ErrorCode::DatabaseCorrupt | ErrorCode::NotADatabase) => "het bestand met je gegevens is beschadigd",
        _ => return format!("databasefout: {err}"),
    };
    text.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::NaiveDate;

    fn sample_event(key: &str) -> Event {
        Event {
            key: key.to_string(),
            title: format!("Test {key}"),
            description: None,
            location: Some("Lokaal X.01".to_string()),
            url: None,
            start: EventTime::AllDay(NaiveDate::from_ymd_opt(2026, 12, 8).unwrap()),
            end: EventTime::AllDay(NaiveDate::from_ymd_opt(2026, 12, 8).unwrap()),
        }
    }

    #[test]
    fn replace_stores_events_and_status() {
        let mut store = Store::open_in_memory().unwrap();
        store.replace_events("Canvas", FeedKind::Canvas, &[sample_event("a"), sample_event("b")]).unwrap();
        assert_eq!(store.count_events("Canvas").unwrap(), 2);
        let status = store.source_status("Canvas").unwrap().unwrap();
        assert_eq!(status.event_count, 2);
        assert!(status.last_success.is_some());
        assert_eq!(status.last_error, None);
    }

    #[test]
    fn replace_removes_events_that_disappeared() {
        let mut store = Store::open_in_memory().unwrap();
        store.replace_events("Canvas", FeedKind::Canvas, &[sample_event("a"), sample_event("b")]).unwrap();
        store.replace_events("Canvas", FeedKind::Canvas, &[sample_event("b")]).unwrap();
        assert_eq!(store.count_events("Canvas").unwrap(), 1);
    }

    #[test]
    fn failed_sync_keeps_old_events() {
        let mut store = Store::open_in_memory().unwrap();
        store.replace_events("Canvas", FeedKind::Canvas, &[sample_event("a")]).unwrap();
        store.mark_failed("Canvas", FeedKind::Canvas, "geen internet").unwrap();
        assert_eq!(store.count_events("Canvas").unwrap(), 1);
        let status = store.source_status("Canvas").unwrap().unwrap();
        assert_eq!(status.last_error.as_deref(), Some("geen internet"));
        assert!(status.last_success.is_some(), "laatste gelukte sync blijft bewaard");
    }

    #[test]
    fn success_after_failure_clears_error() {
        let mut store = Store::open_in_memory().unwrap();
        store.mark_failed("Canvas", FeedKind::Canvas, "geen internet").unwrap();
        store.replace_events("Canvas", FeedKind::Canvas, &[sample_event("a")]).unwrap();
        assert_eq!(store.source_status("Canvas").unwrap().unwrap().last_error, None);
    }

    #[test]
    fn sources_are_separate() {
        let mut store = Store::open_in_memory().unwrap();
        store.replace_events("Canvas", FeedKind::Canvas, &[sample_event("a")]).unwrap();
        store.replace_events("Outlook", FeedKind::Outlook, &[sample_event("a"), sample_event("b")]).unwrap();
        assert_eq!(store.count_events("Canvas").unwrap(), 1);
        assert_eq!(store.count_events("Outlook").unwrap(), 2);
    }

    #[test]
    fn removed_source_loses_its_events() {
        let mut store = Store::open_in_memory().unwrap();
        store.replace_events("Oud", FeedKind::Canvas, &[sample_event("a")]).unwrap();
        store.replace_events("Canvas", FeedKind::Canvas, &[sample_event("a")]).unwrap();
        assert_eq!(store.remove_sources_except(&["Canvas"]).unwrap(), 1);
        assert_eq!(store.count_events("Oud").unwrap(), 0);
        assert!(store.source_status("Oud").unwrap().is_none());
    }

    #[test]
    fn events_between_uses_a_margin_and_skips_far_events() {
        let mut store = Store::open_in_memory().unwrap();
        let mut inside = sample_event("binnen");
        inside.start = EventTime::from_db_text("2026-12-09T07:30:00Z").unwrap();
        inside.end = EventTime::from_db_text("2026-12-09T09:30:00Z").unwrap();
        let mut far = sample_event("ver");
        far.start = EventTime::AllDay(NaiveDate::from_ymd_opt(2027, 1, 20).unwrap());
        far.end = far.start;
        store.replace_events("Canvas", FeedKind::Canvas, &[inside, far, sample_event("dag")]).unwrap();

        let from = NaiveDate::from_ymd_opt(2026, 12, 7).unwrap();
        let events = store.events_between(from, from + Days::new(7)).unwrap();
        let titles: Vec<&str> = events.iter().map(|event| event.title.as_str()).collect();
        assert_eq!(titles, vec!["Test dag", "Test binnen"], "gesorteerd op start, zonder het verre event");
        assert_eq!(events[0].kind, "canvas");
    }

    #[test]
    fn old_database_is_upgraded_without_losing_events() {
        // Een database van versie 1, zoals stap 3 en 4 hem maakten.
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(SCHEMA_V1).unwrap();
        conn.pragma_update(None, "user_version", 1).unwrap();
        conn.execute("INSERT INTO sources (name, kind) VALUES ('Canvas', 'canvas')", []).unwrap();
        conn.execute(
            "INSERT INTO events (source, key, title, all_day, start_at, end_at)
             VALUES ('Canvas', 'a', 'Oud', 1, '2026-12-08', '2026-12-08')",
            [],
        )
        .unwrap();

        let store = Store::init(conn).unwrap();
        assert_eq!(store.count_events("Canvas").unwrap(), 1);
        store.set_course_color("Oud", Some("blue")).unwrap();
    }

    #[test]
    fn course_colors_can_be_chosen_and_reset() {
        let store = Store::open_in_memory().unwrap();
        store.set_course_color(" Data Science ", Some("pink")).unwrap();
        store.set_course_color("Data Science", Some("teal")).unwrap();
        assert_eq!(store.course_colors().unwrap().get("Data Science").map(String::as_str), Some("teal"));
        assert!(store.set_course_color("Data Science", Some("magenta")).is_err());
        store.set_course_color("Data Science", None).unwrap();
        assert!(store.course_colors().unwrap().is_empty());
    }

    #[test]
    fn sync_does_not_touch_colors_or_links() {
        let mut store = Store::open_in_memory().unwrap();
        store.set_course_color("Test a", Some("green")).unwrap();
        store.add_link("Canvas", "canvas.voorbeeld.be", "School", true).unwrap();
        store.replace_events("Canvas", FeedKind::Canvas, &[sample_event("a")]).unwrap();
        store.replace_events("Canvas", FeedKind::Canvas, &[]).unwrap();
        assert_eq!(store.course_colors().unwrap().len(), 1);
        assert_eq!(store.links().unwrap().len(), 1);
    }

    #[test]
    fn links_are_checked_stored_and_removed() {
        let store = Store::open_in_memory().unwrap();
        let link = store.add_link(" GitHub ", "github.com", "", false).unwrap();
        assert_eq!(link.name, "GitHub");
        assert_eq!(link.url, "https://github.com");
        assert_eq!(link.group, "Overig");
        assert_eq!(link.letter, "G");
        assert!(store.add_link("Kwaad", "file:///C:/x.exe", "", false).is_err());

        store.set_link_favorite(link.id, true).unwrap();
        assert!(store.links().unwrap()[0].favorite);
        store.delete_link(link.id).unwrap();
        assert!(store.links().unwrap().is_empty());
        assert!(store.delete_link(link.id).is_err());
    }

    #[test]
    fn links_can_be_renamed_and_moved() {
        let store = Store::open_in_memory().unwrap();
        let link = store.add_link("Site", "voorbeeld.be", "School", false).unwrap();
        let icon = Icon { bytes: vec![1, 2, 3], mime: "image/png" };
        store.set_link_icon(link.id, Some(&icon)).unwrap();

        // Zelfde link: het logo blijft.
        store.update_link(link.id, "Nieuwe naam", "voorbeeld.be", "Werk").unwrap();
        let saved = &store.links().unwrap()[0];
        assert_eq!((saved.name.as_str(), saved.group.as_str()), ("Nieuwe naam", "Werk"));
        assert!(saved.icon.is_some());

        // Andere link: het logo moet opnieuw opgehaald worden.
        store.update_link(link.id, "Nieuwe naam", "ander.be", "Werk").unwrap();
        assert!(store.links().unwrap()[0].icon.is_none());
        assert_eq!(store.links_needing_icon().unwrap().len(), 1);

        assert!(store.update_link(link.id, "", "ander.be", "Werk").is_err());
        assert!(store.update_link(999, "Naam", "ander.be", "Werk").is_err());
    }

    #[test]
    fn start_layout_is_remembered_and_limited() {
        let store = Store::open_in_memory().unwrap();
        assert_eq!(store.start_layout().unwrap(), None);
        store.set_start_layout(r#"["clock","link:1"]"#).unwrap();
        assert_eq!(store.start_layout().unwrap().as_deref(), Some(r#"["clock","link:1"]"#));
        assert!(store.set_start_layout(&"x".repeat(MAX_START_LAYOUT + 1)).is_err());
    }

    #[test]
    fn link_icons_are_fetched_once_and_shown_as_data_url() {
        let store = Store::open_in_memory().unwrap();
        let link = store.add_link("Site", "voorbeeld.be", "", false).unwrap();
        assert!(link.icon.is_none());
        assert_eq!(store.links_needing_icon().unwrap(), vec![(link.id, "https://voorbeeld.be".to_string())]);

        let icon = Icon { bytes: vec![0x89, b'P', b'N', b'G'], mime: "image/png" };
        store.set_link_icon(link.id, Some(&icon)).unwrap();
        assert!(store.links_needing_icon().unwrap().is_empty());
        assert_eq!(store.links().unwrap()[0].icon.as_deref(), Some("data:image/png;base64,iVBORw=="));

        // Een latere poging mislukt (geen internet): het logo dat er was blijft staan.
        store.set_link_icon(link.id, None).unwrap();
        assert!(store.links_needing_icon().unwrap().is_empty());
        assert_eq!(store.links().unwrap()[0].icon.as_deref(), Some("data:image/png;base64,iVBORw=="));

        // Geen logo gevonden voor een nieuwe link: niet meteen opnieuw proberen, en het
        // tegeltje blijft een letter.
        let other = store.add_link("Ander", "ander.be", "", false).unwrap();
        store.set_link_icon(other.id, None).unwrap();
        assert!(store.links_needing_icon().unwrap().is_empty());
        assert!(store.links().unwrap().iter().find(|saved| saved.id == other.id).unwrap().icon.is_none());
    }

    #[test]
    fn version_14_database_gets_the_undo_column_once() {
        let conn = Connection::open_in_memory().unwrap();
        let schemas = [
            SCHEMA_V1, SCHEMA_V2, SCHEMA_V3, SCHEMA_V4, SCHEMA_V5, SCHEMA_V6, SCHEMA_V7, SCHEMA_V8, SCHEMA_V9, SCHEMA_V10, SCHEMA_V11,
            SCHEMA_V12, SCHEMA_V13, SCHEMA_V14,
        ];
        for schema in schemas {
            conn.execute_batch(schema).unwrap();
        }
        conn.pragma_update(None, "user_version", 14).unwrap();
        let store = Store::init(conn).unwrap();
        assert!(store.has_column("phone_commands", "undo").unwrap());
        let version: i32 = store.conn.pragma_query_value(None, "user_version", |row| row.get(0)).unwrap();
        assert_eq!(version, SCHEMA_VERSION);

        // Opnieuw vanaf een oudere versie: de stap struikelt niet over de kolom die er al is.
        store.conn.pragma_update(None, "user_version", 11).unwrap();
        store.migrate().unwrap();
    }

    #[test]
    fn version_12_tries_every_logo_again() {
        let store = Store::open_in_memory().unwrap();
        let link = store.add_link("Outlook", "outlook.office.com/mail", "", false).unwrap();
        store.set_link_icon(link.id, None).unwrap();
        assert!(store.links_needing_icon().unwrap().is_empty());

        // Een database van voor versie 12 openen: de stap loopt een keer.
        store.conn.pragma_update(None, "user_version", 11).unwrap();
        store.migrate().unwrap();
        assert_eq!(store.links_needing_icon().unwrap().len(), 1);
    }

    fn work_template() -> TemplateInput {
        TemplateInput {
            kind: ActivityKind::Work,
            name: "Testjob".to_string(),
            location: "Magazijn 3".to_string(),
            start_time: "09:00".to_string(),
            end_time: "17:00".to_string(),
            break_minutes: 30,
            color: Some("orange".to_string()),
        }
    }

    fn planned(title: &str, start: &str, end: &str) -> PlannedActivity {
        PlannedActivity {
            title: title.to_string(),
            location: Some("Magazijn 3".to_string()),
            description: None,
            start: EventTime::from_db_text(start).unwrap(),
            end: EventTime::from_db_text(end).unwrap(),
        }
    }

    fn december(store: &Store) -> Vec<StoredEvent> {
        let from = NaiveDate::from_ymd_opt(2026, 12, 1).unwrap();
        store.activities_between(from, from + Days::new(31)).unwrap()
    }

    #[test]
    fn templates_are_saved_with_color_and_unique_names() {
        let mut store = Store::open_in_memory().unwrap();
        let template = store.save_template(None, &work_template()).unwrap();
        assert_eq!(template.name, "Testjob");
        assert_eq!(template.color, "orange");
        assert_eq!(template.break_minutes, 30);
        assert_eq!(store.templates().unwrap().len(), 1);

        let mut copy = work_template();
        copy.name = "testjob".to_string();
        assert!(store.save_template(None, &copy).is_err(), "zelfde naam, andere hoofdletters");
        // Hetzelfde template opnieuw bewaren met zijn eigen naam mag wel.
        assert!(store.save_template(Some(template.id), &work_template()).is_ok());
    }

    #[test]
    fn activities_show_up_with_their_template_name() {
        let mut store = Store::open_in_memory().unwrap();
        let template = store.save_template(None, &work_template()).unwrap();
        let shift = planned("Testjob", "2026-12-12T08:00:00Z", "2026-12-12T16:00:00Z");
        store.insert_activities(Some(template.id), ActivityKind::Work, &[shift]).unwrap();

        let found = december(&store);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].kind, "work");
        assert_eq!(found[0].source, "Eigen");
        assert_eq!(found[0].group.as_deref(), Some("Testjob"));
        assert!(found[0].activity_id.is_some());
        assert!(!found[0].repeats);
    }

    #[test]
    fn sync_does_not_touch_activities() {
        let mut store = Store::open_in_memory().unwrap();
        let shift = planned("Shift", "2026-12-12T08:00:00Z", "2026-12-12T16:00:00Z");
        store.insert_activities(None, ActivityKind::Free, &[shift]).unwrap();
        store.replace_events("Canvas", FeedKind::Canvas, &[]).unwrap();
        let from = NaiveDate::from_ymd_opt(2026, 12, 7).unwrap();
        assert_eq!(store.calendar_between(from, from + Days::new(7)).unwrap().len(), 1);
    }

    #[test]
    fn series_can_be_cut_from_one_activity_onwards() {
        let mut store = Store::open_in_memory().unwrap();
        let weeks = [
            planned("Training", "2026-12-03T18:00:00Z", "2026-12-03T19:30:00Z"),
            planned("Training", "2026-12-10T18:00:00Z", "2026-12-10T19:30:00Z"),
            planned("Training", "2026-12-17T18:00:00Z", "2026-12-17T19:30:00Z"),
        ];
        assert_eq!(store.insert_activities(None, ActivityKind::Training, &weeks).unwrap().len(), 3);
        let all = december(&store);
        assert!(all.iter().all(|activity| activity.repeats));

        // Een training verzetten raakt de andere niet.
        let second = all[1].activity_id.unwrap();
        let moved = planned("Training", "2026-12-11T18:00:00Z", "2026-12-11T19:30:00Z");
        store.update_activity(second, &moved).unwrap();
        assert_eq!(december(&store)[1].start, moved.start);
        assert_eq!(december(&store)[2].start, weeks[2].start);

        // Vanaf de tweede schrappen: de eerste blijft.
        assert_eq!(store.delete_activity(second, true).unwrap(), 2);
        let left = december(&store);
        assert_eq!(left.len(), 1);
        assert_eq!(left[0].start, weeks[0].start);
        assert!(store.delete_activity(second, false).is_err());
    }

    #[test]
    fn single_activity_is_deleted_alone() {
        let mut store = Store::open_in_memory().unwrap();
        let weeks = [
            planned("Training", "2026-12-03T18:00:00Z", "2026-12-03T19:30:00Z"),
            planned("Training", "2026-12-10T18:00:00Z", "2026-12-10T19:30:00Z"),
        ];
        store.insert_activities(None, ActivityKind::Training, &weeks).unwrap();
        let first = december(&store)[0].activity_id.unwrap();
        assert_eq!(store.delete_activity(first, false).unwrap(), 1);
        assert_eq!(december(&store).len(), 1);
    }

    #[test]
    fn editing_a_template_only_changes_future_untouched_activities() {
        let mut store = Store::open_in_memory().unwrap();
        let template = store.save_template(None, &work_template()).unwrap();
        let past = planned("Testjob", "2020-01-06T08:00:00Z", "2020-01-06T16:00:00Z");
        let future = planned("Testjob", "2099-01-05T08:00:00Z", "2099-01-05T16:00:00Z");
        let mut renamed_by_hand = future.clone();
        renamed_by_hand.title = "Inventaris".to_string();
        store
            .insert_activities(Some(template.id), ActivityKind::Work, &[past, future, renamed_by_hand])
            .unwrap();

        let mut changed = work_template();
        changed.name = "Testjob Gent".to_string();
        changed.location = "Magazijn 7".to_string();
        changed.color = None;
        let saved = store.save_template(Some(template.id), &changed).unwrap();
        assert_eq!(saved.color, "orange", "de kleur verhuist mee met de nieuwe naam");

        let mut titles: Vec<(String, Option<String>)> = store
            .conn
            .prepare("SELECT title, location FROM activities ORDER BY id")
            .unwrap()
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        let magazijn = |number: u8| Some(format!("Magazijn {number}"));
        assert_eq!(titles.remove(0), ("Testjob".to_string(), magazijn(3)), "voorbij: blijft");
        assert_eq!(titles.remove(0), ("Testjob Gent".to_string(), magazijn(7)), "toekomst: volgt");
        assert_eq!(titles.remove(0), ("Inventaris".to_string(), magazijn(7)), "eigen titel blijft");
    }

    #[test]
    fn deleting_a_template_keeps_its_activities() {
        let mut store = Store::open_in_memory().unwrap();
        let template = store.save_template(None, &work_template()).unwrap();
        let shift = planned("Testjob", "2026-12-12T08:00:00Z", "2026-12-12T16:00:00Z");
        store.insert_activities(Some(template.id), ActivityKind::Work, &[shift]).unwrap();
        store.delete_template(template.id).unwrap();
        let left = december(&store);
        assert_eq!(left.len(), 1);
        assert_eq!(left[0].group, None);
        assert!(store.delete_template(template.id).is_err());
    }

    #[test]
    fn version_2_database_gets_the_activity_tables() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(SCHEMA_V1).unwrap();
        conn.execute_batch(SCHEMA_V2).unwrap();
        conn.pragma_update(None, "user_version", 2).unwrap();
        conn.execute("INSERT INTO course_colors (course, color) VALUES ('Vak', 'teal')", []).unwrap();

        let mut store = Store::init(conn).unwrap();
        assert_eq!(store.course_colors().unwrap().len(), 1);
        assert!(store.save_template(None, &work_template()).is_ok());
    }

    #[test]
    fn priority_survives_a_sync_and_moves_between_overlapping_events() {
        let mut store = Store::open_in_memory().unwrap();
        let mut lesson = sample_event("les");
        lesson.start = EventTime::from_db_text("2026-12-09T15:00:00Z").unwrap();
        lesson.end = EventTime::from_db_text("2026-12-09T17:00:00Z").unwrap();
        store.replace_events("Outlook", FeedKind::Outlook, std::slice::from_ref(&lesson)).unwrap();
        let shift = planned("Shift", "2026-12-09T16:00:00Z", "2026-12-09T20:00:00Z");
        store.insert_activities(None, ActivityKind::Work, &[shift]).unwrap();

        // Een functie en geen closure: een closure zou `store` lenen terwijl we erin schrijven.
        fn items(store: &Store) -> Vec<StoredEvent> {
            let from = NaiveDate::from_ymd_opt(2026, 12, 7).unwrap();
            store.calendar_between(from, from + Days::new(7)).unwrap()
        }
        let lesson_key = feed_item_key("Outlook", "les");
        let shift_key = items(&store)[1].item_key.clone();
        assert!(shift_key.starts_with("activity:"));

        store.set_priority(&lesson_key, std::slice::from_ref(&shift_key), true).unwrap();
        store.replace_events("Outlook", FeedKind::Outlook, std::slice::from_ref(&lesson)).unwrap();
        let priorities: Vec<bool> = items(&store).iter().map(|item| item.priority).collect();
        assert_eq!(priorities, vec![true, false], "de keuze blijft na een sync");

        // De shift voorrang geven haalt ze weg bij de les.
        store.set_priority(&shift_key, std::slice::from_ref(&lesson_key), true).unwrap();
        let priorities: Vec<bool> = items(&store).iter().map(|item| item.priority).collect();
        assert_eq!(priorities, vec![false, true]);

        store.set_priority(&shift_key, &[], false).unwrap();
        assert!(items(&store).iter().all(|item| !item.priority));
        assert!(store.set_priority("iets", &[], true).is_err());
    }

    #[test]
    fn cancelled_lesson_stays_cancelled_after_a_sync() {
        let mut store = Store::open_in_memory().unwrap();
        let mut lesson = sample_event("les");
        lesson.start = EventTime::from_db_text("2026-12-09T15:00:00Z").unwrap();
        lesson.end = EventTime::from_db_text("2026-12-09T17:00:00Z").unwrap();
        store.replace_events("Outlook", FeedKind::Outlook, std::slice::from_ref(&lesson)).unwrap();
        let key = feed_item_key("Outlook", "les");
        let from = NaiveDate::from_ymd_opt(2026, 12, 7).unwrap();

        store.set_cancelled(&key, true).unwrap();
        store.set_cancelled(&key, true).unwrap();
        store.replace_events("Outlook", FeedKind::Outlook, &[lesson]).unwrap();
        assert!(store.calendar_between(from, from + Days::new(7)).unwrap()[0].cancelled);

        store.set_cancelled(&key, false).unwrap();
        assert!(!store.calendar_between(from, from + Days::new(7)).unwrap()[0].cancelled);
        assert!(store.set_cancelled("les", true).is_err());
    }

    #[test]
    fn deleted_activity_takes_its_priority_along() {
        let mut store = Store::open_in_memory().unwrap();
        let shift = planned("Shift", "2026-12-09T16:00:00Z", "2026-12-09T20:00:00Z");
        store.insert_activities(None, ActivityKind::Work, std::slice::from_ref(&shift)).unwrap();
        let id = december(&store)[0].activity_id.unwrap();
        store.set_priority(&activity_item_key(id), &[], true).unwrap();
        store.set_cancelled(&activity_item_key(id), true).unwrap();
        store.delete_activity(id, false).unwrap();

        // Een nieuwe activiteit kan hetzelfde nummer krijgen, maar niet de oude voorrang.
        store.insert_activities(None, ActivityKind::Work, &[shift]).unwrap();
        assert!(!december(&store)[0].priority);
        assert!(!december(&store)[0].cancelled);
    }

    #[test]
    fn appearance_starts_plain_and_is_remembered() {
        let store = Store::open_in_memory().unwrap();
        assert_eq!(store.appearance().unwrap(), Appearance::default());

        let choice = Appearance {
            background: BackgroundMode::Photo,
            photo_style: PhotoStyle::Clear,
            accent: Accent::Teal,
            text_size: TextSize::Large,
            theme: Theme::Dark,
        };
        store.set_appearance(&choice).unwrap();
        assert_eq!(store.appearance().unwrap(), choice);
    }

    #[test]
    fn unknown_appearance_values_fall_back_to_default() {
        let store = Store::open_in_memory().unwrap();
        set_preference(&store.conn, "background", "glas").unwrap();
        set_preference(&store.conn, "photo_style", "helder").unwrap();
        set_preference(&store.conn, "accent", "goud").unwrap();
        set_preference(&store.conn, "text_size", "reuze").unwrap();
        set_preference(&store.conn, "theme", "nacht").unwrap();
        assert_eq!(store.appearance().unwrap(), Appearance::default());
    }

    #[test]
    fn sync_registration_is_remembered() {
        let store = Store::open_in_memory().unwrap();
        assert_eq!(store.sync_registration().unwrap(), None);
        store.set_sync_registration(r"C:\Apps\hub-app.exe|60").unwrap();
        store.set_sync_registration(r"D:\Nieuw\hub-app.exe|30").unwrap();
        assert_eq!(store.sync_registration().unwrap().as_deref(), Some(r"D:\Nieuw\hub-app.exe|30"));
    }

    const CANVAS_URL: &str = "https://school.example.com/feeds/calendars/user_test.ics";

    #[test]
    fn feeds_are_added_with_unique_names() {
        let store = Store::open_in_memory().unwrap();
        let first = store.add_feed("", FeedKind::Canvas, CANVAS_URL).unwrap();
        assert_eq!(first.name, "Canvas");
        let second = store.add_feed(" ", FeedKind::Canvas, &format!("webcal://{}", &CANVAS_URL[8..])).unwrap();
        assert_eq!(second.name, "Canvas 2");
        assert_eq!(second.url, CANVAS_URL);
        assert!(store.add_feed("canvas", FeedKind::Other, "https://club.example.com/a.ics").unwrap_err().contains("al een agenda"));
        assert!(store.add_feed("Club", FeedKind::Other, "geen link").is_err());
        assert_eq!(store.feeds().unwrap().len(), 2);
    }

    #[test]
    fn renaming_a_feed_keeps_events_and_choices() {
        let mut store = Store::open_in_memory().unwrap();
        let feed = store.add_feed("Canvas", FeedKind::Canvas, CANVAS_URL).unwrap();
        store.replace_events("Canvas", FeedKind::Canvas, &[sample_event("a")]).unwrap();
        store.set_cancelled(&feed_item_key("Canvas", "a"), true).unwrap();

        let renamed = store.update_feed(feed.id, "School", None).unwrap();
        assert_eq!(renamed.url, CANVAS_URL);
        assert!(store.source_status("Canvas").unwrap().is_none());
        assert_eq!(store.source_status("School").unwrap().unwrap().event_count, 1);
        let range_start = NaiveDate::from_ymd_opt(2000, 1, 1).unwrap();
        let events = store.events_between(range_start, NaiveDate::from_ymd_opt(2100, 1, 1).unwrap()).unwrap();
        assert_eq!(events[0].source, "School");
        assert_eq!(events[0].item_key, feed_item_key("School", "a"));
        assert!(events[0].cancelled);
    }

    #[test]
    fn deleting_a_feed_removes_its_events() {
        let mut store = Store::open_in_memory().unwrap();
        let feed = store.add_feed("Canvas", FeedKind::Canvas, CANVAS_URL).unwrap();
        store.replace_events("Canvas", FeedKind::Canvas, &[sample_event("a")]).unwrap();
        store.set_cancelled(&feed_item_key("Canvas", "a"), true).unwrap();
        store.delete_feed(feed.id).unwrap();
        assert!(store.feeds().unwrap().is_empty());
        assert!(store.source_status("Canvas").unwrap().is_none());
        let left: i64 = store.conn.query_row("SELECT COUNT(*) FROM cancellations", [], |row| row.get(0)).unwrap();
        assert_eq!(left, 0);
        assert!(store.delete_feed(feed.id).is_err());
    }

    #[test]
    fn old_settings_feeds_are_imported_once() {
        let store = Store::open_in_memory().unwrap();
        let legacy = vec![
            FeedSettings { name: "Canvas".into(), kind: FeedKind::Canvas, url: CANVAS_URL.into() },
            FeedSettings { name: "Leeg".into(), kind: FeedKind::Outlook, url: String::new() },
        ];
        assert!(store.needs_onboarding().unwrap());
        assert_eq!(store.import_feeds(&legacy).unwrap(), 1);
        assert!(!store.needs_onboarding().unwrap());
        // Weggehaald in de app: komt bij de volgende start niet terug.
        store.delete_feed(store.feeds().unwrap()[0].id).unwrap();
        assert_eq!(store.import_feeds(&legacy).unwrap(), 0);
        assert!(store.feeds().unwrap().is_empty());
    }

    #[test]
    fn onboarding_can_be_skipped() {
        let store = Store::open_in_memory().unwrap();
        store.finish_onboarding().unwrap();
        assert!(!store.needs_onboarding().unwrap());
    }

    fn lesson(key: &str, start: &str, end: &str) -> Event {
        let mut event = sample_event(key);
        event.start = EventTime::from_db_text(start).unwrap();
        event.end = EventTime::from_db_text(end).unwrap();
        event
    }

    fn time(text: &str) -> EventTime {
        EventTime::from_db_text(text).unwrap()
    }

    fn december_events(store: &Store) -> Vec<StoredEvent> {
        let from = NaiveDate::from_ymd_opt(2026, 12, 1).unwrap();
        store.events_between(from, from + Days::new(31)).unwrap()
    }

    /// Doet alsof iets `days` dagen geleden in de prullenbak kwam.
    fn age_trash(store: &Store, days: u64) {
        let old = (Utc::now() - Days::new(days)).format("%Y-%m-%dT%H:%M:%SZ").to_string();
        store.conn.execute("UPDATE activities SET deleted_at = ?1 WHERE deleted_at IS NOT NULL", params![old]).unwrap();
        store.conn.execute("UPDATE hidden SET deleted_at = ?1", params![old]).unwrap();
    }

    #[test]
    fn version_8_database_gets_the_trash() {
        let conn = Connection::open_in_memory().unwrap();
        for schema in [SCHEMA_V1, SCHEMA_V2, SCHEMA_V3, SCHEMA_V4, SCHEMA_V5, SCHEMA_V6, SCHEMA_V7, SCHEMA_V8] {
            conn.execute_batch(schema).unwrap();
        }
        conn.pragma_update(None, "user_version", 8).unwrap();
        conn.execute(
            "INSERT INTO activities (kind, title, all_day, start_at, end_at, created_at)
             VALUES ('free', 'Oud', 0, '2026-12-12T08:00:00Z', '2026-12-12T09:00:00Z', '2026-12-01T08:00:00Z')",
            [],
        )
        .unwrap();

        let store = Store::init(conn).unwrap();
        let found = december(&store);
        assert_eq!(found.len(), 1, "een activiteit van voor de prullenbak blijft staan");
        assert!(store.trash_rows().unwrap().is_empty());
    }

    #[test]
    fn moved_lesson_survives_a_sync_until_the_source_moves_it() {
        let mut store = Store::open_in_memory().unwrap();
        let first = lesson("les", "2026-12-09T08:00:00Z", "2026-12-09T10:00:00Z");
        store.replace_events("Outlook", FeedKind::Outlook, std::slice::from_ref(&first)).unwrap();
        let key = feed_item_key("Outlook", "les");

        store.move_item(&key, time("2026-12-10T13:00:00Z"), time("2026-12-10T15:00:00Z")).unwrap();
        let moved = december_events(&store);
        assert_eq!(moved[0].start, time("2026-12-10T13:00:00Z"));
        assert!(moved[0].moved);
        assert_eq!(store.item_times(&key).unwrap().0, time("2026-12-10T13:00:00Z"));

        // Bijwerken met hetzelfde uur in de bron: de verplaatsing blijft.
        store.replace_events("Outlook", FeedKind::Outlook, std::slice::from_ref(&first)).unwrap();
        assert_eq!(december_events(&store)[0].start, time("2026-12-10T13:00:00Z"));

        // Een tweede keer slepen onthoudt nog altijd het uur van de bron.
        store.move_item(&key, time("2026-12-11T09:00:00Z"), time("2026-12-11T11:00:00Z")).unwrap();
        assert_eq!(december_events(&store)[0].start, time("2026-12-11T09:00:00Z"));

        // De school verzet de les zelf: dat gaat voor op wat de gebruiker sleepte.
        let changed = lesson("les", "2026-12-09T12:00:00Z", "2026-12-09T14:00:00Z");
        store.replace_events("Outlook", FeedKind::Outlook, &[changed]).unwrap();
        let after = december_events(&store);
        assert_eq!(after[0].start, time("2026-12-09T12:00:00Z"));
        assert!(!after[0].moved);
    }

    #[test]
    fn moved_lesson_can_go_back_to_the_source_time() {
        let mut store = Store::open_in_memory().unwrap();
        let first = lesson("les", "2026-12-09T08:00:00Z", "2026-12-09T10:00:00Z");
        store.replace_events("Outlook", FeedKind::Outlook, &[first]).unwrap();
        let key = feed_item_key("Outlook", "les");
        store.move_item(&key, time("2026-12-10T13:00:00Z"), time("2026-12-10T15:00:00Z")).unwrap();
        store.reset_move(&key).unwrap();
        let back = december_events(&store);
        assert_eq!(back[0].start, time("2026-12-09T08:00:00Z"));
        assert!(!back[0].moved);
        assert!(store.move_item(&feed_item_key("Outlook", "weg"), time("2026-12-10T13:00:00Z"), time("2026-12-10T15:00:00Z")).is_err());
    }

    #[test]
    fn moving_an_activity_changes_it_directly() {
        let mut store = Store::open_in_memory().unwrap();
        let shift = planned("Shift", "2026-12-12T08:00:00Z", "2026-12-12T16:00:00Z");
        store.insert_activities(None, ActivityKind::Work, &[shift]).unwrap();
        let key = december(&store)[0].item_key.clone();
        store.move_item(&key, time("2026-12-13T09:00:00Z"), time("2026-12-13T17:00:00Z")).unwrap();
        let found = december(&store);
        assert_eq!(found[0].start, time("2026-12-13T09:00:00Z"));
        assert!(!found[0].moved, "een eigen activiteit heeft geen bron om van af te wijken");
    }

    #[test]
    fn trashed_lesson_stays_away_after_a_sync_and_can_come_back() {
        let mut store = Store::open_in_memory().unwrap();
        let events = [
            lesson("a", "2026-12-09T08:00:00Z", "2026-12-09T10:00:00Z"),
            lesson("b", "2026-12-09T11:00:00Z", "2026-12-09T12:00:00Z"),
        ];
        store.replace_events("Outlook", FeedKind::Outlook, &events).unwrap();
        let key = feed_item_key("Outlook", "a");

        assert_eq!(store.trash_item(&key, false).unwrap(), vec![key.clone()]);
        store.replace_events("Outlook", FeedKind::Outlook, &events).unwrap();
        assert_eq!(december_events(&store).len(), 1);

        let trash = store.trash_rows().unwrap();
        assert_eq!(trash.len(), 1);
        assert_eq!(trash[0].item_key, key);
        assert_eq!(trash[0].title, "Test a");
        assert_eq!(trash[0].source, "Outlook");

        store.restore_item(&key).unwrap();
        assert_eq!(december_events(&store).len(), 2);
        assert!(store.trash_rows().unwrap().is_empty());
        assert!(store.restore_item(&key).is_err(), "twee keer terugzetten kan niet");
    }

    #[test]
    fn trashed_activity_can_be_restored_and_a_series_goes_together() {
        let mut store = Store::open_in_memory().unwrap();
        let weeks = [
            planned("Training", "2026-12-03T18:00:00Z", "2026-12-03T19:30:00Z"),
            planned("Training", "2026-12-10T18:00:00Z", "2026-12-10T19:30:00Z"),
            planned("Training", "2026-12-17T18:00:00Z", "2026-12-17T19:30:00Z"),
        ];
        store.insert_activities(None, ActivityKind::Training, &weeks).unwrap();
        let second = december(&store)[1].item_key.clone();

        // Vanaf de tweede: de eerste blijft staan.
        let gone = store.trash_item(&second, true).unwrap();
        assert_eq!(gone.len(), 2);
        assert_eq!(december(&store).len(), 1);
        assert_eq!(store.trash_rows().unwrap().len(), 2);
        assert!(store.trash_item(&second, false).is_err(), "ligt al in de prullenbak");
        assert!(store.move_item(&second, time("2026-12-11T18:00:00Z"), time("2026-12-11T19:30:00Z")).is_err());

        for key in &gone {
            store.restore_item(key).unwrap();
        }
        assert_eq!(december(&store).len(), 3);
        assert!(december(&store).iter().all(|activity| activity.repeats));

        // Alleen deze: de andere twee blijven.
        assert_eq!(store.trash_item(&second, false).unwrap(), vec![second]);
        assert_eq!(december(&store).len(), 2);
    }

    #[test]
    fn trash_is_emptied_after_thirty_days() {
        let mut store = Store::open_in_memory().unwrap();
        let events = [lesson("a", "2026-12-09T08:00:00Z", "2026-12-09T10:00:00Z")];
        store.replace_events("Outlook", FeedKind::Outlook, &events).unwrap();
        let shift = planned("Shift", "2026-12-12T08:00:00Z", "2026-12-12T16:00:00Z");
        store.insert_activities(None, ActivityKind::Work, &[shift]).unwrap();
        let activity = december(&store)[0].item_key.clone();
        let hidden = feed_item_key("Outlook", "a");
        store.set_cancelled(&activity, true).unwrap();
        store.trash_item(&activity, false).unwrap();
        store.trash_item(&hidden, false).unwrap();

        // Nog geen dertig dagen: alles blijft.
        age_trash(&store, TRASH_DAYS - 1);
        assert_eq!(store.purge_trash().unwrap(), 0);
        assert_eq!(store.trash_rows().unwrap().len(), 2);

        age_trash(&store, TRASH_DAYS + 1);
        assert_eq!(store.purge_trash().unwrap(), 1);
        assert!(store.trash_rows().unwrap().is_empty());
        assert!(store.restore_item(&activity).is_err(), "de activiteit is nu echt weg");
        let marks: i64 = store.conn.query_row("SELECT COUNT(*) FROM cancellations", [], |row| row.get(0)).unwrap();
        assert_eq!(marks, 0, "de markering gaat mee weg, zie delete_activity");

        // De les staat nog in de bron: ze mag niet vanzelf terugkomen.
        assert!(december_events(&store).is_empty());
        // Biedt de bron ze niet meer aan, dan ruimen we ook dat spoor op.
        store.replace_events("Outlook", FeedKind::Outlook, &[]).unwrap();
        store.purge_trash().unwrap();
        let left: i64 = store.conn.query_row("SELECT COUNT(*) FROM hidden", [], |row| row.get(0)).unwrap();
        assert_eq!(left, 0);
    }

    #[test]
    fn renaming_or_deleting_a_feed_takes_moves_and_trash_along() {
        let mut store = Store::open_in_memory().unwrap();
        let feed = store.add_feed("Canvas", FeedKind::Canvas, CANVAS_URL).unwrap();
        let events = [
            lesson("a", "2026-12-09T08:00:00Z", "2026-12-09T10:00:00Z"),
            lesson("b", "2026-12-09T11:00:00Z", "2026-12-09T12:00:00Z"),
        ];
        store.replace_events("Canvas", FeedKind::Canvas, &events).unwrap();
        store.move_item(&feed_item_key("Canvas", "a"), time("2026-12-10T13:00:00Z"), time("2026-12-10T15:00:00Z")).unwrap();
        store.trash_item(&feed_item_key("Canvas", "b"), false).unwrap();

        store.update_feed(feed.id, "School", None).unwrap();
        let shown = december_events(&store);
        assert_eq!(shown.len(), 1);
        assert!(shown[0].moved);
        let trash = store.trash_rows().unwrap();
        assert_eq!(trash[0].item_key, feed_item_key("School", "b"));
        assert_eq!(trash[0].source, "School");

        store.delete_feed(feed.id).unwrap();
        assert!(store.trash_rows().unwrap().is_empty());
        let moves: i64 = store.conn.query_row("SELECT COUNT(*) FROM moves", [], |row| row.get(0)).unwrap();
        assert_eq!(moves, 0);
    }

    fn news_item(link: &str, source: &str, published: &str) -> NewsItem {
        NewsItem {
            link: link.to_string(),
            source: source.to_string(),
            topic: "AI".to_string(),
            title: format!("Titel van {link}"),
            summary: "Samenvatting".to_string(),
            image: Some("https://img.example.com/a.jpg".to_string()),
            published: published.to_string(),
            minutes: Some(4),
            deep: true,
        }
    }

    #[test]
    fn card_data_is_kept_per_card() {
        let store = Store::open_in_memory().unwrap();
        assert_eq!(store.card_data("notes").unwrap(), None);
        store.set_card_data("notes", "melk kopen").unwrap();
        store.set_card_data("countdown", "[]").unwrap();
        assert_eq!(store.card_data("notes").unwrap().as_deref(), Some("melk kopen"));
        assert_eq!(store.card_data("countdown").unwrap().as_deref(), Some("[]"));
        assert!(store.set_card_data("start_layout", "{}").is_err(), "alleen kaarten uit de lijst");
        assert!(store.card_data("onbekend").is_err());
    }

    #[test]
    fn version_9_database_gets_the_news_tables() {
        let conn = Connection::open_in_memory().unwrap();
        for schema in [SCHEMA_V1, SCHEMA_V2, SCHEMA_V3, SCHEMA_V4, SCHEMA_V5, SCHEMA_V6, SCHEMA_V7, SCHEMA_V8, SCHEMA_V9] {
            conn.execute_batch(schema).unwrap();
        }
        conn.pragma_update(None, "user_version", 9).unwrap();

        let store = Store::init(conn).unwrap();
        assert!(store.news(10).unwrap().is_empty());
        assert!(store.news_topics().unwrap().is_empty());
        assert!(store.news_failed().unwrap().is_empty());
        assert_eq!(store.news_checked().unwrap(), None);
    }

    #[test]
    fn news_is_stored_newest_first_and_keeps_its_first_date() {
        let mut store = Store::open_in_memory().unwrap();
        store
            .save_news(&[
                news_item("https://a.example.com/1", "Bron A", "2026-12-08T08:00:00Z"),
                news_item("https://a.example.com/2", "Bron A", "2026-12-09T08:00:00Z"),
            ])
            .unwrap();

        // Dezelfde link nog eens, met een andere titel en een latere datum.
        let mut again = news_item("https://a.example.com/1", "Bron A", "2026-12-09T12:00:00Z");
        again.title = "Nieuwe titel".to_string();
        again.image = None;
        again.minutes = None;
        store.save_news(&[again]).unwrap();

        let stored = store.news(10).unwrap();
        assert_eq!(stored.len(), 2);
        assert_eq!(stored[0].link, "https://a.example.com/2");
        assert_eq!(stored[1].title, "Nieuwe titel");
        assert_eq!(stored[1].published, "2026-12-08T08:00:00Z", "de eerste datum blijft");
        assert_eq!((stored[1].image.clone(), stored[1].minutes), (None, None));
        assert_eq!(store.news(1).unwrap().len(), 1);
    }

    #[test]
    fn news_of_dropped_sources_and_old_news_goes_away() {
        let mut store = Store::open_in_memory().unwrap();
        store
            .save_news(&[
                news_item("https://a.example.com/1", "Bron A", "2026-12-09T08:00:00Z"),
                news_item("https://a.example.com/oud", "Bron A", "2026-10-01T08:00:00Z"),
                news_item("https://b.example.com/1", "Bron B", "2026-12-09T09:00:00Z"),
            ])
            .unwrap();

        assert_eq!(store.keep_news_sources(&["Bron A"]).unwrap(), 1);
        assert_eq!(store.prune_news("2026-11-09T00:00:00Z").unwrap(), 1);
        let left = store.news(10).unwrap();
        assert_eq!(left.len(), 1);
        assert_eq!(left[0].link, "https://a.example.com/1");
    }

    #[test]
    fn own_news_sources_and_the_last_round_are_remembered() {
        let store = Store::open_in_memory().unwrap();
        store.add_news_source("Mijn blog", "https://blog.example.com/feed", true).unwrap();
        assert!(store.add_news_source("Nog eens", "https://blog.example.com/feed", false).is_err());
        let sources = store.news_sources().unwrap();
        assert_eq!(sources.len(), 1);
        assert!(sources[0].deep);
        store.delete_news_source(sources[0].id).unwrap();
        assert!(store.news_sources().unwrap().is_empty());

        store.set_news_topics(&["ai", "security"]).unwrap();
        assert_eq!(store.news_topics().unwrap(), vec!["ai".to_string(), "security".to_string()]);
        store.set_news_topics(&[]).unwrap();
        assert!(store.news_topics().unwrap().is_empty());

        store.set_news_checked("2026-12-09T12:00:00Z", &["Bron A".to_string(), "Bron, met komma".to_string()]).unwrap();
        assert_eq!(store.news_checked().unwrap().as_deref(), Some("2026-12-09T12:00:00Z"));
        assert_eq!(store.news_failed().unwrap(), vec!["Bron A".to_string(), "Bron, met komma".to_string()]);
    }

    #[test]
    fn unknown_source_has_no_status() {
        let store = Store::open_in_memory().unwrap();
        assert!(store.source_status("Bestaat niet").unwrap().is_none());
    }
}
