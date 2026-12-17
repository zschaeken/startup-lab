// Onefold op je gsm: de paden /api/gsm/... van de Worker (plan: docs/product/phone-plan.md, punt 1.2).
//
// De Worker is alleen een brievenbus. De gsm legt er versleutelde opdrachten in, de pc haalt ze op
// en legt er versleutelde ontvangstbewijzen en een versleutelde agendakopie in. De sleutel staat
// alleen op de pc en de gsm, dus wat hier bewaard wordt, kan de Worker niet lezen.
// Tokens bewaart hij niet: alleen hun SHA-256. Er is geen logboek.
//
// Wie wie is, staat in de kop Authorization:
//   pc:  Bearer <id>.<pc-token>
//   gsm: Bearer <id>.<gsm-token>.<toestelgeheim>
// Alles in base64url, dus een punt kan er niet in voorkomen.

import { AI_LIMITS, AI_MODEL, understand } from "./ai.js";

const PAIR_ID = /^[A-Za-z0-9_-]{22}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const HASH = /^[0-9a-f]{64}$/;
const COMMAND_ID = /^[A-Za-z0-9-]{8,64}$/;
const BLOB = /^[A-Za-z0-9_-]+$/;

/** Grenzen die de Worker zelf bewaakt. Bytes gelden voor de blob zelf, niet voor de tekst. */
export const LIMITS = {
  command: 4096,
  receipt: 4096,
  snapshot: 300 * 1024,
  pending: 50,
  pairs: 1500,
  /** Hoeveel opdrachten of bewijzen in één antwoord of één aanvraag. */
  batch: 50,
  /** Hele aanvraag als tekst: een kopie van 300 kB is in base64url ongeveer 400 kB. */
  body: 450 * 1024,
};

/** Na het tonen van de QR-code heb je tien minuten om de gsm te koppelen. */
const CLAIM_SECONDS = 10 * 60;
/** Niet geclaimd na een uur: weg bij de volgende opruiming. */
const UNCLAIMED_SECONDS = 60 * 60;
const COMMAND_DAYS = 30;
const IDLE_DAYS = 90;
const DAY_SECONDS = 24 * 60 * 60;

/** Een weigering met een korte uitleg voor de gebruiker. */
class Refusal extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function reply(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/** Behandelt één aanvraag onder /api/gsm/. `now` in milliseconden, alleen anders in tests. */
export async function handleGsm(request, env, now = Date.now()) {
  if (!env.DB) return reply({ fout: "Onefold op je gsm is nog niet beschikbaar." }, 503);
  const url = new URL(request.url);
  const route = `${request.method} ${url.pathname.replace(/\/+$/, "")}`;
  const db = env.DB;
  try {
    if (route === "POST /api/gsm/koppel") return await pair(request, db, now);
    if (route === "POST /api/gsm/claim") return await claim(request, db, now);
    if (route === "GET /api/gsm/pc") return await pcFetch(request, url, db, now);
    if (route === "POST /api/gsm/pc") return await pcPost(request, db, now);
    if (route === "GET /api/gsm/toestel") return await phoneFetch(request, url, db, now);
    if (route === "POST /api/gsm/opdracht") return await phoneCommand(request, db, now);
    if (route === "POST /api/gsm/ai") return await phoneAi(request, env, now);
    if (route === "DELETE /api/gsm/koppeling") return await unpair(request, db);
    return reply({ fout: "onbekende vraag" }, 404);
  } catch (err) {
    if (err instanceof Refusal) return reply({ fout: err.message }, err.status);
    return reply({ fout: "er ging iets mis op de server" }, 500);
  }
}

// ---- Hulpjes ----

const seconds = (now) => Math.floor(now / 1000);
const day = (now) => new Date(now).toISOString().slice(0, 10);

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Vergelijkt twee hashes zonder vroeg te stoppen, zodat de tijd niets verraadt. */
function same(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index += 1) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return diff === 0;
}

function fromB64url(text) {
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function toB64url(value) {
  // D1 geeft een BLOB terug als lijst getallen, de SQLite van Node als Uint8Array.
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value instanceof ArrayBuffer ? value : Array.from(value));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Een blob als base64url-tekst naar bytes, met een grens. */
function blob(text, max) {
  if (typeof text !== "string" || !BLOB.test(text) || text.length > Math.ceil((max * 4) / 3) + 4) {
    throw new Refusal(400, "geen geldige blob");
  }
  const bytes = fromB64url(text);
  if (bytes.length > max || bytes.length < 29) throw new Refusal(400, "geen geldige blob");
  return bytes;
}

async function body(request) {
  const text = await request.text();
  if (text.length > LIMITS.body) throw new Refusal(413, "te groot");
  try {
    const value = JSON.parse(text);
    if (typeof value !== "object" || value === null) throw new Error();
    return value;
  } catch {
    throw new Refusal(400, "geen geldige JSON");
  }
}

function count(param) {
  const value = Number(param ?? 0);
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function bearer(request) {
  const match = /^Bearer ([A-Za-z0-9_.-]{1,200})$/.exec(request.headers.get("Authorization") ?? "");
  return match ? match[1].split(".") : [];
}

/** Zoekt de koppeling. Onbekend: 404, zodat de gsm weet dat hij zichzelf mag wissen. */
async function findPair(db, id) {
  if (!PAIR_ID.test(id ?? "")) throw new Refusal(401, "geen toegang");
  const row = await db.prepare("SELECT * FROM pairs WHERE id = ?").bind(id).first();
  if (!row) throw new Refusal(404, "niet gekoppeld");
  return row;
}

async function asPc(request, db) {
  const [id, token, extra] = bearer(request);
  if (extra !== undefined || !TOKEN.test(token ?? "")) throw new Refusal(401, "geen toegang");
  const row = await findPair(db, id);
  if (!same(await sha256Hex(token), row.pc_hash)) throw new Refusal(401, "geen toegang");
  return row;
}

async function asPhone(request, db) {
  const [id, token, device] = bearer(request);
  if (!TOKEN.test(token ?? "") || !TOKEN.test(device ?? "")) throw new Refusal(401, "geen toegang");
  const row = await findPair(db, id);
  if (!same(await sha256Hex(token), row.phone_hash)) throw new Refusal(401, "geen toegang");
  if (!row.device_hash) throw new Refusal(403, "nog niet gekoppeld");
  if (!same(await sha256Hex(device), row.device_hash)) throw new Refusal(409, "al gekoppeld met een ander toestel");
  return row;
}

/** De dag van het laatste bezoek, maar alleen schrijven als de dag veranderd is: anders kost elke vraag een geschreven rij. */
async function touch(db, row, column, now) {
  if (row[column] === day(now)) return;
  await db.prepare(`UPDATE pairs SET ${column} = ? WHERE id = ?`).bind(day(now), row.id).run();
}

// ---- De paden ----

/** Pc: een nieuwe koppeling. */
async function pair(request, db, now) {
  const { id, pc_hash: pcHash, phone_hash: phoneHash } = await body(request);
  if (!PAIR_ID.test(id ?? "") || !HASH.test(pcHash ?? "") || !HASH.test(phoneHash ?? "")) {
    throw new Refusal(400, "geen geldige koppeling");
  }
  const total = await db.prepare("SELECT COUNT(*) AS n FROM pairs").first("n");
  if (total >= LIMITS.pairs) throw new Refusal(503, "Er is nu geen plaats voor nieuwe koppelingen.");
  const result = await db
    .prepare("INSERT INTO pairs (id, pc_hash, phone_hash, created, pc_day) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING")
    .bind(id, pcHash, phoneHash, seconds(now), day(now))
    .run();
  if (result.meta.changes !== 1) throw new Refusal(409, "die koppeling bestaat al");
  return reply({ ok: true });
}

/** Gsm, vanaf het beginscherm: meldt zich met een eigen toestelgeheim. De eerste wint. */
async function claim(request, db, now) {
  const [id, token, device] = bearer(request);
  if (!TOKEN.test(token ?? "") || !TOKEN.test(device ?? "")) throw new Refusal(401, "geen toegang");
  const row = await findPair(db, id);
  if (!same(await sha256Hex(token), row.phone_hash)) throw new Refusal(401, "geen toegang");
  const deviceHash = await sha256Hex(device);
  // Twee keer claimen met hetzelfde toestel (een tweede tik, een trage verbinding) is geen fout.
  if (row.device_hash) {
    if (same(deviceHash, row.device_hash)) return reply({ ok: true });
    throw new Refusal(409, "al gekoppeld met een ander toestel");
  }
  if (seconds(now) - row.created > CLAIM_SECONDS) throw new Refusal(410, "deze koppellink is verlopen");
  const result = await db
    .prepare("UPDATE pairs SET device_hash = ?, phone_day = ? WHERE id = ? AND device_hash IS NULL")
    .bind(deviceHash, day(now), row.id)
    .run();
  if (result.meta.changes !== 1) throw new Refusal(409, "al gekoppeld met een ander toestel");
  return reply({ ok: true });
}

/** Pc, elke minuut: nieuwe opdrachten sinds `na`, en of de gsm al geclaimd heeft. */
async function pcFetch(request, url, db, now) {
  const row = await asPc(request, db);
  const after = count(url.searchParams.get("na"));
  const { results } = await db
    .prepare("SELECT seq, id, created, blob FROM commands WHERE pair = ? AND seq > ? ORDER BY seq LIMIT ?")
    .bind(row.id, after, LIMITS.batch)
    .all();
  await touch(db, row, "pc_day", now);
  return reply({
    geclaimd: Boolean(row.device_hash),
    gsm_dag: row.phone_day ?? null,
    opdrachten: results.map((item) => ({ seq: item.seq, id: item.id, created: item.created, blob: toB64url(item.blob) })),
  });
}

/** Pc: ontvangstbewijzen en, als ze veranderd is, een nieuwe agendakopie. In één aanvraag. */
async function pcPost(request, db, now) {
  const row = await asPc(request, db);
  const { bewijzen = [], kopie = null } = await body(request);
  if (!Array.isArray(bewijzen) || bewijzen.length > LIMITS.batch) throw new Refusal(400, "te veel bewijzen");
  const statements = [];
  // Het nummer van een bewijs groeit met de tijd. Een teller als MAX(...) + 1 zou na het
  // opruimen opnieuw klein beginnen, en dan mist de gsm een bewijs.
  bewijzen.forEach((item, index) => {
    if (!COMMAND_ID.test(item?.id ?? "")) throw new Refusal(400, "geen geldig id");
    statements.push(
      db
        .prepare("UPDATE commands SET receipt = ?, receipt_seq = ? WHERE pair = ? AND id = ? AND receipt IS NULL")
        .bind(blob(item.blob, LIMITS.receipt), now * 100 + index, row.id, item.id),
    );
  });
  if (kopie !== null) {
    const version = Number(kopie?.versie);
    if (!Number.isSafeInteger(version) || version < 1) throw new Refusal(400, "geen geldige versie");
    // Alleen een nieuwere versie overschrijft: een oude kopie kan niet terugkomen.
    statements.push(
      db
        .prepare(
          "INSERT INTO snapshots (pair, version, blob) VALUES (?, ?, ?) " +
            "ON CONFLICT (pair) DO UPDATE SET version = excluded.version, blob = excluded.blob WHERE excluded.version > snapshots.version",
        )
        .bind(row.id, version, blob(kopie.blob, LIMITS.snapshot)),
    );
  }
  if (statements.length > 0) await db.batch(statements);
  await touch(db, row, "pc_day", now);
  return reply({ ok: true });
}

/**
 * Gsm: de kopie als er een nieuwere is dan `versie`, en de bewijzen na `na`. Met `na` zegt de
 * gsm ook welke bewijzen hij al heeft: die opdrachten mogen dan weg.
 */
async function phoneFetch(request, url, db, now) {
  const row = await asPhone(request, db);
  const version = count(url.searchParams.get("versie"));
  const after = count(url.searchParams.get("na"));
  if (after > 0) {
    await db
      .prepare("DELETE FROM commands WHERE pair = ? AND receipt_seq IS NOT NULL AND receipt_seq <= ?")
      .bind(row.id, after)
      .run();
  }
  const snapshot = await db.prepare("SELECT version, blob FROM snapshots WHERE pair = ? AND version > ?").bind(row.id, version).first();
  const receipts = await db
    .prepare("SELECT id, receipt_seq, receipt FROM commands WHERE pair = ? AND receipt_seq > ? ORDER BY receipt_seq LIMIT ?")
    .bind(row.id, after, LIMITS.batch)
    .all();
  const waiting = await db.prepare("SELECT id FROM commands WHERE pair = ? AND receipt IS NULL ORDER BY seq").bind(row.id).all();
  await touch(db, row, "phone_day", now);
  return reply({
    kopie: snapshot ? { versie: snapshot.version, blob: toB64url(snapshot.blob) } : null,
    bewijzen: receipts.results.map((item) => ({ id: item.id, seq: item.receipt_seq, blob: toB64url(item.receipt) })),
    wachtend: waiting.results.map((item) => item.id),
    pc_dag: row.pc_day ?? null,
  });
}

/** Gsm: één versleutelde opdracht. Twee keer hetzelfde id geeft één rij. */
async function phoneCommand(request, db, now) {
  const row = await asPhone(request, db);
  const { id, blob: text } = await body(request);
  if (!COMMAND_ID.test(id ?? "")) throw new Refusal(400, "geen geldig id");
  const bytes = blob(text, LIMITS.command);
  const pending = await db.prepare("SELECT COUNT(*) AS n FROM commands WHERE pair = ? AND receipt IS NULL").bind(row.id).first("n");
  if (pending >= LIMITS.pending) throw new Refusal(429, "Er wachten al te veel opdrachten op je pc.");
  await db
    .prepare("INSERT INTO commands (pair, id, created, blob) VALUES (?, ?, ?, ?) ON CONFLICT (pair, id) DO NOTHING")
    .bind(row.id, id, seconds(now), bytes)
    .run();
  await touch(db, row, "phone_day", now);
  return reply({ ok: true });
}

/**
 * Mag deze gsm vandaag nog een zin naar het model sturen? Telt meteen mee, ook als het model
 * daarna niet antwoordt: zo kan niemand de gratis Neurons van iedereen opmaken.
 * De teller voor iedereen samen staat in een eigen tabel: een koppeling wissen maakt hem niet leeg.
 */
async function countAi(db, row, now) {
  const today = day(now);
  const own = await db
    .prepare("UPDATE pairs SET ai_count = CASE WHEN ai_day = ? THEN ai_count + 1 ELSE 1 END, ai_day = ? WHERE id = ? AND (ai_day IS NOT ? OR ai_count < ?)")
    .bind(today, today, row.id, today, AI_LIMITS.perPhone)
    .run();
  if (own.meta.changes !== 1) return false;
  const all = await db
    .prepare("INSERT INTO ai_days (day, count) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET count = count + 1 WHERE count < ?")
    .bind(today, AI_LIMITS.perDay)
    .run();
  return all.meta.changes === 1;
}

/**
 * Gsm, alleen met "AI gebruiken" aan en na een tik: één zin naar het AI-model (worker/ai.js).
 * Dit is de enige vraag waarin de Worker iets leesbaars ziet. Hij bewaart de zin niet en logt
 * hem niet: in de database staat alleen hoeveel zinnen er vandaag waren.
 */
async function phoneAi(request, env, now) {
  const row = await asPhone(request, env.DB);
  if (!env.AI) throw new Refusal(503, "Het AI-model is niet beschikbaar.");
  const { zin } = await body(request);
  const sentence = typeof zin === "string" ? zin.replace(/\s+/g, " ").trim() : "";
  if (sentence.length < 2 || sentence.length > AI_LIMITS.sentence || /[\u0000-\u001f]/.test(sentence)) {
    throw new Refusal(400, "geen geldige zin");
  }
  if (!(await countAi(env.DB, row, now))) throw new Refusal(429, "AI is op voor vandaag.");
  let result;
  try {
    result = await understand(env.AI, AI_MODEL, sentence);
  } catch (err) {
    // De gratis Neurons van de dag zijn op: dat is ook "op voor vandaag", geen storing.
    if (/allocation|neurons/i.test(String(err?.message ?? ""))) throw new Refusal(429, "AI is op voor vandaag.");
    throw new Refusal(503, "Het AI-model antwoordt nu niet.");
  }
  await touch(env.DB, row, "phone_day", now);
  // Null als het model iets gaf wat niet klopt: de gsm zegt dan "Dat begrijp ik niet".
  return reply({ antwoord: result.answer });
}

/** Pc of gsm: de koppeling en alles wat erbij hoort, meteen weg. */
async function unpair(request, db) {
  const [, , device] = bearer(request);
  const row = device === undefined ? await asPc(request, db) : await asPhone(request, db);
  await db.batch([
    db.prepare("DELETE FROM commands WHERE pair = ?").bind(row.id),
    db.prepare("DELETE FROM snapshots WHERE pair = ?").bind(row.id),
    db.prepare("DELETE FROM pairs WHERE id = ?").bind(row.id),
  ]);
  return reply({ ok: true });
}

/**
 * Eén keer per dag (Cron Trigger): niet geclaimde koppelingen na een uur, opdrachten na 30 dagen,
 * koppelingen waar pc en gsm 90 dagen niet langskwamen, wat bij een verdwenen koppeling hoorde,
 * en de tellers van AI-zinnen van vorige dagen.
 */
export async function cleanUp(env, now = Date.now()) {
  if (!env.DB) return;
  const db = env.DB;
  const idleDay = day(now - IDLE_DAYS * DAY_SECONDS * 1000);
  await db.batch([
    db.prepare("DELETE FROM pairs WHERE device_hash IS NULL AND created < ?").bind(seconds(now) - UNCLAIMED_SECONDS),
    db
      .prepare("DELETE FROM pairs WHERE created < ? AND COALESCE(pc_day, '') < ? AND COALESCE(phone_day, '') < ?")
      .bind(seconds(now) - IDLE_DAYS * DAY_SECONDS, idleDay, idleDay),
    db.prepare("DELETE FROM commands WHERE created < ?").bind(seconds(now) - COMMAND_DAYS * DAY_SECONDS),
    db.prepare("DELETE FROM commands WHERE pair NOT IN (SELECT id FROM pairs)"),
    db.prepare("DELETE FROM snapshots WHERE pair NOT IN (SELECT id FROM pairs)"),
    // De teller van AI-zinnen: alleen vandaag telt nog.
    db.prepare("DELETE FROM ai_days WHERE day < ?").bind(day(now)),
  ]);
}
