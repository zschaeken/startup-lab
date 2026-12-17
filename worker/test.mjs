// Proeven voor worker/gsm.js, in gewone Node zonder pakket: node worker/test.mjs (ook in npm test).
// D1 wordt nagebootst met de ingebouwde SQLite van Node (node:sqlite) en het echte schema.sql.
// De versleuteling is die van de app zelf (src/app/src/lib/phone/crypto.ts), zodat de proef ook
// nagaat dat er in de database niets leesbaars staat.
import assert from "node:assert/strict";
import { test } from "node:test";
import { LIMITS, cleanUp, handleGsm } from "./gsm.js";
import { AI_LIMITS, AI_MODEL, buildMessages, readAnswer } from "./ai.js";
import { checkAiAnswer } from "../src/app/src/lib/phone/ai.ts";
import worker from "./index.js";
import { fakeD1 } from "./fake-d1.mjs";
import * as phoneCrypto from "../src/app/src/lib/phone/crypto.ts";

const BASE = "https://onefold.zschaeken.com";
/** Maandag 14 december 2026, 15:00 UTC. */
const T0 = Date.UTC(2026, 11, 14, 15, 0, 0);
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** Pc en gsm met een koppeling, zoals Rust en de gsm-app ze maken. */
async function newPeople() {
  const secret = phoneCrypto.randomBytes(32);
  const pairing = await phoneCrypto.derivePairing(secret);
  const pcToken = phoneCrypto.toB64url(phoneCrypto.randomBytes(32));
  const device = phoneCrypto.toB64url(phoneCrypto.randomBytes(32));
  return {
    pairing,
    pcToken,
    device,
    pcAuth: `Bearer ${pairing.id}.${pcToken}`,
    phoneAuth: `Bearer ${pairing.id}.${pairing.phoneToken}.${device}`,
  };
}

function ask(env, method, path, { auth, body, now = T0 } = {}) {
  const headers = {};
  if (auth) headers.Authorization = auth;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const request = new Request(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return handleGsm(request, env, now).then(async (response) => ({ status: response.status, json: await response.json(), headers: response.headers }));
}

async function paired(env, people, now = T0) {
  const response = await ask(env, "POST", "/api/gsm/koppel", {
    now,
    body: {
      id: people.pairing.id,
      pc_hash: await phoneCrypto.sha256Hex(people.pcToken),
      phone_hash: await phoneCrypto.sha256Hex(people.pairing.phoneToken),
    },
  });
  assert.equal(response.status, 200);
}

async function claimed(env, people, now = T0 + MINUTE) {
  await paired(env, people);
  const response = await ask(env, "POST", "/api/gsm/claim", { auth: people.phoneAuth, now });
  assert.equal(response.status, 200);
}

const COMMAND = { v: 1, id: "cmd-0001-abcd", kind: "add", text: "wednesday doomsdag movie 16h", add: { title: "doomsdag movie" } };

async function sendCommand(env, people, command = COMMAND, now = T0 + 2 * MINUTE) {
  const blob = await phoneCrypto.sealJson(people.pairing.key, people.pairing.id, "cmd", command.id, command);
  return ask(env, "POST", "/api/gsm/opdracht", { auth: people.phoneAuth, body: { id: command.id, blob }, now });
}

test("zonder database zegt de Worker dat het nog niet beschikbaar is", async () => {
  const response = await ask({}, "GET", "/api/gsm/pc");
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("index.js stuurt /api/gsm/ naar gsm.js en laat /api/reis/ met rust", async () => {
  const env = { DB: fakeD1() };
  const response = await worker.fetch(new Request(`${BASE}/api/gsm/onbekend`), env, {});
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { fout: "onbekende vraag" });
  const other = await worker.fetch(new Request(`${BASE}/elders`), env, {});
  assert.equal(other.status, 404);
});

test("koppelen, claimen, een opdracht, een bewijs, de kopie, en alles weg na ontkoppelen", async () => {
  const env = { DB: fakeD1() };
  const people = await newPeople();
  await paired(env, people);

  // Nog niet geclaimd: de pc ziet dat, de gsm mag nog niets.
  let pc = await ask(env, "GET", "/api/gsm/pc?na=0", { auth: people.pcAuth });
  assert.deepEqual(pc.json, { geclaimd: false, gsm_dag: null, opdrachten: [] });
  assert.equal((await ask(env, "GET", "/api/gsm/toestel", { auth: people.phoneAuth })).status, 403);

  assert.equal((await ask(env, "POST", "/api/gsm/claim", { auth: people.phoneAuth, now: T0 + MINUTE })).status, 200);
  // Een tweede tik met hetzelfde toestel is goed, een ander toestel niet.
  assert.equal((await ask(env, "POST", "/api/gsm/claim", { auth: people.phoneAuth, now: T0 + MINUTE })).status, 200);
  const thief = `Bearer ${people.pairing.id}.${people.pairing.phoneToken}.${phoneCrypto.toB64url(phoneCrypto.randomBytes(32))}`;
  assert.equal((await ask(env, "POST", "/api/gsm/claim", { auth: thief })).status, 409);
  assert.equal((await ask(env, "GET", "/api/gsm/toestel", { auth: thief })).status, 409);

  pc = await ask(env, "GET", "/api/gsm/pc?na=0", { auth: people.pcAuth });
  assert.equal(pc.json.geclaimd, true);
  assert.equal(pc.json.gsm_dag, "2026-12-14");

  // Twee keer dezelfde opdracht (de gsm probeert opnieuw na een fout) geeft één rij.
  assert.equal((await sendCommand(env, people)).status, 200);
  assert.equal((await sendCommand(env, people)).status, 200);
  pc = await ask(env, "GET", "/api/gsm/pc?na=0", { auth: people.pcAuth });
  assert.equal(pc.json.opdrachten.length, 1);
  const [arrived] = pc.json.opdrachten;
  assert.equal(arrived.id, COMMAND.id);
  const opened = await phoneCrypto.openJson(people.pairing.key, people.pairing.id, "cmd", arrived.id, arrived.blob);
  assert.deepEqual(opened, COMMAND);
  // Wat al opgehaald is, komt met `na` niet opnieuw.
  assert.equal((await ask(env, "GET", `/api/gsm/pc?na=${arrived.seq}`, { auth: people.pcAuth })).json.opdrachten.length, 0);

  // In de database staat niets leesbaars: geen titel, geen getypte tekst, geen token.
  const rows = env.DB.sqlite.prepare("SELECT * FROM commands").all();
  const stored = JSON.stringify(rows, (key, value) => (value instanceof Uint8Array ? Buffer.from(value).toString("latin1") : value));
  for (const secret of ["doomsdag", "movie", "wednesday", people.pairing.phoneToken, people.pcToken, people.device]) {
    assert.equal(stored.includes(secret), false, secret);
  }
  const pairRow = JSON.stringify(env.DB.sqlite.prepare("SELECT * FROM pairs").get());
  for (const secret of [people.pairing.phoneToken, people.pcToken, people.device]) assert.equal(pairRow.includes(secret), false);

  // De pc stuurt het bewijs en een kopie in één aanvraag.
  const receipt = { v: 1, of: COMMAND.id, ok: true, keys: ["act:7"] };
  const sealedReceipt = await phoneCrypto.sealJson(people.pairing.key, people.pairing.id, "rcp", COMMAND.id, receipt);
  const snapshot = { v: 1, version: 2, made: "2026-12-14T16:00:00", kinds: ["add"], templates: [] };
  const sealedSnapshot = await phoneCrypto.sealJson(people.pairing.key, people.pairing.id, "snap", "2", snapshot);
  const post = await ask(env, "POST", "/api/gsm/pc", {
    auth: people.pcAuth,
    now: T0 + 3 * MINUTE,
    body: { bewijzen: [{ id: COMMAND.id, blob: sealedReceipt }], kopie: { versie: 2, blob: sealedSnapshot } },
  });
  assert.equal(post.status, 200);

  // Een oudere kopie overschrijft de nieuwe niet.
  const older = await phoneCrypto.sealJson(people.pairing.key, people.pairing.id, "snap", "1", { ...snapshot, version: 1 });
  await ask(env, "POST", "/api/gsm/pc", { auth: people.pcAuth, body: { kopie: { versie: 1, blob: older } } });

  let phone = await ask(env, "GET", "/api/gsm/toestel?versie=0&na=0", { auth: people.phoneAuth });
  assert.equal(phone.json.kopie.versie, 2);
  assert.deepEqual(await phoneCrypto.openJson(people.pairing.key, people.pairing.id, "snap", "2", phone.json.kopie.blob), snapshot);
  assert.equal(phone.json.bewijzen.length, 1);
  assert.deepEqual(await phoneCrypto.openJson(people.pairing.key, people.pairing.id, "rcp", COMMAND.id, phone.json.bewijzen[0].blob), receipt);
  assert.deepEqual(phone.json.wachtend, []);
  // Met dezelfde versie komt de kopie niet opnieuw mee.
  assert.equal((await ask(env, "GET", "/api/gsm/toestel?versie=2&na=0", { auth: people.phoneAuth })).json.kopie, null);

  // De gsm heeft het bewijs: met `na` mag de opdracht weg.
  phone = await ask(env, "GET", `/api/gsm/toestel?versie=2&na=${phone.json.bewijzen[0].seq}`, { auth: people.phoneAuth });
  assert.deepEqual(phone.json.bewijzen, []);
  assert.equal(env.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM commands").get().n, 0);

  // Ontkoppelen op de gsm: alles weg, en de pc krijgt 404 (dan wist hij zijn kant).
  assert.equal((await ask(env, "DELETE", "/api/gsm/koppeling", { auth: people.phoneAuth })).status, 200);
  for (const table of ["pairs", "snapshots", "commands"]) {
    assert.equal(env.DB.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0, table);
  }
  assert.equal((await ask(env, "GET", "/api/gsm/pc", { auth: people.pcAuth })).status, 404);
});

test("ontkoppelen op de pc wist de opdrachten en de kopie ook", async () => {
  const env = { DB: fakeD1() };
  const people = await newPeople();
  await claimed(env, people);
  await sendCommand(env, people);
  assert.equal((await ask(env, "DELETE", "/api/gsm/koppeling", { auth: people.pcAuth })).status, 200);
  assert.equal(env.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM commands").get().n, 0);
  assert.equal((await ask(env, "GET", "/api/gsm/toestel", { auth: people.phoneAuth })).status, 404);
});

test("een bewijs dat na het opruimen komt, heeft toch een hoger nummer", async () => {
  const env = { DB: fakeD1() };
  const people = await newPeople();
  await claimed(env, people);
  const sealed = async (id) => phoneCrypto.sealJson(people.pairing.key, people.pairing.id, "rcp", id, { v: 1, of: id, ok: true, keys: [] });
  await sendCommand(env, people, { ...COMMAND, id: "first-0001" });
  await ask(env, "POST", "/api/gsm/pc", { auth: people.pcAuth, now: T0 + 3 * MINUTE, body: { bewijzen: [{ id: "first-0001", blob: await sealed("first-0001") }] } });
  const first = await ask(env, "GET", "/api/gsm/toestel?na=0", { auth: people.phoneAuth });
  const seen = first.json.bewijzen[0].seq;
  await sendCommand(env, people, { ...COMMAND, id: "second-0002" }, T0 + 4 * MINUTE);
  await ask(env, "GET", `/api/gsm/toestel?na=${seen}`, { auth: people.phoneAuth });
  await ask(env, "POST", "/api/gsm/pc", { auth: people.pcAuth, now: T0 + 5 * MINUTE, body: { bewijzen: [{ id: "second-0002", blob: await sealed("second-0002") }] } });
  const next = await ask(env, "GET", `/api/gsm/toestel?na=${seen}`, { auth: people.phoneAuth });
  assert.deepEqual(next.json.bewijzen.map((item) => item.id), ["second-0002"]);
});

test("toegang: verkeerd token, onbekende koppeling, verlopen koppellink", async () => {
  const env = { DB: fakeD1() };
  const people = await newPeople();
  await paired(env, people);
  const wrong = `Bearer ${people.pairing.id}.${phoneCrypto.toB64url(phoneCrypto.randomBytes(32))}`;
  assert.equal((await ask(env, "GET", "/api/gsm/pc", { auth: wrong })).status, 401);
  assert.equal((await ask(env, "GET", "/api/gsm/pc")).status, 401);
  // Het gsm-token is geen pc-token, ook niet met twee delen.
  assert.equal((await ask(env, "GET", "/api/gsm/pc", { auth: `Bearer ${people.pairing.id}.${people.pairing.phoneToken}` })).status, 401);
  const stranger = await newPeople();
  assert.equal((await ask(env, "GET", "/api/gsm/pc", { auth: stranger.pcAuth })).status, 404);
  // Elf minuten na het koppelen is de link verlopen.
  assert.equal((await ask(env, "POST", "/api/gsm/claim", { auth: people.phoneAuth, now: T0 + 11 * MINUTE })).status, 410);
  // Dezelfde koppeling twee keer melden gaat niet.
  const again = await ask(env, "POST", "/api/gsm/koppel", {
    body: { id: people.pairing.id, pc_hash: "a".repeat(64), phone_hash: "b".repeat(64) },
  });
  assert.equal(again.status, 409);
  assert.equal((await ask(env, "POST", "/api/gsm/koppel", { body: { id: "kort", pc_hash: "x", phone_hash: "y" } })).status, 400);
});

test("grenzen: grootte van een opdracht en een kopie, wachtende opdrachten, aantal koppelingen", async () => {
  const env = { DB: fakeD1() };
  const people = await newPeople();
  await claimed(env, people);
  const big = phoneCrypto.toB64url(phoneCrypto.randomBytes(LIMITS.command + 1));
  assert.equal((await ask(env, "POST", "/api/gsm/opdracht", { auth: people.phoneAuth, body: { id: "big-00001", blob: big } })).status, 400);
  assert.equal((await ask(env, "POST", "/api/gsm/opdracht", { auth: people.phoneAuth, body: { id: "x", blob: "AAAA" } })).status, 400);
  const hugeCopy = phoneCrypto.toB64url(new Uint8Array(LIMITS.snapshot + 1).fill(7));
  assert.equal((await ask(env, "POST", "/api/gsm/pc", { auth: people.pcAuth, body: { kopie: { versie: 1, blob: hugeCopy } } })).status, 400);
  const fits = phoneCrypto.toB64url(new Uint8Array(LIMITS.snapshot).fill(7));
  assert.equal((await ask(env, "POST", "/api/gsm/pc", { auth: people.pcAuth, body: { kopie: { versie: 1, blob: fits } } })).status, 200);

  for (let index = 0; index < LIMITS.pending; index += 1) {
    assert.equal((await sendCommand(env, people, { ...COMMAND, id: `cmd-${String(index).padStart(4, "0")}` })).status, 200);
  }
  const full = await sendCommand(env, people, { ...COMMAND, id: "cmd-too-many" });
  assert.equal(full.status, 429);

  const insert = env.DB.sqlite.prepare("INSERT INTO pairs (id, pc_hash, phone_hash, created) VALUES (?, ?, ?, ?)");
  for (let index = 1; index < LIMITS.pairs; index += 1) insert.run(`p${String(index).padStart(21, "0")}`, "a", "b", 0);
  const newcomer = await newPeople();
  const refused = await ask(env, "POST", "/api/gsm/koppel", {
    body: { id: newcomer.pairing.id, pc_hash: "a".repeat(64), phone_hash: "b".repeat(64) },
  });
  assert.equal(refused.status, 503);
  assert.match(refused.json.fout, /geen plaats/);
});

test("de dag van het laatste bezoek wordt alleen geschreven als de dag verandert", async () => {
  const env = { DB: fakeD1() };
  const people = await newPeople();
  await claimed(env, people);
  const before = env.DB.sqlite.prepare("SELECT total_changes() AS n").get().n;
  await ask(env, "GET", "/api/gsm/pc?na=0", { auth: people.pcAuth, now: T0 + 5 * MINUTE });
  await ask(env, "GET", "/api/gsm/pc?na=0", { auth: people.pcAuth, now: T0 + 6 * MINUTE });
  assert.equal(env.DB.sqlite.prepare("SELECT total_changes() AS n").get().n, before);
  await ask(env, "GET", "/api/gsm/pc?na=0", { auth: people.pcAuth, now: T0 + DAY });
  assert.equal(env.DB.sqlite.prepare("SELECT pc_day FROM pairs").get().pc_day, "2026-12-15");
});

test("opruimen: niet geclaimd na een uur, opdrachten na 30 dagen, stil na 90 dagen", async () => {
  const env = { DB: fakeD1() };
  const unclaimed = await newPeople();
  await paired(env, unclaimed);
  const active = await newPeople();
  await claimed(env, active);
  await sendCommand(env, active);
  const idle = await newPeople();
  await claimed(env, idle);
  await sendCommand(env, idle, { ...COMMAND, id: "idle-cmd-01" });

  await cleanUp(env, T0 + 30 * MINUTE);
  assert.equal(env.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM pairs").get().n, 3);
  await cleanUp(env, T0 + 61 * MINUTE);
  assert.equal(env.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM pairs").get().n, 2);

  // De actieve koppeling komt elke dag langs, de stille niet.
  for (let days = 1; days <= 91; days += 1) {
    await ask(env, "GET", "/api/gsm/pc?na=0", { auth: active.pcAuth, now: T0 + days * DAY });
  }
  await cleanUp(env, T0 + 31 * DAY);
  assert.equal(env.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM commands").get().n, 0);
  await cleanUp(env, T0 + 91 * DAY);
  const left = env.DB.sqlite.prepare("SELECT id FROM pairs").all().map((row) => row.id);
  assert.deepEqual(left, [active.pairing.id]);
  assert.equal(env.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM snapshots").get().n, 0);
});

test("te grote of kapotte aanvragen worden geweigerd zonder iets te bewaren", async () => {
  const env = { DB: fakeD1() };
  const people = await newPeople();
  await claimed(env, people);
  const request = new Request(`${BASE}/api/gsm/opdracht`, {
    method: "POST",
    headers: { Authorization: people.phoneAuth },
    body: "x".repeat(LIMITS.body + 1),
  });
  assert.equal((await handleGsm(request, env, T0)).status, 413);
  const broken = new Request(`${BASE}/api/gsm/opdracht`, { method: "POST", headers: { Authorization: people.phoneAuth }, body: "{kapot" });
  assert.equal((await handleGsm(broken, env, T0)).status, 400);
  assert.equal(env.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM commands").get().n, 0);
});

// ---- Stap 3, deel 2: één zin naar het AI-model (worker/ai.js) ----

/** Een nagebootst model: onthoudt wat het kreeg en antwoordt wat de proef wil. */
function fakeAi(answer) {
  const calls = [];
  return {
    calls,
    async run(model, input) {
      calls.push({ model, input });
      const value = typeof answer === "function" ? answer(calls.length) : answer;
      if (value instanceof Error) throw value;
      return { response: typeof value === "string" ? value : JSON.stringify(value), usage: { prompt_tokens: 900, completion_tokens: 60 } };
    },
  };
}

// Het model wijst woorden uit de zin aan. De datum en het uur rekent de gsm uit.
const TANDARTS = { action: "add", title: "tandarts", day: "vrijdag", start: "3 uur", end: "", to_day: "", to_start: "", to_end: "", shift_minutes: 0 };
const ZIN = "ik moet vrijdag om 3 uur naar de tandarts";

function askAi(env, people, body = { zin: ZIN }, now = T0 + 5 * MINUTE) {
  return ask(env, "POST", "/api/gsm/ai", { auth: people.phoneAuth, body, now });
}

test("AI: alleen de zin gaat naar het model, en in de database staat geen woord ervan", async () => {
  const env = { DB: fakeD1(), AI: fakeAi(TANDARTS) };
  const people = await newPeople();
  await claimed(env, people);
  const response = await askAi(env, people);
  assert.equal(response.status, 200);
  assert.deepEqual(response.json, { antwoord: TANDARTS });
  assert.equal(response.headers.get("Cache-Control"), "no-store");

  assert.equal(env.AI.calls.length, 1);
  const { model, input } = env.AI.calls[0];
  assert.equal(model, AI_MODEL);
  assert.deepEqual(Object.keys(input).sort(), ["max_tokens", "messages", "temperature"]);
  // Precies de vaste uitleg en de zin. Zo kan er niets anders in zitten: geen datum, geen id van
  // de koppeling, geen token.
  assert.deepEqual(input.messages, buildMessages(ZIN));
  assert.equal(input.messages.at(-1).content, `Sentence: ${ZIN}`);
  const sent = JSON.stringify(input);
  assert.ok(!sent.includes(people.pairing.id) && !sent.includes(people.pairing.phoneToken) && !sent.includes(people.device));
  assert.ok(!sent.includes("2026-12-14"));
  // Wat de gsm er nog bij zou zetten, gaat niet door naar het model.
  await askAi(env, people, { zin: ZIN, vandaag: "2026-12-14", agenda: "geheim" });
  assert.deepEqual(env.AI.calls[1].input.messages, buildMessages(ZIN));

  // De database: alleen een teller. Geen zin, geen titel.
  const dump = JSON.stringify([
    env.DB.sqlite.prepare("SELECT * FROM pairs").all(),
    env.DB.sqlite.prepare("SELECT * FROM commands").all(),
    env.DB.sqlite.prepare("SELECT * FROM snapshots").all(),
    env.DB.sqlite.prepare("SELECT * FROM ai_days").all(),
  ]);
  assert.ok(!dump.includes("tandarts"));
  assert.deepEqual({ ...env.DB.sqlite.prepare("SELECT day, count FROM ai_days").get() }, { day: "2026-12-14", count: 2 });
  assert.equal(env.DB.sqlite.prepare("SELECT ai_count FROM pairs").get().ai_count, 2);
});

test("AI: wie niet gekoppeld is of iets ongeldigs stuurt, bereikt het model niet", async () => {
  const env = { DB: fakeD1(), AI: fakeAi(TANDARTS) };
  const people = await newPeople();
  await claimed(env, people);
  const stranger = await newPeople();
  assert.equal((await askAi(env, stranger)).status, 404);
  // De pc heeft hier niets te zoeken: alleen de gsm met zijn toestelgeheim.
  assert.equal((await ask(env, "POST", "/api/gsm/ai", { auth: people.pcAuth, body: { zin: ZIN } })).status, 401);
  assert.equal((await ask(env, "POST", "/api/gsm/ai", { body: { zin: ZIN } })).status, 401);
  for (const body of [{ zin: "" }, { zin: "x" }, { zin: "a".repeat(AI_LIMITS.sentence + 1) }, { zin: 12 }, { zin: "regel een\u0000regel twee" }, {}]) {
    assert.equal((await askAi(env, people, body)).status, 400, JSON.stringify(body));
  }
  assert.equal(env.AI.calls.length, 0);
  assert.equal(env.DB.sqlite.prepare("SELECT COUNT(*) AS n FROM ai_days").get().n, 0);
  // Zonder de binding AI (bv. een oude deploy) zegt de Worker dat netjes.
  assert.equal((await askAi({ DB: env.DB }, people)).status, 503);
});

test("AI: een antwoord dat niet klopt wordt 'niet begrepen', een fout van het model een nette melding", async () => {
  const people = await newPeople();
  const replies = [
    "Sorry, dat weet ik niet.",
    '{"action":"dance","title":"x"}',
    { ...TANDARTS, day: "vrijdag <script>" },
    { ...TANDARTS, day: "x".repeat(41) },
    { ...TANDARTS, start: "3 uur {}" },
    { ...TANDARTS, title: "" },
    { ...TANDARTS, start: "", end: "vier uur" },
    { action: "move", title: "training", day: "morgen", start: "", end: "", to_day: "", to_start: "", to_end: "", shift_minutes: 0 },
  ];
  const env = { DB: fakeD1(), AI: fakeAi((turn) => replies[turn - 1]) };
  await claimed(env, people);
  for (const reply of replies) {
    const response = await askAi(env, people);
    assert.equal(response.status, 200, JSON.stringify(reply));
    assert.deepEqual(response.json, { antwoord: null }, JSON.stringify(reply));
  }

  const broken = { DB: env.DB, AI: fakeAi(new Error("JSON Mode couldn't be met")) };
  assert.equal((await askAi(broken, people)).status, 503);
  // De gratis Neurons van de dag zijn op: dat is "op voor vandaag", geen storing.
  const empty = { DB: env.DB, AI: fakeAi(new Error("4006: you have used up your daily free allocation of 10,000 neurons")) };
  const response = await askAi(empty, people);
  assert.equal(response.status, 429);
  assert.match(response.json.fout, /op voor vandaag/);
});

test("AI: het dagmaximum per gsm en voor iedereen samen, en de volgende dag kan het weer", async () => {
  const env = { DB: fakeD1(), AI: fakeAi(TANDARTS) };
  const people = await newPeople();
  await claimed(env, people);
  for (let index = 0; index < AI_LIMITS.perPhone; index += 1) assert.equal((await askAi(env, people)).status, 200);
  const full = await askAi(env, people);
  assert.equal(full.status, 429);
  assert.equal(env.AI.calls.length, AI_LIMITS.perPhone);
  // Een andere gsm mag nog wel.
  const other = await newPeople();
  await claimed(env, other);
  assert.equal((await askAi(env, other)).status, 200);
  // De volgende dag begint de teller opnieuw.
  assert.equal((await askAi(env, people, { zin: ZIN }, T0 + DAY)).status, 200);
  assert.equal(env.DB.sqlite.prepare("SELECT ai_count FROM pairs WHERE id = ?").get(people.pairing.id).ai_count, 1);

  // Iedereen samen: op 300 is het op, ook voor een gsm die zelf nog niets vroeg.
  env.DB.sqlite.prepare("UPDATE ai_days SET count = ? WHERE day = ?").run(AI_LIMITS.perDay, "2026-12-15");
  const before = env.AI.calls.length;
  const fresh = await newPeople();
  await claimed(env, fresh);
  assert.equal((await askAi(env, fresh, { zin: ZIN }, T0 + DAY)).status, 429);
  assert.equal(env.AI.calls.length, before);
  // Ontkoppelen en opnieuw koppelen maakt de teller voor iedereen niet leeg.
  await ask(env, "DELETE", "/api/gsm/koppeling", { auth: fresh.phoneAuth, now: T0 + DAY });
  assert.equal(env.DB.sqlite.prepare("SELECT count FROM ai_days WHERE day = ?").get("2026-12-15").count, AI_LIMITS.perDay);

  // Opruimen laat alleen de teller van vandaag staan.
  await cleanUp(env, T0 + DAY);
  assert.deepEqual(env.DB.sqlite.prepare("SELECT day FROM ai_days").all().map((row) => row.day), ["2026-12-15"]);
});

test("AI: wat de Worker goedkeurt, keurt de gsm ook goed (en omgekeerd niets extra)", () => {
  const base = { title: "training", day: "morgen", start: "", end: "", to_day: "", to_start: "", to_end: "", shift_minutes: 0 };
  const raws = [
    { action: "unknown" },
    TANDARTS,
    { ...TANDARTS, start: "9:30" },
    { ...TANDARTS, day: "", start: "half drie", end: "16u" },
    { ...TANDARTS, title: "  tandarts   vrijdag ", day: " Next Week  Friday " },
    { ...TANDARTS, day: "", start: "" },
    { ...base, action: "delete" },
    { ...base, action: "cancel", title: "", day: "" },
    { ...base, action: "delete", start: "19:00", to_day: "woensdag", shift_minutes: 30 },
    { ...base, action: "move", shift_minutes: 60 },
    { ...base, action: "move", to_start: "20:00", shift_minutes: 60 },
    { ...base, action: "move", to_day: "24 december", shift_minutes: 1440 },
    { ...base, action: "move", to_day: "donderdag", to_start: "20:00", to_end: "21:30" },
    { ...base, action: "move", to_end: "21:30" },
    { ...base, action: "move", shift_minutes: 99999 },
    { ...base, action: "move", shift_minutes: "60" },
    { ...base, action: "move" },
    { ...base, action: "delete", day: 20261215 },
    "geen json",
    null,
    [],
  ];
  let passed = 0;
  for (const raw of raws) {
    const clean = readAnswer(typeof raw === "string" ? raw : JSON.stringify(raw));
    if (clean === null) continue;
    passed += 1;
    assert.deepEqual(checkAiAnswer(clean), clean, JSON.stringify(raw));
  }
  assert.equal(passed, 10);
  // Een nieuw uur en ook "later": een van de twee is verzonnen. Dan geeft de Worker niets door.
  assert.equal(readAnswer(JSON.stringify(raws[10])), null);
  // De Worker maakt netjes: spaties weg, dagwoorden klein, en een nieuwe dag wint van "later".
  assert.deepEqual(readAnswer(JSON.stringify(raws[4])), { ...TANDARTS, title: "tandarts vrijdag", day: "next week friday" });
  assert.equal(readAnswer(JSON.stringify(raws[11])).shift_minutes, 0);
  // Een model zet er soms tekst of een codeblok rond: het object zelf telt.
  assert.deepEqual(readAnswer("Hier is het:\n```json\n" + JSON.stringify(TANDARTS) + "\n```"), TANDARTS);
  // De gsm vertrouwt de Worker niet blind: wat niet netjes is, weigert hij zelf ook.
  assert.equal(checkAiAnswer({ ...TANDARTS, start: "3 uur <" }), null);
  assert.equal(checkAiAnswer({ ...TANDARTS, day: "Vrijdag" }), null);
  assert.equal(checkAiAnswer({ ...base, action: "delete", to_day: "woensdag" }), null);
  assert.equal(checkAiAnswer({ ...base, action: "move", to_start: "20:00", shift_minutes: 60 }), null);
});

test("AI: de uitleg aan het model is vast: geen datum, en alleen de zin verandert", () => {
  const [system, user] = buildMessages("koffie");
  assert.equal(user.content, "Sentence: koffie");
  assert.equal(system.content, buildMessages("iets helemaal anders")[0].content);
  assert.ok(!/\d{4}-\d{2}-\d{2}/.test(system.content));
  // Elk voorbeeld in de uitleg is zelf een geldig antwoord.
  const examples = system.content.split("Examples:")[1].split("\n").filter((line) => line.startsWith("{"));
  assert.equal(examples.length, 10);
  for (const line of examples) assert.notEqual(readAnswer(line), null, line);
});
