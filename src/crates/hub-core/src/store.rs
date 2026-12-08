//! Lokale SQLite-database met de gesyncte events en de status per bron.
//!
//! De app leest altijd hieruit, nooit rechtstreeks van internet. Zo werkt hij offline.

use std::collections::HashMap;
use std::fs;
use std::path::Path;

use chrono::{Days, NaiveDate, Utc};
use rusqlite::{Connection, OptionalExtension, params};

use crate::activities::{self, ActivityKind, PlannedActivity, Template, TemplateInput};
use crate::appearance::{Appearance, BackgroundMode, PhotoStyle};
use crate::colors;
use crate::favicon::Icon;
use crate::links::{self, Link};
use crate::model::{Event, EventTime};
use crate::feeds::{self, Feed};
use crate::settings::{FeedKind, FeedSettings};

/// Verhoog dit bij elke wijziging aan de tabellen en voeg een migratiestap toe.
const SCHEMA_VERSION: i32 = 8;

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
                "SELECT e.source, s.kind, e.title, e.description, e.location, e.url, e.start_at, e.end_at,
                        e.key, p.item IS NOT NULL, c.item IS NOT NULL
                 FROM events e JOIN sources s ON s.name = e.source
                 LEFT JOIN priorities p ON p.item = 'feed:' || e.source || ':' || e.key
                 LEFT JOIN cancellations c ON c.item = 'feed:' || e.source || ':' || e.key
                 WHERE e.start_at < ?2 AND e.end_at >= ?1
                 ORDER BY e.start_at",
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
                ))
            })
            .map_err(db_error)?;

        let mut events = Vec::new();
        for row in rows {
            let (source, kind, title, description, location, url, start, end, key, priority, cancelled) =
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
    pub fn set_link_icon(&self, id: i64, icon: Option<&Icon>) -> Result<(), String> {
        let (bytes, mime) = match icon {
            Some(icon) => (Some(icon.bytes.as_slice()), Some(icon.mime)),
            None => (None, None),
        };
        self.conn
            .execute(
                "UPDATE links SET icon = ?2, icon_type = ?3, icon_checked = ?4 WHERE id = ?1",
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
                 WHERE a.start_at < ?2 AND a.end_at >= ?1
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
            .ok_or_else(|| "dat template bestaat niet meer".to_string())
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
            return Err(format!("er bestaat al een template \"{}\"", clean.name));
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
            return Err("dat template bestaat niet meer".to_string());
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
    ) -> Result<usize, String> {
        let now = now_text();
        let tx = self.conn.transaction().map_err(db_error)?;
        let mut series: Option<i64> = None;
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
            // De reeks krijgt het nummer van de eerste activiteit.
            if index == 0 && planned.len() > 1 {
                let first = tx.last_insert_rowid();
                tx.execute("UPDATE activities SET series = ?1 WHERE id = ?1", params![first])
                    .map_err(db_error)?;
                series = Some(first);
            }
        }
        tx.commit().map_err(db_error)?;
        Ok(planned.len())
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

    /// De keuze voor de achtergrond. Ontbreekt ze of is de waarde onbekend,
    /// dan geldt de standaard: een rare waarde mag het venster nooit breken.
    pub fn appearance(&self) -> Result<Appearance, String> {
        let background = self.preference("background")?.as_deref().and_then(BackgroundMode::parse).unwrap_or_default();
        let photo_style = self.preference("photo_style")?.as_deref().and_then(PhotoStyle::parse).unwrap_or_default();
        Ok(Appearance { background, photo_style })
    }

    pub fn set_appearance(&self, choice: &Appearance) -> Result<(), String> {
        // Beide waarden samen, zodat er nooit een half bewaarde keuze staat.
        let transaction = self.conn.unchecked_transaction().map_err(db_error)?;
        set_preference(&transaction, "background", choice.background.as_str())?;
        set_preference(&transaction, "photo_style", choice.photo_style.as_str())?;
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
        for table in MARK_TABLES {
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
    let (old_prefix, new_prefix) = (feed_item_key(old, ""), feed_item_key(new, ""));
    for table in MARK_TABLES {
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

fn set_preference(conn: &Connection, key: &str, value: &str) -> Result<(), String> {
    conn.execute(
        "INSERT INTO preferences (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = ?2",
        params![key, value],
    )
    .map(|_| ())
    .map_err(db_error)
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

        // Geen logo gevonden: niet meteen opnieuw proberen, en het tegeltje blijft een letter.
        store.set_link_icon(link.id, None).unwrap();
        assert!(store.links_needing_icon().unwrap().is_empty());
        assert!(store.links().unwrap()[0].icon.is_none());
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
        assert_eq!(store.insert_activities(None, ActivityKind::Training, &weeks).unwrap(), 3);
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

        let choice = Appearance { background: BackgroundMode::Photo, photo_style: PhotoStyle::Clear };
        store.set_appearance(&choice).unwrap();
        assert_eq!(store.appearance().unwrap(), choice);
    }

    #[test]
    fn unknown_appearance_values_fall_back_to_default() {
        let store = Store::open_in_memory().unwrap();
        set_preference(&store.conn, "background", "glas").unwrap();
        set_preference(&store.conn, "photo_style", "helder").unwrap();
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

    #[test]
    fn unknown_source_has_no_status() {
        let store = Store::open_in_memory().unwrap();
        assert!(store.source_status("Bestaat niet").unwrap().is_none());
    }
}
