//! Lokale SQLite-database met de gesyncte events en de status per bron.
//!
//! De app leest altijd hieruit, nooit rechtstreeks van internet. Zo werkt hij offline.

use std::collections::HashMap;
use std::fs;
use std::path::Path;

use chrono::{Days, NaiveDate, Utc};
use rusqlite::{Connection, OptionalExtension, params};

use crate::colors;
use crate::links::{self, Link};
use crate::model::{Event, EventTime};
use crate::settings::FeedKind;

/// Verhoog dit bij elke wijziging aan de tabellen en voeg een migratiestap toe.
const SCHEMA_VERSION: i32 = 2;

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
        self.conn.pragma_update(None, "user_version", SCHEMA_VERSION).map_err(db_error)?;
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
        let from_text = (from - Days::new(1)).format("%Y-%m-%d").to_string();
        let to_text = (to + Days::new(1)).format("%Y-%m-%d").to_string();
        let mut statement = self
            .conn
            .prepare(
                "SELECT e.source, s.kind, e.title, e.description, e.location, e.url, e.start_at, e.end_at
                 FROM events e JOIN sources s ON s.name = e.source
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
                ))
            })
            .map_err(db_error)?;

        let mut events = Vec::new();
        for row in rows {
            let (source, kind, title, description, location, url, start, end) = row.map_err(db_error)?;
            // Een rij met een kapotte datum slaan we over in plaats van de hele week te laten falen.
            let (Some(start), Some(end)) = (EventTime::from_db_text(&start), EventTime::from_db_text(&end)) else {
                continue;
            };
            events.push(StoredEvent { source, kind, title, description, location, url, start, end });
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
            .prepare("SELECT id, name, url, grp, favorite FROM links ORDER BY id")
            .map_err(db_error)?;
        let links = statement
            .query_map([], |row| Ok(Link::new(row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?)))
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

fn now_text() -> String {
    Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string()
}

fn db_error(err: rusqlite::Error) -> String {
    format!("databasefout: {err}")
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
    fn unknown_source_has_no_status() {
        let store = Store::open_in_memory().unwrap();
        assert!(store.source_status("Bestaat niet").unwrap().is_none());
    }
}
