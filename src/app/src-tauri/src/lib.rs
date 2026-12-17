//! De commando's die het venster (Svelte) aan Rust kan vragen.
//!
//! Het venster leest alleen de lokale database. Internet is enkel nodig voor "nu bijwerken".
//!
//! Bijna alle commando's dragen `#[tauri::command(async)]`: Tauri voert ze dan uit op een
//! werkthread in plaats van op de hoofdthread. Zo hapert het venster niet als de database
//! even moet wachten op de achtergrondtaak. Elk commando opent zijn eigen verbinding,
//! dus ze zitten elkaar niet in de weg.

use chrono::{Datelike, Days, Local, Months, NaiveDate, Utc};
use serde::Serialize;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use hub_core::activities::{self, ActivityEdit, ActivityInput, Template, TemplateInput};
use hub_core::appearance::{self, Appearance, BackgroundMode};
use hub_core::backup;
use hub_core::cardfeed::{self, CardFeedView};
use hub_core::export;
use hub_core::travel;
use hub_core::cards::{self, WorkHours};
use hub_core::favicon::{self, Icon};
use hub_core::feeds::FeedSummary;
use hub_core::links::Link;
use hub_core::login;
use hub_core::news::{self, NewsFeed, NewsSettings};
use hub_core::paths;
use hub_core::phone::{self, NewPairing, PhoneSync, PhoneView};
use hub_core::schedule;
use hub_core::settings::{self, FeedKind};
use hub_core::status::{self, StatusSummary, StatusView};
use hub_core::store::Store;
use hub_core::sync;
use hub_core::trash::{self, TrashItem};
use hub_core::week::{self, MonthView, WeekView};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

/// Alles wat de statusbalk nodig heeft.
#[derive(Serialize)]
struct Overview {
    /// Waar het instellingenbestand staat, zodat de gebruiker het kan openen.
    settings_path: String,
    /// Uitleg als het instellingenbestand een fout heeft. Zonder agenda's toont het
    /// venster zelf een knop om er een te koppelen.
    problem: Option<String>,
    feeds: Vec<StatusView>,
    /// Een regel voor alle feeds samen, voor onderaan de zijbalk.
    summary: Option<StatusSummary>,
    /// True als de app bij het openen meteen moet syncen.
    needs_sync: bool,
}

/// De week rond vandaag, verschoven met `offset_weeks` (-1 = vorige week).
#[tauri::command(async)]
fn load_week(offset_weeks: i64) -> Result<WeekView, String> {
    let today = Local::now().date_naive();
    let this_week = week::week_start(today);
    let start = shift_weeks(this_week, offset_weeks).ok_or("die week ligt te ver weg")?;
    let end = start.checked_add_days(Days::new(7)).ok_or("die week ligt te ver weg")?;

    let store = open_store()?;
    let events = store.calendar_between(start, end)?;
    let colors = store.course_colors()?;
    // Local = de tijdzone van deze computer, zodat ook de Mac-gebruiker juiste uren ziet.
    Ok(week::build_week(start, today, &events, &Local, &colors))
}

/// De maand rond vandaag, verschoven met `offset_months` (-1 = vorige maand).
#[tauri::command(async)]
fn load_month(offset_months: i64) -> Result<MonthView, String> {
    let today = Local::now().date_naive();
    let this_month = today.with_day(1).ok_or("ongeldige datum")?;
    let month = shift_months(this_month, offset_months).ok_or("die maand ligt te ver weg")?;
    let (start, end) = week::month_range(month).ok_or("die maand ligt te ver weg")?;

    let store = open_store()?;
    let events = store.calendar_between(start, end)?;
    let colors = store.course_colors()?;
    week::build_month(month, today, &events, &Local, &colors).ok_or_else(|| "die maand ligt te ver weg".to_string())
}

/// Kleur voor alle events van een vak. `color` leeg = terug naar de standaardkleur.
#[tauri::command(async)]
fn set_course_color(course: String, color: Option<String>) -> Result<(), String> {
    open_store()?.set_course_color(&course, color.as_deref())
}

#[tauri::command(async)]
fn load_links() -> Result<Vec<Link>, String> {
    open_store()?.links()
}

#[tauri::command(async)]
fn add_link(name: String, url: String, group: String, favorite: bool) -> Result<Link, String> {
    open_store()?.add_link(&name, &url, &group, favorite)
}

#[tauri::command(async)]
fn update_link(id: i64, name: String, url: String, group: String) -> Result<(), String> {
    open_store()?.update_link(id, &name, &url, &group)
}

#[tauri::command(async)]
fn delete_link(id: i64) -> Result<(), String> {
    open_store()?.delete_link(id)
}

/// Kaarten van de startpagina als JSON-tekst, of leeg voor de standaardindeling.
#[tauri::command(async)]
fn load_start_layout() -> Result<Option<String>, String> {
    open_store()?.start_layout()
}

#[tauri::command(async)]
fn save_start_layout(json: String) -> Result<(), String> {
    open_store()?.set_start_layout(&json)
}

#[tauri::command(async)]
fn set_link_favorite(id: i64, favorite: bool) -> Result<(), String> {
    open_store()?.set_link_favorite(id, favorite)
}

/// Haalt de ontbrekende logo's van links op. Geeft het aantal nieuwe logo's terug,
/// zodat het venster alleen herlaadt als er iets veranderd is.
/// Op een aparte thread: een trage website mag het venster niet laten hangen.
#[tauri::command]
async fn fetch_link_icons() -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(fetch_missing_icons)
        .await
        .map_err(|err| format!("logo's ophalen onverwacht gestopt: {err}"))?
}

/// Voorkomt dat twee oproepen (na "toevoegen" en bij het laden) dezelfde sites tegelijk vragen.
static FETCHING_ICONS: AtomicBool = AtomicBool::new(false);

fn fetch_missing_icons() -> Result<usize, String> {
    if FETCHING_ICONS.swap(true, Ordering::SeqCst) {
        return Ok(0);
    }
    let result = fetch_icons_until_done();
    FETCHING_ICONS.store(false, Ordering::SeqCst);
    result
}

fn fetch_icons_until_done() -> Result<usize, String> {
    let store = open_store()?;
    // Per logo maar een keer vragen, ook als er drie links naar dezelfde site zijn.
    let mut by_site: HashMap<String, Option<Icon>> = HashMap::new();
    let mut found = 0;
    // Opnieuw kijken na elke ronde: er kan intussen een link bijgekomen zijn.
    // Elke link krijgt icon_checked, ook zonder logo, dus de lus stopt altijd.
    loop {
        let pending = store.links_needing_icon()?;
        if pending.is_empty() {
            return Ok(found);
        }
        for (id, url) in pending {
            let icon = by_site
                .entry(favicon::icon_key(&url))
                .or_insert_with(|| favicon::fetch_icon(&url).ok());
            if icon.is_some() {
                found += 1;
            }
            store.set_link_icon(id, icon.as_ref())?;
        }
    }
}

/// Wat de kleine kaarten op Start nodig hebben, in een keer: zo vraagt de pagina het maar een keer.
#[derive(Serialize)]
struct StartExtras {
    /// Bewaarde tekst (JSON) van de kaarten Aftellen, Kladblok, Werkuren en Taken.
    countdown: Option<String>,
    notes: Option<String>,
    hours: Option<String>,
    todo: Option<String>,
    /// Spaardoel en de reis voor Openbaar vervoer (JSON van de kaart).
    savings: Option<String>,
    travel: Option<String>,
    /// De examenperiode en de studie-uren (JSON, zie exams.ts in het venster).
    exams: Option<String>,
    work: WorkHours,
    /// Nummers van de foto's in de fotorol.
    roll: Vec<u32>,
}

#[tauri::command(async)]
fn load_start_extras() -> Result<StartExtras, String> {
    let store = open_store()?;
    let now = Utc::now();
    let (from, to) = cards::hours_range(now.with_timezone(&Local).date_naive());
    let shifts = cards::shifts(&store.activities_between(from, to)?);
    Ok(StartExtras {
        countdown: store.card_data("countdown")?,
        notes: store.card_data("notes")?,
        hours: store.card_data("hours")?,
        todo: store.card_data("todo")?,
        savings: store.card_data("savings")?,
        travel: store.card_data("travel")?,
        exams: store.card_data("exams")?,
        work: cards::work_hours(&shifts, now, &Local),
        roll: appearance::roll_photos(&data_dir()?)?,
    })
}

#[tauri::command(async)]
fn save_card_data(name: String, data: String) -> Result<(), String> {
    open_store()?.set_card_data(&name, &data)
}

/// Krijgt een foto voor de fotorol als ruwe bytes en geeft haar nummer terug.
/// Blijft op de hoofdthread, zoals `set_background_photo`: het leent de bytes uit de aanvraag.
#[tauri::command]
fn add_roll_photo(request: tauri::ipc::Request<'_>) -> Result<u32, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("geen foto ontvangen".to_string());
    };
    appearance::add_roll_photo(&data_dir()?, bytes)
}

/// Een foto uit de fotorol als ruwe bytes. Leeg als ze er niet meer is.
#[tauri::command(async)]
fn load_roll_photo(id: u32) -> Result<tauri::ipc::Response, String> {
    let bytes = appearance::load_roll_photo(&data_dir()?, id)?.unwrap_or_default();
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command(async)]
fn remove_roll_photo(id: u32) -> Result<(), String> {
    appearance::remove_roll_photo(&data_dir()?, id)
}

/// Het bewaarde nieuws voor de kaart op Start. Leest alleen de database.
#[tauri::command(async)]
fn load_news() -> Result<NewsFeed, String> {
    news::feed(&open_store()?)
}

/// Onderwerpen en eigen bronnen, voor het venster "Nieuws aanpassen".
#[tauri::command(async)]
fn load_news_settings() -> Result<NewsSettings, String> {
    news::settings(&open_store()?)
}

#[tauri::command(async)]
fn save_news_topics(topics: Vec<String>) -> Result<(), String> {
    news::set_topics(&open_store()?, &topics)
}

#[tauri::command(async)]
fn add_news_source(name: String, url: String, deep: bool) -> Result<(), String> {
    news::add_source(&open_store()?, &name, &url, deep)
}

/// Een eigen onderwerp ("gezondheid"): de app zoekt er zelf een bron bij (de zoekfeed van Google Nieuws).
#[tauri::command(async)]
fn add_news_topic(word: String) -> Result<(), String> {
    news::add_topic(&open_store()?, &word)
}

#[tauri::command(async)]
fn delete_news_source(id: i64) -> Result<(), String> {
    open_store()?.delete_news_source(id)
}

/// Haalt het nieuws van de gekozen bronnen op. Geeft true als er echt opgehaald is:
/// zonder `force` gebeurt dat hoogstens een keer per 50 minuten.
/// Op een aparte thread: een trage nieuwssite mag het venster niet laten hangen.
#[tauri::command]
async fn refresh_news(force: bool) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || fetch_news(force))
        .await
        .map_err(|err| format!("nieuws ophalen onverwacht gestopt: {err}"))?
}

/// Voorkomt dat twee oproepen dezelfde nieuwssites tegelijk vragen.
static FETCHING_NEWS: AtomicBool = AtomicBool::new(false);

fn fetch_news(force: bool) -> Result<bool, String> {
    if FETCHING_NEWS.swap(true, Ordering::SeqCst) {
        return Ok(false);
    }
    let result = open_store().and_then(|mut store| news::refresh(&mut store, force, Utc::now()));
    FETCHING_NEWS.store(false, Ordering::SeqCst);
    result.map(|round| round.fetched)
}

#[tauri::command(async)]
fn load_templates() -> Result<Vec<Template>, String> {
    open_store()?.templates()
}

/// Nieuw template (`id` leeg) of een bestaand aanpassen.
#[tauri::command(async)]
fn save_template(id: Option<i64>, input: TemplateInput) -> Result<Template, String> {
    open_store()?.save_template(id, &input)
}

#[tauri::command(async)]
fn delete_template(id: i64) -> Result<(), String> {
    open_store()?.delete_template(id)
}

/// Voegt een activiteit toe, of een per week bij herhalen. Geeft hun sleutels terug
/// ("activity:12"), zodat "Ongedaan maken" ze naar de prullenbak kan sturen.
#[tauri::command(async)]
fn add_activities(input: ActivityInput) -> Result<Vec<String>, String> {
    let mut store = open_store()?;
    let template = input.template_id.map(|id| store.template(id)).transpose()?;
    // Local: de gebruiker typt uren in de tijdzone van deze computer.
    let (kind, planned) = activities::plan_activities(&input, template.as_ref(), &Local)?;
    let ids = store.insert_activities(input.template_id, kind, &planned)?;
    Ok(ids.into_iter().map(hub_core::store::activity_item_key).collect())
}

#[tauri::command(async)]
fn update_activity(id: i64, edit: ActivityEdit) -> Result<(), String> {
    let planned = activities::plan_edit(&edit, &Local)?;
    open_store()?.update_activity(id, &planned)
}

/// Zet een event op een andere dag en een ander beginuur (slepen in de agenda). Zonder
/// `end_time` blijft de duur, met `end_time` kies je ook het einde (langer of korter trekken).
/// Werkt ook voor een gesyncte les: die verplaatsing onthouden we apart van de bron.
#[tauri::command(async)]
fn move_item(item: String, date: String, start_time: String, end_time: Option<String>) -> Result<(), String> {
    let store = open_store()?;
    let (start, end) = store.item_times(&item)?;
    let (start, end) = activities::plan_move(start, end, &date, &start_time, end_time.as_deref(), &Local)?;
    store.move_item(&item, start, end)
}

/// Zet een gesyncte les terug op het uur van de bron.
#[tauri::command(async)]
fn reset_move(item: String) -> Result<(), String> {
    open_store()?.reset_move(&item)
}

/// Legt een event in de prullenbak. `following`: ook de latere activiteiten van dezelfde
/// wekelijkse reeks. Geeft terug wat er weg is, zodat "ongedaan maken" alles kan terugzetten.
#[tauri::command(async)]
fn trash_item(item: String, following: bool) -> Result<Vec<String>, String> {
    open_store()?.trash_item(&item, following)
}

#[tauri::command(async)]
fn restore_items(items: Vec<String>) -> Result<(), String> {
    let store = open_store()?;
    for item in &items {
        store.restore_item(item)?;
    }
    Ok(())
}

/// Wat er in de prullenbak ligt. Ruimt meteen op wat er te lang in ligt: dat hoeft alleen
/// hier, want wat te oud is tonen we toch al niet meer.
#[tauri::command(async)]
fn load_trash() -> Result<Vec<TrashItem>, String> {
    let store = open_store()?;
    store.purge_trash()?;
    Ok(trash::trash_view(&store.trash_rows()?, Utc::now(), &Local))
}

/// Voorrang geven aan een event (of weghalen). `others` overlappen ermee en verliezen hun voorrang.
#[tauri::command(async)]
fn set_priority(item: String, others: Vec<String>, priority: bool) -> Result<(), String> {
    open_store()?.set_priority(&item, &others, priority)
}

/// Duidt aan dat een event niet doorgaat, terwijl de feed het nog toont.
#[tauri::command(async)]
fn set_cancelled(item: String, cancelled: bool) -> Result<(), String> {
    open_store()?.set_cancelled(&item, cancelled)
}

#[tauri::command(async)]
fn load_appearance() -> Result<Appearance, String> {
    open_store()?.appearance()
}

/// Bewaart de keuze uit Instellingen. "Eigen foto" kan pas als er een foto is.
#[tauri::command(async)]
fn save_appearance(appearance: Appearance) -> Result<(), String> {
    if appearance.background == BackgroundMode::Photo && !appearance::has_photo(&data_dir()?)? {
        return Err("kies eerst een foto".to_string());
    }
    open_store()?.set_appearance(&appearance)
}

/// Krijgt de foto als ruwe bytes (geen JSON): een foto van enkele MB als
/// lijst getallen doorsturen zou traag zijn. Daarna staat de achtergrond op "Eigen foto".
/// Dit commando blijft op de hoofdthread: het leent de bytes uit de aanvraag, en dat
/// kan niet over threads heen. Een foto kiezen doe je zelden.
#[tauri::command]
fn set_background_photo(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("geen foto ontvangen".to_string());
    };
    appearance::save_photo(&data_dir()?, bytes)?;
    let store = open_store()?;
    let current = store.appearance()?;
    store.set_appearance(&Appearance { background: BackgroundMode::Photo, ..current })
}

/// De foto als ruwe bytes. Leeg als er geen foto is.
#[tauri::command(async)]
fn load_background_photo() -> Result<tauri::ipc::Response, String> {
    let bytes = appearance::load_photo(&data_dir()?)?.map(|(bytes, _)| bytes).unwrap_or_default();
    Ok(tauri::ipc::Response::new(bytes))
}

/// Haalt de foto weg en zet de achtergrond terug op effen.
#[tauri::command(async)]
fn remove_background_photo() -> Result<(), String> {
    appearance::remove_photo(&data_dir()?)?;
    let store = open_store()?;
    let current = store.appearance()?;
    store.set_appearance(&Appearance { background: BackgroundMode::Plain, ..current })
}

/// Staat "elk uur bijwerken" aan? Het systeem zelf (Taakplanner of launchd) weet het,
/// dus we vragen het daar en bewaren het niet apart.
#[tauri::command]
async fn load_background_sync() -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(schedule::is_enabled)
        .await
        .map_err(|err| format!("controle onverwacht gestopt: {err}"))?
}

/// Zet de taak aan of uit. Op een aparte thread: schtasks starten duurt even.
#[tauri::command]
async fn set_background_sync(enabled: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        if enabled { register_background_sync() } else { schedule::disable() }
    })
    .await
    .map_err(|err| format!("instellen onverwacht gestopt: {err}"))?
}

/// Staat "openen bij aanmelden" aan? Net als bij de sync weet het systeem het zelf.
#[tauri::command]
async fn load_open_at_login() -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(login::is_enabled)
        .await
        .map_err(|err| format!("controle onverwacht gestopt: {err}"))?
}

#[tauri::command]
async fn set_open_at_login(enabled: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || if enabled { login::enable(&current_exe()?) } else { login::disable() })
        .await
        .map_err(|err| format!("instellen onverwacht gestopt: {err}"))?
}

fn current_exe() -> Result<PathBuf, String> {
    std::env::current_exe().map_err(|err| format!("pad van de app niet gevonden: {err}"))
}

/// Verhuisde de app, dan wijst de taak "openen bij aanmelden" naar een oud pad.
/// Opnieuw aanmelden is een snelle schtasks-aanroep, dus gewoon bij elke start.
fn refresh_open_at_login() -> Result<(), String> {
    // Een dev-build laat de taak met rust, net als bij de sync.
    if cfg!(debug_assertions) || !login::is_enabled()? {
        return Ok(());
    }
    login::enable(&current_exe()?)
}

/// Meldt de taak aan met het pad van dit programma en het interval uit de instellingen.
fn register_background_sync() -> Result<(), String> {
    let (exe, minutes) = current_registration()?;
    schedule::enable(&exe, minutes)?;
    open_store()?.set_sync_registration(&schedule::registration_key(&exe, minutes))
}

fn current_registration() -> Result<(PathBuf, u32), String> {
    let exe = current_exe()?;
    let path = settings::default_path().map_err(|err| err.to_string())?;
    let settings = settings::load_or_create(&path).map_err(|err| err.to_string())?;
    Ok((exe, settings.sync_interval_minutes))
}

/// Verhuisde de app (bijvoorbeeld op de Mac van het schijfkopie-venster naar Apps),
/// of veranderde het interval in het instellingenbestand, dan klopt de taak niet meer.
/// Bij elke start nakijken.
fn refresh_background_sync() -> Result<(), String> {
    // Een dev-build (tauri dev) laat de taak met rust. Anders "steelt" hij de taak van de
    // geinstalleerde app: het pad is anders, dus hij zou zichzelf opnieuw aanmelden.
    if cfg!(debug_assertions) {
        return Ok(());
    }
    let (exe, minutes) = current_registration()?;
    let registered = open_store()?.sync_registration()?;
    if registered.as_deref() == Some(schedule::registration_key(&exe, minutes).as_str()) || !schedule::is_enabled()? {
        return Ok(());
    }
    register_background_sync()
}

/// Voor `hub-app --sync`: ophalen zonder venster en dan stoppen.
/// Exitcode 1 bij een fout, zodat de Taakplanner "mislukt" toont bij het laatste resultaat.
pub fn sync_in_background() -> i32 {
    let result = run_sync();
    // Daarna de gsm. Een fout daar laat het bijwerken van de agenda's niet mislukken.
    if let Err(reason) = phone_round() {
        eprintln!("gsm bijwerken mislukt: {reason}");
    }
    match result {
        Ok(()) => 0,
        Err(reason) => {
            eprintln!("bijwerken mislukt: {reason}");
            1
        }
    }
}

/// Een gekoppelde agenda voor de kaart "Agenda's" in Instellingen.
#[derive(Serialize)]
struct FeedRow {
    #[serde(flatten)]
    feed: FeedSummary,
    status: StatusView,
}

#[tauri::command(async)]
fn load_feeds() -> Result<Vec<FeedRow>, String> {
    let store = open_store_imported()?;
    let now = Utc::now();
    let mut rows = Vec::new();
    for feed in store.feeds()? {
        let current = store.source_status(&feed.name)?;
        let status = status::describe(&feed.name, current.as_ref(), now);
        rows.push(FeedRow { feed: feed.summary(), status });
    }
    Ok(rows)
}

/// De volledige link, alleen als de gebruiker zelf op "Toon" klikt.
#[tauri::command(async)]
fn load_feed_url(id: i64) -> Result<String, String> {
    Ok(open_store()?.feed(id)?.url)
}

/// `name` leeg = de app kiest een naam ("Canvas", "Canvas 2", ...).
#[tauri::command(async)]
fn add_feed(name: String, kind: String, url: String) -> Result<FeedSummary, String> {
    let kind = FeedKind::parse(&kind).ok_or("onbekende soort agenda")?;
    Ok(open_store_imported()?.add_feed(&name, kind, &url)?.summary())
}

/// `url` leeg = de link blijft dezelfde. Zo hoeft het venster de link niet te kennen.
#[tauri::command(async)]
fn update_feed(id: i64, name: String, url: Option<String>) -> Result<FeedSummary, String> {
    let url = url.filter(|url| !url.trim().is_empty());
    Ok(open_store()?.update_feed(id, &name, url.as_deref())?.summary())
}

#[tauri::command(async)]
fn delete_feed(id: i64) -> Result<(), String> {
    open_store()?.delete_feed(id)
}

/// True als het welkomstscherm moet komen: eerste start en nog geen agenda's.
#[tauri::command(async)]
fn load_onboarding() -> Result<bool, String> {
    open_store_imported()?.needs_onboarding()
}

#[tauri::command(async)]
fn finish_onboarding() -> Result<(), String> {
    open_store()?.finish_onboarding()
}

/// Status per gekoppelde agenda, met teksten als "bijgewerkt 5 min geleden".
#[tauri::command(async)]
fn load_overview() -> Result<Overview, String> {
    let path = settings::default_path().map_err(|err| err.to_string())?;
    let settings_path = path.display().to_string();

    let settings = match settings::load_or_create(&path) {
        Ok(settings) => settings,
        // Een fout in het bestand tonen we in de app in plaats van te crashen.
        Err(err) => {
            return Ok(Overview {
                settings_path,
                problem: Some(err.to_string()),
                feeds: Vec::new(),
                summary: None,
                needs_sync: false,
            });
        }
    };

    let store = open_store()?;
    store.import_feeds(&settings.feeds)?;
    let now = Utc::now();
    let mut feeds = Vec::new();
    let mut statuses = Vec::new();
    for feed in store.feeds()? {
        let current = store.source_status(&feed.name)?;
        feeds.push(status::describe(&feed.name, current.as_ref(), now));
        statuses.push(current);
    }

    let needs_sync = status::needs_sync(statuses.iter().map(Option::as_ref), now);
    let summary = status::summarize(&feeds);
    Ok(Overview { settings_path, problem: None, feeds, summary, needs_sync })
}

/// Haalt alle feeds nu op. Duurt een paar seconden, dus niet op de hoofdthread:
/// anders bevriest het venster zolang de download loopt.
#[tauri::command]
async fn sync_now() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(run_sync)
        .await
        .map_err(|err| format!("bijwerken onverwacht gestopt: {err}"))?
}

fn run_sync() -> Result<(), String> {
    let path = settings::default_path().map_err(|err| err.to_string())?;
    let settings = settings::load_or_create(&path).map_err(|err| err.to_string())?;
    let db_path = settings::default_db_path().map_err(|err| err.to_string())?;
    // Mislukte feeds staan daarna als status in de database. Dat is geen fout van
    // dit commando: de statusbalk toont het per feed.
    sync::run(&settings, &db_path).map(|_| ())
}

// ---- Kaarten die iets van buiten halen: openbaar vervoer en eigen feeds ----

/// Een antwoord dat we even onthouden: zo vraagt een kaart die elke minuut ververst niet elke
/// minuut aan de routeplanner. Sleutel = wat gevraagd werd.
struct Remembered {
    key: String,
    at: Instant,
    body: String,
}

static REMEMBERED: Mutex<Vec<Remembered>> = Mutex::new(Vec::new());
/// Een plan: live tijden veranderen, maar de Worker bewaart het zelf al een minuut.
const PLAN_MEMORY: Duration = Duration::from_secs(60);

/// Geeft het onthouden antwoord, of haalt het op met `fetch` en onthoudt het.
fn remembered(key: String, keep: Duration, fetch: impl FnOnce() -> Result<String, String>) -> Result<String, String> {
    if let Ok(list) = REMEMBERED.lock()
        && let Some(entry) = list.iter().find(|entry| entry.key == key && entry.at.elapsed() < keep)
    {
        return Ok(entry.body.clone());
    }
    let body = fetch()?;
    if let Ok(mut list) = REMEMBERED.lock() {
        list.retain(|entry| entry.key != key);
        // Klein houden: een paar kaarten, nooit een lange lijst in het geheugen.
        if list.len() >= 16 {
            list.remove(0);
        }
        list.push(Remembered { key, at: Instant::now(), body: body.clone() });
    }
    Ok(body)
}

/// Plaatsen voor de kaart Openbaar vervoer (haltes, adressen, plekken), zie hub-core/src/travel.rs.
#[tauri::command]
async fn search_places(query: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || travel::search_places(&query))
        .await
        .map_err(|err| format!("plaatsen zoeken onverwacht gestopt: {err}"))?
}

/// Plant een reis van punt `from` naar punt `to` ([breedte, lengte]). Met `cursor` de volgende,
/// latere reizen. Het venster leest het antwoord zelf (lib/travel.ts).
#[tauri::command]
async fn plan_trip(from: (f64, f64), to: (f64, f64), cursor: Option<String>) -> Result<String, String> {
    let key = format!("plan|{from:?}|{to:?}|{}", cursor.as_deref().unwrap_or(""));
    tauri::async_runtime::spawn_blocking(move || remembered(key, PLAN_MEMORY, || travel::plan(from, to, cursor.as_deref())))
        .await
        .map_err(|err| format!("reis plannen onverwacht gestopt: {err}"))?
}

#[tauri::command(async)]
fn load_card_feeds() -> Result<Vec<CardFeedView>, String> {
    cardfeed::feeds(&open_store()?)
}

/// Een nieuwe feed: de eerste keer ophalen gebeurt meteen, zodat een foute link meteen opvalt.
#[tauri::command]
async fn add_card_feed(name: String, url: String) -> Result<CardFeedView, String> {
    tauri::async_runtime::spawn_blocking(move || cardfeed::add(&mut open_store()?, &name, &url, Utc::now()))
        .await
        .map_err(|err| format!("feed toevoegen onverwacht gestopt: {err}"))?
}

#[tauri::command(async)]
fn delete_card_feed(id: i64) -> Result<(), String> {
    open_store()?.delete_card_feed(id)
}

/// Haalt de feeds `ids` (de kaarten op Home) opnieuw op, elk hoogstens om de 50 minuten.
#[tauri::command]
async fn refresh_card_feeds(ids: Vec<i64>, force: bool) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if FETCHING_FEEDS.swap(true, Ordering::SeqCst) {
            return Ok(false);
        }
        let result = open_store().and_then(|mut store| cardfeed::refresh(&mut store, &ids, force, Utc::now()));
        FETCHING_FEEDS.store(false, Ordering::SeqCst);
        result
    })
    .await
    .map_err(|err| format!("feeds ophalen onverwacht gestopt: {err}"))?
}

static FETCHING_FEEDS: AtomicBool = AtomicBool::new(false);

// ---- Exporteren als .ics (Instellingen > Agenda's) ----

#[derive(Serialize)]
struct Exported {
    path: String,
    count: usize,
}

#[tauri::command(async)]
fn export_calendar(with_feeds: bool) -> Result<Exported, String> {
    let (path, count) = export::export(&open_store()?, with_feeds, &documents()?, Utc::now())?;
    Ok(Exported { path: path.to_string_lossy().into_owned(), count })
}

// ---- Back-up en terugzetten (Instellingen > Algemeen) ----

/// Waar de back-ups staan, en welke er zijn.
#[derive(Serialize)]
struct Backups {
    /// De map zelf, zodat het venster hem in de Verkenner kan tonen.
    folder: String,
    items: Vec<backup::BackupInfo>,
}

fn documents() -> Result<PathBuf, String> {
    backup::documents_dir().ok_or_else(|| "de map Documenten is niet gevonden".to_string())
}

#[tauri::command(async)]
fn load_backups() -> Result<Backups, String> {
    let documents = documents()?;
    let folder = documents.join(backup::BACKUP_FOLDER).to_string_lossy().into_owned();
    Ok(Backups { folder, items: backup::list_backups(&documents)? })
}

/// Maakt nu een back-up en geeft de naam van de nieuwe map terug.
#[tauri::command(async)]
fn make_backup() -> Result<String, String> {
    backup::make_backup(&open_store()?, &data_dir()?, &documents()?, Local::now().naive_local(), "")
}

/// Zet een back-up terug. Het venster laadt daarna alles opnieuw.
/// Gekoppelde gsm's zijn daarna vergeten (backup.rs). Ook bij de Worker wissen we ze, zodat de
/// gsm meteen weet dat hij opnieuw moet koppelen.
#[tauri::command(async)]
fn restore_backup(name: String) -> Result<String, String> {
    let paired = open_store()?.phones()?;
    let safety = backup::restore_backup(&name, &data_dir()?, &documents()?, Local::now().naive_local())?;
    if !paired.is_empty() {
        let _guard = phone_guard();
        phone::unpair_remote(&phone::Http::new(), &paired);
    }
    Ok(safety)
}

// ---- Onefold op je gsm (hub-core/src/phone.rs, decision 0019) ----

/// Eén ronde met de Worker tegelijk: de minuuttik, het venster bij het koppelen en de taak van
/// elk uur (een ander proces, daarom ook `phone_commands` als slot) mogen niet door elkaar lopen.
static PHONE_LOCK: Mutex<()> = Mutex::new(());

fn phone_guard() -> std::sync::MutexGuard<'static, ()> {
    PHONE_LOCK.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// Eén ronde voor alle gsm's. Zonder gekoppelde gsm: niets, ook geen aanvraag.
fn phone_round() -> Result<PhoneSync, String> {
    let _guard = phone_guard();
    let mut store = open_store()?;
    if store.phones()?.is_empty() {
        return Ok(PhoneSync::default());
    }
    // Local: een opdracht van de gsm heeft uren in de tijdzone van deze computer.
    phone::sync_all(&mut store, &phone::Http::new(), Local::now().naive_local(), &Local)
}

/// De gekoppelde gsm's, zonder geheim of token.
#[tauri::command(async)]
fn load_phones() -> Result<Vec<PhoneView>, String> {
    phone::load_phones(&open_store()?)
}

/// Nieuwe koppeling. De QR-code is de enige keer dat het geheim het venster bereikt.
#[tauri::command(async)]
fn pair_phone() -> Result<NewPairing, String> {
    let _guard = phone_guard();
    phone::pair_phone(&open_store()?, &phone::Http::new(), Local::now().naive_local())
}

/// Het venster vraagt dit om de drie seconden zolang de QR-code openstaat: heeft de gsm geclaimd?
#[tauri::command(async)]
fn phone_status(id: String) -> Result<Option<PhoneView>, String> {
    let _guard = phone_guard();
    let mut store = open_store()?;
    Ok(phone::sync_phone(&mut store, &phone::Http::new(), &id, Local::now().naive_local(), &Local)?.0)
}

#[tauri::command(async)]
fn rename_phone(id: String, name: String) -> Result<(), String> {
    phone::rename_phone(&open_store()?, &id, &name)
}

#[tauri::command(async)]
fn unpair_phone(id: String) -> Result<(), String> {
    let _guard = phone_guard();
    phone::unpair_phone(&open_store()?, &phone::Http::new(), &id)
}

/// Elke minuut vanuit het venster: opdrachten ophalen en uitvoeren. Geeft terug wat er bijkwam,
/// voor de balk "Van je gsm: ...".
#[tauri::command(async)]
fn phone_sync() -> Result<PhoneSync, String> {
    phone_round()
}

/// "Ongedaan maken" in de balk "Van je gsm: ...": draait die ene opdracht terug, hoogstens één keer.
#[tauri::command(async)]
fn phone_undo(phone: String, id: String) -> Result<(), String> {
    let _guard = phone_guard();
    phone::undo_command(&open_store()?, &phone, &id)
}

/// Dezelfde map als de database: de foto hoort bij deze computer en hoeft niet te "roamen".
fn data_dir() -> Result<PathBuf, String> {
    Ok(paths::app_dirs().ok_or("geen map voor app-gegevens gevonden")?.data)
}

fn open_store() -> Result<Store, String> {
    let db_path = settings::default_db_path().map_err(|err| err.to_string())?;
    Store::open(&db_path)
}

/// Zoals `open_store`, maar neemt eerst (een keer) de links uit een oud settings.toml over.
/// Anders zou iemand die al links had, bij de update het welkomstscherm krijgen.
fn open_store_imported() -> Result<Store, String> {
    let store = open_store()?;
    let path = settings::default_path().map_err(|err| err.to_string())?;
    // Een kapot bestand houdt de app niet tegen: load_overview toont die fout al.
    if let Ok(settings) = settings::load_or_create(&path) {
        store.import_feeds(&settings.feeds)?;
    }
    Ok(store)
}

fn shift_weeks(start: NaiveDate, offset_weeks: i64) -> Option<NaiveDate> {
    let days = Days::new(offset_weeks.unsigned_abs().checked_mul(7)?);
    if offset_weeks >= 0 { start.checked_add_days(days) } else { start.checked_sub_days(days) }
}

fn shift_months(first: NaiveDate, offset_months: i64) -> Option<NaiveDate> {
    let months = Months::new(u32::try_from(offset_months.unsigned_abs()).ok()?);
    if offset_months >= 0 { first.checked_add_months(months) } else { first.checked_sub_months(months) }
}

/// Het hoofdvenster (de naam die Tauri een venster uit `tauri.conf.json` geeft).
const MAIN_WINDOW: &str = "main";
/// Het kleine venster "Vandaag" dat boven andere programma's blijft staan.
const MINI_WINDOW: &str = "mini";

/// Opent het kleine venster, of haalt het naar voren als het al open is. Het bestaat pas als
/// de gebruiker erom vraagt: zo kost het geen geheugen voor wie het niet gebruikt.
/// `async fn`: op Windows loopt het maken van een venster vast in een gewoon commando.
#[tauri::command]
async fn open_mini(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(MINI_WINDOW) {
        window.show().map_err(|err| format!("het kleine venster tonen lukte niet: {err}"))?;
        return window.set_focus().map_err(|err| format!("het kleine venster tonen lukte niet: {err}"));
    }
    WebviewWindowBuilder::new(&app, MINI_WINDOW, WebviewUrl::App("mini".into()))
        .title("Vandaag")
        .inner_size(300.0, 380.0)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        // Geen balk van Windows of macOS: het venster tekent zelf een kleine kop om te slepen.
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .build()
        .map(|_| ())
        .map_err(|err| format!("het kleine venster openen lukte niet: {err}"))
}

/// Het hoofdvenster is dicht: dan ook het kleine venster. Anders blijft de app draaien met
/// alleen dat venster, en dat is niet wat "de app sluiten" belooft.
fn close_mini_with_main(window: &tauri::Window, event: &tauri::WindowEvent) {
    if window.label() != MAIN_WINDOW || !matches!(event, tauri::WindowEvent::Destroyed) {
        return;
    }
    if let Some(mini) = window.app_handle().get_webview_window(MINI_WINDOW) {
        // Lukt het sluiten niet, dan is het venster al weg: niets meer te doen.
        let _ = mini.close();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Apart, zodat een trage Taakplanner het openen van het venster niet ophoudt.
    std::thread::spawn(|| {
        if let Err(reason) = refresh_background_sync() {
            eprintln!("achtergrondtaak nakijken mislukt: {reason}");
        }
        if let Err(reason) = refresh_open_at_login() {
            eprintln!("openen bij aanmelden nakijken mislukt: {reason}");
        }
    });

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .on_window_event(close_mini_with_main)
        .invoke_handler(tauri::generate_handler![
            load_week,
            load_month,
            load_overview,
            sync_now,
            set_course_color,
            load_links,
            add_link,
            update_link,
            delete_link,
            load_start_layout,
            save_start_layout,
            set_link_favorite,
            fetch_link_icons,
            load_start_extras,
            save_card_data,
            add_roll_photo,
            load_roll_photo,
            remove_roll_photo,
            load_news,
            load_news_settings,
            save_news_topics,
            add_news_source,
            add_news_topic,
            delete_news_source,
            refresh_news,
            load_templates,
            save_template,
            delete_template,
            add_activities,
            update_activity,
            move_item,
            reset_move,
            trash_item,
            restore_items,
            load_trash,
            set_priority,
            set_cancelled,
            load_appearance,
            save_appearance,
            set_background_photo,
            load_background_photo,
            remove_background_photo,
            load_background_sync,
            set_background_sync,
            load_open_at_login,
            set_open_at_login,
            load_feeds,
            load_feed_url,
            add_feed,
            update_feed,
            delete_feed,
            load_onboarding,
            finish_onboarding,
            load_backups,
            make_backup,
            restore_backup,
            load_phones,
            pair_phone,
            phone_status,
            rename_phone,
            unpair_phone,
            phone_sync,
            phone_undo,
            search_places,
            plan_trip,
            load_card_feeds,
            add_card_feed,
            delete_card_feed,
            refresh_card_feeds,
            export_calendar,
            open_mini
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
