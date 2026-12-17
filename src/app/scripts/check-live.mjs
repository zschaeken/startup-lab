// De echte weg van gsm naar pc, tegen de live server (node --no-warnings scripts/check-live.mjs).
// Niet in npm test: het gebruikt de echte Worker en een draaiende testkopie van de app.
//
// Vooraf: start de geinstalleerde app vanuit Claude (Git Bash) met een eigen browsermap en poort
// 9335, zoals in de kop van check-app.mjs. Zo gebruikt ze de testdatabase, niet de echte gegevens.
// Het script koppelt een onzichtbare Edge als gsm, voegt "Onefoldtest" toe, wacht op de balk
// "Van je gsm" op de pc, verplaatst en verwijdert ze vanaf de gsm (met ongedaan maken aan beide
// kanten), stelt een vraag en ontkoppelt weer. Duurt tot acht minuten: de pc haalt per minuut op.
// Het drukt nooit inhoud van de agenda af: alleen of iets er is, en hoe lang het duurde.
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { open as openEdge, sleep } from "./edge.mjs";

const SITE = "https://onefold.zschaeken.com";
const DB = process.env.LOCALAPPDATA + "/be.zschaeken.studenthub/hub.db";
const TITLE = "Onefoldtest";
const q = JSON.stringify;
const db = () => new DatabaseSync(DB, { readOnly: true });
const row = (sql) => { const d = db(); try { return d.prepare(sql).get(); } finally { d.close(); } };

// ---- De pc: de app via haar inspectiepoort ----
const list = await (await fetch("http://127.0.0.1:9335/json")).json();
const ws = new WebSocket(list.find((p) => p.type === "page").webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
await new Promise((r) => (ws.onopen = r));
const pc = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "fout op de pc");
  return r.result?.result?.value;
};
const pcHas = (sel, part) => pc(`[...document.querySelectorAll(${q(sel)})].some((x) => (x.innerText ?? "").includes(${q(part)}))`);
const pcClick = async (sel, part, wait = 800) => {
  const ok = await pc(`(() => { const el = [...document.querySelectorAll(${q(sel)})].find((x) => (x.innerText ?? "").includes(${q(part)})); if (!el) return false; el.click(); return true; })()`);
  if (!ok) throw new Error(`pc: niet gevonden: ${sel} "${part}"`);
  await sleep(wait);
};
const pcKey = async (name, code) => {
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: name, code: name, windowsVirtualKeyCode: code });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code: name, windowsVirtualKeyCode: code });
};

// ---- De gsm ----
const b = await openEdge(join(tmpdir(), "onefold-e2e-edge-" + Date.now()), 390, 844);
await b.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await b.send("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" });
await b.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__errs = []; addEventListener("error", (e) => __errs.push(String(e.message))); addEventListener("unhandledrejection", (e) => __errs.push("rejection: " + String(e.reason)));` });
const has = (sel, part) => b.ev(`[...document.querySelectorAll(${q(sel)})].some((x) => x.innerText.includes(${q(part)}))`);
const exists = (sel) => b.ev(`!!document.querySelector(${q(sel)})`);
const tap = async (sel, part, wait = 600) => {
  const ok = await b.ev(`(() => { const el = [...document.querySelectorAll(${q(sel)})].find((x) => (x.innerText + (x.getAttribute("aria-label") ?? "")).includes(${q(part)})); if (!el) return false; el.click(); return true; })()`);
  if (!ok) throw new Error(`gsm: niet gevonden: ${sel} "${part}"`);
  await sleep(wait);
};
const type = (value) => b.ev(`(() => { const el = document.querySelector("textarea"); el.focus(); el.value = ${q(value)}; el.dispatchEvent(new Event("input", { bubbles: true })); })()`);
const go = async (url, ready) => { await b.send("Page.navigate", { url: "about:blank" }); await sleep(200); await b.go(url, ready); };

let failed = 0;
const step = async (name, fn) => {
  const started = Date.now();
  try {
    const note = await fn();
    const errs = await b.ev(`(() => { const e = window.__errs ?? []; window.__errs = []; return e; })()`).catch(() => []);
    if (errs.length) throw new Error("fout in de console van de gsm: " + errs.join(" || "));
    console.log("ok   ", name, note ? `(${note})` : "", `[${((Date.now() - started) / 1000).toFixed(1)} s]`);
  } catch (err) {
    failed++;
    console.log("FOUT ", name, "->", String(err.message ?? err).slice(0, 400));
    throw new Error("gestopt");
  }
};
const until = async (check, seconds, every = 1000) => {
  const started = Date.now();
  while (Date.now() - started < seconds * 1000) {
    if (await check()) return (Date.now() - started) / 1000;
    await sleep(every);
  }
  return null;
};

// De testactiviteit in de database van de pc: hoe vaak ze er staat, en haar beginuur.
const alive = () => row(`SELECT COUNT(*) AS n FROM activities WHERE title = '${TITLE}' AND deleted_at IS NULL`).n;
const startOf = () => row(`SELECT start_at AS s FROM activities WHERE title = '${TITLE}' AND deleted_at IS NULL`)?.s ?? "";
// Kleine letters: de kop van het blad staat door de opmaak in hoofdletters.
const label = () => b.ev(`(document.querySelector(".sheet .label")?.innerText ?? "").toLowerCase()`);
const said = () => b.ev(`document.querySelector(".asked")?.innerText ?? ""`);
// De gsm haalt nieuws op als de pagina opent: herladen tot het er is.
const phoneUntil = (check, seconds) =>
  until(async () => {
    await go(`${SITE}/gsm/`, ".phone .top");
    await sleep(1200);
    return check();
  }, seconds, 6000);

// Het beginuur van de testactiviteit voor de gsm er iets aan veranderde.
let original = "";
let paired = false;
try {
  await step("Pc: venster Gsm koppelen via Ctrl K, QR-code van de echte server", async () => {
    if (row("SELECT COUNT(*) AS n FROM phones").n !== 0) throw new Error("de testdatabase heeft al een gsm");
    await pcClick("nav button", "Home", 900);
    await pc(`(() => { const el = document.querySelector(".search input"); el.focus(); el.value = "gsm"; el.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await sleep(600);
    if (!(await pcHas(".results .result", "Gsm koppelen"))) throw new Error("actie Gsm koppelen niet in de zoekbalk");
    await pcKey("Enter", 13);
    await sleep(900);
    await pcClick(".phone-dialog .btn.primary", "Gsm koppelen", 2500);
    const qr = await pc(`document.querySelectorAll(".phone-dialog svg.qr path").length`);
    if (qr !== 1) throw new Error("geen QR-code: " + (await pc(`document.querySelector(".phone-dialog")?.innerText`)));
    paired = true;
  });

  let secret = null;
  await step("Gsm: de koppellink opent op de live pagina en claimt", async () => {
    const phone = row("SELECT secret, typeof(secret) AS kind FROM phones");
    secret = phone.kind === "blob" ? Buffer.from(phone.secret).toString("base64url") : String(phone.secret);
    await go(`${SITE}/gsm/#k=${secret}`, ".pair .steps");
    await tap(".pair .text-btn", "Toch hier", 2500);
    if (!(await exists(".phone .top"))) throw new Error("geen hoofdscherm na koppelen");
    if (await b.ev("location.hash")) throw new Error("het geheim staat nog in het adres");
  });

  await step("Pc: het venster ziet de gsm (Gekoppeld)", async () => {
    const took = await until(() => pcHas(".phone-dialog .done", "Gekoppeld"), 20);
    if (took === null) throw new Error("niet gekoppeld binnen 20 s");
    await pcClick(".phone-dialog .dialog-foot .btn", "Sluiten", 600);
    return `na ${took.toFixed(0)} s`;
  });

  await step("Gsm: de kopie van de pc komt aan (sjablonen en agenda)", async () => {
    const took = await until(async () => {
      await go(`${SITE}/gsm/`, ".phone .top");
      await sleep(1200);
      return !(await has(".banner", "stuurde nog niets"));
    }, 150, 8000);
    if (took === null) throw new Error("geen kopie binnen 150 s");
    return `na ${took.toFixed(0)} s`;
  });

  await step(`Gsm: "${TITLE} morgen 15u-16u" nakijken en Toevoegen`, async () => {
    await type(`${TITLE} morgen 15u-16u`);
    await tap("button.send", "Verder", 800);
    if (!(await has(".sheet h2", TITLE))) throw new Error("het blad toont de naam niet");
    if (!(await has(".sheet dd", "15:00 tot 16:00"))) throw new Error("het blad toont de uren niet");
    await tap(".sheet .btn.primary", "Toevoegen", 1500);
    if (!(await has(".recent .status", "Wacht op je pc"))) throw new Error("geen status Wacht op je pc");
  });

  await step("Pc: de balk Van je gsm verschijnt, de activiteit staat in de database", async () => {
    const took = await until(() => pcHas(".undo-row", `Van je gsm: ${TITLE}`), 130, 500);
    if (took === null) throw new Error("geen balk binnen 130 s");
    if (alive() !== 1) throw new Error(`de activiteit staat ${alive()} keer in de database`);
    return `na ${took.toFixed(0)} s`;
  });

  await step("Gsm: de status wordt Staat in je agenda", async () => {
    const took = await until(async () => {
      await go(`${SITE}/gsm/`, ".phone .top");
      await sleep(1200);
      return has(".recent .status", "Staat in je agenda");
    }, 90, 6000);
    if (took === null) throw new Error("status bleef: " + (await b.ev(`document.querySelector(".recent .status")?.innerText ?? "geen"`)));
    return `na ${took.toFixed(0)} s`;
  });

  // ---- Stap 3: verplaatsen, verwijderen en ongedaan maken, echt uitgevoerd op de testdatabase ----
  // Vraagt een pc met stap 3. Elke opdracht wacht op de ronde van de minuut, dus dit duurt even.

  await step(`Gsm: "verplaats ${TITLE} naar 18u" toont het blad, een tik verstuurt`, async () => {
    original = startOf();
    await type(`verplaats ${TITLE} naar 18u`);
    await tap("button.send", "Verder", 800);
    if ((await said()).includes("Werk Onefold op je pc bij")) throw new Error("deze pc kan stap 3 nog niet: installeer eerst de nieuwe versie");
    if (!(await label()).includes("verplaatsen?")) throw new Error("geen blad Verplaatsen?: " + (await said()));
    if (!(await has(".sheet dd", "18:00 tot 19:00"))) throw new Error("het blad toont het nieuwe uur niet");
    await tap(".sheet .btn.primary", "Verplaatsen", 1500);
  });

  await step("Pc: de verplaatsing komt aan, en Ongedaan maken in de balk zet het uur terug", async () => {
    const took = await until(() => pcHas(".undo-row", `Van je gsm: ${TITLE} verplaatst naar`), 130, 500);
    if (took === null) throw new Error("geen balk voor de verplaatsing binnen 130 s");
    if (startOf() === original) throw new Error("het uur in de database is niet veranderd");
    await pcClick(".undo-row button", "Ongedaan maken", 1500);
    if (startOf() !== original) throw new Error("Ongedaan maken op de pc zette het uur niet terug");
    return `na ${took.toFixed(0)} s`;
  });

  await step("Gsm: de kopie kent het oude uur weer", async () => {
    const took = await phoneUntil(async () => {
      await type(`wanneer is ${TITLE}`);
      await tap("button.send", "Verder", 600);
      const back = await has(".answer", "15:00");
      await type("");
      return back;
    }, 130);
    if (took === null) throw new Error("de gsm kreeg de kopie met 15:00 niet binnen 130 s");
    return `na ${took.toFixed(0)} s`;
  });

  await step(`Gsm: "verwijder ${TITLE} morgen" toont het blad, een tik verstuurt`, async () => {
    await type(`verwijder ${TITLE} morgen`);
    await tap("button.send", "Verder", 800);
    if (!(await label()).includes("verwijderen?")) throw new Error("geen blad Verwijderen?: " + (await said()));
    await tap(".sheet .btn.primary", "Verwijderen", 1500);
  });

  await step("Pc: de activiteit ligt in de prullenbak, de gsm zegt het ook", async () => {
    const took = await until(async () => alive() === 0, 130, 500);
    if (took === null) throw new Error("de activiteit is niet verwijderd binnen 130 s");
    const told = await phoneUntil(() => has(".recent .status", "Ligt in de prullenbak"), 90);
    if (told === null) throw new Error("de gsm kreeg het bewijs niet");
    return `na ${took.toFixed(0)} s`;
  });

  await step("Gsm: Ongedaan maken in de lijst haalt de activiteit terug op de pc", async () => {
    await tap("button.recent", "", 600);
    await tap(".sheet .item .undo", "Ongedaan maken", 1200);
    const took = await until(async () => alive() === 1, 130, 500);
    if (took === null) throw new Error("de activiteit kwam niet terug binnen 130 s");
    if (startOf() !== original) throw new Error("de activiteit kwam terug op een ander uur");
    const told = await phoneUntil(() => has(".recent .status", "Ongedaan gemaakt"), 90);
    if (told === null) throw new Error("de gsm kreeg geen Ongedaan gemaakt");
    return `na ${took.toFixed(0)} s`;
  });

  // Opruimen langs dezelfde weg: zo blijft de testdatabase schoon.
  await step("Gsm: nog eens verwijderen, de testactiviteit is weer weg", async () => {
    await type(`verwijder ${TITLE} morgen`);
    await tap("button.send", "Verder", 800);
    if (!(await label()).includes("verwijderen?")) throw new Error("geen blad Verwijderen?: " + (await said()));
    await tap(".sheet .btn.primary", "Verwijderen", 1500);
    const took = await until(async () => alive() === 0, 130, 500);
    if (took === null) throw new Error("de activiteit is niet verwijderd binnen 130 s");
    return `na ${took.toFixed(0)} s`;
  });

  await step("Gsm: een vraag krijgt een antwoord uit de kopie, zonder iets te versturen", async () => {
    await b.send("Network.enable");
    await type("wat heb ik morgen?");
    await tap("button.send", "Verder", 700);
    if (await exists(".sheet")) throw new Error("de vraag opende het blad om toe te voegen");
    if (!(await exists(".answer .lead"))) throw new Error("geen antwoord");
    if (!(await has(".answer .age", "Volgens je pc"))) throw new Error("niet gezegd van wanneer de kopie is");
    const days = await b.ev(`document.querySelectorAll(".answer .item, .answer li, .answer .row").length`);
    await type("");
    return `antwoord met ${days} regels`;
  });
} catch (err) {
  if (err.message !== "gestopt") console.log("FOUT ", String(err.message ?? err).slice(0, 400));
} finally {
  if (paired) {
    await step("Pc: ontkoppelen wist alles op de server", async () => {
      await pcClick("nav button", "Home", 900);
      await pc(`(() => { const el = document.querySelector(".search input"); el.focus(); el.value = "gsm"; el.dispatchEvent(new Event("input", { bubbles: true })); })()`);
      await sleep(600);
      await pcKey("Enter", 13);
      await sleep(900);
      await pcClick(".phone-dialog .btn", "Ontkoppelen", 400);
      await pcClick(".phone-dialog .btn", "Zeker? Ontkoppelen", 2500);
      const left = row("SELECT COUNT(*) AS n FROM phones").n;
      if (left !== 0) throw new Error("de gsm staat nog in de database van de pc");
      await pcKey("Escape", 27);
    }).catch(() => {});
    await step("Gsm: na ontkoppelen is de koppeling weg", async () => {
      await go(`${SITE}/gsm/`, ".pair, .phone .top");
      await sleep(2500);
      const where = (await exists(".pair")) ? "koppelscherm" : await b.ev(`document.querySelector(".banner")?.innerText ?? "hoofdscherm zonder melding"`);
      if (where === "hoofdscherm zonder melding") throw new Error("de gsm merkt het ontkoppelen niet");
      return where.slice(0, 80);
    }).catch(() => {});
  }
  await b.close();
  ws.close();
}
console.log(failed ? `${failed} FOUT` : "ALLES OK");
process.exit(failed ? 1 : 0);
