//! Onefold op je gsm (decision 0019, plan `docs/product/phone-plan.md`): koppelen, opdrachten
//! van de gsm ophalen, nakijken en uitvoeren, en de agendakopie opsturen.
//!
//! De pc praat alleen met onze Worker (`worker/gsm.js`), nooit met de gsm zelf. Alles wat naar de
//! Worker gaat, is versleuteld met de sleutel uit het koppelgeheim (`crypto.rs`). Zolang er geen
//! gsm gekoppeld is, stuurt deze module niets.
//!
//! De pc blijft de baas: hij kijkt elke opdracht opnieuw na (dezelfde regels als
//! `src/app/src/lib/phone/command.ts`) en voert er geen enkele twee keer uit (tabel
//! `phone_commands`). De kopie bevat de sjablonen en, sinds stap 2, de blokken en deadlines van
//! een week terug tot zeven weken vooruit, zodat de gsm zelf vragen beantwoordt. Nooit links van
//! agenda's, notities, docenten of iets anders.

use std::collections::HashMap;
use std::time::Duration;

use chrono::{Datelike, Days, NaiveDate, NaiveDateTime, NaiveTime, TimeZone};
use qrcodegen::{QrCode, QrCodeEcc};
use serde::Serialize;
use serde_json::{Value, json};

use crate::activities::{self, ActivityInput};
use crate::crypto::{self, BlobKind, Pairing};
use crate::fetch;
use crate::store::{self, Store};
use crate::week::{self, WeekItem};

const API: &str = "https://onefold.zschaeken.com/api/gsm";
/// Het geheim staat achter `#`: dat deel stuurt een browser nooit naar een server.
const LINK: &str = "https://onefold.zschaeken.com/gsm/#k=";
pub const MAX_PHONES: usize = 3;
/// Wat deze versie van de pc kan. De gsm biedt alleen dat aan.
const KINDS: &[&str] = &["add"];
const KNOWN_KINDS: &[&str] = &["add", "move", "delete", "cancel", "undo"];
const TIMEOUT: Duration = Duration::from_secs(15);
/// 50 opdrachten van 4 kB in base64url, met wat ruimte.
const MAX_BYTES: u64 = 1024 * 1024;
/// Na een fout wacht de pc een kwartier, zodat een volle Worker niet elke minuut gevraagd wordt.
const RETRY_MINUTES: i64 = 15;
const OLD_DAYS: i64 = 30;
/// Uitgevoerde opdrachten onthouden we langer dan de Worker ze bewaart: zo komt er nooit een terug.
const KEEP_DAYS: i64 = 60;
const MAX_TITLE: usize = 120;
const MAX_TEXT: usize = 300;
const MAX_NAME: usize = 40;
/// Hoogstens zoveel bewijzen in één aanvraag (grens van de Worker).
const MAX_RECEIPTS: usize = 50;
const STAMP: &str = "%Y-%m-%dT%H:%M:%S";
/// De kopie loopt van een week terug tot zeven weken na deze (plan, punt 1.5).
const WEEKS_BACK: u64 = 1;
const WEEKS_AHEAD: u64 = 7;
/// Ruim onder de grens van de Worker (300 kB versleuteld). Is de agenda voller, dan vallen de
/// verste weken weg en zegt `until` tot wanneer de gsm kijkt.
const MAX_COPY_BYTES: usize = 200 * 1024;

/// Een gekoppelde gsm zoals hij in de database staat. Geheim en token verlaten Rust nooit.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PhoneRow {
    /// Id van de koppeling, afgeleid van het geheim.
    pub id: String,
    pub name: String,
    /// Het koppelgeheim, base64url.
    pub secret: String,
    /// Waarmee de pc zich bij de Worker meldt, base64url. Zit niet in de QR-code.
    pub pc_token: String,
    pub paired_at: String,
    pub claimed: bool,
    /// Laatste dag dat de gsm bij de Worker langskwam, "2026-12-14".
    pub last_seen: Option<String>,
    /// Het nummer van de laatste opdracht die de pc helemaal afhandelde.
    pub last_seq: i64,
    pub snapshot_hash: Option<String>,
    pub snapshot_version: i64,
    /// Na een fout niet voor dit moment opnieuw vragen.
    pub retry_after: Option<String>,
}

/// Wat het venster van een gsm ziet: nooit het geheim of het token.
#[derive(Debug, Clone, Serialize)]
pub struct PhoneView {
    pub id: String,
    pub name: String,
    pub paired_at: String,
    pub claimed: bool,
    pub last_seen: Option<String>,
    /// De laatste vijf opdrachten, de nieuwste eerst.
    pub recent: Vec<RecentCommand>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RecentCommand {
    pub at: String,
    pub ok: bool,
    pub summary: String,
}

/// Een nieuwe koppeling. De QR-code is de enige keer dat het geheim het venster bereikt.
#[derive(Debug, Clone, Serialize)]
pub struct NewPairing {
    pub id: String,
    pub qr: QrSvg,
}

/// Een QR-code als één SVG-pad: `<svg viewBox="0 0 size size"><path d="path"/></svg>`.
#[derive(Debug, Clone, Serialize)]
pub struct QrSvg {
    pub size: i32,
    pub path: String,
}

/// Wat er in één ronde gebeurde, voor de balk "Van je gsm: ..." in het venster.
#[derive(Debug, Clone, Default, Serialize)]
pub struct PhoneSync {
    pub arrived: Vec<Arrived>,
    /// Namen van gsm's die aan de andere kant ontkoppeld zijn.
    pub removed: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Arrived {
    /// "doomsdag movie, wo 16 dec 16:00".
    pub summary: String,
    /// Sleutels van de nieuwe activiteiten, voor "Ongedaan maken".
    pub keys: Vec<String>,
}

/// Een mislukte vraag aan de Worker.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fail {
    Status(u16),
    Network,
}

/// De Worker. Een trait, zodat de tests zonder internet kunnen.
pub trait Worker {
    fn call(&self, method: &str, path: &str, auth: Option<&str>, body: Option<&str>) -> Result<String, Fail>;
}

/// De echte Worker op onefold.zschaeken.com.
pub struct Http {
    agent: ureq::Agent,
}

impl Http {
    pub fn new() -> Self {
        Http { agent: fetch::new_agent(TIMEOUT) }
    }
}

impl Default for Http {
    fn default() -> Self {
        Self::new()
    }
}

impl Worker for Http {
    fn call(&self, method: &str, path: &str, auth: Option<&str>, body: Option<&str>) -> Result<String, Fail> {
        let url = format!("{API}{path}");
        let bearer = auth.map(|token| format!("Bearer {token}")).unwrap_or_default();
        let result = match method {
            "GET" => {
                let request = self.agent.get(&url).header("Accept", "application/json");
                if bearer.is_empty() { request.call() } else { request.header("Authorization", bearer.as_str()).call() }
            }
            "DELETE" => {
                let request = self.agent.delete(&url).header("Accept", "application/json");
                if bearer.is_empty() { request.call() } else { request.header("Authorization", bearer.as_str()).call() }
            }
            _ => {
                let request = self.agent.post(&url).header("Content-Type", "application/json");
                let request = if bearer.is_empty() { request } else { request.header("Authorization", bearer.as_str()) };
                request.send(body.unwrap_or("{}"))
            }
        };
        let mut response = result.map_err(|err| match err {
            ureq::Error::StatusCode(code) => Fail::Status(code),
            _ => Fail::Network,
        })?;
        let bytes = response.body_mut().with_config().limit(MAX_BYTES).read_to_vec().map_err(|_| Fail::Network)?;
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    }
}

/// Een fout van de Worker als zin voor de gebruiker.
pub fn describe(fail: Fail) -> String {
    match fail {
        Fail::Status(503) => "Onefold op je gsm is nu niet beschikbaar. Probeer het later opnieuw".to_string(),
        Fail::Status(429) => "Even te veel vragen. Probeer het zo opnieuw".to_string(),
        Fail::Status(code) => format!("de server gaf een fout (status {code})"),
        Fail::Network => "geen verbinding met de server. Is er internet?".to_string(),
    }
}

fn stamp(time: NaiveDateTime) -> String {
    time.format(STAMP).to_string()
}

fn pc_auth(row: &PhoneRow) -> String {
    format!("{}.{}", row.id, row.pc_token)
}

fn pairing_of(row: &PhoneRow) -> Result<Pairing, String> {
    crypto::derive(&crypto::b64url_decode(&row.secret)?)
}

// ---- Koppelen, hernoemen, ontkoppelen ----

/// Maakt een nieuwe koppeling en meldt ze bij de Worker. Geeft de QR-code terug.
///
/// Een vorige koppeling die nooit geclaimd werd (een QR-code die niemand scande) gaat eerst weg,
/// zodat vergeten codes het maximum van drie niet opvullen.
pub fn pair_phone(store: &Store, worker: &impl Worker, now: NaiveDateTime) -> Result<NewPairing, String> {
    for row in store.phones()?.into_iter().filter(|row| !row.claimed) {
        let _ = worker.call("DELETE", "/koppeling", Some(&pc_auth(&row)), None);
        store.delete_phone(&row.id)?;
    }
    let phones = store.phones()?;
    if phones.len() >= MAX_PHONES {
        return Err("Je kan hoogstens drie gsm's koppelen. Ontkoppel er eerst een.".to_string());
    }
    let secret = crypto::random_bytes::<{ crypto::SECRET_BYTES }>()?;
    let pc_token = crypto::b64url_encode(&crypto::random_bytes::<32>()?);
    let pairing = crypto::derive(&secret)?;
    let body = json!({
        "id": pairing.id,
        "pc_hash": crypto::sha256_hex(&pc_token),
        "phone_hash": crypto::sha256_hex(&pairing.phone_token),
    });
    worker.call("POST", "/koppel", None, Some(&body.to_string())).map_err(describe)?;
    let row = PhoneRow {
        id: pairing.id.clone(),
        name: free_name(&phones),
        secret: crypto::b64url_encode(&secret),
        pc_token,
        paired_at: stamp(now),
        claimed: false,
        last_seen: None,
        last_seq: 0,
        snapshot_hash: None,
        snapshot_version: 0,
        retry_after: None,
    };
    store.add_phone(&row)?;
    Ok(NewPairing { id: row.id, qr: qr_svg(&format!("{LINK}{}", row.secret))? })
}

/// "Gsm", of "Gsm 2" als die naam al bestaat.
fn free_name(phones: &[PhoneRow]) -> String {
    let taken = |name: &str| phones.iter().any(|row| row.name == name);
    if !taken("Gsm") {
        return "Gsm".to_string();
    }
    (2..).map(|n| format!("Gsm {n}")).find(|name| !taken(name)).unwrap_or_else(|| "Gsm".to_string())
}

pub fn rename_phone(store: &Store, id: &str, name: &str) -> Result<(), String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Geef je gsm een naam.".to_string());
    }
    if name.chars().count() > MAX_NAME || name.chars().any(char::is_control) {
        return Err(format!("De naam mag hoogstens {MAX_NAME} tekens hebben."));
    }
    store.rename_phone(id, name)
}

/// Ontkoppelt een gsm: de Worker wist alles, daarna de pc. Zonder internet lukt het niet, want
/// dan zou de server je gegevens houden terwijl de pc denkt dat ze weg zijn.
pub fn unpair_phone(store: &Store, worker: &impl Worker, id: &str) -> Result<(), String> {
    let row = store.phone(id)?.ok_or("die gsm is niet meer gekoppeld")?;
    match worker.call("DELETE", "/koppeling", Some(&pc_auth(&row)), None) {
        // 404: de Worker kent ze al niet meer (bv. ontkoppeld op de gsm). Dan is het ook goed.
        Ok(_) | Err(Fail::Status(404)) => store.delete_phone(id),
        Err(fail) => Err(format!("Ontkoppelen lukte niet: {}", describe(fail))),
    }
}

/// Na een back-up terugzetten: probeert de oude koppelingen bij de Worker te wissen. Fouten
/// tellen niet: wat overblijft, ruimt de Worker na 90 dagen zelf op.
pub fn unpair_remote(worker: &impl Worker, rows: &[PhoneRow]) {
    for row in rows {
        let _ = worker.call("DELETE", "/koppeling", Some(&pc_auth(row)), None);
    }
}

/// De gsm's voor het venster, met hun laatste vijf opdrachten.
pub fn load_phones(store: &Store) -> Result<Vec<PhoneView>, String> {
    store.phones()?.into_iter().map(|row| view(store, row)).collect()
}

fn view(store: &Store, row: PhoneRow) -> Result<PhoneView, String> {
    let recent = store.recent_phone_commands(&row.id, 5)?;
    Ok(PhoneView { id: row.id, name: row.name, paired_at: row.paired_at, claimed: row.claimed, last_seen: row.last_seen, recent })
}

// ---- De ronde van elke minuut ----

/// Eén ronde voor alle gsm's. Zonder gekoppelde gsm gaat er niets naar buiten.
pub fn sync_all<Tz: TimeZone>(store: &mut Store, worker: &impl Worker, now: NaiveDateTime, tz: &Tz) -> Result<PhoneSync, String> {
    let mut report = PhoneSync::default();
    let phones = store.phones()?;
    if phones.is_empty() {
        return Ok(report);
    }
    for row in phones {
        if row.retry_after.as_deref().is_some_and(|after| after > stamp(now).as_str()) {
            continue;
        }
        sync_into(store, worker, &row, now, tz, &mut report)?;
    }
    store.prune_phone_commands(&stamp(now - chrono::Duration::days(KEEP_DAYS)))?;
    Ok(report)
}

/// Eén gsm nu, ook tijdens het wachten na een fout. Voor het venster bij het koppelen.
pub fn sync_phone<Tz: TimeZone>(store: &mut Store, worker: &impl Worker, id: &str, now: NaiveDateTime, tz: &Tz) -> Result<(Option<PhoneView>, PhoneSync), String> {
    let mut report = PhoneSync::default();
    let Some(row) = store.phone(id)? else {
        return Ok((None, report));
    };
    sync_into(store, worker, &row, now, tz, &mut report)?;
    let current = store.phone(id)?.map(|row| view(store, row)).transpose()?;
    Ok((current, report))
}

/// Waarom een ronde stopte.
enum Stop {
    /// De Worker kent deze koppeling niet meer: ontkoppeld aan de andere kant.
    Gone,
    Failed,
}

fn sync_into<Tz: TimeZone>(store: &mut Store, worker: &impl Worker, row: &PhoneRow, now: NaiveDateTime, tz: &Tz, report: &mut PhoneSync) -> Result<(), String> {
    // Wat al in de agenda staat, meldt het venster ook als het opsturen daarna mislukt.
    let result = sync_one(store, worker, row, now, tz, &mut report.arrived);
    match result {
        Ok(()) => {
            if row.retry_after.is_some() {
                store.set_phone_retry(&row.id, None)?;
            }
        }
        Err(Stop::Gone) => {
            store.delete_phone(&row.id)?;
            report.removed.push(row.name.clone());
        }
        // Stil wachten: de agenda zelf werkt gewoon, want die staat op de pc.
        Err(Stop::Failed) => store.set_phone_retry(&row.id, Some(&stamp(now + chrono::Duration::minutes(RETRY_MINUTES))))?,
    }
    Ok(())
}

fn stop(fail: Fail) -> Stop {
    if fail == Fail::Status(404) { Stop::Gone } else { Stop::Failed }
}

/// Hoogstens twee aanvragen: ophalen, en alleen als er iets te melden is opsturen.
fn sync_one<Tz: TimeZone>(
    store: &mut Store,
    worker: &impl Worker,
    row: &PhoneRow,
    now: NaiveDateTime,
    tz: &Tz,
    arrived: &mut Vec<Arrived>,
) -> Result<(), Stop> {
    let pairing = pairing_of(row).map_err(|_| Stop::Failed)?;
    let auth = pc_auth(row);
    let text = worker.call("GET", &format!("/pc?na={}", row.last_seq), Some(&auth), None).map_err(stop)?;
    let answer: Value = serde_json::from_str(&text).map_err(|_| Stop::Failed)?;
    let claimed = answer["geclaimd"].as_bool().unwrap_or(false);
    let last_seen = answer["gsm_dag"].as_str().filter(|day| NaiveDate::parse_from_str(day, "%Y-%m-%d").is_ok());
    if claimed != row.claimed || last_seen != row.last_seen.as_deref() {
        store.set_phone_seen(&row.id, claimed, last_seen).map_err(|_| Stop::Failed)?;
    }

    let mut last_seq = row.last_seq;
    for item in answer["opdrachten"].as_array().map(Vec::as_slice).unwrap_or_default() {
        let (Some(seq), Some(id), Some(blob)) = (item["seq"].as_i64(), item["id"].as_str(), item["blob"].as_str()) else {
            continue;
        };
        last_seq = last_seq.max(seq);
        if !valid_command_id(id) {
            continue;
        }
        // Eerst de opdracht "bezetten": een tweede ronde tegelijk (venster en taak van elk uur)
        // voert ze dan niet nog eens uit. Al gekend: alleen het bewijs gaat opnieuw mee.
        let placeholder = receipt_fail(id, "invalid").to_string();
        if !store.claim_phone_command(&row.id, id, &stamp(now), &placeholder).map_err(|_| Stop::Failed)? {
            continue;
        }
        let handled = handle(store, &pairing, id, blob, now, tz);
        store
            .finish_phone_command(&row.id, id, &handled.receipt.to_string(), handled.ok, &handled.summary)
            .map_err(|_| Stop::Failed)?;
        if handled.ok {
            arrived.push(Arrived { summary: handled.summary, keys: handled.keys });
        }
    }

    // De kopie gaat alleen mee als ze veranderd is en de gsm ze kan ophalen.
    let core = snapshot_core(store, now.date(), tz).map_err(|_| Stop::Failed)?;
    let hash = crypto::sha256_hex(&core.to_string());
    let mut copy = None;
    if claimed && row.snapshot_hash.as_deref() != Some(hash.as_str()) {
        let version = row.snapshot_version + 1;
        let mut full = core;
        full["v"] = json!(1);
        full["version"] = json!(version);
        full["made"] = json!(stamp(now));
        let blob = pairing.seal(BlobKind::Snapshot, &version.to_string(), full.to_string().as_bytes()).map_err(|_| Stop::Failed)?;
        copy = Some((version, json!({ "versie": version, "blob": crypto::b64url_encode(&blob) })));
    }

    let unsent = store.unsent_receipts(&row.id, MAX_RECEIPTS).map_err(|_| Stop::Failed)?;
    let mut receipts = Vec::new();
    for (id, receipt) in &unsent {
        let blob = pairing.seal(BlobKind::Receipt, id, receipt.as_bytes()).map_err(|_| Stop::Failed)?;
        receipts.push(json!({ "id": id, "blob": crypto::b64url_encode(&blob) }));
    }
    if !receipts.is_empty() || copy.is_some() {
        let body = json!({ "bewijzen": receipts, "kopie": copy.as_ref().map(|(_, value)| value.clone()) });
        worker.call("POST", "/pc", Some(&auth), Some(&body.to_string())).map_err(stop)?;
        let ids: Vec<&str> = unsent.iter().map(|(id, _)| id.as_str()).collect();
        store.mark_receipts_sent(&row.id, &ids).map_err(|_| Stop::Failed)?;
        if let Some((version, _)) = copy {
            store.set_phone_snapshot(&row.id, &hash, version).map_err(|_| Stop::Failed)?;
        }
    }
    // Pas nu verder tellen: mislukte het opsturen, dan komen dezelfde opdrachten de volgende
    // ronde opnieuw, en gaat hun bewijs dan alsnog mee.
    if last_seq > row.last_seq {
        store.set_phone_seq(&row.id, last_seq).map_err(|_| Stop::Failed)?;
    }
    Ok(())
}

/// Wat in de kopie zit, zonder versie en tijd: daarvan nemen we de hash.
/// Wat de pc kan, de sjablonen, en de agenda van `from` tot en met `until`. Geen links,
/// notities, docenten of andere gegevens.
fn snapshot_core<Tz: TimeZone>(store: &Store, today: NaiveDate, tz: &Tz) -> Result<Value, String> {
    let templates: Vec<Value> = store
        .templates()?
        .into_iter()
        .map(|template| {
            json!({
                "id": template.id,
                "name": template.name,
                "kind": template.kind.as_str(),
                "start_time": template.start_time,
                "end_time": template.end_time,
            })
        })
        .collect();
    let agenda = agenda_copy(store, today, tz)?;
    Ok(json!({
        "kinds": KINDS,
        "templates": templates,
        "from": day_text(agenda.from),
        "until": day_text(agenda.until),
        "blocks": agenda.blocks,
    }))
}

struct AgendaCopy {
    from: NaiveDate,
    /// Laatste dag die erin zit.
    until: NaiveDate,
    blocks: Vec<Value>,
}

fn day_text(day: NaiveDate) -> String {
    day.format("%Y-%m-%d").to_string()
}

/// De weken zoals het venster ze toont (`week::build_week`): met verplaatste lessen, zonder wat
/// in de prullenbak ligt, met opgekuiste titels. Week per week, tot de grootte op is.
fn agenda_copy<Tz: TimeZone>(store: &Store, today: NaiveDate, tz: &Tz) -> Result<AgendaCopy, String> {
    let first = week::week_start(today) - Days::new(7 * WEEKS_BACK);
    let mut copy = AgendaCopy { from: first, until: first - Days::new(1), blocks: Vec::new() };
    // Kleuren gaan niet mee: de gsm toont geen rooster.
    let colors = HashMap::new();
    let mut size = 0;
    for index in 0..(WEEKS_BACK + 1 + WEEKS_AHEAD) {
        let start = first + Days::new(7 * index);
        let end = start + Days::new(7);
        let events = store.calendar_between(start, end)?;
        let view = week::build_week(start, today, &events, tz, &colors);
        let mut these = Vec::new();
        for day in &view.days {
            for item in day.top.iter().chain(day.timed.iter()) {
                these.push(block(&day.date, item));
            }
        }
        let extra: usize = these.iter().map(|value| value.to_string().len() + 1).sum();
        if size + extra > MAX_COPY_BYTES {
            break;
        }
        size += extra;
        copy.blocks.extend(these);
        copy.until = end - Days::new(1);
    }
    Ok(copy)
}

/// Eén blok of deadline voor de gsm. Bewust zonder beschrijving (notities), link en docent.
fn block(date: &str, item: &WeekItem) -> Value {
    json!({
        "key": item.item_key,
        "title": item.title,
        "date": date,
        "start": item.start_time.clone().unwrap_or_default(),
        "end": item.end_time.clone().unwrap_or_default(),
        // Bij een eigen activiteit "work", "training", "match" of "free", anders de soort agenda.
        "kind": item.kind,
        "own": item.activity_id.is_some(),
        "deadline": item.is_deadline,
        // Het vak van een deadline, of het sjabloon van een eigen activiteit.
        "course": item.course_name,
        // Soort les uit Outlook ("Hoorcollege", "Examen").
        "type": item.activity,
        "place": item.location,
        // Gaat niet door, of bij een deadline: klaar.
        "off": item.cancelled,
    })
}

// ---- Eén opdracht ----

struct Handled {
    receipt: Value,
    ok: bool,
    summary: String,
    keys: Vec<String>,
}

fn receipt_fail(id: &str, why: &str) -> Value {
    json!({ "v": 1, "of": id, "ok": false, "why": why })
}

fn failed(id: &str, why: &'static str) -> Handled {
    Handled { receipt: receipt_fail(id, why), ok: false, summary: format!("Niet toegevoegd: {}", why_text(why)), keys: Vec::new() }
}

/// Dezelfde zinnen als `WHY_TEXT` in `command.ts`, kort voor de lijst in het venster.
fn why_text(why: &str) -> &'static str {
    match why {
        "changed" => "intussen veranderd op je pc",
        "gone" => "staat niet meer in je agenda",
        "version" => "werk Onefold op je pc bij",
        "old" => "bleef te lang liggen",
        _ => "je pc kon dit niet lezen",
    }
}

fn handle<Tz: TimeZone>(store: &mut Store, pairing: &Pairing, id: &str, blob: &str, now: NaiveDateTime, tz: &Tz) -> Handled {
    let Ok(bytes) = crypto::b64url_decode(blob) else {
        return failed(id, "invalid");
    };
    let Ok(plain) = pairing.open(BlobKind::Command, id, &bytes) else {
        return failed(id, "invalid");
    };
    let Ok(value) = serde_json::from_slice::<Value>(&plain) else {
        return failed(id, "invalid");
    };
    let add = match check_command(&value, id, now) {
        Ok(add) => add,
        Err(why) => return failed(id, why),
    };
    let template = match add.template_id {
        Some(template_id) => match store.template(template_id) {
            Ok(template) => Some(template),
            // Het sjabloon is weg sinds de gsm zijn kopie kreeg.
            Err(_) => return failed(id, "changed"),
        },
        None => None,
    };
    let Ok((kind, planned)) = activities::plan_activities(&add, template.as_ref(), tz) else {
        return failed(id, "invalid");
    };
    let Ok(ids) = store.insert_activities(add.template_id, kind, &planned) else {
        return failed(id, "invalid");
    };
    let keys: Vec<String> = ids.into_iter().map(store::activity_item_key).collect();
    let name = planned.first().map(|activity| activity.title.as_str()).unwrap_or_default();
    Handled {
        receipt: json!({ "v": 1, "of": id, "ok": true, "keys": keys }),
        ok: true,
        summary: summary(name, &add.date, &add.start_time),
        keys,
    }
}

fn valid_command_id(id: &str) -> bool {
    (8..=64).contains(&id.len()) && id.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
}

fn text_field(value: &Value, max: usize) -> Option<&str> {
    value.as_str().filter(|text| text.chars().count() <= max)
}

fn clock(text: &str) -> Option<NaiveTime> {
    if text.len() != 5 {
        return None;
    }
    NaiveTime::parse_from_str(text, "%H:%M").ok()
}

/// Kijkt een ontsleutelde opdracht na, met dezelfde regels als `checkCommand` in `command.ts`.
/// Geeft de invoer voor `plan_activities`, of de reden voor het ontvangstbewijs.
fn check_command(value: &Value, id: &str, now: NaiveDateTime) -> Result<ActivityInput, &'static str> {
    if value["v"].as_i64() != Some(1) {
        return Err("version");
    }
    if value["id"].as_str() != Some(id) || !valid_command_id(id) {
        return Err("invalid");
    }
    let kind = value["kind"].as_str().unwrap_or_default();
    // Een nieuwere gsm-app kan meer dan deze pc: dan vragen we om bij te werken.
    if !KNOWN_KINDS.contains(&kind) || !KINDS.contains(&kind) {
        return Err("version");
    }
    let made = value["made"].as_str().and_then(|text| NaiveDateTime::parse_from_str(text, STAMP).ok()).ok_or("invalid")?;
    if text_field(&value["text"], MAX_TEXT).is_none() || value["by"].as_str() != Some("rules") {
        return Err("invalid");
    }
    if now - made > chrono::Duration::days(OLD_DAYS) {
        return Err("old");
    }
    let add = &value["add"];
    let template_id = match &add["template_id"] {
        Value::Null => None,
        other => Some(other.as_i64().filter(|id| *id > 0).ok_or("invalid")?),
    };
    let title = text_field(&add["title"], MAX_TITLE).ok_or("invalid")?;
    let opponent = text_field(&add["opponent"], MAX_TITLE).ok_or("invalid")?;
    if template_id.is_none() && title.trim().is_empty() {
        return Err("invalid");
    }
    let date = add["date"].as_str().filter(|date| date.len() == 10).ok_or("invalid")?;
    NaiveDate::parse_from_str(date, "%Y-%m-%d").map_err(|_| "invalid")?;
    let start = add["start_time"].as_str().ok_or("invalid")?;
    let end = add["end_time"].as_str().ok_or("invalid")?;
    // Een hele dag heeft geen uren. Anders allebei, en het einde na het begin.
    if !(start.is_empty() && end.is_empty()) {
        let (Some(start), Some(end)) = (clock(start), clock(end)) else {
            return Err("invalid");
        };
        if end <= start {
            return Err("invalid");
        }
    }
    Ok(ActivityInput {
        template_id,
        title: title.to_string(),
        date: date.to_string(),
        start_time: start.to_string(),
        end_time: end.to_string(),
        opponent: opponent.to_string(),
        ..ActivityInput::default()
    })
}

const DAYS: [&str; 7] = ["ma", "di", "wo", "do", "vr", "za", "zo"];
const MONTHS: [&str; 12] = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];

/// "Doomsdag movie, wo 16 dec 16:00", of zonder uur voor een hele dag.
fn summary(name: &str, date: &str, start: &str) -> String {
    let Ok(day) = NaiveDate::parse_from_str(date, "%Y-%m-%d") else {
        return name.to_string();
    };
    let weekday = DAYS[day.weekday().num_days_from_monday() as usize];
    let month = MONTHS[day.month0() as usize];
    let when = format!("{weekday} {} {month}", day.day());
    if start.is_empty() { format!("{name}, {when}") } else { format!("{name}, {when} {start}") }
}

// ---- De QR-code ----

/// De koppellink als QR-code, met een rand van vier vakjes (zo vraagt de norm het).
fn qr_svg(text: &str) -> Result<QrSvg, String> {
    let qr = QrCode::encode_text(text, QrCodeEcc::Medium).map_err(|_| "QR-code maken mislukt".to_string())?;
    const BORDER: i32 = 4;
    let mut path = String::new();
    for y in 0..qr.size() {
        let mut x = 0;
        while x < qr.size() {
            if !qr.get_module(x, y) {
                x += 1;
                continue;
            }
            // Zwarte vakjes naast elkaar worden één rechthoek: een veel korter pad.
            let start = x;
            while x < qr.size() && qr.get_module(x, y) {
                x += 1;
            }
            let run = x - start;
            path.push_str(&format!("M{},{}h{run}v1h-{run}z", start + BORDER, y + BORDER));
        }
    }
    Ok(QrSvg { size: qr.size() + 2 * BORDER, path })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::collections::VecDeque;

    /// Een nagebootste Worker: geeft de antwoorden in volgorde en onthoudt elke vraag.
    /// Methode, pad, Authorization en inhoud van één vraag.
    type Call = (String, String, Option<String>, Option<String>);

    #[derive(Default)]
    struct Fake {
        answers: RefCell<VecDeque<Result<String, Fail>>>,
        calls: RefCell<Vec<Call>>,
    }

    impl Fake {
        fn answer(&self, answer: Result<&str, Fail>) {
            self.answers.borrow_mut().push_back(answer.map(str::to_string));
        }
        fn calls(&self) -> Vec<Call> {
            self.calls.borrow().clone()
        }
    }

    impl Worker for Fake {
        fn call(&self, method: &str, path: &str, auth: Option<&str>, body: Option<&str>) -> Result<String, Fail> {
            self.calls.borrow_mut().push((method.to_string(), path.to_string(), auth.map(str::to_string), body.map(str::to_string)));
            self.answers.borrow_mut().pop_front().unwrap_or(Err(Fail::Network))
        }
    }

    fn at(day: u32, hour: u32, minute: u32) -> NaiveDateTime {
        NaiveDate::from_ymd_opt(2026, 12, day).unwrap().and_hms_opt(hour, minute, 0).unwrap()
    }

    /// Een gekoppelde en geclaimde gsm, zoals na het scannen van de QR-code.
    fn paired(store: &Store) -> (PhoneRow, Pairing) {
        let fake = Fake::default();
        fake.answer(Ok("{\"ok\":true}"));
        let pairing = pair_phone(store, &fake, at(14, 15, 0)).unwrap();
        let row = store.phone(&pairing.id).unwrap().unwrap();
        store.set_phone_seen(&row.id, true, Some("2026-12-14")).unwrap();
        let row = store.phone(&row.id).unwrap().unwrap();
        let keys = pairing_of(&row).unwrap();
        (row, keys)
    }

    fn command(id: &str, add: Value) -> Value {
        json!({ "v": 1, "id": id, "made": "2026-12-14T15:02:11", "kind": "add", "text": "wednesday doomsdag movie 16h", "by": "rules", "add": add })
    }

    fn movie() -> Value {
        json!({ "template_id": null, "title": "doomsdag movie", "date": "2026-12-16", "start_time": "16:00", "end_time": "17:00", "opponent": "" })
    }

    fn sealed(pairing: &Pairing, id: &str, value: &Value) -> String {
        crypto::b64url_encode(&pairing.seal(BlobKind::Command, id, value.to_string().as_bytes()).unwrap())
    }

    fn commands(items: &[(i64, &str, String)]) -> String {
        let list: Vec<Value> = items.iter().map(|(seq, id, blob)| json!({ "seq": seq, "id": id, "created": 0, "blob": blob })).collect();
        json!({ "geclaimd": true, "gsm_dag": "2026-12-14", "opdrachten": list }).to_string()
    }

    fn open_post(pairing: &Pairing, body: &str) -> (Vec<Value>, Option<Value>) {
        let body: Value = serde_json::from_str(body).unwrap();
        let receipts = body["bewijzen"]
            .as_array()
            .unwrap()
            .iter()
            .map(|item| {
                let id = item["id"].as_str().unwrap();
                let plain = pairing.open(BlobKind::Receipt, id, &crypto::b64url_decode(item["blob"].as_str().unwrap()).unwrap()).unwrap();
                serde_json::from_slice(&plain).unwrap()
            })
            .collect();
        let copy = body["kopie"].as_object().map(|copy| {
            let version = copy["versie"].as_i64().unwrap().to_string();
            let plain = pairing.open(BlobKind::Snapshot, &version, &crypto::b64url_decode(copy["blob"].as_str().unwrap()).unwrap()).unwrap();
            serde_json::from_slice(&plain).unwrap()
        });
        (receipts, copy)
    }

    #[test]
    fn without_a_phone_nothing_goes_out() {
        let mut store = Store::open_in_memory().unwrap();
        let fake = Fake::default();
        let report = sync_all(&mut store, &fake, at(14, 15, 0), &chrono::Utc).unwrap();
        assert!(report.arrived.is_empty());
        assert!(fake.calls().is_empty());
    }

    #[test]
    fn pairing_sends_only_the_id_and_two_hashes() {
        let store = Store::open_in_memory().unwrap();
        let fake = Fake::default();
        fake.answer(Ok("{\"ok\":true}"));
        let new = pair_phone(&store, &fake, at(14, 15, 0)).unwrap();
        let row = store.phone(&new.id).unwrap().unwrap();
        let calls = fake.calls();
        assert_eq!(calls.len(), 1);
        assert_eq!((calls[0].0.as_str(), calls[0].1.as_str(), calls[0].2.as_deref()), ("POST", "/koppel", None));
        let body = calls[0].3.clone().unwrap();
        let sent: Value = serde_json::from_str(&body).unwrap();
        assert_eq!(sent["id"], json!(row.id));
        assert_eq!(sent["pc_hash"], json!(crypto::sha256_hex(&row.pc_token)));
        assert!(!body.contains(&row.secret) && !body.contains(&row.pc_token));
        assert!(!body.contains(&pairing_of(&row).unwrap().phone_token));
        assert_eq!((row.name.as_str(), row.claimed), ("Gsm", false));
        assert!(new.qr.size > 21 && new.qr.path.starts_with('M'));
        // Het venster krijgt het geheim nooit als tekst.
        let shown = serde_json::to_string(&load_phones(&store).unwrap()).unwrap();
        assert!(!shown.contains(&row.secret) && !shown.contains(&row.pc_token));
    }

    #[test]
    fn at_most_three_phones_and_a_forgotten_qr_code_does_not_count() {
        let store = Store::open_in_memory().unwrap();
        for _ in 0..3 {
            paired(&store);
        }
        let names: Vec<String> = store.phones().unwrap().into_iter().map(|row| row.name).collect();
        assert_eq!(names.len(), 3);
        assert!(names.contains(&"Gsm 3".to_string()));
        let fake = Fake::default();
        assert!(pair_phone(&store, &fake, at(14, 16, 0)).unwrap_err().contains("hoogstens drie"));

        let store = Store::open_in_memory().unwrap();
        let fake = Fake::default();
        fake.answer(Ok("{\"ok\":true}"));
        let first = pair_phone(&store, &fake, at(14, 15, 0)).unwrap();
        fake.answer(Ok("{\"ok\":true}"));
        fake.answer(Ok("{\"ok\":true}"));
        pair_phone(&store, &fake, at(14, 16, 0)).unwrap();
        assert!(store.phone(&first.id).unwrap().is_none());
        assert_eq!(fake.calls()[1].0, "DELETE");
    }

    #[test]
    fn a_command_lands_in_the_agenda_with_a_sealed_receipt_and_the_copy() {
        let mut store = Store::open_in_memory().unwrap();
        let (row, pairing) = paired(&store);
        let fake = Fake::default();
        fake.answer(Ok(&commands(&[(7, "cmd-0001-abcd", sealed(&pairing, "cmd-0001-abcd", &command("cmd-0001-abcd", movie())))])));
        fake.answer(Ok("{\"ok\":true}"));
        let report = sync_all(&mut store, &fake, at(14, 15, 3), &chrono::Utc).unwrap();

        assert_eq!(report.arrived.len(), 1);
        assert_eq!(report.arrived[0].summary, "doomsdag movie, wo 16 dec 16:00");
        assert!(store.item_times(&report.arrived[0].keys[0]).is_ok());
        let calls = fake.calls();
        assert_eq!(calls[0].1, format!("/pc?na={}", row.last_seq));
        assert_eq!(calls[0].2.as_deref(), Some(format!("{}.{}", row.id, row.pc_token).as_str()));
        assert_eq!((calls[1].0.as_str(), calls[1].1.as_str()), ("POST", "/pc"));
        let body = calls[1].3.clone().unwrap();
        assert!(!body.contains("doomsdag"), "niets leesbaars naar de server");
        let (receipts, copy) = open_post(&pairing, &body);
        assert_eq!(receipts, vec![json!({ "v": 1, "of": "cmd-0001-abcd", "ok": true, "keys": report.arrived[0].keys })]);
        let copy = copy.unwrap();
        assert_eq!(copy["kinds"], json!(["add"]));
        assert_eq!(copy["version"], json!(1));
        assert!(copy["templates"].is_array());

        let after = store.phone(&row.id).unwrap().unwrap();
        assert_eq!((after.last_seq, after.snapshot_version), (7, 1));
        let recent = &load_phones(&store).unwrap()[0].recent;
        assert_eq!(recent[0].summary, "doomsdag movie, wo 16 dec 16:00");

        // Een volgende ronde zonder nieuws: alleen ophalen, de kopie is niet veranderd.
        let quiet = Fake::default();
        quiet.answer(Ok(&commands(&[])));
        sync_all(&mut store, &quiet, at(14, 15, 4), &chrono::Utc).unwrap();
        assert_eq!(quiet.calls().len(), 1);
        assert_eq!(quiet.calls()[0].1, "/pc?na=7");
    }

    #[test]
    fn a_command_is_never_applied_twice_and_its_receipt_is_sent_again_after_a_failure() {
        let mut store = Store::open_in_memory().unwrap();
        let (row, pairing) = paired(&store);
        let list = commands(&[(3, "cmd-twice-01", sealed(&pairing, "cmd-twice-01", &command("cmd-twice-01", movie())))]);
        let fake = Fake::default();
        fake.answer(Ok(&list));
        fake.answer(Err(Fail::Status(500)));
        let first = sync_all(&mut store, &fake, at(14, 15, 3), &chrono::Utc).unwrap();
        assert_eq!(first.arrived.len(), 1);
        let after = store.phone(&row.id).unwrap().unwrap();
        assert_eq!(after.last_seq, 0, "niet verder tellen zolang het bewijs niet weg is");
        assert!(after.retry_after.is_some());

        // Binnen het kwartier: niets. Daarna komt dezelfde opdracht terug: niet opnieuw uitvoeren.
        let waiting = Fake::default();
        sync_all(&mut store, &waiting, at(14, 15, 10), &chrono::Utc).unwrap();
        assert!(waiting.calls().is_empty());
        let again = Fake::default();
        again.answer(Ok(&list));
        again.answer(Ok("{\"ok\":true}"));
        let second = sync_all(&mut store, &again, at(14, 15, 20), &chrono::Utc).unwrap();
        assert!(second.arrived.is_empty());
        let (receipts, _) = open_post(&pairing, again.calls()[1].3.as_deref().unwrap());
        assert_eq!(receipts.len(), 1);
        assert_eq!(receipts[0]["ok"], json!(true));
        assert_eq!(store.phone(&row.id).unwrap().unwrap().last_seq, 3);
    }

    #[test]
    fn bad_commands_get_a_receipt_with_the_reason_and_change_nothing() {
        let mut store = Store::open_in_memory().unwrap();
        let (_, pairing) = paired(&store);
        let old = json!({ "v": 1, "id": "cmd-old-0001", "made": "2026-11-01T10:00:00", "kind": "add", "text": "x", "by": "rules", "add": movie() });
        let mut moved = command("cmd-move-001", movie());
        moved["kind"] = json!("move");
        let mut late = movie();
        late["start_time"] = json!("18:00");
        let template = json!({ "template_id": 99, "title": "", "date": "2026-12-16", "start_time": "", "end_time": "", "opponent": "" });
        let items = [
            (1, "cmd-old-0001", sealed(&pairing, "cmd-old-0001", &old)),
            (2, "cmd-move-001", sealed(&pairing, "cmd-move-001", &moved)),
            (3, "cmd-late-001", sealed(&pairing, "cmd-late-001", &command("cmd-late-001", late))),
            (4, "cmd-tmpl-001", sealed(&pairing, "cmd-tmpl-001", &command("cmd-tmpl-001", template))),
            // Voor een andere plaats versleuteld: gaat niet open.
            (5, "cmd-swap-001", sealed(&pairing, "cmd-other-01", &command("cmd-swap-001", movie()))),
            (6, "cmd-junk-001", "!!!".to_string()),
        ];
        let fake = Fake::default();
        fake.answer(Ok(&commands(&items)));
        fake.answer(Ok("{\"ok\":true}"));
        let report = sync_all(&mut store, &fake, at(14, 15, 3), &chrono::Utc).unwrap();
        assert!(report.arrived.is_empty());
        let (receipts, _) = open_post(&pairing, fake.calls()[1].3.as_deref().unwrap());
        let reasons: Vec<(String, String)> = receipts
            .iter()
            .map(|receipt| (receipt["of"].as_str().unwrap().to_string(), receipt["why"].as_str().unwrap().to_string()))
            .collect();
        let expected = [
            ("cmd-old-0001", "old"),
            ("cmd-move-001", "version"),
            ("cmd-late-001", "invalid"),
            ("cmd-tmpl-001", "changed"),
            ("cmd-swap-001", "invalid"),
            ("cmd-junk-001", "invalid"),
        ];
        for (id, why) in expected {
            assert!(reasons.contains(&(id.to_string(), why.to_string())), "{id} {why}");
        }
    }

    #[test]
    fn unpaired_on_the_other_side_means_gone_here_too() {
        let mut store = Store::open_in_memory().unwrap();
        let (row, _) = paired(&store);
        let fake = Fake::default();
        fake.answer(Err(Fail::Status(404)));
        let report = sync_all(&mut store, &fake, at(14, 15, 3), &chrono::Utc).unwrap();
        assert_eq!(report.removed, vec![row.name]);
        assert!(store.phones().unwrap().is_empty());
    }

    #[test]
    fn unpairing_needs_the_server_unless_it_already_forgot() {
        let store = Store::open_in_memory().unwrap();
        let (row, _) = paired(&store);
        let offline = Fake::default();
        offline.answer(Err(Fail::Network));
        assert!(unpair_phone(&store, &offline, &row.id).unwrap_err().contains("internet"));
        assert!(store.phone(&row.id).unwrap().is_some());
        let online = Fake::default();
        online.answer(Err(Fail::Status(404)));
        unpair_phone(&store, &online, &row.id).unwrap();
        assert!(store.phone(&row.id).unwrap().is_none());
        assert_eq!(online.calls()[0].0, "DELETE");
    }

    #[test]
    fn renaming_checks_the_name() {
        let store = Store::open_in_memory().unwrap();
        let (row, _) = paired(&store);
        rename_phone(&store, &row.id, "  iPhone van Zjef ").unwrap();
        assert_eq!(store.phone(&row.id).unwrap().unwrap().name, "iPhone van Zjef");
        assert!(rename_phone(&store, &row.id, " ").is_err());
        assert!(rename_phone(&store, &row.id, &"x".repeat(41)).is_err());
    }

    #[test]
    fn the_checks_match_the_phone() {
        let now = at(14, 15, 3);
        let good = command("cmd-good-001", movie());
        assert!(check_command(&good, "cmd-good-001", now).is_ok());
        let with = |path: &str, value: Value| {
            let mut changed = good.clone();
            changed["add"][path] = value;
            check_command(&changed, "cmd-good-001", now).err()
        };
        assert_eq!(with("date", json!("2026-02-31")), Some("invalid"));
        assert_eq!(with("start_time", json!("25:00")), Some("invalid"));
        assert_eq!(with("end_time", json!("15:00")), Some("invalid"));
        assert_eq!(with("end_time", json!("")), Some("invalid"));
        assert_eq!(with("title", json!("x".repeat(121))), Some("invalid"));
        assert_eq!(with("title", json!(" ")), Some("invalid"));
        assert_eq!(with("template_id", json!(-1)), Some("invalid"));
        assert_eq!(check_command(&good, "cmd-other-01", now).err(), Some("invalid"));
        let mut newer = good.clone();
        newer["v"] = json!(2);
        assert_eq!(check_command(&newer, "cmd-good-001", now).err(), Some("version"));
        let whole_day = json!({ "template_id": null, "title": "verjaardag oma", "date": "2026-12-19", "start_time": "", "end_time": "", "opponent": "" });
        assert!(check_command(&command("cmd-day-0001", whole_day), "cmd-day-0001", now).is_ok());
    }

    #[test]
    fn the_copy_holds_blocks_and_deadlines_but_no_notes_teachers_or_links() {
        use crate::model::{Event, EventTime};
        use crate::settings::FeedKind;

        let mut store = Store::open_in_memory().unwrap();
        // Een les met een docent en een link, en een Canvas-deadline van een vak.
        let lesson = Event {
            key: "les-1".to_string(),
            title: "Z12345 Voorbeeldvak".to_string(),
            description: Some("OLA Z12345 Voorbeeldvak\nDocent Test Persoon\nRuimte(s) A 101\nActiviteitstype Examen / Exam".to_string()),
            location: None,
            url: Some("https://example.org/geheim?token=abc".to_string()),
            start: EventTime::from_db_text("2026-12-16T08:30:00Z").unwrap(),
            end: EventTime::from_db_text("2026-12-16T10:30:00Z").unwrap(),
        };
        store.replace_events("Outlook", FeedKind::Outlook, &[lesson]).unwrap();
        let deadline = Event {
            key: "taak-1".to_string(),
            title: "[Assignment] Verslag [1ABC - Testvak (Z11111 | 2026)]".to_string(),
            description: Some("Lever het verslag in".to_string()),
            location: None,
            url: None,
            start: EventTime::from_db_text("2026-12-18T22:59:00Z").unwrap(),
            end: EventTime::from_db_text("2026-12-18T22:59:00Z").unwrap(),
        };
        store.replace_events("Canvas", FeedKind::Canvas, &[deadline]).unwrap();
        // Een eigen activiteit met een notitie, die niet doorgaat.
        let input = ActivityInput {
            title: "Werk".to_string(),
            date: "2026-12-17".to_string(),
            start_time: "13:00".to_string(),
            end_time: "17:00".to_string(),
            note: "geheime notitie".to_string(),
            ..ActivityInput::default()
        };
        let (kind, planned) = activities::plan_activities(&input, None, &chrono::Utc).unwrap();
        let ids = store.insert_activities(None, kind, &planned).unwrap();
        store.set_cancelled(&store::activity_item_key(ids[0]), true).unwrap();
        // Ver weg: valt buiten de kopie.
        let far = ActivityInput { title: "Ver".to_string(), date: "2027-03-01".to_string(), ..ActivityInput::default() };
        let (kind, planned) = activities::plan_activities(&far, None, &chrono::Utc).unwrap();
        store.insert_activities(None, kind, &planned).unwrap();

        let core = snapshot_core(&store, NaiveDate::from_ymd_opt(2026, 12, 15).unwrap(), &chrono::Utc).unwrap();
        let text = core.to_string();
        for secret in ["Test Persoon", "example.org", "token", "geheime notitie", "Lever het verslag"] {
            assert!(!text.contains(secret), "{secret} mag niet in de kopie");
        }
        assert_eq!(core["from"], json!("2026-12-07"));
        assert_eq!(core["until"], json!("2027-02-07"));
        let blocks = core["blocks"].as_array().unwrap();
        assert_eq!(blocks.len(), 3, "zonder de activiteit van maart");

        let lesson = blocks.iter().find(|block| block["date"] == "2026-12-16").unwrap();
        assert_eq!(lesson["title"], json!("Voorbeeldvak"));
        assert_eq!((lesson["start"].as_str(), lesson["end"].as_str()), (Some("08:30"), Some("10:30")));
        assert_eq!(lesson["type"], json!("Examen"));
        assert_eq!(lesson["place"], json!("A 101"));
        assert_eq!(lesson["own"], json!(false));

        let work = blocks.iter().find(|block| block["date"] == "2026-12-17").unwrap();
        assert_eq!(work["own"], json!(true));
        assert_eq!(work["off"], json!(true));
        assert_eq!(work["key"], json!(store::activity_item_key(ids[0])));

        let task = blocks.iter().find(|block| block["date"] == "2026-12-18").unwrap();
        assert_eq!(task["deadline"], json!(true));
        assert_eq!(task["title"], json!("Verslag"));
        assert_eq!(task["course"], json!("Testvak"));
    }

    #[test]
    fn summaries_are_short_dutch() {
        assert_eq!(summary("Werk", "2026-12-19", "09:00"), "Werk, za 19 dec 09:00");
        assert_eq!(summary("verjaardag oma", "2026-12-19", ""), "verjaardag oma, za 19 dec");
    }

    #[test]
    fn forgetting_phones_after_a_restore_empties_both_tables() {
        let mut store = Store::open_in_memory().unwrap();
        let (_, pairing) = paired(&store);
        let fake = Fake::default();
        fake.answer(Ok(&commands(&[(1, "cmd-0001-abcd", sealed(&pairing, "cmd-0001-abcd", &command("cmd-0001-abcd", movie())))])));
        fake.answer(Ok("{\"ok\":true}"));
        sync_all(&mut store, &fake, at(14, 15, 3), &chrono::Utc).unwrap();
        let forgotten = store.forget_phones().unwrap();
        assert_eq!(forgotten.len(), 1);
        assert!(store.phones().unwrap().is_empty());
        assert!(store.unsent_receipts(&forgotten[0].id, 50).unwrap().is_empty());
    }
}
