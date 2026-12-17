// Kijkt de gsm-app na (npm run check:phone, bouwt eerst site/gsm/). Zonder internet en zonder
// Cloudflare: een kleine server hier serveert site/gsm/ en stuurt /api/gsm/ naar de echte
// worker/gsm.js, met D1 nagebootst in node:sqlite. Dit script speelt zelf de pc (met dezelfde
// versleuteling als Rust) en bestuurt een onzichtbare Edge met het scherm van een gsm.
//
// Het telt elke vraag van de gsm: typen en het blad openen mogen niets versturen, alleen een tik
// op de knop van het blad (Toevoegen, Verplaatsen, Verwijderen) of op Ongedaan maken. Naar het
// AI-pad gaat alleen iets met "AI gebruiken" aan en na een tik op "Vraag het AI-model". Schermbeelden (licht en donker) komen in de map uit het eerste argument, of in
// %TEMP%\onefold-phone.
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { open as openEdge, sleep } from "./edge.mjs";
import { handleGsm } from "../../../worker/gsm.js";
import { fakeD1 } from "../../../worker/fake-d1.mjs";
import { derivePairing, openJson, randomBytes, sealJson, sha256Hex, toB64url } from "../src/lib/phone/crypto.ts";
import { checkCommand } from "../src/lib/phone/command.ts";

const SITE = fileURLToPath(new URL("../../../site/gsm/", import.meta.url));
const HEADERS_FILE = fileURLToPath(new URL("../../../site/_headers", import.meta.url));
const SHOTS = process.argv[2] ?? join(tmpdir(), "onefold-phone");
const PORT = 4176;
const HOST = `http://127.0.0.1:${PORT}`;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webmanifest": "application/manifest+json" };

if (!existsSync(join(SITE, "index.html"))) {
  console.log("FOUT  site/gsm/ is niet gebouwd: npm run build:phone");
  process.exit(1);
}
mkdirSync(SHOTS, { recursive: true });

// ---- De koppen uit site/_headers, zoals Cloudflare ze op bestanden zet ----
// Zo faalt deze test al als een regel (bv. de Content-Security-Policy) de gsm-app zou breken.
// Het bestand kent blokken: een pad (met * op het einde voor "alles hieronder") en ingesprongen koppen.
function readHeaderRules() {
  const rules = [];
  for (const line of readFileSync(HEADERS_FILE, "utf8").split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) rules.push({ path: line.trim(), headers: {} });
    else if (rules.length) {
      const colon = line.indexOf(":");
      rules.at(-1).headers[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
    }
  }
  return rules;
}
const HEADER_RULES = readHeaderRules();
function headersFor(pathname) {
  const found = {};
  for (const rule of HEADER_RULES) {
    const match = rule.path.endsWith("*") ? pathname.startsWith(rule.path.slice(0, -1)) : pathname === rule.path;
    if (match) Object.assign(found, rule.headers);
  }
  return found;
}

// ---- Het AI-model, nagebootst ----
// De echte Worker krijgt hier een model dat vaste antwoorden geeft. Zo kost de test geen Neurons
// en zien we precies wat de Worker doorstuurt.
function dayFromNow(offset) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
const AI_EMPTY = { title: "", day: "", start: "", end: "", to_day: "", to_start: "", to_end: "", shift_minutes: 0 };
const aiRuns = [];
const fakeModel = {
  async run(model, input) {
    aiRuns.push(input);
    const sentence = input.messages.at(-1).content;
    let answer = { action: "unknown" };
    if (sentence.includes("tandarts")) answer = { ...AI_EMPTY, action: "add", title: "tandarts", day: "overmorgen", start: "3 uur" };
    if (sentence.includes("training")) answer = { ...AI_EMPTY, action: "move", title: "training", day: "morgen", shift_minutes: 60 };
    return { response: JSON.stringify(answer) };
  },
};

// ---- De server: bestanden en de echte Worker ----
const env = { DB: fakeD1(), AI: fakeModel };
const calls = [];
// Wat de gsm naar het AI-pad stuurde: alleen de zin mag erin staan.
const aiBodies = [];
// De ids van de opdrachten die de server kreeg: een per tik op Toevoegen.
const commandIds = new Set();

const server = createServer(async (req, res) => {
  const url = new URL(req.url, HOST);
  if (url.pathname.startsWith("/api/")) {
    calls.push(`${req.method} ${url.pathname}`);
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    if (url.pathname === "/api/gsm/opdracht") commandIds.add(JSON.parse(Buffer.concat(chunks).toString()).id);
    if (url.pathname === "/api/gsm/ai") aiBodies.push(JSON.parse(Buffer.concat(chunks).toString()));
    const answer = await handleGsm(
      new Request(`https://onefold.zschaeken.com${req.url}`, {
        method: req.method,
        headers: req.headers,
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      }),
      env,
    );
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    return res.end(Buffer.from(await answer.arrayBuffer()));
  }
  if (url.pathname === "/gsm") return res.writeHead(301, { Location: "/gsm/" }).end();
  const relative = url.pathname.replace(/^\/gsm\//, "") || "index.html";
  const file = normalize(join(SITE, relative));
  if (!url.pathname.startsWith("/gsm/") || !file.startsWith(normalize(SITE)) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream", ...headersFor(url.pathname) });
  res.end(readFileSync(file));
});
await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));

// ---- De pc ----
const secret = randomBytes(32);
const pc = await derivePairing(secret, true);
const pcToken = toB64url(randomBytes(32));
const pcAuth = `Bearer ${pc.id}.${pcToken}`;
let pcSeq = 0;
let copyVersion = 0;
// Wat deze nagebootste pc kan. Eerst alleen toevoegen (een pc van voor stap 3), later alles.
let pcKinds = ["add"];
// De agenda van de pc. Wijzigingen van de gsm passen ze echt aan, zodat de volgende kopie klopt.
let pcBlocks = null;
// Per uitgevoerde opdracht: hoe de pc ze terugdraait.
const pcUndo = new Map();

/** Voert een nagekeken opdracht uit zoals phone.rs: eerst kijken of het blok nog is wat de gsm zag. */
function pcApply(command) {
  const fail = (why) => ({ v: 1, of: command.id, ok: false, why });
  const done = (keys, back) => {
    pcUndo.set(command.id, back);
    return { v: 1, of: command.id, ok: true, keys };
  };
  if (!pcKinds.includes(command.kind)) return fail("version");
  if (command.kind === "add") return done([`activity:${100 + pcUndo.size}`], () => {});
  if (command.kind === "undo") {
    const back = pcUndo.get(command.of);
    if (!back) return fail("changed");
    back();
    pcUndo.delete(command.of);
    return { v: 1, of: command.id, ok: true, keys: [] };
  }
  const block = pcBlocks.find((item) => item.key === command.target.key);
  if (!block) return fail("gone");
  if (block.date !== command.target.date || block.start !== command.target.start_time) return fail("changed");
  if (command.kind === "move") {
    const old = { date: block.date, start: block.start, end: block.end };
    Object.assign(block, { date: command.move.date, start: command.move.start_time, end: command.move.end_time });
    return done([block.key], () => Object.assign(block, old));
  }
  if (command.kind === "delete") {
    pcBlocks = pcBlocks.filter((item) => item !== block);
    return done([block.key], () => pcBlocks.push(block));
  }
  block.off = true;
  return done([block.key], () => (block.off = false));
}

async function pcAsk(method, path, body) {
  const request = new Request(`https://onefold.zschaeken.com/api/gsm${path}`, {
    method,
    headers: { Authorization: pcAuth, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const answer = await handleGsm(request, env);
  return { status: answer.status, body: await answer.json() };
}

/** Een ronde van de pc, zoals phone.rs: opdrachten ophalen, nakijken, bewijzen en kopie terug. */
async function pcRound() {
  const got = await pcAsk("GET", `/pc?na=${pcSeq}`);
  const receipts = [];
  const commands = [];
  for (const item of got.body.opdrachten) {
    pcSeq = Math.max(pcSeq, item.seq);
    const checked = checkCommand(await openJson(pc.key, pc.id, "cmd", item.id, item.blob), new Date());
    if (checked.ok) commands.push(checked.command);
    const receipt = checked.ok ? pcApply(checked.command) : { v: 1, of: item.id, ok: false, why: checked.why };
    receipts.push({ id: item.id, blob: await sealJson(pc.key, pc.id, "rcp", item.id, receipt) });
  }
  copyVersion += 1;
  const copy = {
    v: 1,
    version: copyVersion,
    made: new Date().toISOString().slice(0, 19),
    kinds: pcKinds,
    templates: [
      { id: 1, name: "Werk", kind: "work", start_time: "09:00", end_time: "17:00" },
      { id: 2, name: "Training", kind: "training", start_time: null, end_time: null },
      { id: 3, name: "Match", kind: "match", start_time: null, end_time: null },
    ],
    ...fakeAgenda(),
  };
  // De eerste keer de verzonnen agenda, daarna wat de pc er intussen van maakte.
  pcBlocks ??= copy.blocks;
  copy.blocks = pcBlocks;
  const kopie = { versie: copyVersion, blob: await sealJson(pc.key, pc.id, "snap", String(copyVersion), copy) };
  await pcAsk("POST", "/pc", { bewijzen: receipts, kopie });
  return { claimed: got.body.geclaimd, commands };
}

/** Verzonnen agenda rond vandaag, zoals `phone::agenda_copy` ze stuurt. Nooit echte gegevens. */
function fakeAgenda() {
  const day = (offset) => {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  };
  // Sleutels zoals de pc ze maakt: "activity:..." voor een eigen activiteit, "feed:..." voor een les.
  const block = (offset, start, end, title, extra = {}) => ({
    key: extra.own ? `activity:${offset}` : `feed:Demo:${offset}-${title}`, title, date: day(offset), start, end, kind: "outlook", own: false,
    deadline: false, course: null, type: null, place: null, off: false, ...extra,
  });
  return {
    from: day(-7),
    until: day(50),
    blocks: [
      block(1, "08:30", "10:30", "Voorbeeldvak", { type: "Hoorcollege", place: "A 101" }),
      block(1, "13:00", "17:00", "Werk", { kind: "work", own: true, course: "Testjob" }),
      block(1, "23:59", "", "Verslag", { kind: "canvas", deadline: true, course: "Testvak" }),
      block(3, "19:00", "21:00", "Training", { kind: "training", own: true }),
      block(20, "09:00", "12:00", "Voorbeeldvak", { type: "Examen", place: "Aula" }),
    ],
  };
}

// ---- De gsm ----
let failed = 0;
const b = await openEdge(join(tmpdir(), "onefold-phone-edge"), 390, 844);
const q = JSON.stringify;
await b.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await b.send("Emulation.setUserAgentOverride", {
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
});
// Geen internet zoals in een tunnel: de browser zelf is offline (navigator.onLine, event "offline").
const network = (online) =>
  b.send("Network.emulateNetworkConditions", { offline: !online, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
await b.send("Network.enable");
const scheme = (value) => b.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value }] });
await scheme("light");
await b.send("Page.addScriptToEvaluateOnNewDocument", {
  source: `window.__errs = []; addEventListener("error", (e) => __errs.push(String(e.message))); addEventListener("unhandledrejection", (e) => __errs.push("rejection: " + String(e.reason))); addEventListener("securitypolicyviolation", (e) => __errs.push("geblokkeerd door de Content-Security-Policy: " + e.violatedDirective + " " + e.blockedURI));`,
});

const text = (sel) => b.ev(`document.querySelector(${q(sel)})?.innerText ?? ""`);
const has = (sel, part) => b.ev(`[...document.querySelectorAll(${q(sel)})].some((x) => x.innerText.includes(${q(part)}))`);
const tap = async (sel, part, wait = 600) => {
  const found = await b.ev(`(() => { const el = [...document.querySelectorAll(${q(sel)})].find((x) => (x.innerText + (x.getAttribute("aria-label") ?? "")).includes(${q(part)})); if (!el) return false; el.click(); return true; })()`);
  if (!found) throw new Error(`niet gevonden: ${sel} "${part}"`);
  await sleep(wait);
};
const type = (value) =>
  b.ev(`(() => { const el = document.querySelector("textarea"); el.focus(); el.value = ${q(value)}; el.dispatchEvent(new Event("input", { bubbles: true })); })()`);
const expect = (ok, what) => {
  if (!ok) throw new Error(what);
};
const step = async (name, fn) => {
  try {
    await fn();
    const errs = await b.ev(`(() => { const e = window.__errs ?? []; window.__errs = []; return e; })()`);
    if (errs.length) throw new Error("fout in de console: " + errs.join(" || "));
    console.log("ok   ", name);
  } catch (err) {
    failed++;
    console.log("FOUT ", name, "->", String(err.message ?? err).slice(0, 300));
  }
};
const go = async (path, ready) => {
  await b.send("Page.navigate", { url: "about:blank" });
  await sleep(200);
  await b.go(HOST + path, ready);
};
const shot = (name) => b.shot(join(SHOTS, `${name}.png`));
const sent = () => calls.filter((call) => call === "POST /api/gsm/opdracht").length;
const aiCalls = () => calls.filter((call) => call === "POST /api/gsm/ai").length;
/** De knop "Vraag het AI-model": onder het veld, of op het blad. */
const tapAi = async () => tap((await b.ev(`!!document.querySelector(".askai")`)) ? ".askai" : ".sheet .other", "AI-model", 1200);
const AI_SENTENCE = "ik moet overmorgen om 3 uur naar de tandarts";

try {
  await step("Zonder koppeling: plakveld, en de app vraagt niets aan de server", async () => {
    await go("/gsm/", ".pair");
    expect(await has(".pair", "Koppellink"), "geen veld voor de koppellink");
    expect(calls.length === 0, "de app vroeg iets zonder koppeling: " + calls.join(", "));
    // De pagina krijgt de regels uit site/_headers mee. Zonder deze controle zou een typfout in
    // dat bestand de beveiliging stil uitzetten, en de test bleef groen.
    const policy = (await fetch(`${HOST}/gsm/`)).headers.get("content-security-policy") ?? "";
    expect(policy.includes("script-src 'self'") && policy.includes("connect-src 'self'"), "de gsm-pagina heeft geen Content-Security-Policy: " + policy);
    await shot("gsm-1-koppelen-licht");
  });

  await step("Pc maakt een koppeling, de link opent in de browser: eerst op het beginscherm zetten", async () => {
    const made = await handleGsm(
      new Request("https://onefold.zschaeken.com/api/gsm/koppel", {
        method: "POST",
        body: JSON.stringify({ id: pc.id, pc_hash: await sha256Hex(pcToken), phone_hash: await sha256Hex(pc.phoneToken) }),
      }),
      env,
    );
    expect(made.status === 200, "koppelen op de server lukte niet");
    await go(`/gsm/#k=${toB64url(secret)}`, ".pair .steps");
    expect(await has(".pair", "Zet op beginscherm"), "geen uitleg voor het beginscherm (iPhone)");
    expect(calls.length === 0, "de link alleen al stuurde iets: " + calls.join(", "));
    await shot("gsm-2-beginscherm-licht");
  });

  await step("Koppelen: een tik, de app claimt en haalt het geheim uit het adres", async () => {
    await tap(".pair .text-btn", "Toch hier", 1500);
    expect(await b.ev(`!!document.querySelector(".phone .top")`), "geen hoofdscherm na koppelen: " + (await text("body")));
    expect(calls[0] === "POST /api/gsm/claim", "geen claim als eerste vraag: " + calls.join(", "));
    expect(!(await b.ev("location.hash")), "het geheim staat nog in het adres");
    const row = env.DB.sqlite.prepare("SELECT device_hash FROM pairs WHERE id = ?").get(pc.id);
    expect(row?.device_hash, "de server zag geen toestel");
    expect(await has(".banner", "stuurde nog niets"), "geen melding dat de pc nog niets stuurde");
  });

  await step("Pc stuurt de kopie met sjablonen, de gsm neemt ze na het openen", async () => {
    const round = await pcRound();
    expect(round.claimed, "de pc ziet de claim niet");
    await go("/gsm/", ".phone .top");
    await sleep(800);
    expect(!(await has(".banner", "stuurde nog niets")), "de kopie kwam niet aan");
    expect(!(await b.ev(`!!document.querySelector(".recent")`)), "een leeg begin toont toch iets onder het veld");
    // Het veld is de hoofdzaak: het staat in de bovenste helft, ook met een toetsenbord eronder.
    const card = await b.rect(".compose .card");
    expect(card.y > 150 && card.y + card.h < 520, `het veld staat niet in het midden: ${Math.round(card.y)} tot ${Math.round(card.y + card.h)}`);
    await shot("gsm-3-begin-leeg-licht");
    await tap(".examples .chip", "za 9-17", 300);
    expect((await b.ev(`document.querySelector("textarea").value`)) === "werk za 9-17", "een voorbeeld vult het veld niet");
    expect(!(await b.ev(`!!document.querySelector(".sheet")`)), "een voorbeeld opende meteen het blad");
    await type("");
  });

  await step('"werk za 9-17": typen en het blad openen versturen niets, Toevoegen wel', async () => {
    const before = calls.length;
    const empty = await b.rect(".compose .card");
    await type("werk za 9-17");
    await sleep(200);
    const typed = await b.rect(".compose .card");
    expect(Math.abs(empty.y - typed.y) < 1, `het veld verspringt als je typt: ${Math.round(empty.y)} naar ${Math.round(typed.y)}`);
    await shot("gsm-4-typen-licht");
    await tap("button.send", "Verder", 700);
    expect(await has(".sheet h2", "Werk"), "het blad toont geen Werk: " + (await text(".sheet")));
    expect(await has(".sheet dd", "09:00 tot 17:00"), "het blad toont de uren niet: " + (await text(".sheet")));
    expect(await has(".sheet dd", "Zaterdag"), "het blad toont geen zaterdag: " + (await text(".sheet")));
    expect(calls.length === before, "typen of het blad openen stuurde iets: " + calls.slice(before).join(", "));
    await shot("gsm-5-nakijken-licht");
    await tap(".sheet .btn.primary", "Toevoegen", 1000);
    expect(sent() === 1, "Toevoegen stuurde geen opdracht");
    expect(await has(".recent .status", "Wacht op je pc"), "geen status Wacht op je pc");
    expect((await b.ev(`document.querySelector("textarea").value`)) === "", "het veld is niet leeg na Toevoegen");
    const stored = env.DB.sqlite.prepare("SELECT blob FROM commands").all();
    expect(!stored.some((row) => Buffer.from(row.blob).toString("latin1").includes("Werk")), "de server kan de opdracht lezen");
  });

  await step("Pc voert de opdracht uit, de gsm toont Staat in je agenda", async () => {
    const round = await pcRound();
    expect(round.commands.length === 1, "de pc kreeg geen geldige opdracht");
    const add = round.commands[0].add;
    expect(add.template_id === 1 && add.start_time === "09:00" && add.end_time === "17:00", "de opdracht klopt niet: " + JSON.stringify(add));
    await go("/gsm/", ".phone .top");
    await sleep(1000);
    expect(await has(".recent .status", "Staat in je agenda"), "geen Staat in je agenda: " + (await text(".recent")));
  });

  await step('"wednesday doomsdag movie 16h" en "movie" (Wanneer?) openen het juiste blad', async () => {
    const before = calls.length;
    await type("wednesday doomsdag movie 16h");
    await tap("button.send", "Verder", 700);
    expect(await has(".sheet h2", "doomsdag movie"), "verkeerde naam: " + (await text(".sheet")));
    expect(await has(".sheet dd", "Woensdag") && (await has(".sheet dd", "16:00 tot 17:00")), "verkeerde dag of uren: " + (await text(".sheet")));
    await tap(".sheet .btn", "Aanpassen", 500);
    await type("movie");
    await tap("button.send", "Verder", 500);
    expect(await has(".when", "Wanneer?"), "geen vraag Wanneer?");
    await tap(".when .chip", "Morgen", 600);
    expect(await has(".sheet h2", "movie") && (await has(".sheet dd", "Hele dag")), "Morgen opent het blad niet: " + (await text(".sheet")));
    await tap(".sheet .btn", "Aanpassen", 500);
    expect(calls.length === before, "zonder Toevoegen ging er iets weg: " + calls.slice(before).join(", "));
  });

  await step('Een vraag ("wat heb ik morgen te doen") krijgt een antwoord van de gsm zelf en stuurt niets', async () => {
    const before = calls.length;
    for (const question of ["wat heb ik morgen te doen", "What do I have tomorrow?"]) {
      await type(question);
      await tap("button.send", "Verder", 500);
      expect(!(await b.ev(`!!document.querySelector(".sheet")`)), `"${question}" opende het blad om toe te voegen`);
      expect(await has(".answer .lead", "2 dingen gepland, en 1 deadline."), `"${question}": verkeerd antwoord: ` + (await text(".answer")));
      expect(await has(".answer", "Voorbeeldvak") && (await has(".answer", "Hoorcollege · A 101")), "les of plaats ontbreekt: " + (await text(".answer")));
      expect(await has(".answer .age", "Volgens je pc"), "niet gezegd van wanneer de kopie is");
      expect(!(await b.ev(`!!document.querySelector(".recent")`)), "Laatst toegevoegd staat onder het antwoord");
    }
    const card = await b.rect(".compose .card");
    expect(card.y > 150 && card.y + card.h < 520, `het antwoord duwt het veld weg: ${Math.round(card.y)}`);
    await shot("gsm-vraag-licht");
    await type("wanneer is mijn volgende examen");
    await tap("button.send", "Verder", 500);
    expect(await has(".answer .title", "Volgend examen") && (await has(".answer", "Aula")), "volgende examen: " + (await text(".answer")));
    await type("wanneer werk ik");
    await tap("button.send", "Verder", 500);
    expect(await has(".answer .lead", "1 shift, 4 uur samen."), "werk: " + (await text(".answer")));
    await type("film morgen 16u");
    await tap("button.send", "Verder", 700);
    expect(await has(".sheet .clash", "Valt samen met Werk (13:00-17:00)"), "geen waarschuwing voor de overlap: " + (await text(".sheet")));
    await shot("gsm-overlap-licht");
    await tap(".sheet .btn", "Aanpassen", 500);
    expect(calls.length === before, "een vraag stuurde iets: " + calls.slice(before).join(", "));
    await type("");
    expect(await has(".examples .chip", "Wat is het volgende?"), "geen snelle vraag Wat is het volgende?");
    await shot("gsm-snelle-vragen-licht");
    await tap(".examples .chip", "Morgen?", 500);
    expect(await has(".answer .lead", "2 dingen gepland"), "de snelle vraag Morgen? geeft geen antwoord");
    await type("verwijder werk van morgen");
    await tap("button.send", "Verder", 500);
    expect(!(await b.ev(`!!document.querySelector(".sheet")`)), "verwijderen opende het blad om toe te voegen");
    // Deze pc is nog van voor stap 3: hij zegt in de kopie dat hij alleen kan toevoegen.
    expect(await has(".asked", "Werk Onefold op je pc bij om vanaf je gsm te verwijderen"), "geen uitleg dat de pc eerst bijgewerkt moet worden: " + (await text(".asked")));
    await type("");
    expect(await b.ev(`!!document.querySelector(".recent")`), "Laatst toegevoegd komt niet terug na het antwoord");
  });

  await step("Zonder internet: bewaard op de gsm, en weg zodra er weer internet is", async () => {
    await network(false);
    await type("training morgen 19u");
    await tap("button.send", "Verder", 700);
    expect(await has(".sheet h2", "Training"), "het blad toont geen Training: " + (await text(".sheet")));
    await tap(".sheet .btn.primary", "Toevoegen", 1500);
    expect(await has(".recent .status", "Bewaard op je gsm"), "geen status Bewaard: " + (await text(".recent")));
    expect(await has(".banner", "Geen internet"), "geen melding Geen internet");
    const offline = await b.rect(".compose .card");
    expect(offline.y > 150 && offline.y + offline.h < 520, `de melding duwt het veld weg: ${Math.round(offline.y)}`);
    await shot("gsm-6-zonder-internet-licht");
    expect(sent() === 1, "zonder internet kwam er toch iets bij de server");
    await network(true);
    const before = sent();
    await b.ev(`dispatchEvent(new Event("online"))`);
    await sleep(1500);
    expect(sent() === before + 1, "de bewaarde opdracht ging niet weg na het internet");
    expect(!(await has(".recent .status", "Bewaard op je gsm")), "de status bleef op Bewaard");
    await pcRound();
  });

  await step("Het blad Toegevoegd: het begin toont alleen het laatste, het blad alles", async () => {
    await go("/gsm/", ".phone .top");
    await sleep(1000);
    expect(await has(".recent", "Training") && !(await has(".recent", "Werk")), "het begin toont niet alleen het laatste: " + (await text(".recent")));
    expect(await has(".recent .all", "Alle 2"), "geen teller op het begin: " + (await text(".recent")));
    const before = calls.length;
    await tap("button.recent", "", 500);
    expect((await b.ev(`document.querySelectorAll(".sheet .item").length`)) === 2, "het blad toont niet alle twee: " + (await text(".sheet")));
    expect(await has(".sheet .item", "Werk") && (await has(".sheet .item", "Zaterdag")), "Werk met zijn dag staat niet in het blad");
    expect(await has(".sheet .item .status", "Staat in je agenda"), "geen status in het blad: " + (await text(".sheet")));
    expect(calls.length === before, "het blad openen stuurde iets");
    await shot("gsm-7-toegevoegd-licht");
    await tap(".sheet .done", "Klaar", 400);
    expect(!(await b.ev(`!!document.querySelector(".sheet")`)), "Klaar sluit het blad niet");
  });

  const day = (offset) => {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  };
  /** De pc doet een ronde en de gsm haalt het nieuws op. */
  const pcThenPhone = async () => {
    const round = await pcRound();
    await go("/gsm/", ".phone .top");
    await sleep(1000);
    return round;
  };

  await step('Verplaatsen ("verplaats training naar morgen 20u"): het blad toont van en naar, een tik verstuurt', async () => {
    // De pc is bijgewerkt: hij kan nu alles uit stap 3.
    pcKinds = ["add", "move", "delete", "cancel", "undo"];
    await pcThenPhone();
    const before = calls.length;
    const sentBefore = sent();
    await type("verplaats training naar morgen 20u");
    await tap("button.send", "Verder", 700);
    expect(await has(".sheet .label", "Verplaatsen?") && (await has(".sheet h2", "Training")), "het blad toont de verplaatsing niet: " + (await text(".sheet")));
    expect(await has(".sheet dd", "19:00 tot 21:00") && (await has(".sheet dd", "20:00 tot 22:00")), "van of naar klopt niet: " + (await text(".sheet")));
    expect(calls.length === before, "het blad openen stuurde iets: " + calls.slice(before).join(", "));
    await shot("gsm-verplaatsen-licht");
    await tap(".sheet .btn.primary", "Verplaatsen", 1000);
    expect(sent() === sentBefore + 1, "Verplaatsen stuurde geen opdracht");
    expect(await has(".recent .status", "Wacht op je pc"), "geen status Wacht op je pc: " + (await text(".recent")));
    const round = await pcThenPhone();
    const command = round.commands[0];
    expect(command?.kind === "move" && command.target.key === "activity:3", "de pc kreeg geen verplaatsing van de training: " + JSON.stringify(command));
    expect(command.move.date === day(1) && command.move.start_time === "20:00" && command.move.end_time === "22:00", "verkeerde nieuwe plaats: " + JSON.stringify(command.move));
    // De opmaak zet het opschrift in hoofdletters: daarom vergelijken we zonder.
    const caption = (await text(".recent .caption")).toLowerCase();
    expect(caption.includes("laatst aangepast") && (await has(".recent .status", "Verplaatst")), "geen Verplaatst op het begin: " + (await text(".recent")));
    // De nieuwe kopie kwam mee: de gsm antwoordt met het nieuwe uur.
    await type("wanneer is training");
    await tap("button.send", "Verder", 500);
    expect(await has(".answer", "20:00"), "de kopie kent de verplaatsing niet: " + (await text(".answer")));
    await type("");
  });

  await step('Meer blokken passen ("voorbeeldvak gaat niet door"): kiezen, en dan staat de les doorstreept', async () => {
    const before = calls.length;
    await type("voorbeeldvak gaat niet door");
    await tap("button.send", "Verder", 500);
    expect((await b.ev(`document.querySelectorAll(".choices .choice").length`)) === 2, "geen lijst met twee blokken: " + (await text(".compose")));
    expect(!(await b.ev(`!!document.querySelector(".sheet")`)), "het blad ging open voor je koos");
    const card = await b.rect(".compose .card");
    expect(card.y > 150 && card.y + card.h < 520, `de lijst duwt het veld weg: ${Math.round(card.y)}`);
    await shot("gsm-kiezen-licht");
    await tap(".choices .choice", "Voorbeeldvak", 700);
    expect(await has(".sheet .label", "Gaat niet door?") && (await has(".sheet .note", "doorstreept")), "het blad zegt niet wat er gebeurt: " + (await text(".sheet")));
    expect(calls.length === before, "kiezen stuurde iets: " + calls.slice(before).join(", "));
    await tap(".sheet .btn.primary", "Gaat niet door", 1000);
    const round = await pcThenPhone();
    expect(round.commands[0]?.kind === "cancel", "de pc kreeg geen cancel: " + JSON.stringify(round.commands[0]));
    expect(await has(".recent .status", "Staat op gaat niet door"), "geen status: " + (await text(".recent")));
    expect(pcBlocks.find((item) => item.key === round.commands[0].target.key)?.off === true, "de les staat op de pc niet op gaat niet door");
  });

  await step('Verwijderen ("verwijder werk van morgen") en Ongedaan maken vanaf de gsm', async () => {
    await type("verwijder werk van morgen");
    await tap("button.send", "Verder", 700);
    expect(await has(".sheet .label", "Verwijderen?") && (await has(".sheet .note", "prullenbak")), "het blad zegt niet dat het naar de prullenbak gaat: " + (await text(".sheet")));
    await shot("gsm-verwijderen-licht");
    await tap(".sheet .btn.primary", "Verwijderen", 1000);
    let round = await pcThenPhone();
    expect(round.commands[0]?.kind === "delete" && !pcBlocks.some((item) => item.title === "Werk"), "de pc verwijderde Werk niet");
    expect(await has(".recent .status", "Ligt in de prullenbak"), "geen status: " + (await text(".recent")));
    const sentBefore = sent();
    await tap("button.recent", "", 500);
    expect((await b.ev(`document.querySelectorAll(".sheet .undo").length`)) === 5, "niet elke uitgevoerde regel heeft Ongedaan maken: " + (await text(".sheet")));
    await shot("gsm-ongedaan-licht");
    await tap(".sheet .item .undo", "Ongedaan maken", 1000);
    expect(sent() === sentBefore + 1, "Ongedaan maken stuurde geen opdracht");
    expect(await has(".sheet .item .status", "Ongedaan maken: wacht op je pc"), "geen wachtstatus: " + (await text(".sheet")));
    expect((await b.ev(`document.querySelectorAll(".sheet .undo").length`)) === 4, "de knop bleef staan na de tik");
    round = await pcThenPhone();
    expect(round.commands[0]?.kind === "undo" && pcBlocks.some((item) => item.title === "Werk"), "de pc zette Werk niet terug");
    expect(await has(".recent .status", "Ongedaan gemaakt"), "geen Ongedaan gemaakt: " + (await text(".recent")));
    await type("wanneer werk ik");
    await tap("button.send", "Verder", 500);
    expect(await has(".answer .lead", "1 shift"), "Werk staat niet terug in de kopie: " + (await text(".answer")));
    await type("");
  });

  await step("Intussen veranderd op de pc: er gebeurt niets en de gsm zegt waarom", async () => {
    // De pc zet de training op een ander uur. De gsm heeft die kopie nog niet.
    const training = pcBlocks.find((item) => item.title === "Training");
    Object.assign(training, { start: "18:00", end: "20:00" });
    await type("verwijder training");
    await tap("button.send", "Verder", 700);
    await tap(".sheet .btn.primary", "Verwijderen", 1000);
    await pcThenPhone();
    expect(pcBlocks.includes(training), "de pc verwijderde een blok dat intussen veranderd was");
    expect(await has(".recent .status", "intussen veranderd op je pc"), "de gsm zegt niet waarom: " + (await text(".recent")));
  });

  await step("AI uit (zo begint elke gsm): geen knop, en nog nooit ging er een zin naar het AI-pad", async () => {
    expect(aiCalls() === 0 && aiRuns.length === 0, "er ging al iets naar het AI-pad: " + aiCalls());
    await type(AI_SENTENCE);
    await tap("button.send", "Verder", 700);
    expect(!(await b.ev(`document.body.innerText.includes("AI-model")`)), "met AI uit staat er toch iets over het AI-model");
    if (await b.ev(`!!document.querySelector(".sheet")`)) await tap(".sheet .btn", "Aanpassen", 400);
    await type("");
    expect(aiCalls() === 0, "met AI uit ging er iets naar het AI-pad");
  });

  await step('"AI gebruiken" aanzetten in Instellingen: uitleg erbij, en het aanzetten zelf stuurt niets', async () => {
    const before = calls.length;
    await tap("button.round", "Instellingen", 600);
    expect(await has(".sheet .hint", "Alleen die zin gaat mee"), "geen uitleg bij AI gebruiken: " + (await text(".sheet")));
    expect(!(await b.ev(`document.querySelector(".sheet input.switch").checked`)), "AI staat al aan op een nieuwe gsm");
    await b.ev(`document.querySelector(".sheet input.switch").click()`);
    await sleep(400);
    expect(await b.ev(`document.querySelector(".sheet input.switch").checked`), "de schakelaar gaat niet aan");
    await b.ev(`document.querySelector(".sheet input.switch").scrollIntoView({ block: "center" })`);
    await sleep(200);
    await shot("gsm-ai-instellingen-licht");
    await tap(".sheet .done", "Klaar", 400);
    expect(calls.length === before, "AI aanzetten stuurde iets: " + calls.slice(before).join(", "));
  });

  await step("AI aan: de zin gaat pas na een tik, zonder iets erbij, en het blad zegt wie het las", async () => {
    const sentBefore = sent();
    await type(AI_SENTENCE);
    await tap("button.send", "Verder", 700);
    expect(await has(".sheet .other", "Vraag het AI-model"), "geen knop voor het AI-model op het blad: " + (await text("body")));
    expect(aiCalls() === 0, "Verder stuurde de zin al naar het AI-pad");
    await shot("gsm-ai-knop-licht");
    await tapAi();
    expect(aiCalls() === 1 && aiRuns.length === 1, `${aiCalls()} vragen aan het AI-pad, 1 verwacht`);
    expect(JSON.stringify(aiBodies[0]) === JSON.stringify({ zin: AI_SENTENCE }), "er ging meer mee dan de zin: " + JSON.stringify(aiBodies[0]));
    // Wat de Worker aan het model gaf: niets uit de agenda, en niets wat zegt welke gsm het is.
    const forwarded = JSON.stringify(aiRuns[0]);
    expect(!forwarded.includes("Voorbeeldvak") && !forwarded.includes("Testjob") && !forwarded.includes(pc.id), "het model kreeg meer dan de zin");
    // Het model wees "overmorgen" en "3 uur" aan: de datum en 15:00 rekende de gsm zelf uit.
    const sheet = (await text(".sheet")).toLowerCase();
    expect(sheet.includes("tandarts") && sheet.includes("15:00 tot 16:00"), "het blad toont niet wat het model las: " + sheet);
    expect(await has(".sheet .byai", "Begrepen door het AI-model"), "het blad zegt niet dat het AI-model dit las");
    expect(!(await has(".sheet .other", "Vraag het AI-model")), "het blad van het AI-model biedt het AI-model nog eens aan");
    expect(sent() === sentBefore, "het AI-model alleen al stuurde een opdracht naar de pc");
    await shot("gsm-ai-nakijken-licht");
    await tap(".sheet .btn.primary", "Toevoegen", 1000);
    expect(sent() === sentBefore + 1, "Toevoegen stuurde geen opdracht");
    const round = await pcThenPhone();
    const command = round.commands[0];
    expect(command?.kind === "add" && command.text === AI_SENTENCE && JSON.stringify(command).includes("15:00"), "de pc kreeg de activiteit niet: " + JSON.stringify(command));
    expect(JSON.stringify(command).includes(dayFromNow(2)), "de gsm rekende overmorgen fout uit: " + JSON.stringify(command));
    expect(await has(".recent .status", "Staat in je agenda"), "geen Staat in je agenda: " + (await text(".recent")));
  });

  await step("AI aan: een wijziging zoekt de gsm zelf in zijn kopie, het model kent je agenda niet", async () => {
    const training = pcBlocks.find((item) => item.title === "Training");
    await type("zet de training van morgen een uurtje later aub");
    await tap("button.send", "Verder", 700);
    await tapAi();
    expect(aiCalls() === 2, `${aiCalls()} vragen aan het AI-pad, 2 verwacht`);
    expect(await has(".sheet .label", "Verplaatsen?") && (await has(".sheet h2", "Training")), "het blad toont de verplaatsing niet: " + (await text("body")));
    expect(await has(".sheet dd", "18:00 tot 20:00") && (await has(".sheet dd", "19:00 tot 21:00")), "van of naar klopt niet: " + (await text(".sheet")));
    expect(await has(".sheet .byai", "Begrepen door het AI-model"), "het blad zegt niet dat het AI-model dit las");
    await tap(".sheet .btn.primary", "Verplaatsen", 1000);
    await pcThenPhone();
    expect(training.start === "19:00" && training.end === "21:00", "de pc verplaatste de training niet: " + JSON.stringify(training));
  });

  await step("AI aan: niet begrepen, en het dagmaximum. Het veld verspringt niet en de regels blijven werken", async () => {
    const empty = await b.rect(".compose .card");
    await type("blabla dinges");
    await tap("button.send", "Verder", 500);
    expect(await b.ev(`!!document.querySelector(".askai")`), "geen knop voor het AI-model onder het veld: " + (await text(".compose")));
    const withButton = await b.rect(".compose .card");
    expect(Math.abs(empty.y - withButton.y) < 1, `het veld verspringt door de AI-knop: ${Math.round(empty.y)} naar ${Math.round(withButton.y)}`);
    await tapAi();
    expect(await has(".asked", "begrijpt het AI-model ook niet"), "geen melding dat het model het niet begreep: " + (await text(".compose")));
    expect(!(await b.ev(`!!document.querySelector(".askai")`)), "de knop staat er nog na een keer vragen");
    // De teller van deze gsm staat op het maximum: de Worker weigert, en het model wordt niet gevraagd.
    env.DB.sqlite.prepare("UPDATE pairs SET ai_count = 20").run();
    const runs = aiRuns.length;
    await type("naar de tandarts gaan");
    await tap("button.send", "Verder", 500);
    await tapAi();
    expect(await has(".asked", "AI is op voor vandaag"), "geen melding dat AI op is: " + (await text(".compose")));
    expect(aiRuns.length === runs, "het model werd toch gevraagd boven het dagmaximum");
    const after = await b.rect(".compose .card");
    expect(Math.abs(empty.y - after.y) < 1, `het veld verspringt door de melding: ${Math.round(empty.y)} naar ${Math.round(after.y)}`);
    await shot("gsm-ai-op-licht");
    await type("werk za 9-17");
    await tap("button.send", "Verder", 700);
    expect(await has(".sheet h2", "Werk"), "de regels werken niet meer als AI op is: " + (await text("body")));
    await tap(".sheet .btn", "Aanpassen", 400);
    await type("");
    env.DB.sqlite.prepare("UPDATE pairs SET ai_count = 0").run();
  });

  await step("Donker: volgt het toestel", async () => {
    await scheme("dark");
    await go("/gsm/", ".phone .top");
    await sleep(800);
    expect((await b.ev("document.documentElement.dataset.theme")) === "dark", "de app volgt donker niet");
    await shot("gsm-8-begin-donker");
    await type("werk za 9-17");
    await tap("button.send", "Verder", 700);
    await shot("gsm-9-nakijken-donker");
    await tap(".sheet .btn", "Aanpassen", 400);
    await type("");
    await type("verplaats werk naar zondag 10u");
    await tap("button.send", "Verder", 700);
    await shot("gsm-verplaatsen-donker");
    await tap(".sheet .btn", "Aanpassen", 400);
    await type("");
    await type(AI_SENTENCE);
    await tap("button.send", "Verder", 700);
    await tapAi();
    await shot("gsm-ai-nakijken-donker");
    await tap(".sheet .btn", "Aanpassen", 400);
    await type("");
    await tap("button.recent", "", 500);
    await shot("gsm-10-toegevoegd-donker");
    await tap(".sheet .done", "Klaar", 400);
    await tap("button.round", "Instellingen", 600);
    await shot("gsm-11-instellingen-donker");
    await tap(".sheet .done", "Klaar", 400);
    await type("wat heb ik morgen?");
    await tap("button.send", "Verder", 500);
    await shot("gsm-vraag-donker");
    await type("");
    await tap("button.round", "Instellingen", 600);
    await tap(".sheet .seg button", "Licht", 400);
    expect((await b.ev("document.documentElement.dataset.theme")) === "light", "de schakelaar Licht werkt niet");
    await tap(".sheet .seg button", "Automatisch", 400);
  });

  await step("Ontkoppelen op de gsm: alles op de server weg, terug naar koppelen", async () => {
    await tap(".sheet .btn.danger", "Ontkoppel", 300);
    await tap(".sheet .btn.danger", "Zeker", 1200);
    expect(await b.ev(`!!document.querySelector(".pair")`), "niet terug naar koppelen");
    const left = ["pairs", "commands", "snapshots"].map((table) => env.DB.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n);
    expect(left.every((n) => n === 0), "er bleef iets op de server: " + left.join(", "));
    await scheme("dark");
    await go("/gsm/", ".pair");
    await shot("gsm-12-koppelen-donker");
  });

  await step("Elke opdracht kwam van een tik op het blad of op Ongedaan maken, en geen enkele ging dubbel", async () => {
    // Twee keer Toevoegen, dan verplaatsen, gaat niet door, verwijderen, ongedaan maken, nog een keer
    // verwijderen, en twee keer een blad dat het AI-model las (toevoegen en verplaatsen).
    expect(commandIds.size === 9, `${commandIds.size} verschillende opdrachten, er waren 9 tikken`);
    expect(sent() === 9, `${sent()} keer verstuurd, 9 verwacht: ` + calls.join(", "));
    // Naar het AI-pad: een keer per tik op "Vraag het AI-model", nooit vanzelf.
    expect(aiCalls() === 5, `${aiCalls()} vragen aan het AI-pad, er waren 5 tikken op de knop`);
  });
} finally {
  await b.close();
  server.close();
  // Edge laat zijn map soms nog even vast na het sluiten.
  await sleep(1500);
  try {
    rmSync(join(tmpdir(), "onefold-phone-edge"), { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  } catch {
    console.log("(de map van Edge in %TEMP% bleef staan)");
  }
}

console.log(failed ? `${failed} FOUT(EN)` : "ALLES OK");
console.log("Schermbeelden:", SHOTS);
process.exit(failed ? 1 : 0);
