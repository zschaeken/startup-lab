// Loopt de schermen door in een onzichtbare Edge, met de demo-gegevens uit src/lib/dev/mock.ts:
// slepen, uitrekken, prullenbak, notitie, sjabloon, deadlines, maand, Instellingen en Home.
// Zo zie je na een wijziging in een minuut of alles nog werkt, zonder een zware build.
//
// Gebruik: start eerst `npm run dev`, daarna `npm run check:demo`.
// Het script test alleen de vensterkant. Wat Rust doet, testen de tests van hub-core.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { open, sleep } from "./edge.mjs";

// Een leeg profiel per keer, zodat een vorige run niets achterlaat.
const profile = mkdtempSync(join(tmpdir(), "onefold-check-"));
const b = await open(profile, 1280, 800);
const URL = "http://localhost:1420/?demo=full";
let failed = 0;

const q = (value) => JSON.stringify(value);
// Een element waarvan de tekst, de titel of het aria-label het stuk tekst bevat.
const pick = (sel, text) =>
  `[...document.querySelectorAll(${q(sel)})].find((x) => [x.textContent, x.title, x.getAttribute("aria-label")].some((t) => (t ?? "").includes(${q(text)})))`;
const has = (sel, text) => b.ev(`!!${pick(sel, text)}`);
const count = (sel) => b.ev(`document.querySelectorAll(${q(sel)}).length`);
const rectOf = (sel, text) =>
  b.ev(`(() => { const el = ${pick(sel, text)}; if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; })()`);
const clickOn = async (sel, text, wait = 700) => {
  const found = await b.ev(`(() => { const el = ${pick(sel, text)}; if (!el) return false; el.click(); return true; })()`);
  if (!found) throw new Error(`niet gevonden: ${sel} "${text}"`);
  await sleep(wait);
};
const fill = (sel, value) =>
  b.ev(`(() => { const el = document.querySelector(${q(sel)}); if (!el) throw new Error("geen veld ${sel}"); el.focus(); el.value = ${q(value)}; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); })()`);
const key = async (name, code, extra = {}) => {
  await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: name, code: name, windowsVirtualKeyCode: code, ...extra });
  await b.send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code: name, windowsVirtualKeyCode: code, ...extra });
};
const dragTo = async (x1, y1, x2, y2) => {
  await b.mouse("mouseMoved", x1, y1);
  await b.press(x1, y1);
  for (let i = 1; i <= 10; i++) {
    await b.drag(x1 + ((x2 - x1) * i) / 10, y1 + ((y2 - y1) * i) / 10);
    await sleep(25);
  }
  await sleep(120);
  await b.release(x2, y2);
  await sleep(900);
};
const dbl = async (x, y) => {
  await b.mouse("mouseMoved", x, y);
  for (const n of [1, 2]) {
    await b.mouse("mousePressed", x, y, { button: "left", buttons: 1, clickCount: n });
    await b.mouse("mouseReleased", x, y, { button: "left", buttons: 0, clickCount: n });
  }
  await sleep(900);
};
const expect = (ok, what) => {
  if (!ok) throw new Error(what);
};
const step = async (name, fn) => {
  try {
    await fn();
    console.log("ok   ", name);
    const seen = await b.ev(`(() => { const e = window.__errs ?? []; window.__errs = []; return e; })()`);
    if (seen.length) { failed++; console.log("   CONSOLE na deze stap:", seen.join(" || ")); }
  } catch (e) {
    failed++;
    console.log("FOUT ", name, "->", String(e.message ?? e).slice(0, 300));
    // Een open venster of kaart mag de volgende stap niet in de weg zitten.
    await key("Escape", 27);
    await sleep(400);
    await key("Escape", 27);
    await sleep(400);
  }
};
const errors = () => b.ev(`window.__errs ?? []`);
const blocks = () => b.ev(`[...document.querySelectorAll(".block")].map((x) => x.getAttribute("aria-label") ?? x.title ?? x.textContent.trim())`);
const columnOf = (label) =>
  b.ev(`(() => { const el = ${pick(".block", label)}; return el ? [...document.querySelectorAll(".column")].indexOf(el.closest(".column")) : -1; })()`);
const openAgenda = async () => {
  await clickOn(".sidebar button, nav button, aside button", "Agenda", 1300);
};

try {
  await b.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__errs = []; window.addEventListener("error", (e) => window.__errs.push(String(e.message))); window.addEventListener("unhandledrejection", (e) => window.__errs.push("rejection: " + String(e.reason))); const ce = console.error; console.error = (...a) => { window.__errs.push(a.map(String).join(" ").slice(0, 300)); ce(...a); };`,
  });
  await b.go(URL);
  await b.go(URL);

  await step("Home laadt met kaarten en de naam Home", async () => {
    expect((await count(".grid .card")) >= 4, "te weinig kaarten");
    expect(await has("button", "Home"), "geen knop Home in de zijbalk");
    expect(!(await has(".sidebar button, aside button", "Start")), "er staat nog Start in de zijbalk");
  });

  await openAgenda();
  let hour = 0;
  await step("Week: blokken staan er", async () => {
    const r = await rectOf(".block", "Data Science, 08:30 - 10:30");
    expect(r, "blok Data Science niet gevonden: " + (await blocks()).join(" | "));
    hour = r.h / 2;
  });

  await step("Week: blok naar een andere dag en een ander uur slepen", async () => {
    const r = await rectOf(".block", "Kort overleg, 13:00 - 13:30");
    const cols = await b.ev(`[...document.querySelectorAll(".column")].map((c) => { const r = c.getBoundingClientRect(); return r.x + r.width / 2; })`);
    await dragTo(r.cx, r.cy, cols[4], r.cy + hour * 2);
    expect(await has(".block", "Kort overleg, 15:00 - 15:30"), "niet op 15:00: " + (await blocks()).filter((t) => t.includes("Kort")).join(" | "));
    expect((await columnOf("Kort overleg")) === 4, "niet op vrijdag");
    expect(await has("*", "Ongedaan maken"), "geen balk Ongedaan maken");
  });

  await step("Week: Ctrl Z zet het blok terug", async () => {
    await key("z", 90, { modifiers: 2 });
    await sleep(900);
    expect(await has(".block", "Kort overleg, 13:00 - 13:30"), "niet terug op 13:00");
    expect((await columnOf("Kort overleg")) === 2, "niet terug op woensdag");
  });

  await step("Week: blok langer trekken aan de onderrand", async () => {
    const r = await rectOf(".block", "Kort overleg, 13:00 - 13:30");
    await dragTo(r.cx, r.y + r.h - 2, r.cx, r.y + r.h - 2 + hour);
    expect(await has(".block", "Kort overleg, 13:00 - 14:30"), "einde niet 14:30: " + (await blocks()).filter((t) => t.includes("Kort")).join(" | "));
  });

  await step("Week: blok korter trekken aan de bovenrand", async () => {
    const r = await rectOf(".block", "Kort overleg, 13:00 - 14:30");
    await dragTo(r.cx, r.y + 2, r.cx, r.y + 2 + hour / 2);
    expect(await has(".block", "Kort overleg, 13:30 - 14:30"), "begin niet 13:30: " + (await blocks()).filter((t) => t.includes("Kort")).join(" | "));
  });

  await step("Week: activiteit zonder uur naar een uur slepen", async () => {
    const r = await rectOf(".chip.movable", "Winkel");
    expect(r, "geen activiteit zonder uur");
    const col = await b.ev(`(() => { const r = document.querySelectorAll(".column")[3].getBoundingClientRect(); return { cx: r.x + r.width / 2, y: r.y }; })()`);
    const ref = await rectOf(".block", "Data Science, 08:30 - 12:30");
    await dragTo(r.cx, r.cy, col.cx, ref.y + ref.h + hour * 1.5);
    const mine = (await blocks()).filter((t) => t.startsWith("Winkel"));
    expect(mine.length === 2, "geen tweede blok Winkel: " + mine.join(" | "));
  });

  await step("Week: blok naar de prullenbak en terug", async () => {
    const r = await rectOf(".block", "Tandarts");
    const bin = await rectOf("button", "Prullenbak");
    await dragTo(r.cx, r.cy, bin.cx, bin.cy);
    expect(!(await has(".block", "Tandarts")), "Tandarts staat er nog");
    await clickOn("button", "Ongedaan maken", 900);
    expect(await has(".block", "Tandarts"), "Tandarts kwam niet terug");
  });

  await step("Deadline afvinken in de zijbalk", async () => {
    const before = await count(".deadline.done");
    await b.ev(`document.querySelector(".deadline .tick").click()`);
    await sleep(800);
    expect((await count(".deadline.done")) === before + 1, "geen deadline doorstreept");
    await b.ev(`document.querySelector(".deadline.done .tick").click()`);
    await sleep(800);
    expect((await count(".deadline.done")) === before, "afvinken gaat niet terug");
  });

  await step("Deadline: knop Klaar in de kaart", async () => {
    await b.ev(`document.querySelector(".day-head .flag").click()`);
    await sleep(900);
    expect(await has(".popover button", "Klaar"), "geen knop Klaar");
    await clickOn(".popover button", "Klaar", 900);
    expect((await count(".flag.done")) >= 1, "vlagje niet op klaar");
    await key("Escape", 27);
    await sleep(600);
  });

  await step("Nieuwe activiteit zonder uur, met notitie", async () => {
    await clickOn("button", "Activiteit toevoegen", 900);
    await fill(".dialog input[placeholder^='Bv.']", "Test zonder uur");
    await fill(".dialog textarea", "Eerste notitie");
    await clickOn(".dialog button[type=submit]", "Toevoegen", 1100);
    expect(!(await count(".dialog")), "venster bleef open: " + (await b.ev(`document.querySelector(".problem")?.textContent ?? ""`)));
    expect(await has(".chip", "Test zonder uur"), "activiteit staat niet bovenaan de dag");
  });

  await step("Notitie staat in de kaart en is daar aan te passen", async () => {
    await clickOn(".chip", "Test zonder uur", 900);
    expect((await b.ev(`document.querySelector(".popover textarea")?.value`)) === "Eerste notitie", "notitie niet in de kaart");
    await fill(".popover textarea", "Eerste notitie, aangevuld");
    await key("Escape", 27);
    await sleep(900);
    await clickOn(".chip", "Test zonder uur", 900);
    expect((await b.ev(`document.querySelector(".popover textarea")?.value`)) === "Eerste notitie, aangevuld", "aangepaste notitie niet bewaard");
  });

  await step("Aanpassen: titel, uren en notitie", async () => {
    await clickOn(".popover button", "Aanpassen", 900);
    expect((await b.ev(`document.querySelector(".dialog textarea")?.value`)) === "Eerste notitie, aangevuld", "notitie niet in het venster");
    await fill(".dialog input[placeholder^='Bv.']", "Test met uur");
    expect(await b.ev(`${pick(".dialog label.check", "Hele dag")}.querySelector("input").checked`), "Hele dag staat niet aan bij een activiteit zonder uur");
    await b.ev(`${pick(".dialog label.check", "Hele dag")}.querySelector("input").click()`);
    await sleep(300);
    await fill(".dialog input[aria-label='Van']", "18:00");
    await fill(".dialog input[aria-label='Tot']", "19:00");
    await fill(".dialog textarea", "Tweede notitie");
    await clickOn(".dialog button[type=submit]", "Bewaren", 1100);
    expect(!(await count(".dialog")), "venster bleef open: " + (await b.ev(`document.querySelector(".problem")?.textContent ?? ""`)));
    expect(await has(".block", "Test met uur, 18:00 - 19:00"), "blok niet gevonden: " + (await blocks()).filter((t) => t.includes("Test")).join(" | "));
    await clickOn(".block", "Test met uur", 900);
    expect((await b.ev(`document.querySelector(".popover textarea")?.value`)) === "Tweede notitie", "notitie na aanpassen fout");
    await key("Escape", 27);
    await sleep(600);
  });

  await step("Bewaar als sjabloon maakt een sjabloon", async () => {
    await clickOn("button", "Activiteit toevoegen", 900);
    await fill(".dialog input[placeholder^='Bv.']", "Bijles");
    await b.ev(`${pick(".dialog label.check", "Bewaar als sjabloon")}.querySelector("input").click()`);
    await sleep(300);
    expect((await count(".dialog .dot-btn")) === 8, "geen kleurkeuze");
    await clickOn(".dialog button[type=submit]", "Toevoegen", 1100);
    expect(!(await count(".dialog")), "venster bleef open: " + (await b.ev(`document.querySelector(".problem")?.textContent ?? ""`)));
    expect(await has(".chip", "Bijles"), "activiteit Bijles staat er niet");
    await clickOn("button", "Activiteit toevoegen", 900);
    await clickOn(".dialog .chip", "Meer", 500);
    expect(await has(".dialog .menu button", "Bijles"), "sjabloon Bijles staat niet in het menu");
    const menu = await b.rect(".dialog .menu");
    const dialog = await b.rect(".dialog");
    expect(menu.x >= dialog.x && menu.x + menu.w <= dialog.x + dialog.w, "menu Meer valt buiten het venster");
  });

  await step("Activiteit van een sjabloon zonder uren", async () => {
    await clickOn(".dialog .menu button", "Bijles", 500);
    await clickOn(".dialog button[type=submit]", "Toevoegen", 1100);
    expect(!(await count(".dialog")), "venster bleef open: " + (await b.ev(`document.querySelector(".problem")?.textContent ?? ""`)));
    expect((await b.ev(`[...document.querySelectorAll(".chip")].filter((x) => x.textContent.includes("Bijles")).length`)) === 2, "geen tweede Bijles");
  });

  await step("Activiteit van een sjabloon met uren (Winkel)", async () => {
    const before = (await blocks()).filter((t) => t.startsWith("Winkel, 09:00 - 17:00")).length;
    await clickOn("button", "Activiteit toevoegen", 900);
    await clickOn(".dialog .chip", "Winkel", 400);
    await clickOn(".dialog button[type=submit]", "Toevoegen", 1100);
    expect(!(await count(".dialog")), "venster bleef open: " + (await b.ev(`document.querySelector(".problem")?.textContent ?? ""`)));
    expect((await blocks()).filter((t) => t.startsWith("Winkel, 09:00 - 17:00")).length === before + 1, "geen blok Winkel erbij: " + (await blocks()).join(" | "));
  });

  await step("Dubbel sjabloon geeft een nette melding", async () => {
    await clickOn("button", "Activiteit toevoegen", 900);
    await fill(".dialog input[placeholder^='Bv.']", "Bijles");
    await b.ev(`${pick(".dialog label.check", "Bewaar als sjabloon")}.querySelector("input").click()`);
    await clickOn(".dialog button[type=submit]", "Toevoegen", 900);
    const text = await b.ev(`document.querySelector(".problem")?.textContent ?? ""`);
    expect(text.includes("sjabloon"), "geen melding: " + text);
    await key("Escape", 27);
    await sleep(600);
    await b.ev(`${pick(".dialog button", "Annuleren")}?.click()`);
    await sleep(600);
  });

  await step("Maand: zelfde stijl, regels staan er", async () => {
    await clickOn(".seg button", "Maand", 1300);
    expect((await count(".month .line")) > 20, "te weinig regels in de maand");
  });

  await step("Maand: regel naar een andere week slepen", async () => {
    const info = await b.ev(`(() => { const days = [...document.querySelectorAll(".month .day")]; const from = days.findIndex((d) => !d.classList.contains("outside") && [...d.querySelectorAll(".line.movable .title")].some((t) => t.textContent === "Internet of Things" || t.textContent === "IT Project")); const line = [...days[from].querySelectorAll(".line.movable")].find((l) => ["Internet of Things", "IT Project"].includes(l.querySelector(".title").textContent)); const r = line.getBoundingClientRect(); const to = days[from + 11].getBoundingClientRect(); return { from, title: line.querySelector(".title").textContent, x: r.x + 20, y: r.y + r.height / 2, tx: to.x + to.width / 2, ty: to.y + to.height / 2 }; })()`);
    await dragTo(info.x, info.y, info.tx, info.ty);
    const where = await b.ev(`(() => { const days = [...document.querySelectorAll(".month .day")]; return { old: [...days[${info.from}].querySelectorAll(".line .title")].map((t) => t.textContent), now: [...days[${info.from + 11}].querySelectorAll(".line .title")].map((t) => t.textContent), more: days[${info.from + 11}].querySelector(".more")?.textContent ?? "" }; })()`);
    expect(!where.old.includes(info.title), `${info.title} staat nog op de oude dag`);
    expect(where.now.includes(info.title) || where.more !== "", `${info.title} staat niet op de nieuwe dag: ${where.now.join(", ")}`);
    expect(await has("*", "Ongedaan maken"), "geen balk Ongedaan maken");
  });

  await step("Maand: dubbelklik op een zondag opent Nieuwe activiteit met die datum", async () => {
    const day = await b.ev(`(() => { const days = [...document.querySelectorAll(".month .day")]; const el = days[20]; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height - 12, number: el.querySelector(".number").textContent }; })()`);
    await dbl(day.x, day.y);
    expect((await count(".dialog")) === 1, "geen venster");
    const text = await b.ev(`document.querySelector(".dialog .date").innerText`);
    expect(text.startsWith("zo ") && text.includes(` ${day.number} `), "verkeerde datum: " + text);
    const fits = await b.ev(`(() => { const t = document.querySelector(".dialog .date .text"); return t.scrollWidth <= t.clientWidth; })()`);
    expect(fits, "de datum wordt afgekapt");
    await fill(".dialog input[placeholder^='Bv.']", "Zondag ding");
    await clickOn(".dialog button[type=submit]", "Toevoegen", 1100);
    expect(await has(".month .line", "Zondag ding"), "activiteit niet in de maand");
  });

  await step("Instellingen: nieuw sjabloon maken, aanpassen en verwijderen", async () => {
    await clickOn("button", "Instellingen", 1300);
    await clickOn("button", "Sjablonen", 700);
    expect(await has(".row.link", "Bijles"), "sjabloon Bijles staat niet in Instellingen");
    await clickOn(".row.add", "Nieuw sjabloon", 900);
    await fill(".dialog input.input", "Zaalvoetbal");
    await clickOn(".dialog button[type=submit]", "", 1100);
    expect(!(await count(".dialog")), "venster bleef open: " + (await b.ev(`document.querySelector(".problem")?.textContent ?? ""`)));
    expect(await has(".row.link", "Zaalvoetbal"), "nieuw sjabloon staat er niet");
    await clickOn(".row.link", "Zaalvoetbal", 900);
    await fill(".dialog input.input", "Zaalvoetbal 2");
    await clickOn(".dialog button[type=submit]", "", 1100);
    expect(await has(".row.link", "Zaalvoetbal 2"), "naam niet aangepast");
    await clickOn(".row.link", "Zaalvoetbal 2", 900);
    await clickOn(".dialog button", "Verwijderen", 600);
    await clickOn(".dialog button.danger, .dialog .btn.danger", "erwijder", 1100);
    expect(!(await has(".row.link", "Zaalvoetbal 2")), "sjabloon niet verwijderd");
  });

  await step("Terug naar Home: kaart toevoegen in groepen", async () => {
    await clickOn("button", "Terug", 1300);
    await clickOn(".sidebar button, nav button, aside button", "Home", 1300);
    await b.ev(`document.querySelector("button.pencil").click()`);
    await sleep(1200);
    await clickOn("button", "Kaart toevoegen", 700);
    for (const group of ["Je dag", "Werk en nieuws", "Foto's", "Links"]) expect(await has(".menu", group), "groep ontbreekt: " + group);
    await clickOn(".menu button", "Taken", 900);
    expect((await count(".card.todo")) === 1, "geen kaart Taken");
    await clickOn("button", "Klaar", 900);
    await fill(".card.todo .task-new", "Rugzak maken");
    await key("Enter", 13);
    await sleep(700);
    expect(await has(".card.todo .task", "Rugzak maken"), "taak niet toegevoegd");
    await b.ev(`${pick(".card.todo .task", "Rugzak maken")}.querySelector(".task-tick").click()`);
    await sleep(600);
    expect(await b.ev(`${pick(".card.todo .task", "Rugzak maken")}.className.includes("done")`), "taak niet afgevinkt");
  });

  await step("Drukte: pijltje toont volgende week en terug", async () => {
    await b.ev(`document.querySelector("button.pencil").click()`);
    await sleep(1200);
    await clickOn("button", "Kaart toevoegen", 700);
    await clickOn(".menu button", "Drukte", 900);
    await clickOn("button", "Klaar", 900);
    expect(await has(".card.busy h2", "Deze week"), "kaart Drukte toont niet deze week");
    const before = await b.ev(`[...document.querySelectorAll(".card.busy .busy-fill")].map((x) => x.style.height).join(",")`);
    await clickOn(".card.busy .task-nav", "Volgende week", 600);
    expect(await has(".card.busy h2", "Volgende week"), "titel werd niet Volgende week");
    expect((await count(".card.busy .busy-day.today")) === 0, "volgende week heeft geen vandaag");
    const after = await b.ev(`[...document.querySelectorAll(".card.busy .busy-fill")].map((x) => x.style.height).join(",")`);
    expect(before !== after, "de balken veranderden niet: " + after);
    await clickOn(".card.busy .task-nav", "Deze week", 600);
    expect(await has(".card.busy h2", "Deze week"), "terug naar deze week lukt niet");
  });

  await step("Wissel van plek: Home en Agenda blijven staan, niets wordt opnieuw gebouwd", async () => {
    await b.ev(`(() => { window.__home = document.querySelector(".start"); window.__grid = document.querySelector(".calendar, .month"); })()`);
    // In de bewerkmodus weggaan: bij terugkomen staat Home weer gewoon.
    await b.ev(`document.querySelector("button.pencil").click()`);
    await sleep(900);
    expect(await b.ev(`document.querySelector(".start").classList.contains("editing")`), "bewerkmodus ging niet open");
    await openAgenda();
    const away = await b.ev(`(() => { const place = (el) => getComputedStyle(el.closest(".place")).visibility; return { home: place(document.querySelector(".start")), agenda: place(document.querySelector(".toolbar")), same: window.__home === document.querySelector(".start"), editing: document.querySelector(".start").classList.contains("editing") }; })()`);
    expect(away.home === "hidden" && away.agenda === "visible", "verkeerde plek zichtbaar: " + JSON.stringify(away));
    expect(away.same, "Home werd opnieuw gebouwd");
    expect(!away.editing, "Home bleef in de bewerkmodus staan");
    expect(!(await b.ev(`document.documentElement.dataset.vt`)), "er loopt nog een overgang die het beeld bevriest");
    await clickOn(".sidebar button, nav button, aside button", "Home", 900);
    const back = await b.ev(`(() => ({ home: getComputedStyle(document.querySelector(".start").closest(".place")).visibility, same: window.__grid === document.querySelector(".calendar, .month"), cards: document.querySelectorAll(".grid .card").length }))()`);
    expect(back.home === "visible" && back.same && back.cards >= 4, "na terugkeren klopt Home niet: " + JSON.stringify(back));
    // Instellingen en terug: de zijbalk en Home zijn nog dezelfde.
    await clickOn(".sidebar button, nav button, aside button", "Instellingen", 900);
    expect((await count(".settings")) === 1, "Instellingen ging niet open");
    await clickOn("button", "Terug", 900);
    expect(await b.ev(`window.__home === document.querySelector(".start") && document.querySelectorAll(".settings").length === 0`), "Home werd opnieuw gebouwd na Instellingen");
  });

  // ---- Ronde 1 en 2 van de ideeen (docs/product/ideas-prompt.md) ----
  await step("Snel toevoegen in de zoekbalk, met ongedaan maken", async () => {
    await fill(".search input", "training morgen 19u");
    await sleep(500);
    expect(await has(".results .result", "Voetbal"), "geen regel Toevoegen met het sjabloon Voetbal");
    await key("Enter", 13);
    await sleep(900);
    expect(await has(".undo-row, [role=status]", "Toegevoegd"), "geen melding Toegevoegd");
  });

  await step("Zoekbalk: de regel Toevoegen is helemaal te lezen, een vraag of wijziging krijgt uitleg", async () => {
    await fill(".search input", "tandarts morgen 15u");
    await sleep(500);
    const cut = await b.ev(`(() => { const el = document.querySelector(".results .result.quick .result-name"); return !el || el.scrollWidth > el.clientWidth + 1; })()`);
    expect(!cut, "de regel Toevoegen wordt afgeknipt");
    expect(await has(".results .result.quick", "15:00 tot 16:00"), "het einduur staat niet in de regel Toevoegen");
    await fill(".search input", "verwijder training");
    await sleep(400);
    expect(await has(".results .menu-note", "in de Agenda"), "geen uitleg bij een wijziging: " + (await b.ev(`document.querySelector(".results")?.innerText`)));
    await fill(".search input", "wat heb ik morgen");
    await sleep(400);
    expect(await has(".results .menu-note", "Zoek op een woord"), "geen uitleg bij een vraag: " + (await b.ev(`document.querySelector(".results")?.innerText`)));
    await fill(".search input", "");
  });

  await step("Instellingen: accentkleur, tekstgrootte, back-up en export", async () => {
    await clickOn(".sidebar button, nav button, aside button", "Instellingen", 900);
    await clickOn(".settings nav button, .settings button", "Weergave", 600);
    await clickOn(".swatch", "Groen", 500);
    expect((await b.ev(`document.documentElement.dataset.accent`)) === "green", "accentkleur werd niet groen");
    await clickOn(".seg button", "Groot", 500);
    expect((await b.ev(`document.documentElement.style.zoom`)) === "1.125", "tekst werd niet groot");
    await clickOn(".seg button", "Normaal", 500);
    await clickOn(".swatch", "Oranje", 500);
    await clickOn(".seg button", "Donker", 500);
    expect((await b.ev(`document.documentElement.dataset.theme`)) === "dark", "het thema werd niet donker");
    expect((await b.ev(`getComputedStyle(document.body).backgroundColor`)) === "rgb(0, 0, 0)", "het venster bleef licht in donker");
    expect((await b.ev(`localStorage.getItem("onefold-theme")`)) === "dark", "het thema wordt niet onthouden voor de volgende start");
    await clickOn(".seg button", "Licht", 500);
    expect((await b.ev(`document.documentElement.dataset.theme`)) === "light", "het thema ging niet terug naar licht");
    await clickOn(".settings nav button, .settings button", "Algemeen", 800);
    await clickOn("button", "Nu maken", 800);
    expect(await has(".note", "Back-up gemaakt"), "geen melding na de back-up");
    await clickOn(".settings nav button, .settings button", "Agenda", 600);
    await clickOn("button", "Exporteren", 800);
    expect(await has(".note", "items bewaard"), "geen melding na het exporteren");
  });

  await step("Gids: Google Agenda en iCloud staan erbij", async () => {
    await clickOn("button", "Agenda toevoegen", 800);
    expect(await has(".dialog button", "Google Agenda") && (await has(".dialog button", "iCloud")), "Google of iCloud ontbreekt");
    await clickOn(".dialog button", "Google Agenda", 600);
    expect(await has(".dialog", "tandwiel"), "geen stappen voor Google");
    await key("Escape", 27);
    await sleep(500);
    await clickOn("button", "Terug", 900);
  });

  // ---- Ronde 3: examenperiode en studieblokken ----
  await step("Examenperiode: de kaart telt af, de agenda noemt de blokweek en de examenweek", async () => {
    await b.go(URL + "&cards=exams,overview,busy");
    await sleep(1800);
    expect(await has(".card.exams .count-title", "Examen Data Science"), "geen eerste examen op de kaart: " + (await b.ev(`document.querySelector(".card.exams")?.textContent`)));
    expect(Number(await b.ev(`document.querySelector(".card.exams .count-big")?.textContent`)) >= 15, "het aftellen klopt niet");
    expect(await has(".card.exams .count-unit", "zonder werk"), "de dagen zonder werk staan er niet");
    await openAgenda();
    expect((await count(".subtitle .period-tag")) === 0, "deze week heeft al een naam van de periode");
    await key("ArrowRight", 39);
    await sleep(700);
    await key("ArrowRight", 39);
    await sleep(900);
    expect(await has(".subtitle .period-tag", "Blokweek 1"), "de blokweek heeft geen naam: " + (await b.ev(`document.querySelector(".subtitle")?.textContent`)));
    await key("ArrowRight", 39);
    await sleep(900);
    expect(await has(".subtitle .period-tag", "Examenweek 1"), "de examenweek heeft geen naam");
    expect(await has(".calendar .block-title", "Examen Data Science"), "het examen staat niet in de week");
    await clickOn("button.today", "Vandaag", 900);
    await clickOn(".sidebar button, nav button, aside button", "Home", 900);
  });

  await step("Studieblokken: voorstellen aanvinken, in de agenda zetten en ongedaan maken", async () => {
    await clickOn(".card.exams button", "Studieblokken", 900);
    expect((await count(".dialog .block")) >= 6, "te weinig voorstellen: " + (await count(".dialog .block")));
    expect(await b.ev(`${pick(".dialog button", "Zet in agenda")}.disabled`), "de knop staat aan zonder keuze");
    const first = await b.ev(`document.querySelector(".dialog .block").textContent.trim()`);
    await b.ev(`[...document.querySelectorAll(".dialog .block input")].slice(0, 2).forEach((x) => x.click())`);
    await sleep(400);
    await clickOn(".dialog button", "Zet in agenda (2)", 1300);
    expect((await count(".dialog")) === 0, "het venster bleef open");
    expect(await has(".undo-row, [role=status]", "2 studieblokken toegevoegd"), "geen melding na het toevoegen");
    // Wat nu in de agenda staat wordt niet nog eens voorgesteld.
    await clickOn(".card.exams button", "Studieblokken", 900);
    const again = await b.ev(`document.querySelector(".dialog .block").textContent.trim()`);
    expect(again !== first, "hetzelfde blok wordt opnieuw voorgesteld: " + again);
    await clickOn(".dialog button", "Annuleren", 600);
    await clickOn(".undo-row button, [role=status] button", "Ongedaan maken", 1100);
    await clickOn(".card.exams button", "Studieblokken", 900);
    expect((await b.ev(`document.querySelector(".dialog .block").textContent.trim()`)) === first, "ongedaan maken haalde de blokken niet weg");
    await clickOn(".dialog button", "Annuleren", 600);
  });

  await step("Examenperiode: het venster vraagt de dagen en bewaart ze", async () => {
    await b.go(URL + "&cards=exams&exams=none");
    await sleep(1800);
    await clickOn(".card.exams button", "Periode kiezen", 800);
    await clickOn(".dialog button", "Bewaren", 500);
    expect(await has(".dialog .problem", "eerste en de laatste examendag"), "geen melding bij lege dagen");
    // De eerste examendag: de kalender openen en de laatste dag van wat getoond wordt kiezen.
    for (const label of ["Eerste examendag", "Laatste examendag"]) {
      await b.ev(`document.querySelector('.dialog button.field[aria-label^="${label}"]').click()`);
      await sleep(500);
      await b.ev(`(() => { const days = [...document.querySelectorAll(".popup button.day:not(:disabled)")]; days[days.length - 1].click(); })()`);
      await sleep(500);
    }
    await clickOn(".dialog button", "Bewaren", 900);
    expect((await count(".dialog")) === 0, "het venster bleef open: " + (await b.ev(`document.querySelector(".dialog .problem")?.textContent`)));
    expect((await count(".card.exams .count-big")) === 1, "de kaart telt niet af na het bewaren: " + (await b.ev(`document.querySelector(".card.exams")?.textContent`)));
  });

  await step("Klein venster Vandaag: te vinden met Ctrl K, toont nu, straks en deadlines", async () => {
    await b.go(URL);
    await sleep(1500);
    await fill(".search input", "klein venster");
    await sleep(500);
    expect(await has(".results .result", "Klein venster Vandaag"), "de actie staat niet in de zoekbalk");
    await b.go("http://localhost:1420/mini?demo=full");
    await sleep(1500);
    expect(await has(".mini h1", "Vandaag"), "het kleine venster laadt niet");
    const shown = await b.ev(`document.querySelectorAll(".mini .now, .mini .row, .mini .rest").length`);
    expect(shown >= 1, "het kleine venster is leeg: " + (await b.ev(`document.querySelector(".mini")?.innerText`)));
    expect(await b.ev(`document.querySelector(".mini main").scrollWidth <= document.querySelector(".mini main").clientWidth`), "de inhoud is te breed voor het venster");
    expect((await count(".sidebar, .start, .calendar")) === 0, "het kleine venster laadt de hele app");
  });

  // ---- Onefold op je gsm ----
  await step("Gsm koppelen: Ctrl K, QR-code, de gsm claimt, naam geven, rij in Instellingen", async () => {
    await b.go(URL);
    await sleep(1500);
    await fill(".search input", "gsm");
    await sleep(500);
    expect(await has(".results .result", "Gsm koppelen"), "de actie Gsm koppelen staat niet in de zoekbalk");
    await key("Enter", 13);
    await sleep(800);
    expect(await has(".phone-dialog h2", "op je gsm"), "het venster opent niet");
    expect(await has(".phone-dialog .intro", "versleuteld"), "het venster zegt niet wat er naar de server gaat");
    await clickOn(".phone-dialog .btn.primary", "Gsm koppelen", 800);
    expect((await count(".phone-dialog svg.qr path")) === 1, "geen QR-code");
    expect(await has(".phone-dialog .wait", "tien minuten"), "geen wachtregel bij de QR-code");
    // Het venster vraagt om de drie seconden. De demo claimt bij de tweede vraag.
    await sleep(7000);
    expect(await has(".phone-dialog .done", "Gekoppeld"), "het venster ziet de gsm niet: " + (await b.ev(`document.querySelector(".phone-dialog")?.innerText`)));
    expect((await count(".phone-dialog svg.qr")) === 0, "de QR-code blijft staan na het koppelen");
    await fill(".phone-dialog input.name", "iPhone van Zjef");
    await b.ev(`document.querySelector(".phone-dialog input.name").blur()`);
    await sleep(600);
    await clickOn(".phone-dialog .dialog-foot .btn", "Sluiten", 600);
    await clickOn(".sidebar button, nav button, aside button", "Instellingen", 900);
    await clickOn(".settings nav button, .settings button", "Algemeen", 800);
    expect(await has(".row .hint", "iPhone van Zjef"), "de rij in Instellingen toont de gsm niet");
    await clickOn(".row .btn", "Beheren", 800);
    await clickOn(".phone-dialog .btn", "Ontkoppelen", 300);
    await clickOn(".phone-dialog .btn", "Zeker? Ontkoppelen", 800);
    expect((await count(".phone-dialog .phone")) === 0, "ontkoppelen haalt de gsm niet weg");
    await key("Escape", 27);
    await sleep(500);
    expect(await has(".row .btn", "Koppelen"), "de rij zegt niet weer Koppelen");
  });

  await step("Van je gsm: een opdracht komt binnen, staat in de agenda en gaat weg met ongedaan maken", async () => {
    await b.go(URL + "&phone=arrive");
    await sleep(2000);
    expect(await has(".undo-row", "Van je gsm: Doomsdag movie"), "geen balk Van je gsm: " + (await b.ev(`document.querySelector(".undo-row")?.innerText ?? "geen balk"`)));
    await openAgenda();
    const shown = async () => (await blocks()).some((label) => label.includes("Doomsdag movie"));
    // Twee dagen verder kan in de volgende week vallen: dan bladeren.
    if (!(await shown())) await key("ArrowRight", 39), await sleep(900);
    expect(await shown(), "de activiteit van de gsm staat niet in de agenda");
    await clickOn(".undo-row button", "Ongedaan maken", 900);
    expect(!(await shown()), "ongedaan maken haalt de activiteit niet weg");
  });

  await step("Van je gsm: een verplaatsing komt binnen en ongedaan maken zet het blok terug", async () => {
    await b.go(URL + "&phone=change");
    await sleep(2000);
    expect(await has(".undo-row", "Van je gsm: Doomsdag movie verplaatst naar"), "geen balk voor de verplaatsing: " + (await b.ev(`document.querySelector(".undo-row")?.innerText ?? "geen balk"`)));
    await openAgenda();
    const at = async (hour) => (await blocks()).some((label) => label.includes("Doomsdag movie, " + hour));
    if (!(await at("18:00"))) await key("ArrowRight", 39), await sleep(900);
    expect(await at("18:00 - 19:00"), "de activiteit staat niet op het nieuwe uur: " + JSON.stringify(await blocks()));
    await clickOn(".undo-row button", "Ongedaan maken", 900);
    expect(await at("16:00 - 17:00"), "ongedaan maken zet het blok niet terug op 16:00");
    expect(!(await at("18:00")), "het blok staat nog op 18:00");
  });

  await step("Nieuwe kaarten: spaardoel, je week, openbaar vervoer en feed", async () => {
    await b.go(URL + "&cards=savings,overview,travel,feed:1");
    await sleep(1800);
    expect(await has(".card.savings", "Nog 19,5 u werken"), "spaardoel rekent niet: " + (await b.ev(`document.querySelector(".card.savings")?.textContent`)));
    expect((await count(".card.overview .week-text p")) >= 1, "Je week heeft geen zinnen");
    expect((await count(".card.travel .trip-times")) === 1, "geen reis op de kaart: " + (await b.ev(`document.querySelector(".card.travel")?.textContent`)));
    expect((await count(".card.travel .tl-stop")) >= 4, "geen tijdlijn met plaatsen");
    expect(await has(".card.travel .tl-track", "perron 1"), "geen perron bij de bus");
    expect(await has(".card.travel .tl-text", "te voet"), "wandelen staat niet in de tijdlijn");
    expect(await has(".card.feed", "Uitslagen van het weekend"), "feed toont geen titels");
  });

  await step("Openbaar vervoer: een reis tegelijk, pijlen naar later en vroeger, terugreis", async () => {
    const times = `document.querySelector(".card.travel .trip-times")?.textContent.trim()`;
    const first = await b.ev(times);
    expect(await b.ev(`document.querySelector('.card.travel [aria-label="Vroegere reis"]').disabled`), "Vroeger staat aan bij de eerste reis");
    await b.ev(`document.querySelector('.card.travel [aria-label="Latere reis"]').click()`);
    await sleep(400);
    const second = await b.ev(times);
    expect(first !== second, `de pijl toont dezelfde reis (${first})`);
    expect(await has(".card.travel .train-late", "+3"), "geen vertraging te zien bij de tweede reis");
    expect(await has(".card.travel .trip-foot", "Reis 2"), "de kaart zegt niet welke reis je ziet");
    // Vijf reizen per pagina: de vijfde klik vraagt de volgende pagina.
    for (let at = 0; at < 4; at += 1) {
      await b.ev(`document.querySelector('.card.travel [aria-label="Latere reis"]').click()`);
      await sleep(at === 3 ? 900 : 250);
    }
    expect(await has(".card.travel .trip-foot", "Reis 6"), "later laden gaf geen zesde reis: " + (await b.ev(`document.querySelector(".card.travel .trip-foot")?.textContent`)));
    await b.ev(`document.querySelector('.card.travel [aria-label="Vroegere reis"]').click()`);
    await sleep(300);
    expect(await has(".card.travel .trip-foot", "Reis 5"), "de pijl terug werkt niet");
    await b.ev(`document.querySelector('.card.travel [aria-label="Terugreis"]').click()`);
    await sleep(900);
    expect(await has(".card.travel h2", "Campus Noord"), "de terugreis wisselde van en naar niet");
    expect(await has(".card.travel .trip-foot", "Eerstvolgende"), "na omkeren niet terug op de eerstvolgende reis");
  });

  await step("Openbaar vervoer: op de kleinste maat steekt niets uit de kaart", async () => {
    const size = () => b.ev(`(() => { const r = document.querySelector(".card.travel").getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })()`);
    await b.ev(`document.querySelector("button.pencil").click()`);
    await sleep(900);
    const spot = await b.rect(".card.travel h2");
    await b.click(spot.cx, spot.cy);
    await sleep(400);
    // Kleiner tot het niet meer kleiner kan, en onthouden hoeveel keer, om het daarna terug te zetten.
    const shrink = async (name, code, side) => {
      let presses = 0;
      for (let at = 0; at < 6; at += 1) {
        const before = (await size())[side];
        await key(name, code, { modifiers: 8 });
        await sleep(300);
        if ((await size())[side] >= before) break;
        presses += 1;
      }
      return presses;
    };
    const narrower = await shrink("ArrowLeft", 37, "w");
    const lower = await shrink("ArrowUp", 38, "h");
    await clickOn(".btn.primary", "Klaar", 900);
    const out = await b.ev(`(() => { const card = document.querySelector(".card.travel"); const box = card.getBoundingClientRect(); return [...card.querySelectorAll("*")].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > box.right + 0.5 || r.bottom > box.bottom + 0.5); }).map((el) => String(el.className || el.tagName)); })()`);
    expect(out.length === 0, "dit steekt uit de kaart: " + out.join(", "));
    expect(await has(".card.travel .trip-meta .trip-in", ""), "op een smalle kaart staat 'over ... min' niet onder de uren");
    expect(await has(".card.travel .trip-board", ""), "de lage kaart zegt niet waar je opstapt");
    // Een lange halte zoals in het echt: twee regels, niet afgekapt.
    const cut = await b.ev(`(() => { const name = document.querySelector(".card.travel .trip-board .tl-name"); name.textContent = "Geel Weg naar Thomas More"; return name.scrollHeight > name.clientHeight + 1 || name.scrollWidth > name.clientWidth + 1; })()`);
    expect(!cut, "een lange halte wordt afgekapt op de kleine kaart");
    // Terug naar de maat van daarvoor, voor de stappen die volgen.
    await b.ev(`document.querySelector("button.pencil").click()`);
    await sleep(900);
    const again = await b.rect(".card.travel h2");
    await b.click(again.cx, again.cy);
    await sleep(400);
    for (let at = 0; at < narrower; at += 1) await key("ArrowRight", 39, { modifiers: 8 });
    for (let at = 0; at < lower; at += 1) await key("ArrowDown", 40, { modifiers: 8 });
    await sleep(300);
    await clickOn(".btn.primary", "Klaar", 900);
  });

  await step("Openbaar vervoer: plaats zoeken en kiezen in het venster", async () => {
    await b.ev(`document.querySelector("button.pencil").click()`);
    await sleep(1000);
    await b.ev(`document.querySelector(".card.travel").click()`);
    await sleep(400);
    await clickOn(".dock button", "Reis aanpassen", 700);
    await fill(".dialog label:nth-of-type(1) input", "campus");
    await clickOn(".dialog button", "Zoeken", 900);
    expect((await count(".dialog .choice")) === 2, "geen keuze uit twee plaatsen");
    await clickOn(".dialog .choice", "Campus Zuid", 400);
    await clickOn(".dialog button", "Bewaren", 1200);
    expect((await count(".dialog")) === 0, "het venster bleef open: " + (await b.ev(`document.querySelector(".dialog .problem")?.textContent`)));
    expect((await count(".card.travel .trip-times")) === 1, "na bewaren geen reis");
    await clickOn(".dock button", "Reis aanpassen", 700);
    await fill(".dialog label:nth-of-type(2) input", "nergens");
    await clickOn(".dialog button", "Zoeken", 900);
    expect(await has(".dialog .problem", "Niets gevonden"), "geen foutzin als er niets gevonden is");
    await key("Escape", 27);
    await sleep(500);
    expect((await count(".dialog")) === 0, "Escape sloot het venster niet");
  });

  await step("Feed: een nieuwe toevoegen en weer verwijderen", async () => {
    await clickOn("button", "Kaart toevoegen", 700);
    await clickOn(".menu button", "Feed", 900);
    await fill(".dialog label:nth-of-type(1) input", "https://blog.example.com");
    await clickOn(".dialog button", "Bewaren", 1200);
    expect((await count(".card.feed")) === 2, "geen tweede feedkaart");
    await b.ev(`[...document.querySelectorAll(".card.feed")].find((x) => x.textContent.includes("blog.example.com")).click()`);
    await sleep(400);
    await clickOn(".dock button", "Feed verwijderen", 900);
    expect((await count(".card.feed")) === 1, "feed niet verwijderd");
    await clickOn("button", "Klaar", 600);
  });

  await step("Toetsenbord: elke knop en elk veld heeft een naam, Tab blijft op zichtbare plekken", async () => {
    const unnamed = await b.ev(`[...document.querySelectorAll("button, input, select, textarea, [role=button]")].filter((x) => x.offsetParent !== null && !x.closest("[inert]") && ![x.textContent, x.title, x.getAttribute("aria-label"), x.getAttribute("placeholder"), x.closest("label")?.textContent].some((t) => (t ?? "").trim())).map((x) => x.outerHTML.slice(0, 80))`);
    expect(unnamed.length === 0, "zonder naam: " + unnamed.join(" | "));
    await b.ev(`document.activeElement?.blur()`);
    const lost = [];
    for (let i = 0; i < 40; i++) {
      await key("Tab", 9);
      const where = await b.ev(`(() => { const el = document.activeElement; if (!el || el === document.body) return "body"; const r = el.getBoundingClientRect(); const hidden = getComputedStyle(el).visibility === "hidden" || r.width === 0 || r.height === 0; return hidden ? el.outerHTML.slice(0, 80) : ""; })()`);
      if (where) lost.push(where);
    }
    expect(lost.filter((x) => x !== "body").length === 0, "Tab kwam op iets onzichtbaars: " + lost.join(" | "));
  });

  await step("Foto als achtergrond: vaste vervaagde foto, geen live blur", async () => {
    await b.go(URL + "&photo=clear");
    await sleep(1500);
    const info = await b.ev(`(() => { const app = document.querySelector(".app"); const cs = getComputedStyle(app); return { filter: cs.backdropFilter || cs.webkitBackdropFilter || "none", live: app.classList.contains("live-blur"), wall: !!document.querySelector(".wallpaper") }; })()`);
    expect(info.filter === "none" && !info.live, "er staat nog een live blur op .app: " + JSON.stringify(info));
  });

  await step("Proef: de foto beweegt mee met de muis, alleen als de schakelaar aan staat", async () => {
    const wall = `document.querySelector(".wallpaper").style.transform`;
    const move = async (x, y) => {
      await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
      await sleep(250);
    };
    await move(40, 40);
    expect((await b.ev(wall)) === "", "de foto beweegt terwijl de proef uit staat");
    await clickOn(".sidebar button, nav button, aside button", "Instellingen", 900);
    await clickOn(".settings button", "Weergave", 600);
    await clickOn(".settings label.row", "Foto beweegt mee", 500);
    await clickOn("button", "Terug", 900);
    await move(40, 40);
    await move(60, 50);
    const moved = await b.ev(wall);
    expect(moved.startsWith("translate3d(") && !moved.includes("(0px, 0px"), "de foto beweegt niet mee: " + moved);
    expect(await b.ev(`document.querySelector(".wallpaper").classList.contains("moving")`), "de foto steekt niet buiten het venster");
    // Uitzetten: de foto staat weer stil op zijn plek, en de keuze is weg uit de opslag.
    await clickOn(".sidebar button, nav button, aside button", "Instellingen", 900);
    await clickOn(".settings label.row", "Foto beweegt mee", 500);
    await clickOn("button", "Terug", 900);
    await move(200, 200);
    expect((await b.ev(wall)) === "", "de foto beweegt nog na het uitzetten");
    expect((await b.ev(`localStorage.getItem("onefold-bg-move")`)) === null, "de keuze bleef in de opslag staan");
  });

  await step("Fotokaart: het min-knopje wordt niet afgesneden", async () => {
    await b.ev(`document.querySelector("button.pencil").click()`);
    await sleep(1200);
    const info = await b.ev(`(() => { const card = document.querySelector(".card.photo"); if (!card) return null; const remove = card.querySelector(".remove"); const c = card.getBoundingClientRect(); const r = remove.getBoundingClientRect(); return { overflow: getComputedStyle(card).overflow, outside: r.left < c.left && r.top < c.top, radius: getComputedStyle(card.querySelector(".photo")).borderTopLeftRadius }; })()`);
    expect(info, "geen fotokaart in de demo met foto");
    expect(info.overflow === "visible" && info.outside, "de kaart snijdt het knopje nog af: " + JSON.stringify(info));
    expect(info.radius !== "0px", "de foto heeft geen ronde hoek meer: " + JSON.stringify(info));
    await clickOn("button", "Klaar", 600);
  });
} finally {
  await b.close();
}
// Edge heeft even nodig om zijn profiel los te laten. Lukt het wissen niet, dan is dat geen ramp.
await sleep(500);
try {
  rmSync(profile, { recursive: true, force: true });
} catch {}
console.log(failed === 0 ? "ALLES OK" : `${failed} FOUT`);
process.exit(failed === 0 ? 0 : 1);
