// Probeert de hoofdzaken in de echte app (Rust en WebView samen), via de inspectiepoort:
// een activiteit met notitie en sjabloon, slepen in de maand naar een andere week, slepen naar
// een uur, langer trekken, en daarna opruimen.
//
// Start de app daarvoor vanuit Claude (Git Bash), nooit via de Verkenner. Vanuit Claude gebruikt
// ze de aparte testdatabase in de verborgen MSIX-map, en dus niet de echte gegevens:
//   WEBVIEW2_USER_DATA_FOLDER="<lege map>" WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9335" "$LOCALAPPDATA/Onefold/hub-app.exe"
// De eigen browsermap is nodig: zonder botst de testkopie met de app die al open staat.
// Daarna: node scripts/check-app.mjs 9335, en de testkopie stoppen op haar eigen proces-id.
const PORT = process.argv[2] ?? "9334";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let list;
for (let i = 0; i < 120; i++) {
  try {
    list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
    if (list.some((p) => p.type === "page")) break;
  } catch {}
  await sleep(500);
}
const ws = new WebSocket(list.find((p) => p.type === "page").webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
await new Promise((r) => (ws.onopen = r));
const ev = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "fout");
  return r.result?.result?.value;
};
const mouse = (type, x, y, extra = {}) => send("Input.dispatchMouseEvent", { type, x, y, pointerType: "mouse", ...extra });
const q = (v) => JSON.stringify(v);
const pick = (sel, text) =>
  `[...document.querySelectorAll(${q(sel)})].find((x) => [x.textContent, x.title, x.getAttribute("aria-label")].some((t) => (t ?? "").includes(${q(text)})))`;
const has = (sel, text) => ev(`!!${pick(sel, text)}`);
const count = (sel) => ev(`document.querySelectorAll(${q(sel)}).length`);
const clickOn = async (sel, text, wait = 900) => {
  if (!(await ev(`(() => { const el = ${pick(sel, text)}; if (!el) return false; el.click(); return true; })()`))) throw new Error(`niet gevonden: ${sel} "${text}"`);
  await sleep(wait);
};
const fill = (sel, value) =>
  ev(`(() => { const el = document.querySelector(${q(sel)}); if (!el) throw new Error("geen veld ${sel}"); el.focus(); el.value = ${q(value)}; el.dispatchEvent(new Event("input", { bubbles: true })); })()`);
const key = async (name, code) => {
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: name, code: name, windowsVirtualKeyCode: code });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code: name, windowsVirtualKeyCode: code });
};
const dragTo = async (x1, y1, x2, y2) => {
  await mouse("mouseMoved", x1, y1);
  await mouse("mousePressed", x1, y1, { button: "left", buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 10; i++) {
    await mouse("mouseMoved", x1 + ((x2 - x1) * i) / 10, y1 + ((y2 - y1) * i) / 10, { button: "left", buttons: 1 });
    await sleep(30);
  }
  await sleep(150);
  await mouse("mouseReleased", x2, y2, { button: "left", buttons: 0, clickCount: 1 });
  await sleep(1200);
};
let failed = 0;
const expect = (ok, what) => { if (!ok) throw new Error(what); };
const problem = () => ev(`document.querySelector(".problem")?.textContent ?? ""`);
const step = async (name, fn) => {
  try {
    await fn();
    console.log("ok   ", name);
  } catch (e) {
    failed++;
    console.log("FOUT ", name, "->", String(e.message ?? e).slice(0, 300));
    await key("Escape", 27); await sleep(500); await key("Escape", 27); await sleep(500);
  }
  const seen = await ev(`(() => { const e = window.__errs ?? []; window.__errs = []; return e; })()`);
  if (seen.length) { failed++; console.log("   CONSOLE:", seen.join(" || ").slice(0, 400)); }
};
const NAME = "Onefold test " + String(Date.now()).slice(-5);
const lineDay = (title) =>
  ev(`(() => { const days = [...document.querySelectorAll(".month .day")]; const index = days.findIndex((d) => [...d.querySelectorAll(".line .title")].some((t) => t.textContent === ${q(title)})); if (index < 0) return null; const line = [...days[index].querySelectorAll(".line")].find((l) => l.querySelector(".title").textContent === ${q(title)}); const r = line.getBoundingClientRect(); return { index, x: r.x + 24, y: r.y + r.height / 2, number: days[index].querySelector(".number").textContent, total: days.length }; })()`);

try {
  await ev(`(() => { window.__errs = []; window.addEventListener("error", (e) => window.__errs.push(String(e.message))); window.addEventListener("unhandledrejection", (e) => window.__errs.push("rejection: " + String(e.reason))); const ce = console.error; console.error = (...a) => { window.__errs.push(a.map(String).join(" ").slice(0, 300)); ce(...a); }; })()`);
  for (let i = 0; i < 60; i++) { if (await ev(`!!document.querySelector(".sidebar")`).catch(() => false)) break; await sleep(500); }
  console.log("versie en plaats:", await ev(`document.title + " | " + location.href + " | tauri: " + ("__TAURI_INTERNALS__" in window)`));
  console.log("zijbalk:", await ev(`[...document.querySelectorAll(".sidebar button")].slice(0, 3).map((x) => x.textContent.trim()).join(" | ")`));
  if (await count(".welcome, .welcome-screen")) console.log("welkomstscherm staat open");

  await step("De zijbalk zegt Home", async () => {
    expect(await has(".sidebar button", "Home"), "geen Home");
  });

  await step("Nieuwe activiteit zonder uur, met notitie en Bewaar als sjabloon", async () => {
    await clickOn(".sidebar button", "Agenda", 1500);
    await clickOn("button", "Activiteit toevoegen", 1000);
    await fill(".dialog input[placeholder^='Bv.']", NAME);
    await fill(".dialog textarea", "Testnotitie");
    await ev(`${pick(".dialog label.check", "Bewaar als sjabloon")}.querySelector("input").click()`);
    await sleep(300);
    await clickOn(".dialog button[type=submit]", "Toevoegen", 1800);
    expect(!(await count(".dialog")), "venster bleef open: " + (await problem()));
    expect(await has(".chip", NAME), "activiteit staat niet bovenaan de dag");
  });

  await step("Notitie staat in de kaart, aanpassen en bewaren", async () => {
    await clickOn(".chip", NAME, 1000);
    expect((await ev(`document.querySelector(".popover textarea")?.value`)) === "Testnotitie", "notitie niet in de kaart");
    await fill(".popover textarea", "Testnotitie, aangevuld");
    await key("Escape", 27);
    await sleep(1500);
    await clickOn(".chip", NAME, 1000);
    expect((await ev(`document.querySelector(".popover textarea")?.value`)) === "Testnotitie, aangevuld", "aangepaste notitie niet bewaard");
    await key("Escape", 27);
    await sleep(800);
  });

  await step("Het sjabloon bestaat", async () => {
    await clickOn("button", "Activiteit toevoegen", 1000);
    const direct = await has(".dialog .chip", NAME);
    if (!direct) {
      await clickOn(".dialog .chip", "Meer", 600);
      expect(await has(".dialog .menu button", NAME), "sjabloon niet gevonden");
    }
    await key("Escape", 27); await sleep(500); await key("Escape", 27); await sleep(700);
    await ev(`${pick(".dialog button", "Annuleren")}?.click()`);
    await sleep(700);
  });

  let moved = null;
  await step("Maand: de activiteit naar een andere week slepen", async () => {
    await clickOn(".seg button", "Maand", 1800);
    const from = await lineDay(NAME);
    expect(from, "de activiteit staat niet zichtbaar in de maand (te veel regels op die dag?)");
    // Negen dagen verder is altijd een andere week. Past dat niet meer in de maand, dan negen terug.
    const target = from.index + 9 < from.total ? from.index + 9 : from.index - 9;
    const to = await ev(`(() => { const r = document.querySelectorAll(".month .day")[${target}].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height - 10 }; })()`);
    await dragTo(from.x, from.y, to.x, to.y);
    const now = await lineDay(NAME);
    expect(now && now.index === target, `staat op vakje ${now?.index}, verwacht ${target} (was ${from.index})`);
    moved = target;
    console.log(`      van dag ${from.number} naar dag ${now.number}`);
  });

  await step("Na opnieuw laden staat alles er nog (echt bewaard)", async () => {
    await ev(`location.reload()`);
    await sleep(4000);
    for (let i = 0; i < 40; i++) { if (await ev(`!!document.querySelector(".sidebar")`).catch(() => false)) break; await sleep(500); }
    await clickOn(".sidebar button", "Agenda", 1500);
    await clickOn(".seg button", "Maand", 1800);
    const now = await lineDay(NAME);
    expect(now && now.index === moved, `na herladen op vakje ${now?.index}, verwacht ${moved}`);
  });

  await step("Notitie is mee verhuisd", async () => {
    const now = await lineDay(NAME);
    await ev(`document.querySelectorAll(".month .day")[${now.index}].click()`);
    await sleep(2200);
    await clickOn(".chip", NAME, 1000);
    expect((await ev(`document.querySelector(".popover textarea")?.value`)) === "Testnotitie, aangevuld", "notitie weg na het slepen");
    await key("Escape", 27);
    await sleep(700);
  });

  await step("Week: de activiteit naar een uur slepen en langer trekken", async () => {
    const chip = await ev(`(() => { const el = ${pick(".chip.movable", NAME)}; const r = el.getBoundingClientRect(); const col = [...document.querySelectorAll(".top-cell")].indexOf(el.closest(".top-cell")); const c = document.querySelectorAll(".column")[col].getBoundingClientRect(); const s = document.querySelector(".scroll").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, cx: c.x + c.width / 2, cy: s.y + s.height / 2 }; })()`);
    await dragTo(chip.x, chip.y, chip.cx, chip.cy);
    const label = await ev(`${pick(".block", NAME)}?.title ?? ""`);
    expect(label.includes(" - "), "geen blok met uren: " + label);
    const r = await ev(`(() => { const b = ${pick(".block", NAME)}.getBoundingClientRect(); return { cx: b.x + b.width / 2, bottom: b.y + b.height }; })()`);
    await dragTo(r.cx, r.bottom - 2, r.cx, r.bottom + 40);
    const longer = await ev(`${pick(".block", NAME)}?.title ?? ""`);
    expect(longer !== label, "blok niet langer: " + longer);
    console.log(`      ${label.replace(NAME + ", ", "")} werd ${longer.replace(NAME + ", ", "")}`);
  });

  await step("Opruimen: activiteit naar de prullenbak, sjabloon verwijderen", async () => {
    await clickOn(".block", NAME, 1000);
    await ev(`document.querySelector(".popover button[aria-label*='rullenbak'], .popover button[title*='rullenbak'], .popover button[aria-label*='erwijder'], .popover button[title*='erwijder']").click()`);
    await sleep(1500);
    expect(!(await has(".block", NAME)), "activiteit staat er nog");
    await clickOn(".sidebar button", "Instellingen", 1500);
    await clickOn("button", "Sjablonen", 900);
    await clickOn(".row.link", NAME, 1000);
    await clickOn(".dialog button", "Verwijderen", 700);
    await clickOn(".dialog button.danger, .dialog .btn.danger", "erwijder", 1500);
    expect(!(await has(".row.link", NAME)), "sjabloon staat er nog");
    await clickOn("button", "Terug", 1200);
  });
} finally {
  ws.close();
}
console.log(failed === 0 ? "ALLES OK" : `${failed} FOUT`);
process.exit(0);
