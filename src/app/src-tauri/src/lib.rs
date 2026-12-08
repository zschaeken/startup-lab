//! De commando's die het venster (Svelte) aan Rust kan vragen.
//!
//! Het venster leest alleen de lokale database. Internet is enkel nodig voor "sync nu".

use chrono::{Days, Local, Utc};
use serde::Serialize;

use hub_core::settings;
use hub_core::status::{self, StatusView};
use hub_core::store::Store;
use hub_core::sync;
use hub_core::week::{self, WeekView};

/// Alles wat de statusbalk nodig heeft.
#[derive(Serialize)]
struct Overview {
    /// Waar het instellingenbestand staat, zodat de gebruiker het kan openen.
    settings_path: String,
    /// Uitleg als er nog niets te syncen valt of het bestand een fout heeft.
    problem: Option<String>,
    feeds: Vec<StatusView>,
    /// True als de app bij het openen meteen moet syncen.
    needs_sync: bool,
}

/// De week rond vandaag, verschoven met `offset_weeks` (-1 = vorige week).
#[tauri::command]
fn load_week(offset_weeks: i64) -> Result<WeekView, String> {
    let today = Local::now().date_naive();
    let this_week = week::week_start(today);
    let start = shift_weeks(this_week, offset_weeks).ok_or("die week ligt te ver weg")?;
    let end = start.checked_add_days(Days::new(7)).ok_or("die week ligt te ver weg")?;

    let store = open_store()?;
    let events = store.events_between(start, end)?;
    // Local = de tijdzone van deze computer, zodat ook de Mac-gebruiker juiste uren ziet.
    Ok(week::build_week(start, today, &events, &Local))
}

/// Status per feed uit de instellingen, met teksten als "bijgewerkt 5 min geleden".
#[tauri::command]
fn load_overview() -> Result<Overview, String> {
    let path = settings::default_path().map_err(|err| err.to_string())?;
    let settings_path = path.display().to_string();

    let settings = match settings::load_or_create(&path) {
        Ok(settings) => settings,
        // Een fout in het bestand tonen we in de app in plaats van te crashen.
        Err(err) => {
            return Ok(Overview { settings_path, problem: Some(err.to_string()), feeds: Vec::new(), needs_sync: false });
        }
    };

    let store = open_store()?;
    let now = Utc::now();
    let mut feeds = Vec::new();
    let mut statuses = Vec::new();
    for feed in settings.active_feeds() {
        let current = store.source_status(&feed.name)?;
        feeds.push(status::describe(&feed.name, current.as_ref(), now));
        statuses.push(current);
    }

    let problem = feeds
        .is_empty()
        .then(|| "Nog geen feed-links ingevuld. Open het instellingenbestand en plak je links.".to_string());
    let needs_sync = status::needs_sync(statuses.iter().map(Option::as_ref), now);
    Ok(Overview { settings_path, problem, feeds, needs_sync })
}

/// Haalt alle feeds nu op. Duurt een paar seconden, dus niet op de hoofdthread:
/// anders bevriest het venster zolang de download loopt.
#[tauri::command]
async fn sync_now() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(run_sync)
        .await
        .map_err(|err| format!("sync onverwacht gestopt: {err}"))?
}

fn run_sync() -> Result<(), String> {
    let path = settings::default_path().map_err(|err| err.to_string())?;
    let settings = settings::load_or_create(&path).map_err(|err| err.to_string())?;
    let db_path = settings::default_db_path().map_err(|err| err.to_string())?;
    // Mislukte feeds staan daarna als status in de database. Dat is geen fout van
    // dit commando: de statusbalk toont het per feed.
    sync::run(&settings, &db_path).map(|_| ())
}

fn open_store() -> Result<Store, String> {
    let db_path = settings::default_db_path().map_err(|err| err.to_string())?;
    Store::open(&db_path)
}

fn shift_weeks(start: chrono::NaiveDate, offset_weeks: i64) -> Option<chrono::NaiveDate> {
    let days = Days::new(offset_weeks.unsigned_abs().checked_mul(7)?);
    if offset_weeks >= 0 { start.checked_add_days(days) } else { start.checked_sub_days(days) }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![load_week, load_overview, sync_now])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
