//! Back-up en terugzetten: een kopie van alles wat de gebruiker zelf maakte.
//!
//! Een back-up is een map in `Documenten\Onefold-backup` met een datum als naam, bv.
//! "2026-12-14 15.30". Daarin staan de database (`hub.db`), de achtergrondfoto en de fotorol.
//! Gewone mappen en bestanden: de gebruiker kan ze zelf bekijken, kopieren of op een stick zetten.
//! Geen extra crate: SQLite maakt de kopie zelf met `VACUUM INTO`.
//!
//! Een gekoppelde gsm (phone.rs) gaat nooit mee: een back-up bewaart geen koppelgeheim, en na het
//! terugzetten zijn alle koppelingen weg. Anders zouden twee pc's met dezelfde koppeling elke
//! opdracht van de gsm elk een keer uitvoeren.

use std::fs;
use std::path::{Path, PathBuf};

use chrono::NaiveDateTime;
use serde::Serialize;

use crate::store::{self, SCHEMA_VERSION, Store};

/// Map in Documenten. Dezelfde map als scripts/install-local.cmd gebruikt.
pub const BACKUP_FOLDER: &str = "Onefold-backup";
const DB_FILE: &str = "hub.db";
/// Wat naast de database in de map met app-gegevens staat en mee moet.
const PHOTO_STEM: &str = "background.";
const ROLL_DIR: &str = "fotorol";
/// Meer tonen heeft geen zin in een lijst in Instellingen.
const MAX_LISTED: usize = 20;

/// Een back-up zoals het venster hem toont.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BackupInfo {
    /// De naam van de map, bv. "2026-12-14 15.30". Ook de sleutel om hem terug te zetten.
    pub name: String,
    /// Grootte van de database in kB, zodat je ziet of er iets in zit.
    pub size_kb: u64,
    /// False als de back-up van een nieuwere versie van de app komt.
    pub usable: bool,
}

/// `Documenten` van de gebruiker. Op Windows kan die map naar OneDrive verhuisd zijn.
pub fn documents_dir() -> Option<PathBuf> {
    documents_for(std::env::consts::OS, |name| std::env::var_os(name).map(PathBuf::from), |path| path.is_dir())
}

/// Losse functie met het systeem en de omgeving als parameter, zodat de test geen echte map nodig heeft.
fn documents_for(os: &str, env: impl Fn(&str) -> Option<PathBuf>, exists: impl Fn(&Path) -> bool) -> Option<PathBuf> {
    if os == "windows" {
        let local = env("USERPROFILE")?.join("Documents");
        if exists(&local) {
            return Some(local);
        }
        // Met OneDrive-back-up staat Documenten in de OneDrive-map.
        if let Some(cloud) = env("OneDrive").map(|dir| dir.join("Documents")).filter(|dir| exists(dir)) {
            return Some(cloud);
        }
        return Some(local);
    }
    Some(env("HOME")?.join("Documents"))
}

/// Naam van een nieuwe map: de datum en het uur, zonder ":" (mag niet in een mapnaam op Windows).
fn folder_name(now: NaiveDateTime, suffix: &str) -> String {
    let base = now.format("%Y-%m-%d %H.%M").to_string();
    if suffix.is_empty() { base } else { format!("{base} {suffix}") }
}

/// Een map die nog niet bestaat: bij twee back-ups in dezelfde minuut krijgt de tweede " (2)".
fn free_folder(root: &Path, name: &str) -> PathBuf {
    let first = root.join(name);
    if !first.exists() {
        return first;
    }
    (2..).map(|n| root.join(format!("{name} ({n})"))).find(|path| !path.exists()).unwrap_or(first)
}

/// Maakt een back-up van de database en de foto's in `data`. Geeft de naam van de map terug.
pub fn make_backup(store: &Store, data: &Path, documents: &Path, now: NaiveDateTime, suffix: &str) -> Result<String, String> {
    let root = documents.join(BACKUP_FOLDER);
    let folder = free_folder(&root, &folder_name(now, suffix));
    fs::create_dir_all(&folder).map_err(|err| format!("map voor de back-up maken mislukt: {err}"))?;
    store.copy_to(&folder.join(DB_FILE))?;
    Store::open(&folder.join(DB_FILE))?.forget_phones()?;
    copy_photos(data, &folder)?;
    Ok(folder.file_name().and_then(|name| name.to_str()).unwrap_or_default().to_string())
}

/// De back-ups in `Documenten\Onefold-backup`, de nieuwste eerst. Een map zonder datum als naam
/// of zonder database (zoals "Local" van het installatiescript) telt niet.
pub fn list_backups(documents: &Path) -> Result<Vec<BackupInfo>, String> {
    let root = documents.join(BACKUP_FOLDER);
    let entries = match fs::read_dir(&root) {
        Ok(entries) => entries,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(err) => return Err(format!("map met back-ups lezen mislukt: {err}")),
    };
    let mut found: Vec<BackupInfo> = entries
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_str()?.to_string();
            let db = entry.path().join(DB_FILE);
            if !starts_with_date(&name) || !db.is_file() {
                return None;
            }
            let size_kb = db.metadata().map(|meta| meta.len() / 1024).unwrap_or(0);
            let usable = store::schema_version_of(&db).is_ok_and(|version| version <= SCHEMA_VERSION);
            Some(BackupInfo { name, size_kb, usable })
        })
        .collect();
    found.sort_by(|a, b| b.name.cmp(&a.name));
    found.truncate(MAX_LISTED);
    Ok(found)
}

/// "2026-12-14 ..." : vier cijfers, streepje, twee cijfers, streepje, twee cijfers.
fn starts_with_date(name: &str) -> bool {
    let bytes = name.as_bytes();
    bytes.len() >= 10
        && bytes[4] == b'-'
        && bytes[7] == b'-'
        && [0, 1, 2, 3, 5, 6, 8, 9].iter().all(|&index| bytes[index].is_ascii_digit())
}

/// Zet back-up `name` terug. Eerst gaat er een kopie van wat er nu is naar een eigen map
/// ("... voor terugzetten"), zodat je ook dit nog ongedaan kan maken. Geeft die naam terug.
pub fn restore_backup(name: &str, data: &Path, documents: &Path, now: NaiveDateTime) -> Result<String, String> {
    // Alleen een naam uit de lijst: zo kan er nooit een pad als "..\..\iets" binnensluipen.
    let known = list_backups(documents)?;
    let Some(info) = known.iter().find(|info| info.name == name) else {
        return Err("die back-up bestaat niet meer".to_string());
    };
    if !info.usable {
        return Err("die back-up komt van een nieuwere versie van de app. Werk de app eerst bij".to_string());
    }
    let source = documents.join(BACKUP_FOLDER).join(name);
    let db_path = data.join(DB_FILE);

    // Eerst de huidige gegevens veilig zetten. Lukt dat niet, dan veranderen we niets.
    let safety = {
        let current = Store::open(&db_path)?;
        make_backup(&current, data, documents, now, "voor terugzetten")?
    };

    // Via een tijdelijk bestand: valt de pc uit tijdens het kopieren, dan blijft de oude database heel.
    let temp = data.join("hub.db.restore");
    fs::copy(source.join(DB_FILE), &temp).map_err(|err| format!("back-up kopieren mislukt: {err}"))?;
    if let Err(err) = fs::rename(&temp, &db_path) {
        let _ = fs::remove_file(&temp);
        return Err(format!("de database is even bezet, wellicht werkt de app net bij. Probeer het zo opnieuw ({err})"));
    }
    // Ook een oudere back-up kan koppelingen hebben: hier altijd vergeten.
    Store::open(&db_path)?.forget_phones()?;
    remove_photos(data)?;
    copy_photos(&source, data)?;
    Ok(safety)
}

/// Kopieert de achtergrondfoto en de fotorol van map `from` naar map `to`.
fn copy_photos(from: &Path, to: &Path) -> Result<(), String> {
    let failed = |err: std::io::Error| format!("foto's kopieren mislukt: {err}");
    for entry in fs::read_dir(from).map_err(failed)?.flatten() {
        let name = entry.file_name();
        let text = name.to_string_lossy();
        if text.starts_with(PHOTO_STEM) && entry.path().is_file() {
            fs::copy(entry.path(), to.join(&name)).map_err(failed)?;
        }
    }
    let roll = from.join(ROLL_DIR);
    if roll.is_dir() {
        fs::create_dir_all(to.join(ROLL_DIR)).map_err(failed)?;
        for entry in fs::read_dir(&roll).map_err(failed)?.flatten() {
            if entry.path().is_file() {
                fs::copy(entry.path(), to.join(ROLL_DIR).join(entry.file_name())).map_err(failed)?;
            }
        }
    }
    Ok(())
}

/// Haalt de foto's weg voor het terugzetten: anders bleef een foto staan die de back-up niet had.
fn remove_photos(data: &Path) -> Result<(), String> {
    let failed = |err: std::io::Error| format!("oude foto's weghalen mislukt: {err}");
    for entry in fs::read_dir(data).map_err(failed)?.flatten() {
        if entry.file_name().to_string_lossy().starts_with(PHOTO_STEM) && entry.path().is_file() {
            fs::remove_file(entry.path()).map_err(failed)?;
        }
    }
    let roll = data.join(ROLL_DIR);
    if roll.is_dir() {
        fs::remove_dir_all(&roll).map_err(failed)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::NaiveDate;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("hub-core-backup-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn at(hour: u32, minute: u32) -> NaiveDateTime {
        NaiveDate::from_ymd_opt(2026, 12, 14).unwrap().and_hms_opt(hour, minute, 0).unwrap()
    }

    #[test]
    fn documents_on_windows_prefer_the_local_folder_then_onedrive() {
        let env = |name: &str| match name {
            "USERPROFILE" => Some(PathBuf::from(r"C:\Users\test")),
            "OneDrive" => Some(PathBuf::from(r"C:\Users\test\OneDrive")),
            _ => None,
        };
        let local = documents_for("windows", env, |_| true).unwrap();
        assert_eq!(local, PathBuf::from(r"C:\Users\test").join("Documents"));
        let cloud = documents_for("windows", env, |path| path.starts_with(r"C:\Users\test\OneDrive")).unwrap();
        assert_eq!(cloud, PathBuf::from(r"C:\Users\test\OneDrive").join("Documents"));
        let mac = documents_for("macos", |_| Some(PathBuf::from("/Users/test")), |_| true).unwrap();
        assert_eq!(mac, PathBuf::from("/Users/test").join("Documents"));
    }

    #[test]
    fn only_dated_folders_with_a_database_are_listed_newest_first() {
        assert!(starts_with_date("2026-12-14 15.30"));
        assert!(!starts_with_date("Local"));
        assert!(!starts_with_date("2026-1-14"));

        let docs = temp_dir("list");
        let root = docs.join(BACKUP_FOLDER);
        for name in ["2026-12-01 10.00", "2026-12-14 09.00", "Local"] {
            fs::create_dir_all(root.join(name)).unwrap();
            Store::open(&root.join(name).join(DB_FILE)).unwrap();
        }
        fs::create_dir_all(root.join("2026-12-15 leeg")).unwrap();
        let names: Vec<String> = list_backups(&docs).unwrap().into_iter().map(|info| info.name).collect();
        assert_eq!(names, ["2026-12-14 09.00", "2026-12-01 10.00"]);
        assert!(list_backups(&docs.join("bestaat-niet")).unwrap().is_empty());
    }

    #[test]
    fn a_backup_holds_the_database_and_the_photos_and_comes_back() {
        let docs = temp_dir("docs");
        let data = temp_dir("data");
        fs::write(data.join("background.jpg"), b"foto-1").unwrap();
        fs::create_dir_all(data.join(ROLL_DIR)).unwrap();
        fs::write(data.join(ROLL_DIR).join("1.jpg"), b"rol-1").unwrap();
        {
            let store = Store::open(&data.join(DB_FILE)).unwrap();
            store.set_card_data("notes", "eerste versie").unwrap();
        }

        let name = make_backup(&Store::open(&data.join(DB_FILE)).unwrap(), &data, &docs, at(15, 30), "").unwrap();
        assert_eq!(name, "2026-12-14 15.30");
        // Twee keer in dezelfde minuut: een tweede map, de eerste blijft.
        let again = make_backup(&Store::open(&data.join(DB_FILE)).unwrap(), &data, &docs, at(15, 30), "").unwrap();
        assert_eq!(again, "2026-12-14 15.30 (2)");

        // Daarna verandert alles: andere notitie, andere foto, geen fotorol meer.
        Store::open(&data.join(DB_FILE)).unwrap().set_card_data("notes", "tweede versie").unwrap();
        fs::write(data.join("background.jpg"), b"foto-2").unwrap();
        fs::write(data.join("background.png"), b"foto-3").unwrap();
        fs::remove_dir_all(data.join(ROLL_DIR)).unwrap();

        let safety = restore_backup("2026-12-14 15.30", &data, &docs, at(16, 0)).unwrap();
        assert_eq!(safety, "2026-12-14 16.00 voor terugzetten");
        let store = Store::open(&data.join(DB_FILE)).unwrap();
        assert_eq!(store.card_data("notes").unwrap().as_deref(), Some("eerste versie"));
        assert_eq!(fs::read(data.join("background.jpg")).unwrap(), b"foto-1");
        assert!(!data.join("background.png").exists());
        assert_eq!(fs::read(data.join(ROLL_DIR).join("1.jpg")).unwrap(), b"rol-1");

        // De veiligheidskopie heeft de tweede versie, dus ook het terugzetten kan terug.
        let kept = Store::open(&docs.join(BACKUP_FOLDER).join(&safety).join(DB_FILE)).unwrap();
        assert_eq!(kept.card_data("notes").unwrap().as_deref(), Some("tweede versie"));
    }

    #[test]
    fn a_backup_never_holds_a_phone_pairing_and_a_restore_forgets_them() {
        let docs = temp_dir("phones-docs");
        let data = temp_dir("phones-data");
        let phone = crate::phone::PhoneRow {
            id: "pair-id-made-up-0001".to_string(),
            name: "Gsm".to_string(),
            secret: "GEHEIM-VERZONNEN-GEHEIM-VERZONNEN-GEHEIM-0".to_string(),
            pc_token: "TOKEN-VERZONNEN".to_string(),
            paired_at: "2026-12-14T15:00:00".to_string(),
            claimed: true,
            last_seen: None,
            last_seq: 0,
            snapshot_hash: None,
            snapshot_version: 0,
            retry_after: None,
        };
        Store::open(&data.join(DB_FILE)).unwrap().add_phone(&phone).unwrap();
        let name = make_backup(&Store::open(&data.join(DB_FILE)).unwrap(), &data, &docs, at(15, 30), "").unwrap();
        let copy = docs.join(BACKUP_FOLDER).join(&name).join(DB_FILE);
        assert!(Store::open(&copy).unwrap().phones().unwrap().is_empty());
        // Ook niet meer ergens in het bestand zelf.
        let bytes = fs::read(&copy).unwrap();
        assert!(!bytes.windows(phone.secret.len()).any(|window| window == phone.secret.as_bytes()));
        // De pc zelf houdt zijn koppeling tot je terugzet.
        assert_eq!(Store::open(&data.join(DB_FILE)).unwrap().phones().unwrap().len(), 1);
        restore_backup(&name, &data, &docs, at(16, 0)).unwrap();
        assert!(Store::open(&data.join(DB_FILE)).unwrap().phones().unwrap().is_empty());
    }

    #[test]
    fn unknown_or_newer_backups_are_refused() {
        let docs = temp_dir("refuse-docs");
        let data = temp_dir("refuse-data");
        Store::open(&data.join(DB_FILE)).unwrap();
        assert!(restore_backup("..\\..\\iets", &data, &docs, at(9, 0)).unwrap_err().contains("bestaat niet"));

        let newer = docs.join(BACKUP_FOLDER).join("2026-12-14 08.00");
        fs::create_dir_all(&newer).unwrap();
        let conn = rusqlite::Connection::open(newer.join(DB_FILE)).unwrap();
        conn.pragma_update(None, "user_version", SCHEMA_VERSION + 1).unwrap();
        drop(conn);
        let listed = list_backups(&docs).unwrap();
        assert!(!listed[0].usable);
        assert!(restore_backup("2026-12-14 08.00", &data, &docs, at(9, 0)).unwrap_err().contains("nieuwere versie"));
    }
}
