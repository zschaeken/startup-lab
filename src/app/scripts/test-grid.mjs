// Proeven voor het raster van Start en de kleur uit een logo. Draaien met: npm run test
// Node leest de TypeScript-bestanden zelf (types worden weggelaten), er is geen pakket nodig.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fitColumns, firstFree, moveCard, overlaps, placeAll, resizeCard, rowsUsed, trimRows } from "../src/lib/grid.ts";
import { dominantColor, textOn } from "../src/lib/tone.ts";
import { ago, mixSources, newsSlot, pickNews } from "../src/lib/news.ts";
import {
  MAX_TASKS,
  addTask,
  barHeight,
  busiest,
  busyDays,
  carryOver,
  daysUntil,
  earned,
  euroText,
  hoursData,
  hoursText,
  limitShare,
  openBefore,
  parseCountdowns,
  parseHourLimit,
  parseTasks,
  parseWage,
  removeTask,
  rollIndex,
  shiftDate,
  tasksJson,
  toggleTask,
  untilText,
  upcoming,
} from "../src/lib/cards.ts";

const card = (id, x, y, w, h) => ({ id, x, y, w, h });
const noOverlap = (cards) => cards.every((a, i) => cards.every((b, j) => i === j || !overlaps(a, b)));
const find = (cards, id) => cards.find((entry) => entry.id === id);

test("placeAll vult rij per rij, zoals de oude indeling", () => {
  const placed = placeAll([{ id: "a", w: 4, h: 2 }, { id: "b", w: 4, h: 1 }, { id: "c", w: 4, h: 1 }, { id: "d", w: 2, h: 1 }], 12);
  assert.deepEqual(placed.map(({ x, y }) => [x, y]), [[0, 0], [4, 0], [8, 0], [4, 1]]);
});

test("firstFree gaat onder de laatste kaart als er nergens plaats is", () => {
  assert.deepEqual(firstFree([card("a", 0, 0, 12, 2)], 4, 1, 12), { x: 0, y: 2 });
});

test("twee even grote kaarten wisselen van plek", () => {
  const moved = moveCard([card("a", 0, 0, 2, 1), card("b", 2, 0, 2, 1)], "a", 2, 0, 12);
  assert.deepEqual([find(moved, "a").x, find(moved, "b").x], [2, 0]);
});

test("een kaart onder een andere zetten kan, ook als ernaast plaats is", () => {
  const moved = moveCard([card("github", 0, 0, 2, 1), card("canvas", 2, 0, 2, 1)], "canvas", 0, 1, 12);
  assert.deepEqual([find(moved, "canvas").x, find(moved, "canvas").y], [0, 1]);
  assert.deepEqual([find(moved, "github").x, find(moved, "github").y], [0, 0]);
});

test("wat in de weg ligt schuift naar beneden, en niets overlapt", () => {
  const cards = [card("big", 0, 0, 4, 2), card("a", 4, 0, 2, 1), card("b", 4, 1, 4, 2), card("c", 4, 3, 2, 1)];
  const moved = moveCard(cards, "big", 3, 0, 12);
  assert.ok(noOverlap(moved));
  assert.deepEqual([find(moved, "big").x, find(moved, "big").y], [3, 0]);
});

test("een kaart kan niet buiten het raster", () => {
  const moved = moveCard([card("a", 0, 0, 4, 2)], "a", 20, -3, 12);
  assert.deepEqual([find(moved, "a").x, find(moved, "a").y], [8, 0]);
});

test("groter maken duwt de buren weg", () => {
  const sized = resizeCard([card("a", 0, 0, 2, 1), card("b", 2, 0, 2, 1), card("c", 0, 1, 2, 1)], "a", 4, 2, 12);
  assert.ok(noOverlap(sized));
  assert.deepEqual([find(sized, "a").w, find(sized, "a").h], [4, 2]);
});

test("een smaller venster schuift alles binnen beeld, een breder laat alles staan", () => {
  const cards = [card("a", 0, 0, 4, 2), card("b", 4, 0, 4, 2), card("c", 8, 0, 4, 2)];
  assert.equal(fitColumns(cards, 16), cards);
  const narrow = fitColumns(cards, 8);
  assert.ok(noOverlap(narrow));
  assert.ok(narrow.every((entry) => entry.x + entry.w <= 8));
  assert.equal(rowsUsed(narrow), 4);
});

test("lege rijen verdwijnen", () => {
  const trimmed = trimRows([card("a", 0, 1, 2, 1), card("b", 0, 4, 2, 2)]);
  assert.deepEqual(trimmed.map((entry) => entry.y), [0, 1]);
});

const pixels = (...colors) => colors.flatMap(([r, g, b, a = 255, count = 1]) => Array(count).fill([r, g, b, a]).flat());

test("de kleur van een logo: de kleurige pixels winnen van wit en grijs", () => {
  const color = dominantColor(pixels([255, 255, 255, 255, 50], [0, 120, 255, 255, 20], [120, 120, 120, 255, 5]));
  assert.equal(color, "#0078ff");
});

test("een zwart-wit logo geeft een donkere kleur, een leeg logo niets", () => {
  assert.equal(dominantColor(pixels([20, 20, 22, 255, 30], [255, 255, 255, 255, 30])), "#141416");
  assert.equal(dominantColor(pixels([0, 0, 0, 0, 10])), null);
});

test("tekst op een kleur is wit of donker, wat het best leest", () => {
  assert.equal(textOn("#141416"), "#ffffff");
  assert.equal(textOn("#ff9500"), "#1c1c1e");
  assert.equal(textOn("#5856d6"), "#ffffff");
});

// ---- Nieuws ----
const story = (source, hour, extra = {}) => ({
  link: `https://${source}.example.com/${hour}`,
  source,
  topic: "AI",
  title: `${source} ${hour}`,
  summary: "",
  image: null,
  published: `2026-12-09T${String(hour).padStart(2, "0")}:00:00Z`,
  minutes: null,
  deep: false,
  ...extra,
});

test("mixSources wisselt de bronnen af, de nieuwste eerst", () => {
  const mixed = mixSources([story("a", 10), story("a", 9), story("a", 8), story("b", 7), story("c", 11)]);
  assert.deepEqual(mixed.map((item) => item.title), ["c 11", "a 10", "b 7", "a 9", "a 8"]);
  assert.deepEqual(mixSources([]), []);
});

test("pickNews licht een lang stuk met beeld uit en wisselt per blok", () => {
  const long = { deep: true, image: "https://img.example.com/x.jpg" };
  const items = [story("a", 10, long), story("b", 9, long), story("c", 8, long), story("d", 7, { deep: true }), story("e", 12), story("f", 11), story("g", 6)];
  const first = pickNews(items, 0, 2);
  const second = pickNews(items, 1, 2);
  assert.equal(first.lead.title, "a 10");
  assert.equal(second.lead.title, "b 9");
  assert.equal(first.leads, 3, "het lange stuk zonder beeld doet niet mee zolang er drie met beeld zijn");
  assert.deepEqual(first.shorts.map((item) => item.title), ["e 12", "f 11"]);
  assert.deepEqual(second.shorts.map((item) => item.title), ["g 6", "e 12"]);
  assert.equal(pickNews(items, 3, 2).lead.title, "a 10", "na het laatste begint het opnieuw");
  assert.equal(pickNews(items, -1, 2).lead.title, "c 8");
});

test("pickNews kiest een stuk met beeld als een zoekwoord er geen geeft", () => {
  // Een zoekwoord (Google Nieuws) geeft nooit een beeld. De feed met foto's die erbij komt wel.
  const photo = { image: "https://img.example.com/x.jpg" };
  const items = [story("zoek", 12), story("zoek", 11), story("zoek", 10), story("foto", 9, photo), story("foto", 8, photo), story("foto", 7, photo)];
  const pick = pickNews(items, 0, 2);
  assert.equal(pick.lead.title, "foto 9", "het nieuwste stuk met een beeld, niet het nieuwste stuk");
  assert.equal(pick.leads, 3);
  assert.ok(pick.shorts.every((item) => item !== pick.lead));
  // Twee stukken met beeld is te weinig om alleen daaruit te kiezen: dan gewoon alles.
  assert.equal(pickNews(items.slice(0, 5), 0, 2).lead.title, "zoek 12");
});

test("pickNews werkt ook met weinig of geen nieuws", () => {
  assert.deepEqual(pickNews([], 5, 2), { lead: null, shorts: [], leads: 0 });
  const only = pickNews([story("a", 10)], 7, 2);
  assert.equal(only.lead.title, "a 10");
  assert.deepEqual(only.shorts, []);
  // Geen korte berichten: dan vullen lange stukken de lijst, nooit het uitgelichte zelf.
  const deepOnly = pickNews([story("a", 10, { deep: true }), story("b", 9, { deep: true })], 0, 2);
  assert.deepEqual(deepOnly.shorts.map((item) => item.title), ["b 9"]);
});

test("newsSlot verspringt om de twee uur en ago zegt hoe oud een stuk is", () => {
  const at = (text) => new Date(text);
  assert.equal(newsSlot(at("2026-12-09T10:00:00Z")), newsSlot(at("2026-12-09T11:59:00Z")));
  assert.equal(newsSlot(at("2026-12-09T12:00:00Z")), newsSlot(at("2026-12-09T10:00:00Z")) + 1);
  const now = at("2026-12-09T12:00:00Z");
  assert.equal(ago("2026-12-09T11:59:40Z", now), "zonet");
  assert.equal(ago("2026-12-09T11:48:00Z", now), "12 min geleden");
  assert.equal(ago("2026-12-09T09:00:00Z", now), "3 uur geleden");
  assert.equal(ago("2026-12-08T10:00:00Z", now), "gisteren");
  assert.equal(ago("2026-12-05T10:00:00Z", now), "4 dagen geleden");
  assert.equal(ago("geen datum", now), "zonet");
});

// ---- Kleine kaarten ----
const planned = (start, end, extra = {}) => ({ start_minute: start, end_minute: end, is_deadline: false, cancelled: false, yielded: false, ...extra });
const weekOf = (days) => ({
  days: days.map((timed, index) => ({ date: `2026-12-${String(7 + index).padStart(2, "0")}`, is_today: index === 2, top: [], timed })),
});

test("busyDays telt overlap een keer en laat een leeg weekend weg", () => {
  const week = weekOf([
    [planned(480, 600), planned(540, 660)], // 8-10 en 9-11: samen 3 uur
    [planned(480, 600), planned(600, 720, { cancelled: true }), planned(780, 840, { yielded: true })],
    [planned(600, 600, { is_deadline: true })],
    [],
    [planned(480, 1020)],
    [],
    [],
  ]);
  const days = busyDays(week);
  assert.equal(days.length, 5, "weekend zonder iets valt weg");
  assert.deepEqual(days.map((day) => day.minutes), [180, 120, 0, 0, 540]);
  assert.equal(days[2].deadlines, 1);
  assert.equal(busiest(days).date, "2026-12-11");
  assert.equal(barHeight(days[4], days), 1, "de drukste dag is een volle balk als hij langer is dan 8 uur");
  assert.equal(barHeight(days[0], days), 180 / 540);
  assert.deepEqual(busyDays(undefined), []);
  assert.equal(busiest(busyDays(weekOf([[], [], [], [], [], [], []]))), null);
});

test("busyDays toont het weekend als er dan iets staat", () => {
  const week = weekOf([[], [], [], [], [], [planned(600, 720)], []]);
  assert.equal(busyDays(week).length, 7);
  assert.equal(barHeight(busyDays(week)[5], busyDays(week)), 120 / 480, "een rustige week vult de balk niet");
});

test("hoursText schrijft minuten als uren", () => {
  assert.equal(hoursText(0), "0 min");
  assert.equal(hoursText(45), "45 min");
  assert.equal(hoursText(420), "7 u");
  assert.equal(hoursText(455), "7 u 35");
  assert.equal(hoursText(425), "7 u 05");
});

test("aftellen: alleen wat nog komt, de dichtste dag eerst", () => {
  const list = parseCountdowns(
    JSON.stringify([
      { title: "Kerstvakantie", date: "2026-12-19" },
      { title: " Examen Data Science ", date: "2026-12-14" },
      { title: "Voorbij", date: "2026-12-01" },
      { title: "", date: "2026-12-20" },
      { title: "Fout", date: "volgende week" },
      "geen object",
    ]),
  );
  assert.deepEqual(list.map((entry) => entry.title), ["Kerstvakantie", "Examen Data Science", "Voorbij"]);
  const next = upcoming(list, "2026-12-09");
  assert.deepEqual(next.map((entry) => [entry.title, entry.days]), [["Examen Data Science", 5], ["Kerstvakantie", 10]]);
  assert.equal(daysUntil("2027-01-01", "2026-12-31"), 1);
  assert.equal(daysUntil("2026-03-30", "2026-03-28"), 2, "ook over het zomeruur heen");
  assert.deepEqual([untilText(0), untilText(1), untilText(12)], ["vandaag", "morgen", "over 12 dagen"]);
  assert.deepEqual(parseCountdowns("kapot"), []);
  assert.deepEqual(parseCountdowns(null), []);
  assert.equal(parseCountdowns(JSON.stringify(Array(9).fill({ title: "x", date: "2026-12-10" }))).length, 4);
});

test("werkuren: de limiet en het deel dat op is", () => {
  assert.equal(parseHourLimit(null), 650);
  assert.equal(parseHourLimit(JSON.stringify({ limit: 475 })), 475);
  assert.equal(parseHourLimit(JSON.stringify({ limit: null })), null, "de gebruiker wil geen limiet");
  assert.equal(parseHourLimit(JSON.stringify({ limit: -3 })), 650);
  assert.equal(parseHourLimit("kapot"), 650);
  const work = { week_done: 0, week_planned: 0, month_done: 0, month_planned: 0, year_done: 325 * 60, year_planned: 65 * 60 };
  assert.deepEqual(limitShare(work, 650), { done: 0.5, planned: 0.1 });
  assert.deepEqual(limitShare({ ...work, year_done: 700 * 60 }, 650), { done: 1, planned: 0 });
});

test("de fotorol schuift elk kwartier een foto op", () => {
  const at = (text) => new Date(text);
  const first = rollIndex(at("2026-12-09T10:00:00Z"), 0, 3);
  assert.equal(rollIndex(at("2026-12-09T10:14:00Z"), 0, 3), first);
  assert.equal(rollIndex(at("2026-12-09T10:15:00Z"), 0, 3), (first + 1) % 3);
  assert.equal(rollIndex(at("2026-12-09T10:00:00Z"), -1, 3), (first + 2) % 3);
  assert.equal(rollIndex(at("2026-12-09T10:00:00Z"), 5, 0), 0);
});

// ---- Werkuren: uurloon ----

test("het uurloon en de limiet staan samen in een tekst", () => {
  const saved = hoursData(475, 14.5);
  assert.equal(parseHourLimit(saved), 475);
  assert.equal(parseWage(saved), 14.5);
  assert.equal(parseHourLimit(hoursData(null, 12)), null);
});

test("geen of een onmogelijk uurloon geeft geen schatting", () => {
  assert.equal(parseWage(null), null);
  assert.equal(parseWage(JSON.stringify({ limit: 650 })), null);
  assert.equal(parseWage(JSON.stringify({ wage: -3 })), null);
  assert.equal(parseWage(JSON.stringify({ wage: 5000 })), null);
  assert.equal(parseWage("kapot"), null);
});

test("verdiend is uren maal uurloon, in hele euro", () => {
  assert.equal(earned(90, 14), 21);
  assert.equal(earned(0, 14), 0);
  assert.equal(euroText(431), "€ 431");
  assert.equal(euroText(1250), "€ 1.250");
});

// ---- Takenlijst ----

test("een taak komt onderaan de lijst van haar dag", () => {
  let lists = addTask({}, "2026-12-11", "  Verslag nalezen  ");
  lists = addTask(lists, "2026-12-11", "Boek terugbrengen");
  assert.deepEqual(lists["2026-12-11"], [
    { text: "Verslag nalezen", done: false },
    { text: "Boek terugbrengen", done: false },
  ]);
});

test("een lege taak of een volle lijst verandert niets", () => {
  const lists = { "2026-12-11": Array.from({ length: MAX_TASKS }, (_, index) => ({ text: `taak ${index}`, done: false })) };
  assert.equal(addTask(lists, "2026-12-11", "nog een"), lists);
  assert.equal(addTask(lists, "2026-12-12", "   "), lists);
});

test("afvinken en weghalen raken alleen die ene taak", () => {
  const lists = { "2026-12-10": [{ text: "a", done: false }, { text: "b", done: false }] };
  const ticked = toggleTask(lists, "2026-12-10", 1);
  assert.deepEqual(ticked["2026-12-10"].map((task) => task.done), [false, true]);
  assert.deepEqual(toggleTask(ticked, "2026-12-10", 1), lists);
  assert.deepEqual(removeTask(lists, "2026-12-10", 0)["2026-12-10"], [{ text: "b", done: false }]);
  assert.equal(toggleTask(lists, "2026-12-10", 7), lists);
});

test("shiftDate gaat over een maand en een jaar heen", () => {
  assert.equal(shiftDate("2026-12-31", 1), "2027-01-01");
  assert.equal(shiftDate("2026-03-01", -1), "2026-02-28");
  assert.equal(shiftDate("2026-12-11", 0), "2026-12-11");
});

test("wat bewaard is komt er hetzelfde weer uit, zonder lege of kapotte dagen", () => {
  const lists = { "2026-12-10": [{ text: "a", done: true }], "2026-12-11": [] };
  const json = tasksJson(lists, "2026-12-11");
  assert.deepEqual(parseTasks(json), { "2026-12-10": [{ text: "a", done: true }] });
  assert.deepEqual(parseTasks("kapot"), {});
  assert.deepEqual(parseTasks(JSON.stringify({ days: { gisteren: [{ text: "a" }], "2026-12-11": [{ text: "" }, 4, { text: "b" }] } })), {
    "2026-12-11": [{ text: "b", done: false }],
  });
});

test("lijsten ouder dan zestig dagen vallen weg bij het bewaren", () => {
  const lists = { "2026-09-01": [{ text: "oud", done: false }], "2026-12-01": [{ text: "nieuw", done: false }] };
  assert.deepEqual(Object.keys(parseTasks(tasksJson(lists, "2026-12-11"))), ["2026-12-01"]);
});

test("te veel tekst: de oudste dagen vallen eerst weg", () => {
  const long = "x".repeat(120);
  const lists = {};
  for (let day = 0; day < 40; day++) {
    lists[shiftDate("2026-12-11", -day)] = Array.from({ length: 10 }, () => ({ text: long, done: false }));
  }
  const json = tasksJson(lists, "2026-12-11");
  assert.ok(new TextEncoder().encode(json).length <= 18_000);
  const kept = Object.keys(parseTasks(json));
  assert.ok(kept.includes("2026-12-11"));
  assert.ok(!kept.includes(shiftDate("2026-12-11", -39)));
});

test("openBefore vindt de laatste dag met iets open, en carryOver verhuist het naar vandaag", () => {
  const lists = {
    "2026-12-08": [{ text: "heel oud", done: false }],
    "2026-12-10": [{ text: "klaar", done: true }, { text: "open", done: false }],
    "2026-12-11": [{ text: "vandaag", done: false }],
  };
  assert.deepEqual(openBefore(lists, "2026-12-11"), { date: "2026-12-10", count: 1 });
  const moved = carryOver(lists, "2026-12-10", "2026-12-11");
  assert.deepEqual(moved["2026-12-10"], [{ text: "klaar", done: true }]);
  assert.deepEqual(moved["2026-12-11"].map((task) => task.text), ["vandaag", "open"]);
  assert.deepEqual(openBefore(moved, "2026-12-11"), { date: "2026-12-08", count: 1 });
  assert.equal(openBefore({ "2026-12-11": [{ text: "x", done: false }] }, "2026-12-11"), null);
});

// ---- Snel toevoegen (lib/quickadd.ts) ----
import { parseQuickAdd, quickText, readTime } from "../src/lib/quickadd.ts";

// Maandag 14 december 2026.
const TODAY = "2026-12-14";
const TEMPLATES = [
  { id: 1, name: "Werk", kind: "work", start_time: "09:00", end_time: "17:00" },
  { id: 2, name: "Training", kind: "training", start_time: null, end_time: null },
  { id: 3, name: "Match", kind: "match", start_time: null, end_time: null },
  { id: 4, name: "Werk Delhaize", kind: "work", start_time: null, end_time: null },
];
const quick = (text) => parseQuickAdd(text, TODAY, TEMPLATES);

test("uren lezen: 9, 9u, 9h, 9:30, 9.30 en 09u30", () => {
  assert.deepEqual(["9", "9u", "9h", "9:30", "9.30", "09u30"].map(readTime), [540, 540, 540, 570, 570, 570]);
  assert.equal(readTime("24"), null);
  assert.equal(readTime("9:75"), null);
  assert.equal(readTime("werk"), null);
});

test("werk za 9-17 wordt het sjabloon Werk op zaterdag", () => {
  const result = quick("werk za 9-17");
  assert.equal(result.templateId, 1);
  assert.equal(result.date, "2026-12-19");
  assert.deepEqual([result.start, result.end], ["09:00", "17:00"]);
  assert.equal(result.problem, null);
});

test("vandaag, morgen en overmorgen", () => {
  assert.equal(quick("tandarts vandaag 14u").date, "2026-12-14");
  assert.equal(quick("tandarts morgen 14u").date, "2026-12-15");
  assert.equal(quick("tandarts overmorgen 14u").date, "2026-12-16");
});

test("een dagnaam van vandaag is vandaag, voluit of kort", () => {
  assert.equal(quick("les ma 10u").date, "2026-12-14");
  assert.equal(quick("les zondag 10u").date, "2026-12-20");
  assert.equal(quick("les Donderdag 10u").date, "2026-12-17");
});

test("datums als 14/12, 2-1, 14 dec en 3 januari", () => {
  assert.equal(quick("feest 24/12").date, "2026-12-24");
  // Al voorbij dit jaar: volgend jaar.
  assert.equal(quick("feest 2-1").date, "2027-01-02");
  assert.equal(quick("examen 14 dec 9u").date, "2026-12-14");
  assert.equal(quick("examen 3 januari 9u").date, "2027-01-03");
  assert.equal(quick("feest 24/12/2027").date, "2027-12-24");
  // 31 februari bestaat niet: dan is het geen datum en ook geen activiteit.
  assert.equal(quick("feest 31/2"), null);
});

test("alleen een beginuur duurt een uur", () => {
  const result = quick("training morgen 19u");
  assert.deepEqual([result.start, result.end], ["19:00", "20:00"]);
  assert.equal(result.templateId, 2);
});

test("van 9 tot 17 en 19u-21u", () => {
  assert.deepEqual(["start", "end"].map((key) => quick("werk vr van 9 tot 17")[key]), ["09:00", "17:00"]);
  assert.deepEqual(["start", "end"].map((key) => quick("training morgen 19u-21u")[key]), ["19:00", "21:00"]);
  assert.deepEqual(["start", "end"].map((key) => quick("film za om 20:30")[key]), ["20:30", "21:30"]);
});

test("zonder uur: de uren van het sjabloon, of een hele dag", () => {
  assert.deepEqual(["start", "end"].map((key) => quick("werk za")[key]), ["09:00", "17:00"]);
  assert.deepEqual(["start", "end"].map((key) => quick("verjaardag oma za")[key]), ["", ""]);
});

test("het langste sjabloon wint en de rest is de titel", () => {
  assert.equal(quick("werk delhaize za 8-12").templateId, 4);
  const own = quick("boek terugbrengen morgen");
  assert.equal(own.templateId, null);
  assert.equal(own.title, "boek terugbrengen");
});

test("een match vraagt de tegenstander", () => {
  assert.equal(quick("match zo 14:30 tegen Lierse").opponent, "Lierse");
  assert.match(quick("match zo 14:30").problem, /tegen wie/);
});

test("gewone zoekwoorden zijn geen activiteit", () => {
  assert.equal(quick("canvas"), null);
  assert.equal(quick("examen data science"), null);
  assert.equal(quick("za 9-17"), null);
  assert.equal(quick(""), null);
});

test("de voorbeeldregel noemt naam, dag en uren", () => {
  assert.equal(quickText(quick("werk za 9-17")), "Werk, zaterdag 19 december, 09:00 tot 17:00");
  assert.equal(quickText(quick("verjaardag oma za")), "verjaardag oma, zaterdag 19 december, hele dag");
  assert.equal(quickText(quick("match zo 14:30 tegen Lierse")), "Match tegen Lierse, zondag 20 december, 14:30 tot 15:30");
});

// ---- Zinnenlijst (scripts/sentences.json), gedeeld met de gsm-app ----
import { readFileSync } from "node:fs";
import { hasWhen, tidyWords } from "../src/lib/quickadd.ts";

const SENTENCES = JSON.parse(readFileSync(new URL("./sentences.json", import.meta.url), "utf8"));

test("zinnenlijst: minstens 60 zinnen, en elke zin geeft wat erbij staat", () => {
  assert.ok(SENTENCES.sentences.length >= 60, `maar ${SENTENCES.sentences.length} zinnen`);
  const wrong = [];
  for (const { text, expect } of SENTENCES.sentences) {
    const result = parseQuickAdd(text, SENTENCES.today, SENTENCES.templates);
    if (expect === null) {
      if (result !== null) wrong.push(`"${text}": verwacht niets, kreeg ${JSON.stringify(result)}`);
      continue;
    }
    if (result === null) {
      wrong.push(`"${text}": verwacht een activiteit, kreeg niets`);
      continue;
    }
    for (const [key, value] of Object.entries(expect)) {
      if (result[key] !== value) wrong.push(`"${text}": ${key} is ${JSON.stringify(result[key])}, verwacht ${JSON.stringify(value)}`);
    }
  }
  assert.deepEqual(wrong, []);
});

test("gedicteerde tekst: leestekens weg, 4 PM en 16 uur aan het getal", () => {
  assert.deepEqual(tidyWords("Friday, 4 PM, dentist."), ["Friday", "4pm", "dentist"]);
  assert.deepEqual(tidyWords("om 16 uur tot 18 u"), ["om", "16u", "tot", "18u"]);
  assert.deepEqual(tidyWords("at 9 a.m. sharp"), ["at", "9am", "sharp"]);
  assert.deepEqual(tidyWords("werk 9 - 17"), ["werk", "9-17"]);
});

test("am en pm: 12am is middernacht, 12pm de middag, 16pm bestaat niet", () => {
  assert.deepEqual(["12am", "12pm", "4pm", "4:30pm", "9am"].map(readTime), [0, 720, 960, 990, 540]);
  assert.equal(readTime("16pm"), null);
  assert.equal(readTime("0am"), null);
});

test("hasWhen: de gsm vraagt Wanneer? alleen als er geen dag en geen uur staat", () => {
  assert.equal(hasWhen("movie", TODAY), false);
  assert.equal(hasWhen("movie friday", TODAY), true);
  assert.equal(hasWhen("movie 4pm", TODAY), true);
});

// ---- Gsm: versleuteling, opdrachten en het bevestigingsblad (lib/phone/) ----
import * as phoneCrypto from "../src/lib/phone/crypto.ts";
import { addCommand, checkCommand, checkReceipt, checkSnapshot, localStamp } from "../src/lib/phone/command.ts";
import { isPast, otherReading, sheetDay, sheetHours, sheetName } from "../src/lib/phone/sheet.ts";

const VECTORS = JSON.parse(readFileSync(new URL("./crypto-vectors.json", import.meta.url), "utf8"));
const { fromHex, toHex, fromB64url, toB64url } = phoneCrypto;

test("HKDF-SHA256 geeft de officiële testwaarden van RFC 5869", async () => {
  for (const v of VECTORS.rfc5869) {
    assert.equal(toHex(await phoneCrypto.hkdf(fromHex(v.ikm), fromHex(v.salt), fromHex(v.info), v.length)), v.okm);
  }
});

test("koppelen: id, gsm-token, hash en sleutel zijn dezelfde als in Rust", async () => {
  const pairing = await phoneCrypto.derivePairing(fromB64url(VECTORS.pairing.secret), true);
  assert.equal(pairing.id, VECTORS.pairing.id);
  assert.equal(pairing.phoneToken, VECTORS.pairing.phone_token);
  assert.equal(await phoneCrypto.sha256Hex(pairing.phoneToken), VECTORS.pairing.phone_token_hash);
  assert.equal(toHex(new Uint8Array(await crypto.subtle.exportKey("raw", pairing.key))), VECTORS.pairing.key);
});

test("versleutelen met een vaste nonce geeft exact de blob van Rust, en terug", async () => {
  const { key, id } = await phoneCrypto.derivePairing(fromB64url(VECTORS.pairing.secret));
  const v = VECTORS.seal;
  const blob = await phoneCrypto.seal(key, id, v.kind, v.ref, new TextEncoder().encode(v.plain), fromHex(v.nonce));
  assert.equal(toB64url(blob), v.blob);
  const plain = await phoneCrypto.open(key, id, v.kind, v.ref, fromB64url(v.blob));
  assert.equal(new TextDecoder().decode(plain), v.plain);
});

test("een blob op een andere plaats of met een veranderde byte gaat niet open", async () => {
  const { key, id } = await phoneCrypto.derivePairing(phoneCrypto.randomBytes(32));
  const blob = await phoneCrypto.sealJson(key, id, "cmd", "abc12345", { hello: 1 });
  assert.deepEqual(await phoneCrypto.openJson(key, id, "cmd", "abc12345", blob), { hello: 1 });
  assert.equal(await phoneCrypto.openJson(key, id, "rcp", "abc12345", blob), null);
  assert.equal(await phoneCrypto.openJson(key, id, "cmd", "other123", blob), null);
  assert.equal(await phoneCrypto.openJson(key, "ander-id", "cmd", "abc12345", blob), null);
  const bytes = fromB64url(blob);
  bytes[20] ^= 1;
  assert.equal(await phoneCrypto.openJson(key, id, "cmd", "abc12345", toB64url(bytes)), null);
  // Twee keer hetzelfde versleutelen geeft een andere blob (nieuwe nonce).
  assert.notEqual(await phoneCrypto.sealJson(key, id, "cmd", "abc12345", { hello: 1 }), blob);
});

test("het geheim komt uit een koppellink of uit de 43 tekens, anders niets", () => {
  const text = VECTORS.pairing.secret;
  assert.equal(toB64url(phoneCrypto.secretFromLink(`https://onefold.zschaeken.com/gsm/#k=${text}`)), text);
  assert.equal(toB64url(phoneCrypto.secretFromLink(` ${text} `)), text);
  assert.equal(phoneCrypto.secretFromLink("https://onefold.zschaeken.com/gsm/"), null);
  assert.equal(phoneCrypto.secretFromLink(text.slice(1)), null);
  assert.equal(phoneCrypto.secretFromLink("#k=" + "!".repeat(43)), null);
});

const NOW = new Date(2026, 11, 14, 15, 2, 11);
const command = (text) => addCommand(parseQuickAdd(text, "2026-12-14", SENTENCES.templates), text, "0f6c1c1e-7c0a-4b7e", NOW);

test("opdracht: toevoegen heeft de velden van het plan en is in orde", () => {
  const made = command("wednesday doomsdag movie 16h");
  assert.deepEqual(made.add, { template_id: null, title: "doomsdag movie", date: "2026-12-16", start_time: "16:00", end_time: "17:00", opponent: "" });
  assert.equal(made.made, "2026-12-14T15:02:11");
  assert.equal(localStamp(NOW), "2026-12-14T15:02:11");
  assert.deepEqual(checkCommand(made, NOW), { ok: true, command: made });
  assert.equal(checkCommand(command("werk za 9-17"), NOW).ok, true);
  assert.equal(checkCommand(command("verjaardag oma za"), NOW).ok, true);
});

test("opdracht: wat niet klopt wordt geweigerd met de reden van het plan", () => {
  const good = command("wednesday doomsdag movie 16h");
  const why = (change) => checkCommand({ ...good, ...change }, NOW);
  const add = (change) => why({ add: { ...good.add, ...change } });
  assert.deepEqual(why({ v: 2 }), { ok: false, why: "version" });
  // Een verplaatsing zonder doel is niet te lezen. Een soort die niemand kent: een nieuwere gsm-app.
  assert.deepEqual(why({ kind: "move" }), { ok: false, why: "invalid" });
  assert.deepEqual(why({ kind: "hack" }), { ok: false, why: "version" });
  assert.deepEqual(why({ id: "x" }), { ok: false, why: "invalid" });
  assert.deepEqual(why({ made: "2026-11-01T10:00:00" }), { ok: false, why: "old" });
  assert.deepEqual(add({ date: "2026-02-31" }), { ok: false, why: "invalid" });
  assert.deepEqual(add({ start_time: "18:00", end_time: "17:00" }), { ok: false, why: "invalid" });
  assert.deepEqual(add({ start_time: "25:00", end_time: "26:00" }), { ok: false, why: "invalid" });
  assert.deepEqual(add({ start_time: "16:00", end_time: "" }), { ok: false, why: "invalid" });
  assert.deepEqual(add({ title: "x".repeat(121) }), { ok: false, why: "invalid" });
  assert.deepEqual(add({ title: " " }), { ok: false, why: "invalid" });
  assert.deepEqual(add({ template_id: -1 }), { ok: false, why: "invalid" });
  assert.deepEqual(checkCommand(null, NOW), { ok: false, why: "invalid" });
});

test("ontvangstbewijs en agendakopie: alleen wat klopt komt door", () => {
  assert.deepEqual(checkReceipt({ v: 1, of: "abc", ok: true, keys: ["act:1", 5] }), { v: 1, of: "abc", ok: true, keys: ["act:1"] });
  assert.deepEqual(checkReceipt({ v: 1, of: "abc", ok: false, why: "gone" }), { v: 1, of: "abc", ok: false, why: "gone" });
  assert.equal(checkReceipt({ v: 1, of: "abc", ok: false, why: "boos" }), null);
  const snapshot = checkSnapshot({
    v: 1, version: 3, made: "2026-12-14T15:00:00", kinds: ["add", "fly"],
    templates: [SENTENCES.templates[0], { id: 9, name: "Kapot", kind: "work", start_time: "9u", end_time: null }],
  });
  assert.deepEqual(snapshot.kinds, ["add"]);
  assert.deepEqual(snapshot.templates, [SENTENCES.templates[0]]);
  assert.equal(checkSnapshot({ v: 1, version: "3" }), null);
});

test("bevestigingsblad: naam, dag met jaar, en uren die al voorbij zijn", () => {
  const templates = SENTENCES.templates;
  const at = (text) => parseQuickAdd(text, "2026-12-14", templates);
  assert.equal(sheetName(at("werk za"), templates), "Werk");
  assert.equal(sheetName(at("match zo 14u tegen Lierse"), templates), "Match tegen Lierse");
  assert.equal(sheetDay(at("feest 2-1"), "2026-12-14"), "Zaterdag 2 januari 2027");
  assert.equal(sheetDay(at("feest za"), "2026-12-14"), "Zaterdag 19 december");
  assert.equal(sheetHours(at("gym today 2pm"), NOW), "14:00 tot 15:00 (al voorbij)");
  assert.equal(sheetHours(at("verjaardag oma za"), NOW), "Hele dag");
  assert.equal(isPast(at("gym today 6pm"), NOW), false);
});

test("bevestigingsblad: hoogstens één andere lezing (morgen, of 16:00 voor een los 4)", () => {
  const templates = SENTENCES.templates;
  const other = (text) => otherReading(parseQuickAdd(text, "2026-12-14", templates), text, NOW);
  assert.equal(other("movie wo 4").label, "16:00?");
  assert.deepEqual([other("movie wo 4").quick.start, other("movie wo 4").quick.end], ["16:00", "17:00"]);
  assert.equal(other("gym today 2pm").label, "Morgen");
  assert.equal(other("gym today 2pm").quick.date, "2026-12-15");
  assert.equal(other("movie wo 16u"), null);
  assert.equal(other("movie wo 4pm"), null);
});

// ---- Spaardoel en weekoverzicht ----
import { halfHours, hoursToGo, parseSavings, savedShare, savingsJson } from "../src/lib/cards.ts";
import { weekSentences } from "../src/lib/overview.ts";
import { cardKind, cleanLayout, feedId } from "../src/lib/start.ts";

test("spaardoel: wat bewaard is komt terug, rare waarden worden 0", () => {
  const saved = parseSavings(savingsJson({ name: " Fiets ", goal: 400, saved: 120.555 }));
  assert.deepEqual(saved, { name: "Fiets", goal: 400, saved: 120.56 });
  assert.deepEqual(parseSavings("{kapot"), { name: "", goal: 0, saved: 0 });
  assert.deepEqual(parseSavings(JSON.stringify({ goal: -5, saved: "veel" })), { name: "", goal: 0, saved: 0 });
});

test("spaardoel: uren nog te werken, naar boven op een half uur", () => {
  const goal = { name: "Fiets", goal: 400, saved: 120 };
  assert.equal(hoursToGo(goal, 14.5), 19.5);
  assert.equal(hoursToGo({ ...goal, saved: 500 }, 14.5), 0);
  assert.equal(hoursToGo(goal, null), null);
  assert.equal(savedShare(goal), 0.3);
  assert.equal(savedShare({ ...goal, saved: 999 }), 1);
  assert.equal(halfHours(19.5), "19,5 u");
});

const lessonItem = (title, start, end, extra = {}) => ({
  title, is_deadline: false, cancelled: false, start_time: start === null ? null : `${String(Math.floor(start / 60)).padStart(2, "0")}:${String(start % 60).padStart(2, "0")}`,
  end_time: null, start_minute: start, end_minute: end, activity_id: null, activity: null, ...extra,
});
const deadlineItem = (title, extra = {}) => ({ title, is_deadline: true, cancelled: false, start_minute: null, end_minute: null, activity_id: null, ...extra });
// Week van maandag 14 december 2026.
const overviewWeek = {
  start: "2026-12-14",
  week_number: 51,
  days: [14, 15, 16, 17, 18, 19, 20].map((day) => ({ date: `2026-12-${day}`, is_today: day === 14, top: [], timed: [] })),
};
overviewWeek.days[0].timed.push(lessonItem("Data Science", 510, 630));
overviewWeek.days[3].timed.push(lessonItem("Les", 510, 990), lessonItem("Werk", 1080, 1320, { activity_id: 4 }));
overviewWeek.days[1].top.push(deadlineItem("IT Project"));
overviewWeek.days[2].top.push(deadlineItem("Verslag"), deadlineItem("Al gedaan", { cancelled: true }));
overviewWeek.days[4].timed.push(lessonItem("Examen Data Science", 540, 720));

test("weekoverzicht: examen, deadlines en drukste dag, hoogstens drie zinnen", () => {
  const work = { week_done: 0, week_planned: 240, month_done: 0, month_planned: 0, year_done: 0, year_planned: 0 };
  const sentences = weekSentences(overviewWeek, "2026-12-14", work);
  assert.deepEqual(sentences, [
    "Examen Data Science is vrijdag om 09:00.",
    "Nog 2 deadlines deze week, de eerste morgen: IT Project.",
    "Donderdag is je drukste dag, met 12 u gepland.",
  ]);
});

test("weekoverzicht: zonder examen telt het werk mee, en een week zonder deadlines zegt dat", () => {
  const work = { week_done: 60, week_planned: 180, month_done: 0, month_planned: 0, year_done: 0, year_planned: 0 };
  const sentences = weekSentences(overviewWeek, "2026-12-19", work);
  assert.deepEqual(sentences, ["Geen deadlines meer deze week.", "Je werkt 4 u deze week."]);
  assert.deepEqual(weekSentences(undefined, "2026-12-14", null), []);
});

test("feedkaarten blijven alleen staan als hun feed bestaat", () => {
  assert.equal(cardKind("feed:3"), "feed");
  assert.equal(feedId("feed:3"), 3);
  const cards = [{ id: "feed:3", x: 0, y: 0, w: 3, h: 2 }, { id: "feed:4", x: 3, y: 0, w: 3, h: 2 }, { id: "savings", x: 0, y: 2, w: 3, h: 2 }];
  assert.deepEqual(cleanLayout(cards, [], [3]).map((card) => card.id), ["feed:3", "savings"]);
  assert.equal(cleanLayout(cards, [], null).length, 3);
});

test("snel toevoegen: het woord voor de soort kiest het enige sjabloon van die soort", () => {
  const list = [
    { id: 1, kind: "training", name: "Voetbal", start_time: "19:00", end_time: "20:30" },
    { id: 2, kind: "work", name: "Winkel", start_time: "09:00", end_time: "17:00" },
    { id: 3, kind: "work", name: "Bar", start_time: null, end_time: null },
  ];
  const training = parseQuickAdd("training morgen", "2026-12-14", list);
  assert.equal(training.templateName, "Voetbal");
  assert.equal(training.start, "19:00");
  // Twee sjablonen van de soort Werk: dan is "werk" gewoon de titel.
  const work = parseQuickAdd("werk morgen 9-17", "2026-12-14", list);
  assert.equal(work.templateId, null);
  assert.equal(work.title, "werk");
});

// ---- Openbaar vervoer ----
import { joinTrips, parsePlaces, parsePlan, parseTravel, swapped, travelJson, tripKey, boarding, duration } from "../src/lib/travel.ts";
import { heading, leavesIn, shownIndex, timeline, transfersText } from "../src/lib/travel.ts";
import { parseLayout } from "../src/lib/start.ts";

const campus = { name: "Campus Noord", town: "Leuven", kind: "halte", lat: 50.88, lon: 4.67 };
const home = { name: "Thuis", town: "Hasselt", kind: "adres", lat: 50.93, lon: 5.33 };

test("reis: bewaren en lezen, dezelfde plaats twee keer of kapotte punten vallen weg", () => {
  assert.deepEqual(parseTravel(travelJson({ from: campus, to: home })), { from: campus, to: home });
  assert.equal(parseTravel(travelJson({ from: campus, to: campus })), null);
  assert.equal(parseTravel(JSON.stringify({ from: { ...campus, lat: 95 }, to: home })), null);
  assert.equal(parseTravel(JSON.stringify({ from: { ...campus, lat: null }, to: home })), null);
  assert.equal(parseTravel("{kapot"), null);
  // Een onbekend soort plaats wordt "plek".
  assert.equal(parseTravel(JSON.stringify({ from: { ...campus, kind: "raar" }, to: home })).from.kind, "plek");
  assert.deepEqual(swapped({ from: campus, to: home }), { from: home, to: campus });
});

test("reis: plaatsen uit het zoekantwoord, zonder plaatsen zonder punt", () => {
  const body = JSON.stringify({
    plaatsen: [
      { naam: "Leuven Station perron 7", gemeente: "Leuven", soort: "halte", lat: 50.88, lon: 4.71 },
      { naam: "Zonder punt", gemeente: "", soort: "plek", lat: null, lon: 4 },
      { naam: "", gemeente: "Leuven", soort: "adres", lat: 50, lon: 4 },
    ],
  });
  assert.deepEqual(parsePlaces(body), [{ name: "Leuven Station perron 7", town: "Leuven", kind: "halte", lat: 50.88, lon: 4.71 }]);
  assert.deepEqual(parsePlaces("geen json"), []);
});

/** Een reis zoals de Worker ze geeft: te voet, een bus (met vertraging), een trein. */
function trip(start, busLate = 0) {
  const iso = (minutes) => new Date(Date.UTC(2026, 11, 14, 11, start + minutes)).toISOString();
  return {
    vertrek: iso(0),
    aankomst: iso(60),
    overstappen: 1,
    stukken: [
      { soort: "wandelen", vertrek: iso(0), aankomst: iso(8), minuten: 8, naar: "Halte" },
      { soort: "bus", lijn: "41", van: "Gasthuisberg", spoor: "4", vertrek: iso(8 + busLate), gepland: iso(8), aankomst: iso(12), live: true, naar: "Station" },
      { soort: "trein", lijn: "IC", naam: "IC 2611", van: "Leuven", spoor: "7", vertrek: iso(17), aankomst: iso(59), naar: "Hasselt" },
      { soort: "raar", vertrek: "geen tijd", aankomst: iso(60) },
    ],
  };
}

test("reis: het plan leest stukken, vertraging en de cursor voor later", () => {
  const plan = parsePlan(JSON.stringify({ reizen: [trip(30, 10), trip(0), { vertrek: "x", stukken: [] }], later: "abc" }));
  assert.equal(plan.later, "abc");
  assert.equal(plan.trips.length, 2);
  // De vroegste eerst, ook als de Worker ze anders gaf.
  assert.ok(plan.trips[0].leaves < plan.trips[1].leaves);
  const late = plan.trips[1];
  assert.equal(late.parts.length, 3, "een stuk zonder tijd valt weg");
  assert.equal(late.parts[1].delay, 10);
  assert.equal(late.parts[1].kind, "bus");
  assert.equal(boarding(late.parts[1]), "Gasthuisberg, perron 4");
  assert.equal(boarding(late.parts[2]), "Leuven, spoor 7");
  assert.equal(duration(late), "1 u 0 min");
  assert.deepEqual(parsePlan("{kapot"), { trips: [], later: null });
});

test("reis: pagina's samen zonder dubbels, en wat vertrokken is valt weg", () => {
  const first = parsePlan(JSON.stringify({ reizen: [trip(0), trip(15)], later: "1" }));
  const second = parsePlan(JSON.stringify({ reizen: [trip(15), trip(30)], later: null }));
  // 12:20 lokale tijd (11:20 UTC): de bus van 12:08 is weg, die van 12:23 nog niet.
  const now = new Date(Date.UTC(2026, 11, 14, 11, 20));
  const trips = joinTrips([first, second], now);
  assert.equal(trips.length, 2);
  assert.equal(new Set(trips.map(tripKey)).size, 2);
  assert.equal(trips[0].parts[1].leaves, Date.UTC(2026, 11, 14, 11, 23));
});

test("reis: de tijdlijn van boven naar beneden, met overstappen en het einde", () => {
  const [one] = parsePlan(JSON.stringify({ reizen: [trip(0, 3)] })).trips;
  const rows = timeline(one, { from: campus, to: home });
  // Vertrekpunt, wandelen, bus (op, rit, af), wachten, trein (op, rit, af).
  assert.deepEqual(rows.map((row) => row.type), ["stop", "walk", "stop", "ride", "stop", "walk", "stop", "ride", "stop"]);
  assert.equal(rows[0].name, "Campus Noord");
  assert.equal(rows[0].kind, null);
  assert.deepEqual([rows[2].name, rows[2].track, rows[2].delay], ["Gasthuisberg", "perron 4", 3]);
  // Bus komt aan om :12, trein vertrekt om :17: vijf minuten overstappen, zonder wandelen.
  assert.deepEqual(rows[5], { type: "walk", minutes: 5, change: true });
  assert.equal(rows[6].track, "spoor 7");
  // De reis eindigt met een rit: het station waar je uitstapt is het einde.
  assert.equal(rows.at(-1).name, "Hasselt");
  assert.equal(rows.at(-1).end, true);
  assert.equal(rows.filter((row) => row.type === "stop" && row.end).length, 1);
  assert.equal(transfersText(one), "1 overstap");
  assert.equal(heading({ ...one.parts[2], direction: "Genk", minutes: 42 }), "richting Genk · 42\u00a0min");
  assert.equal(heading({ ...one.parts[1], direction: "", minutes: 4 }), "bus · 4\u00a0min");
});

test("reis: alleen wandelen, en een wandeling van een minuut valt weg", () => {
  const at = (minutes) => new Date(Date.UTC(2026, 11, 14, 11, minutes)).toISOString();
  const walk = (from, minutes) => ({ soort: "wandelen", vertrek: at(from), aankomst: at(from + minutes), minuten: minutes });
  const [onFoot] = parsePlan(JSON.stringify({ reizen: [{ vertrek: at(0), aankomst: at(1), stukken: [walk(0, 1)] }] })).trips;
  const rows = timeline(onFoot, { from: campus, to: home });
  assert.deepEqual(rows.map((row) => row.type), ["stop", "walk", "stop"]);
  assert.equal(rows[2].name, "Thuis");
  assert.equal(rows[2].end, true);
  assert.equal(transfersText(onFoot), "te voet");
  const bus = { soort: "bus", lijn: "2", van: "Halte A", naar: "Halte B", vertrek: at(1), aankomst: at(10), minuten: 9 };
  const [short] = parsePlan(JSON.stringify({ reizen: [{ vertrek: at(0), aankomst: at(11), stukken: [walk(0, 1), bus, walk(10, 1)] }] })).trips;
  assert.deepEqual(timeline(short, { from: campus, to: home }).map((row) => row.type), ["stop", "ride", "stop"]);
  assert.equal(transfersText(short), "rechtstreeks");
});

test("reis: de getoonde reis blijft dezelfde, en tot wanneer je weg moet", () => {
  const trips = parsePlan(JSON.stringify({ reizen: [trip(0), trip(15), trip(30)] })).trips;
  assert.equal(shownIndex(trips, null), 0);
  const second = { key: tripKey(trips[1]), index: 1 };
  assert.equal(shownIndex(trips, second), 1);
  // De eerste reis is vertrokken: de getoonde schuift mee naar voren.
  assert.equal(shownIndex(trips.slice(1), second), 0);
  // De reis zelf is weg of kreeg een ander uur: dezelfde plaats in de rij, nooit voorbij het einde.
  assert.equal(shownIndex(trips, { key: "weg", index: 2 }), 2);
  assert.equal(shownIndex(trips.slice(0, 2), { key: "weg", index: 5 }), 1);
  assert.equal(shownIndex([], second), 0);
  const now = new Date(Date.UTC(2026, 11, 14, 11, 0));
  assert.equal(leavesIn(now.getTime(), now), "nu");
  assert.equal(leavesIn(now.getTime() + 8 * 60_000, now), "over 8 min");
  assert.equal(leavesIn(now.getTime() + 65 * 60_000, now), "over 1 u 5 min");
});

test("indeling: de oude kaarten Trein, Bus en Route worden een kaart Openbaar vervoer", () => {
  const json = JSON.stringify({
    version: 2,
    cards: [
      { id: "train", x: 0, y: 0, w: 3, h: 2 },
      { id: "bus", x: 3, y: 0, w: 3, h: 2 },
      { id: "savings", x: 6, y: 0, w: 3, h: 2 },
    ],
  });
  const cards = cleanLayout(parseLayout(json), [], []);
  assert.deepEqual(cards.map((card) => card.id), ["travel", "savings"]);
  assert.deepEqual([cards[0].x, cards[0].y], [0, 0]);
  assert.deepEqual(parseLayout(JSON.stringify({ cards: ["route", "clock"] })).map((card) => card.id), ["travel", "clock"]);
});

// ---- Examenperiode en studieblokken ----
import { countdown, findExams, isDate, parsePeriod, periodJson, periodLabel, periodProblem, periodSentence, weeksToLoad } from "../src/lib/exams.ts";
import { deadlineTargets, freeGaps, proposeBlocks, studyInput, studyTitle } from "../src/lib/study.ts";

const periodWeek = (start) => ({
  start,
  week_number: 0,
  first_hour: 8,
  last_hour: 21,
  days: [0, 1, 2, 3, 4, 5, 6].map((index) => ({ date: shiftDate(start, index), is_today: false, top: [], timed: [] })),
});
const periodDay = (weeks, date) => weeks.flatMap((week) => week.days).find((day) => day.date === date);
let examKeys = 0;
const keyed = (entry, extra = {}) => ({ item_key: `proef:${examKeys++}`, kind: "outlook", color: "blue", yielded: false, ...entry, ...extra });
const examPeriod = { blok: "2026-12-21", start: "2027-01-04", end: "2027-01-22", study: { from: "09:00", to: "21:00", block: 90 } };

/** Vijf weken vanaf maandag 14 december 2026, met twee examens, een proefexamen en twee shifts. */
function examWeeks() {
  const weeks = ["2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04", "2027-01-11"].map(periodWeek);
  periodDay(weeks, "2026-12-16").timed.push(keyed(lessonItem("Proefexamen Netwerken", 540, 660)));
  periodDay(weeks, "2026-12-19").timed.push(keyed(lessonItem("Winkel", 540, 1020), { kind: "work" }));
  periodDay(weeks, "2027-01-02").timed.push(keyed(lessonItem("Winkel", 540, 1020), { kind: "work" }));
  periodDay(weeks, "2027-01-04").timed.push(keyed(lessonItem("Vragenuur", 540, 720)));
  periodDay(weeks, "2027-01-05").timed.push(keyed(lessonItem("Examen Data Science", 540, 720)));
  periodDay(weeks, "2027-01-08").timed.push(keyed(lessonItem("Statistiek", 810, 990, { activity: "Examen" })));
  periodDay(weeks, "2027-01-07").top.push(keyed(deadlineItem("Verslag IT Project")));
  return weeks;
}

test("examenperiode: bewaren en lezen, en dagen die niet kunnen", () => {
  assert.deepEqual(parsePeriod(periodJson(examPeriod)), examPeriod);
  assert.equal(parsePeriod(JSON.stringify({ start: "2027-01-04", end: "2027-01-22" })).blok, null);
  assert.deepEqual(parsePeriod(JSON.stringify({ start: "2027-01-04", end: "2027-01-22", study: { from: "22:00", to: "08:00", block: 45 } })).study, {
    from: "09:00",
    to: "21:00",
    block: 90,
  });
  assert.equal(parsePeriod("{kapot"), null);
  assert.equal(parsePeriod(JSON.stringify({ start: "2027-01-22", end: "2027-01-04" })), null);
  assert.equal(isDate("2027-02-31"), false);
  assert.equal(periodProblem("", "2027-01-04", ""), "Kies de eerste en de laatste examendag.");
  assert.equal(periodProblem("", "2027-01-22", "2027-01-04"), "De laatste examendag ligt voor de eerste.");
  assert.equal(periodProblem("2027-01-04", "2027-01-04", "2027-01-22"), "De blok begint voor je eerste examen.");
  assert.equal(periodProblem("", "2027-01-04", "2028-01-22"), "Dat is meer dan vier maanden. Kijk de dagen na.");
  assert.equal(periodProblem("2026-12-21", "2027-01-04", "2027-01-22"), null);
});

test("examenperiode: de naam van een week, ook als de blok midden in de week begint", () => {
  assert.equal(periodLabel(examPeriod, "2026-12-14"), null);
  assert.equal(periodLabel(examPeriod, "2026-12-21"), "Blokweek 1");
  assert.equal(periodLabel(examPeriod, "2026-12-28"), "Blokweek 2");
  assert.equal(periodLabel(examPeriod, "2027-01-04"), "Examenweek 1");
  assert.equal(periodLabel(examPeriod, "2027-01-18"), "Examenweek 3");
  assert.equal(periodLabel(examPeriod, "2027-01-25"), null);
  assert.equal(periodLabel(null, "2027-01-04"), null);
  const midweek = { ...examPeriod, blok: "2026-12-23", start: "2027-01-06" };
  assert.equal(periodLabel(midweek, "2026-12-21"), "Blokweek 1");
  // De week met de laatste blokdagen en het eerste examen is een examenweek.
  assert.equal(periodLabel(midweek, "2027-01-04"), "Examenweek 1");
  assert.equal(periodLabel({ ...examPeriod, blok: null }, "2026-12-28"), null);
});

test("examenperiode: examens vinden, alleen in de periode en elk een keer", () => {
  const weeks = examWeeks();
  const found = findExams([...weeks, weeks[3]], examPeriod, "2026-12-14");
  assert.deepEqual(found.map((exam) => [exam.date, exam.time, exam.title]), [
    ["2027-01-05", "09:00", "Examen Data Science"],
    ["2027-01-08", "13:30", "Statistiek"],
  ]);
  // Zonder periode telt ook het proefexamen, en wat voorbij is nooit.
  assert.equal(findExams(weeks, null, "2026-12-14").length, 3);
  assert.equal(findExams(weeks, examPeriod, "2027-01-06").length, 1);
});

test("examenperiode: aftellen zonder werkdagen, in elke fase", () => {
  const weeks = examWeeks();
  const at = (today) => countdown(examPeriod, findExams(weeks, examPeriod, today), weeks, today);
  const before = at("2026-12-14");
  assert.deepEqual([before.state, before.target, before.days, before.free], ["before", "2027-01-05", 22, 20]);
  const blok = at("2026-12-22");
  assert.deepEqual([blok.state, blok.days, blok.free, blok.next.title], ["blok", 14, 13, "Examen Data Science"]);
  const exams = at("2027-01-06");
  assert.deepEqual([exams.state, exams.days, exams.next.title], ["exams", 2, "Statistiek"]);
  assert.equal(at("2027-01-23").state, "after");
  // Geen examens in de agenda: dan tellen we af naar de eerste examendag.
  const none = countdown(examPeriod, [], weeks, "2026-12-14");
  assert.deepEqual([none.target, none.days, none.next], ["2027-01-04", 21, null]);
  assert.equal(countdown(examPeriod, [], weeks, "2027-01-10").target, null);
});

test("examenperiode: hoeveel weken laden, en de zin voor Je week", () => {
  assert.equal(weeksToLoad(examPeriod, "2026-12-14"), 6);
  assert.equal(weeksToLoad(examPeriod, "2027-01-20"), 2);
  assert.equal(weeksToLoad(examPeriod, "2027-02-01"), 0);
  assert.equal(weeksToLoad(null, "2026-12-14"), 0);
  assert.equal(weeksToLoad({ ...examPeriod, end: "2027-04-20" }, "2026-12-14"), 10);
  const weeks = examWeeks();
  const say = (weekStart, today) => periodSentence(examPeriod, findExams(weeks, examPeriod, today), weekStart, today);
  assert.equal(say("2026-12-14", "2026-12-14"), null);
  assert.equal(say("2026-12-14", "2026-12-15"), "Nog 21 dagen tot je eerste examen.");
  assert.equal(say("2026-12-21", "2026-12-22"), "Blokweek 1: nog 14 dagen tot je eerste examen.");
  assert.equal(say("2027-01-04", "2027-01-04"), "Examenweek 1: nog 2 examens deze week, 2 in totaal.");
  assert.equal(say("2027-01-04", "2027-01-06"), "Examenweek 1: nog 1 examen deze week, 1 in totaal.");
  assert.equal(say("2027-01-11", "2027-01-11"), "Examenweek 2: geen examens meer gevonden in je agenda.");
  assert.equal(say("2027-01-25", "2027-01-25"), null);
});

test("studieblokken: vrije gaten met een pauze rond wat vastligt", () => {
  assert.deepEqual(freeGaps([], 540, 1260), [[540, 1260]]);
  assert.deepEqual(freeGaps([[600, 720]], 540, 1260), [[540, 585], [735, 1260]]);
  assert.deepEqual(freeGaps([[700, 800], [600, 720]], 540, 1260), [[540, 585], [815, 1260]]);
  assert.deepEqual(freeGaps([[500, 560]], 540, 1260), [[575, 1260]]);
  assert.deepEqual(freeGaps([[480, 1300]], 540, 1260), []);
});

test("studieblokken: hoogstens twee per dag, vandaag pas vanaf nu, nooit op de examendag", () => {
  const weeks = examWeeks();
  const exam = { key: "a", date: "2027-01-05", title: "Examen Data Science" };
  // Zaterdag 2 januari om 12:00, met een shift tot 17:00.
  const blocks = proposeBlocks(weeks, [exam], examPeriod.study, "2027-01-02", 720);
  assert.deepEqual(blocks.map((block) => `${block.date} ${block.start}-${block.end}`), [
    "2027-01-02 17:15-18:45",
    "2027-01-02 19:00-20:30",
    "2027-01-03 09:00-10:30",
    "2027-01-03 10:45-12:15",
    "2027-01-04 12:15-13:45",
    "2027-01-04 14:00-15:30",
  ]);
  assert.equal(blocks[0].title, "Studeren: Data Science");
  assert.equal(blocks.every((block) => block.target === "a"), true);
  // Een week vooraf beginnen de voorstellen, niet vroeger.
  const early = proposeBlocks(weeks, [exam], examPeriod.study, "2026-12-14", 720);
  assert.equal(early[0].date, "2026-12-29");
  assert.equal(early.length, 14);
  // Het examen is voorbij of vandaag: niets.
  assert.deepEqual(proposeBlocks(weeks, [exam], examPeriod.study, "2027-01-05", 480), []);
  // Een blok dat al in de agenda staat telt mee: die dag komt er nog maar een bij, na dat blok.
  periodDay(weeks, "2027-01-03").timed.push(keyed(lessonItem("Studeren: Data Science", 540, 630, { activity_id: 30 })));
  const again = proposeBlocks(weeks, [exam], examPeriod.study, "2027-01-02", 720);
  assert.deepEqual(again.filter((block) => block.date === "2027-01-03").map((block) => block.start), ["10:45"]);
});

test("studieblokken: twee examens delen de dagen, het vroegste kiest eerst", () => {
  const weeks = examWeeks();
  const targets = [
    { key: "b", date: "2027-01-08", title: "Statistiek" },
    { key: "a", date: "2027-01-05", title: "Examen Data Science" },
  ];
  const blocks = proposeBlocks(weeks, targets, { from: "09:00", to: "21:00", block: 120 }, "2027-01-03", 1200);
  const of = (key) => blocks.filter((block) => block.target === key).map((block) => `${block.date} ${block.start}`);
  // Zondagavond om 20:00 past er geen blok van twee uur meer.
  assert.deepEqual(of("a"), ["2027-01-04 12:15", "2027-01-04 14:30"]);
  // Statistiek krijgt de dagen na het eerste examen, en op dinsdag pas na dat examen.
  assert.deepEqual(of("b"), ["2027-01-05 12:15", "2027-01-05 14:30", "2027-01-06 09:00", "2027-01-06 11:15", "2027-01-07 09:00", "2027-01-07 11:15"]);
  assert.equal(new Set(blocks.map((block) => `${block.date} ${block.start}`)).size, blocks.length);
});

test("studieblokken: de titel, de invoer voor de agenda en deadlines als doel", () => {
  assert.equal(studyTitle("Examen Data Science"), "Studeren: Data Science");
  assert.equal(studyTitle("Herexamen: Statistiek"), "Studeren: Statistiek");
  assert.equal(studyTitle("Examen"), "Studeren: Examen");
  const input = studyInput({ date: "2027-01-03", start: "09:00", end: "10:30", title: "Studeren: Data Science", target: "a" });
  assert.deepEqual([input.template_id, input.title, input.date, input.start_time, input.end_time, input.repeat_until], [null, "Studeren: Data Science", "2027-01-03", "09:00", "10:30", ""]);
  const weeks = examWeeks();
  assert.deepEqual(deadlineTargets(weeks, "2027-01-02").map((target) => [target.date, target.title]), [["2027-01-07", "Verslag IT Project"]]);
  // Verder dan twee weken, of vandaag zelf: geen doel.
  assert.deepEqual(deadlineTargets(weeks, "2026-12-14"), []);
  assert.deepEqual(deadlineTargets(weeks, "2027-01-07"), []);
});

// ---- Klein venster Vandaag ----
import { leftText, miniView, soonText } from "../src/lib/mini.ts";

test("klein venster: nu, straks en de open deadlines van vandaag", () => {
  const week = periodWeek("2026-12-14");
  const day = periodDay([week], "2026-12-14");
  day.timed.push(
    keyed(lessonItem("Data Science", 510, 630)),
    keyed(lessonItem("Cloud", 645, 765)),
    keyed(lessonItem("Vervallen les", 780, 840, { cancelled: true })),
    keyed(lessonItem("IT Project", 825, 1065)),
    keyed(lessonItem("Training", 1140, 1230)),
    keyed(lessonItem("Film", 1260, 1380)),
    keyed(lessonItem("Nog iets", 1385, 1400)),
  );
  day.top.push(keyed(deadlineItem("Verslag")), keyed(deadlineItem("Quiz", { cancelled: true })));
  const morning = miniView(week, "2026-12-14", 600);
  assert.deepEqual(morning.now.map((item) => item.title), ["Data Science"]);
  assert.deepEqual(morning.next.map((item) => item.title), ["Cloud", "IT Project", "Training"]);
  assert.equal(morning.more, 2);
  assert.deepEqual([morning.deadlines.map((item) => item.title), morning.done], [["Verslag"], 1]);
  // Tussen twee lessen: niets bezig, de volgende staat bij straks.
  const between = miniView(week, "2026-12-14", 635);
  assert.deepEqual([between.now.length, between.next[0].title], [0, "Cloud"]);
  assert.equal(leftText(morning.now[0], 600), "nog 30 min");
  assert.equal(soonText(between.next[0], 635), "over 10 min");
  assert.equal(soonText(morning.next[1], 600), "");
  // Een dag die niet in de week zit, of nog geen week: leeg, geen fout.
  assert.deepEqual(miniView(week, "2027-03-01", 600).next, []);
  assert.deepEqual(miniView(null, "2026-12-14", 600).now, []);
});

// ---- Proef: de foto beweegt mee ----
import { BLEED, MAX_SHIFT, shift } from "../src/lib/parallax.ts";

test("foto beweegt mee: niets in het midden, hoogstens tien pixels en nooit voorbij de rand", () => {
  assert.deepEqual(shift(600, 360, 1200, 720), { x: 0, y: 0 });
  assert.deepEqual(shift(0, 0, 1200, 720), { x: MAX_SHIFT, y: MAX_SHIFT });
  assert.deepEqual(shift(1200, 720, 1200, 720), { x: -MAX_SHIFT, y: -MAX_SHIFT });
  assert.deepEqual(shift(900, 180, 1200, 720), { x: -5, y: 5 });
  // De muis buiten het venster of een venster zonder maat: geen sprong, geen NaN.
  assert.deepEqual(shift(5000, -300, 1200, 720), { x: -MAX_SHIFT, y: MAX_SHIFT });
  assert.deepEqual(shift(10, 10, 0, 0), { x: 0, y: 0 });
  assert.equal(MAX_SHIFT < BLEED, true);
});

// ---- Openbaar vervoer: smalle kaart ----
import { shortTrack } from "../src/lib/travel.ts";

test("openbaar vervoer: een smalle kaart toont alleen het nummer van het spoor of perron", () => {
  assert.equal(shortTrack("spoor 4"), "4");
  assert.equal(shortTrack("perron B2"), "B2");
  // Zonder woord ervoor blijft staan wat er stond.
  assert.equal(shortTrack("7"), "7");
  assert.equal(shortTrack(""), "");
});

// ---- Gsm stap 2: vragen beantwoorden uit de kopie ----
import { answerQuestion, clashText, clashes, readQuestion } from "../src/lib/phone/answer.ts";
import { isChange, isQuestion as asksQuestion, parseQuickAdd as quickParse } from "../src/lib/quickadd.ts";


// Verzonnen agenda rond dinsdag 15 december 2026, 10:00.
const askNow = new Date(2026, 11, 15, 10, 0);
const block = (date, start, end, title, extra = {}) => ({
  key: `k-${date}-${title}`, title, date, start, end, kind: "outlook", own: false, deadline: false,
  course: null, type: null, place: null, off: false, ...extra,
});
const askAgenda = {
  from: "2026-12-07",
  until: "2027-02-07",
  blocks: [
    block("2026-12-15", "08:30", "10:30", "Voorbeeldvak", { type: "Hoorcollege", place: "A 101" }),
    block("2026-12-15", "13:00", "15:00", "Testvak"),
    block("2026-12-16", "13:00", "17:00", "Werk", { kind: "work", own: true, course: "Testjob" }),
    block("2026-12-17", "19:00", "21:00", "Training", { kind: "training", own: true, off: true }),
    block("2026-12-18", "23:59", "", "Verslag", { kind: "canvas", deadline: true, course: "Testvak" }),
    block("2026-12-19", "09:00", "17:00", "Werk", { kind: "work", own: true }),
    block("2026-12-20", "14:00", "16:00", "Match tegen Lierse", { kind: "match", own: true }),
    block("2026-12-23", "", "", "Verjaardag oma", { kind: "free", own: true }),
    block("2027-01-12", "09:00", "12:00", "Voorbeeldvak", { type: "Examen" }),
  ],
};
const ask = (text) => answerQuestion(text, askNow, askAgenda);
const titles = (answer) => answer.days.flatMap((day) => day.items.map((item) => item.title));

test("vraag: wat heb ik morgen, in het Nederlands en het Engels", () => {
  for (const text of ["wat heb ik morgen te doen", "What do I have tomorrow?"]) {
    const answer = ask(text);
    assert.equal(answer.title, "Morgen, wo 16 dec");
    assert.equal(answer.lead, "1 ding gepland.");
    assert.deepEqual(titles(answer), ["Werk"]);
    assert.equal(answer.days[0].items[0].time, "13:00-17:00");
    assert.equal(answer.oneDay, true);
  }
});

test("vraag: werk telt de shifts en de uren van de komende week", () => {
  const answer = ask("wanneer werk ik");
  assert.equal(answer.lead, "2 shifts, 12 uur samen.");
  assert.deepEqual(answer.days.map((day) => day.label), ["Morgen", "Za 19 dec"]);
});

test("vraag: deadlines, examens en het volgende", () => {
  assert.equal(ask("welke deadlines heb ik deze week").lead, "1 deadline nog te doen.");
  assert.equal(ask("welke deadlines heb ik deze week").days[0].items[0].time, "Deadline 23:59");
  const exam = ask("wanneer is mijn volgende examen");
  assert.equal(exam.lead, "Di 12 jan om 09:00");
  assert.deepEqual(titles(exam), ["Voorbeeldvak"]);
  assert.equal(ask("wat is het volgende").lead, "Over 3 uur");
  assert.equal(ask("whats next").days[0].items[0].title, "Testvak");
});

test("vraag: vrij of niet, op een dag of in het weekend", () => {
  assert.equal(ask("ben ik vrij zaterdag").lead, "1 ding gepland.");
  assert.deepEqual(titles(ask("am I free on sunday?")), ["Match tegen Lierse"]);
  assert.equal(ask("heb ik vrijdag iets").lead, "Niets gepland, wel 1 deadline.");
  assert.equal(ask("wat heb ik dit weekend").title, "Dit weekend");
  assert.deepEqual(titles(ask("wat heb ik dit weekend")), ["Werk", "Match tegen Lierse"]);
  assert.equal(ask("wat heb ik op maandag 28 december").lead, "Niets gepland. Je bent vrij.");
});

test("vraag: zoeken op een naam, lessen, en iets wat niet doorgaat", () => {
  const oma = ask("wanneer is de verjaardag van oma");
  assert.deepEqual(readQuestion("wanneer is de verjaardag van oma", "2026-12-15").search, ["verjaardag", "oma"]);
  assert.equal(oma.lead, "Wo 23 dec (hele dag)");
  assert.equal(ask("wanneer zie ik Lisa").lead, 'Niets gevonden met "lisa".');
  const lessons = ask("heb ik vandaag les");
  assert.equal(lessons.lead, "2 lessen.");
  assert.equal(lessons.days[0].items[0].sub, "Hoorcollege · A 101");
  const training = ask("heb ik deze week training");
  assert.equal(training.lead, "Geen training.");
  assert.equal(training.days[0].items[0].sub, "Gaat niet door");
  assert.equal(ask("wat heb ik volgende week").title, "Volgende week");
});

test("vraag: buiten de kopie, of een pc zonder agenda in de kopie", () => {
  const far = ask("wat heb ik op 1 maart");
  assert.equal(far.lead, "Zo ver kent je gsm je agenda niet.");
  assert.equal(far.days.length, 0);
  assert.match(ask("wat heb ik deze maand").note ?? "", /^$|tot/);
  assert.equal(answerQuestion("wat heb ik morgen", askNow, null), null);
  // Een kopie van een oude pc heeft geen agenda. Een kapot blok valt weg, de rest blijft.
  const base = { v: 1, version: 3, made: "2026-12-15T09:00:00", kinds: ["add"], templates: [] };
  assert.equal(checkSnapshot(base).agenda, null);
  const copy = checkSnapshot({ ...base, ...askAgenda, blocks: [...askAgenda.blocks, { title: "kapot" }] });
  assert.equal(copy.agenda.blocks.length, askAgenda.blocks.length);
});

test("vraag: de voorbeelden uit het plan", () => {
  // Donderdag 17 december: alleen een training die niet doorgaat.
  const thursday = ask("what's planned on thursday?");
  assert.equal(thursday.title, "Donderdag 17 december");
  assert.equal(thursday.lead, "Niets gepland. Je bent vrij.");
  assert.equal(ask("wat heb ik deze week?").title, "Deze week");
  assert.equal(ask("wat heb ik deze week?").days.length, 6);
  assert.equal(ask("wat moet ik morgen doen?").title, "Morgen, wo 16 dec");
  assert.equal(ask("wanneer is de match?").lead, "Zo 20 dec om 14:00");
  const film = answerQuestion("wanneer is de film?", askNow, { ...askAgenda, blocks: [...askAgenda.blocks, block("2026-12-22", "20:00", "22:30", "Film met Lisa", { kind: "free", own: true })] });
  assert.equal(film.lead, "Di 22 dec om 20:00");
  assert.equal(film.title, '"film"');
});

test("toevoegen: waarschuwen als het samenvalt met een blok met uren", () => {
  assert.deepEqual(clashes("2026-12-16", "16:00", "18:00", askAgenda).map((item) => item.title), ["Werk"]);
  assert.equal(clashText(clashes("2026-12-16", "16:00", "18:00", askAgenda)), "Valt samen met Werk (13:00-17:00).");
  // Aansluitend is geen overlap, een deadline en iets wat niet doorgaat ook niet.
  assert.deepEqual(clashes("2026-12-16", "17:00", "18:00", askAgenda), []);
  assert.deepEqual(clashes("2026-12-18", "22:00", "23:59", askAgenda), []);
  assert.deepEqual(clashes("2026-12-17", "19:00", "20:00", askAgenda), []);
  // Een hele dag, of geen agenda: niets.
  assert.deepEqual(clashes("2026-12-16", "", "", askAgenda), []);
  assert.deepEqual(clashes("2026-12-16", "16:00", "18:00", null), []);
  assert.equal(clashText(clashes("2026-12-15", "08:00", "14:00", askAgenda)), "Valt samen met Voorbeeldvak (08:30-10:30) en 1 ander blok.");
});

// Gevonden bij het testen op Zjefs gsm en in een lange lijst zinnen (2026-12-15). Verzonnen agenda.
const huntNow = new Date(2026, 11, 15, 11, 0);
const huntAgenda = {
  from: "2026-12-07",
  until: "2027-02-07",
  blocks: [
    block("2026-12-15", "08:30", "10:30", "Web Development", { type: "Les" }),
    block("2026-12-15", "10:45", "12:15", "Databases", { type: "Les" }),
    block("2026-12-15", "12:30", "14:00", "Data Engineering", { type: "Les", place: "G E119" }),
    block("2026-12-15", "19:00", "21:00", "Training", { kind: "training", own: true }),
    block("2026-12-16", "08:30", "10:30", "Data Engineering", { type: "Les" }),
    block("2026-12-16", "13:00", "17:00", "Werk", { kind: "work", own: true, course: "Colruyt" }),
    block("2026-12-16", "23:59", "", "Portfolio", { kind: "canvas", deadline: true, course: "Data Engineering" }),
    block("2026-12-17", "", "", "Verjaardag mama", { kind: "free", own: true }),
    block("2026-12-18", "09:00", "17:00", "Werk", { kind: "work", own: true, course: "Colruyt" }),
    block("2026-12-19", "14:00", "16:00", "Match tegen Lierse", { kind: "match", own: true }),
    block("2027-01-12", "09:00", "12:00", "Data Engineering", { type: "Examen" }),
  ],
};

test("vraag: zinnen uit de praktijk geven het juiste antwoord", () => {
  const cases = [
    ["whats next", "Hierna", "Over 1 u 30 min"],
    ["wat is mijn volgende activiteit", "Hierna", "Over 1 u 30 min"],
    ["wat heb ik nu", "Nu", "Databases, tot 12:15."],
    ["what's happening now", "Nu", "Databases, tot 12:15."],
    ["wat moet ik vandaag nog doen", "Vandaag, di 15 dec", "2 dingen gepland."],
    ["hoe laat begin ik morgen", "Morgen, wo 16 dec", "Je begint om 08:30 (Data Engineering)."],
    ["wanneer ben ik morgen klaar", "Morgen, wo 16 dec", "Je bent klaar om 17:00 (Werk)."],
    ["wanneer werk ik bij colruyt", "Werk", "2 shifts, 12 uur samen."],
    ["how many hours do I work this week", "Werk, deze week", "2 shifts, 12 uur samen."],
    ["any deadlines this week", "Deadlines, deze week", "1 deadline nog te doen."],
    ["deadlines deze week", "Deadlines, deze week", "1 deadline nog te doen."],
    ["wanneer moet portfolio ingediend worden", "Deadlines", "Morgen om 23:59"],
    ["gaat data engineering morgen door", '"data engineering", morgen, wo 16 dec', "Ja, dat staat gewoon in je agenda."],
    ["vrij zaterdag", "Zaterdag 19 december", "1 ding gepland."],
    ["mijn planning", "Vandaag, di 15 dec", "4 dingen gepland."],
    ["agenda morgen", "Morgen, wo 16 dec", "2 dingen gepland, en 1 deadline."],
    ["morgen", "Morgen, wo 16 dec", "2 dingen gepland, en 1 deadline."],
    ["heb ik vanavond iets", "Vanavond", "1 ding gepland."],
    ["what do I have this afternoon", "Vanmiddag", "2 dingen gepland."],
    ["wat heb ik morgenavond", "Morgen, wo 16 dec, 's avonds", "Niets gepland. Je bent vrij."],
    ["wat heb ik in de komende dagen", "De komende 7 dagen", "9 dingen gepland, en 1 deadline."],
    ["volgende les", "Volgende les", "Over 1 u 30 min"],
    ["when is my next exam", "Volgend examen", "Di 12 jan om 09:00"],
    ["wanneer ben ik vrij", "Vrij, de komende twee weken", "10 vrije dagen: do 17 dec, zo 20 dec, ma 21 dec, di 22 dec, wo 23 dec en 5 meer."],
  ];
  for (const [text, title, lead] of cases) {
    assert.equal(asksQuestion(text, "2026-12-15"), true, `${text}: geen vraag`);
    const answer = answerQuestion(text, huntNow, huntAgenda);
    assert.deepEqual([answer.title, answer.lead], [title, lead], text);
  }
});

test("aanpassen of verwijderen is nooit toevoegen en nooit een vraag", () => {
  for (const text of ["verwijder data engineering van morgen", "data engineering gaat niet door morgen", "verplaats werk naar zaterdag", "annuleer training", "cancel training tonight", "move werk to saturday"]) {
    assert.equal(isChange(text), true, text);
    assert.equal(asksQuestion(text, "2026-12-15"), false, text);
    assert.equal(quickParse(text, "2026-12-15", []), null, text);
  }
  // Wat wel toevoegen blijft.
  for (const text of ["Move-in day 1 februari", "training vanavond 19u", "tandarts vanmiddag 15u", "volgende week vrijdag training 19u", "werk za 9-17"]) {
    assert.equal(isChange(text), false, text);
    assert.equal(asksQuestion(text, "2026-12-15"), false, text);
    assert.notEqual(quickParse(text, "2026-12-15", []), null, text);
  }
});

// ---- Gsm stap 3: verplaatsen, verwijderen, gaat niet door, ongedaan maken ----
import { changeSheet, changeWhen, otherMove, readChange } from "../src/lib/phone/change.ts";
import { changeCommand, undoCommand } from "../src/lib/phone/command.ts";
import { CHANGE_FIRST, CHANGE_INTENT, CHANGE_WORDS } from "../src/lib/quickwords.ts";

// Dezelfde verzonnen week als bij de vragen, met de sleutels zoals de pc ze stuurt.
const own = (id, date, start, end, title, kind, extra = {}) => block(date, start, end, title, { key: `activity:${id}`, kind, own: true, ...extra });
const lesson = (date, start, end, title, extra = {}) => block(date, start, end, title, { key: `feed:Test:${date}-${title}`, ...extra });
const changeAgenda = {
  from: "2026-12-07",
  until: "2027-02-07",
  blocks: [
    lesson("2026-12-15", "08:30", "10:30", "Voorbeeldvak", { type: "Hoorcollege" }),
    lesson("2026-12-15", "13:00", "15:00", "Testvak"),
    own(1, "2026-12-16", "13:00", "17:00", "Werk", "work", { course: "Testjob" }),
    own(9, "2026-12-16", "16:00", "17:00", "doomsdag movie", "free"),
    lesson("2026-12-17", "10:00", "12:00", "Oefenvak", { off: true }),
    own(3, "2026-12-18", "19:00", "20:30", "Training", "training"),
    block("2026-12-18", "23:59", "", "Verslag", { key: "feed:Canvas:verslag", kind: "canvas", deadline: true, course: "Testvak" }),
    own(4, "2026-12-19", "09:00", "17:00", "Werk", "work"),
    own(6, "2026-12-23", "", "", "Verjaardag oma", "free"),
    lesson("2027-01-12", "09:00", "12:00", "Voorbeeldvak", { type: "Examen" }),
  ],
};
const change = (text) => readChange(text, askNow, changeAgenda);
const ready = (text) => {
  const read = change(text);
  assert.equal(read.state, "ready", `${text}: ${read.text ?? read.state}`);
  return read.change;
};
const trouble = (text) => {
  const read = change(text);
  assert.equal(read.state, "problem", text);
  return read.text;
};

test("wijziging: elk wijzigingswoord weet wat het wil", () => {
  for (const word of [...CHANGE_WORDS, ...CHANGE_FIRST]) assert.ok(CHANGE_INTENT[word], word);
});

test("wijziging: de drie zinnen uit het plan vinden het juiste blok", () => {
  const movie = ready("move the movie to 18h");
  assert.deepEqual([movie.kind, movie.block.key, movie.to], ["move", "activity:9", { date: "2026-12-16", start_time: "18:00", end_time: "19:00" }]);
  // Een losse dagnaam is die dag in de week van het blok, en de duur blijft.
  const training = ready("verplaats training naar donderdag");
  assert.deepEqual([training.block.key, training.to], ["activity:3", { date: "2026-12-17", start_time: "19:00", end_time: "20:30" }]);
  // "Cancel" bij een eigen activiteit is verwijderen (plan, punt 3.2).
  const cancelled = ready("cancel friday training");
  assert.deepEqual([cancelled.kind, cancelled.block.key, cancelled.to], ["delete", "activity:3", null]);
});

test("wijziging: een les gaat niet door, een eigen activiteit gaat naar de prullenbak", () => {
  assert.deepEqual([ready("testvak valt weg").kind, ready("testvak gaat niet door").kind, ready("annuleer testvak").kind], ["cancel", "cancel", "cancel"]);
  assert.equal(ready("verwijder testvak van vandaag").kind, "delete");
  assert.equal(ready("cancel my shift saturday").block.key, "activity:4");
  assert.equal(ready("verwijder verjaardag oma").block.key, "activity:6");
  // Wat al geschrapt is, schrap je niet nog eens.
  assert.equal(trouble("oefenvak gaat niet door"), 'Dat staat al op "gaat niet door".');
});

test("wijziging: verplaatsen met een dag, een uur, of allebei", () => {
  assert.deepEqual(ready("verplaats werk van zaterdag naar zondag 10-14").to, { date: "2026-12-20", start_time: "10:00", end_time: "14:00" });
  assert.deepEqual(ready("verplaats de movie van 16u naar 18u").to, { date: "2026-12-16", start_time: "18:00", end_time: "19:00" });
  assert.deepEqual(ready("verplaats training vrijdag naar volgende week vrijdag 20u").to, { date: "2026-12-25", start_time: "20:00", end_time: "21:30" });
  assert.deepEqual(ready("reschedule training to tomorrow").to, { date: "2026-12-16", start_time: "19:00", end_time: "20:30" });
  // Een dagnaam die in de week van het blok al voorbij is: een week later.
  assert.equal(ready("verplaats training naar maandag").to.date, "2026-12-21");
  assert.equal(trouble("move movie to 16h"), "Daar staat het al.");
  assert.equal(trouble("move movie to 23:30"), "Dat loopt over middernacht. Verplaats het op je pc, in de agenda.");
  assert.equal(trouble("verplaats werk van zaterdag naar zondag van 14 tot 10"), "Het einduur moet na het beginuur liggen.");
  assert.equal(trouble("verplaats verjaardag oma naar zaterdag"), "Iets zonder uren verplaats je op je pc, in de agenda.");
});

test("wijziging: passen er meer blokken, dan kies je zelf, en zonder blok zegt de gsm dat", () => {
  const read = change("verplaats werk naar zondag");
  assert.equal(read.state, "choose");
  assert.deepEqual(read.options.map((option) => [option.block.key, option.to.date, option.to.start_time]), [
    ["activity:1", "2026-12-20", "13:00"],
    ["activity:4", "2026-12-20", "09:00"],
  ]);
  assert.equal(change("voorbeeldvak gaat niet door").state, "choose");
  assert.equal(trouble("delete yoga"), 'Ik vind geen "yoga" in de komende acht weken.');
  assert.equal(trouble("cancel training on monday"), 'Ik vind geen "training" op maandag 21 december.');
  // Een deadline pas je aan op je pc: de gsm biedt ze niet aan.
  assert.equal(trouble("verwijder verslag"), 'Ik vind geen "verslag" in de komende acht weken.');
});

test("wijziging: wat ontbreekt, vraagt de gsm met een voorbeeld", () => {
  assert.match(trouble("verplaats training"), /^Waarheen\?/);
  assert.match(trouble("wijzig training"), /^Wat wil je aanpassen\?/);
  assert.match(trouble("verwijder"), /^Wat wil je verwijderen\?/);
  assert.match(trouble("cancel"), /^Wat gaat niet door\?/);
  assert.equal(trouble("verwijder training 1 maart"), "Zo ver kent je gsm je agenda niet.");
});

test("wijziging: het blad zegt wat er gebeurt, en biedt 18:00 aan voor een los 6", () => {
  const today = "2026-12-15";
  assert.deepEqual(changeSheet(ready("verplaats training naar donderdag"), today), {
    label: "Verplaatsen?",
    title: "Training",
    rows: [
      { name: "Van", value: "Vrijdag 18 december", sub: "19:00 tot 20:30" },
      { name: "Naar", value: "Donderdag 17 december", sub: "19:00 tot 20:30" },
    ],
    note: "",
    action: "Verplaatsen",
  });
  assert.equal(changeSheet(ready("cancel friday training"), today).note, "Gaat naar de prullenbak. Je kan het daar 30 dagen terughalen.");
  assert.equal(changeSheet(ready("testvak valt weg"), today).action, "Gaat niet door");
  assert.equal(changeSheet(ready("verwijder voorbeeldvak 12 januari"), today).rows[0].value, "Dinsdag 12 januari 2027");
  assert.equal(changeWhen(ready("verplaats training naar donderdag")), "vr 18 dec 19:00 naar do 17 dec 19:00");
  assert.equal(changeWhen(ready("verwijder verjaardag oma")), "wo 23 dec · hele dag");
  const early = ready("move the movie to 6");
  assert.equal(early.to.start_time, "06:00");
  assert.deepEqual(otherMove(early, "move the movie to 6").to, { date: "2026-12-16", start_time: "18:00", end_time: "19:00" });
  assert.equal(otherMove(ready("move the movie to 18h"), "move the movie to 18h"), null);
});

test("opdracht: verplaatsen, verwijderen, schrappen en ongedaan maken hebben de velden van het plan", () => {
  const moved = ready("move the movie to 18h");
  const move = changeCommand(moved.kind, moved.block, moved.to, "move the movie to 18h", "0f6c1c1e-7c0a-4b7e", NOW);
  assert.deepEqual(move, {
    v: 1, id: "0f6c1c1e-7c0a-4b7e", made: "2026-12-14T15:02:11", text: "move the movie to 18h", by: "rules", kind: "move",
    target: { key: "activity:9", title: "doomsdag movie", date: "2026-12-16", start_time: "16:00" },
    move: { date: "2026-12-16", start_time: "18:00", end_time: "19:00" },
  });
  assert.deepEqual(checkCommand(move, NOW), { ok: true, command: move });
  const gone = ready("verwijder verjaardag oma");
  const remove = changeCommand(gone.kind, gone.block, null, "verwijder verjaardag oma", "0f6c1c1e-7c0a-4b7f", NOW);
  assert.deepEqual([remove.kind, remove.target, "move" in remove], ["delete", { key: "activity:6", title: "Verjaardag oma", date: "2026-12-23", start_time: "" }, false]);
  assert.equal(checkCommand(remove, NOW).ok, true);
  const off = ready("testvak valt weg");
  assert.equal(checkCommand(changeCommand(off.kind, off.block, null, "testvak valt weg", "0f6c1c1e-7c0a-4b80", NOW), NOW).ok, true);
  const undo = undoCommand("0f6c1c1e-7c0a-4b7e", "0f6c1c1e-7c0a-4b81", NOW);
  assert.deepEqual([undo.kind, undo.of, undo.text], ["undo", "0f6c1c1e-7c0a-4b7e", ""]);
  assert.equal(checkCommand(undo, NOW).ok, true);

  // Wat niet klopt, weigert de pc ook.
  const bad = (change) => checkCommand({ ...move, ...change }, NOW);
  assert.deepEqual(bad({ target: { ...move.target, key: "x" } }), { ok: false, why: "invalid" });
  assert.deepEqual(bad({ target: { ...move.target, start_time: "" } }), { ok: false, why: "invalid" });
  assert.deepEqual(bad({ move: { ...move.move, end_time: "17:00" } }), { ok: false, why: "invalid" });
  assert.deepEqual(bad({ move: { ...move.move, date: "2026-02-31" } }), { ok: false, why: "invalid" });
  assert.deepEqual(checkCommand({ ...undo, of: "x" }, NOW), { ok: false, why: "invalid" });
  assert.deepEqual(checkCommand({ ...remove, target: undefined }, NOW), { ok: false, why: "invalid" });
});

// ---- Gsm stap 3, deel 2: wat het AI-model aanwees, rekent de gsm zelf uit ----
import { AI_UNKNOWN, aiProblem, checkAiAnswer, dayOf, readAi, resolveAi } from "../src/lib/phone/ai.ts";
import { fromSentence, partOf, readHour, readHours } from "../src/lib/phone/hours.ts";

const AI_TEMPLATES = [
  { id: 1, name: "Werk", kind: "work", start_time: "09:00", end_time: "17:00" },
  { id: 2, name: "Training", kind: "training", start_time: null, end_time: null },
];
const aiAnswer = (parts) => ({ title: "", day: "", start: "", end: "", to_day: "", to_start: "", to_end: "", shift_minutes: 0, ...parts });
// `askNow` is dinsdag 15 december 2026.
const aiRead = (sentence, parts, agenda = changeAgenda) => {
  const checked = checkAiAnswer(aiAnswer(parts));
  assert.notEqual(checked, null, JSON.stringify(parts));
  return readAi(checked, sentence, askNow, AI_TEMPLATES, agenda);
};

test("AI: de gsm rekent de dag zelf uit, uit de woorden die het model aanwees", () => {
  const date = (words) => dayOf(words, "2026-12-15")?.date ?? null;
  assert.equal(date("vandaag"), "2026-12-15");
  assert.equal(date("morgen"), "2026-12-16");
  assert.equal(date("tomorrow"), "2026-12-16");
  assert.equal(date("overmorgen"), "2026-12-17");
  assert.equal(date("day after tomorrow"), "2026-12-17");
  assert.equal(date("over twee dagen"), "2026-12-17");
  assert.equal(date("in 3 days"), "2026-12-18");
  assert.equal(date("vrijdag"), "2026-12-18");
  assert.equal(date("on friday"), "2026-12-18");
  assert.equal(date("komende vrijdag"), "2026-12-18");
  assert.equal(date("volgende week dinsdag"), "2026-12-22");
  assert.equal(date("next week monday"), "2026-12-21");
  assert.equal(date("24 december"), "2026-12-24");
  // Een dagdeel hoort bij het uur: voor de dag gaat het eraf.
  assert.equal(date("vrijdagavond"), "2026-12-18");
  assert.equal(date("morgenvoormiddag"), "2026-12-16");
  assert.equal(date("zondagnamiddag"), "2026-12-20");
  assert.equal(date("friday evening"), "2026-12-18");
  assert.equal(date("tomorrow morning"), "2026-12-16");
  assert.equal(date("overmorgen 's avonds"), "2026-12-17");
  assert.equal(date("tonight"), "2026-12-15");
  assert.equal(date("vanavond"), "2026-12-15");
  // Een dag van de maand zonder maand: de eerstvolgende, vandaag meegeteld.
  assert.equal(date("de 23e"), "2026-12-23");
  assert.equal(date("22nd"), "2026-12-22");
  assert.equal(date("the 15th"), "2026-12-15");
  assert.equal(date("14"), "2027-01-14");
  assert.equal(dayOf("31", "2027-01-31")?.date, "2027-01-31");
  assert.equal(dayOf("31", "2027-02-01")?.date, "2027-03-31");
  // Geen dag, of meer dan een dag: dan gebruikt de gsm het antwoord niet.
  for (const words of ["binnenkort", "vrijdag bij oma", "vrijdag 15u", "volgende week", "kerstavond", "32", "over veel dagen"]) {
    assert.equal(dayOf(words, "2026-12-15"), null, words);
  }
});

test("AI: de gsm rekent het uur zelf uit, uit de uurwoorden van de zin", () => {
  const hour = (text, part = "") => readHour(text, part);
  // Nederlands: "half vier" is een half uur voor vier.
  assert.equal(hour("half vier"), "15:30");
  assert.equal(hour("half drie"), "14:30");
  assert.equal(hour("half tien"), "09:30");
  assert.equal(hour("half negen", "pm"), "20:30");
  assert.equal(hour("half een"), "12:30");
  assert.equal(hour("half 4"), "15:30");
  assert.equal(hour("kwart voor vijf"), "16:45");
  assert.equal(hour("kwart over negen"), "09:15");
  assert.equal(hour("kwart na twee"), "14:15");
  assert.equal(hour("kwart voor een"), "12:45");
  // Engels.
  assert.equal(hour("half past two"), "14:30");
  assert.equal(hour("half past eight", "pm"), "20:30");
  assert.equal(hour("quarter past seven"), "07:15");
  assert.equal(hour("quarter to five"), "16:45");
  assert.equal(hour("noon"), "12:00");
  assert.equal(hour("eleven"), "11:00");
  // Cijfers, in elke schrijfwijze.
  assert.equal(hour("3 uur"), "15:00");
  assert.equal(hour("om 3 uur"), "15:00");
  assert.equal(hour("9u"), "09:00");
  assert.equal(hour("13u30"), "13:30");
  assert.equal(hour("9.30"), "09:30");
  assert.equal(hour("7:30", "pm"), "19:30");
  assert.equal(hour("15:00"), "15:00");
  assert.equal(hour("06:30"), "06:30");
  assert.equal(hour("8pm"), "20:00");
  assert.equal(hour("8 pm"), "20:00");
  assert.equal(hour("12am"), "00:00");
  assert.equal(hour("10 am", "pm"), "10:00");
  // Het dagdeel: bij het uur zelf, of bij de dag.
  assert.equal(hour("zeven uur 's avonds"), "19:00");
  assert.equal(hour("tien uur in de voormiddag"), "10:00");
  assert.equal(hour("10 in the morning"), "10:00");
  assert.equal(hour("2 in the afternoon"), "14:00");
  assert.equal(hour("acht uur", partOf(["zaterdagavond"])), "20:00");
  assert.equal(hour("half elf", partOf(["morgenvoormiddag"])), "10:30");
  assert.equal(hour("9", partOf(["vrijdagmorgen"])), "09:00");
  assert.equal(hour("zes"), "18:00");
  assert.equal(hour("zes", "am"), "06:00");
  // "Morgen" en "overmorgen" zijn een dag, geen ochtend.
  assert.equal(partOf(["morgen"]), "");
  assert.equal(partOf(["overmorgen", "3 uur"]), "");
  assert.equal(partOf(["vanavond"]), "pm");
  assert.equal(partOf(["tonight"]), "pm");
  // Geen uur: dan gebruikt de gsm het antwoord niet.
  for (const text of ["straks", "25 uur", "half dertien", "kwart", "9 of 10", "13pm", "9:75", ""]) assert.equal(hour(text), null, text);
  // Begin en einde. Zet het model beide in het eerste veld, dan splitst de gsm.
  assert.deepEqual(readHours("twee", "half vier", ""), { start: "14:00", end: "15:30" });
  assert.deepEqual(readHours("two to four in the afternoon", "", ""), { start: "14:00", end: "16:00" });
  assert.deepEqual(readHours("8 tot 10", "", "pm"), { start: "20:00", end: "22:00" });
  assert.deepEqual(readHours("5 and 6", "", ""), { start: "17:00", end: "18:00" });
  assert.deepEqual(readHours("9-17", "", ""), { start: "09:00", end: "17:00" });
  assert.deepEqual(readHours("11", "1", ""), { start: "11:00", end: "13:00" });
  // "Quarter to five" is zelf een uur: niet splitsen.
  assert.deepEqual(readHours("quarter to five", "", ""), { start: "16:45", end: "" });
  assert.deepEqual(readHours("", "", ""), { start: "", end: "" });
  for (const [start, end] of [["14", "10"], ["", "10"], ["straks", ""], ["8 tot later", ""], ["8 tot 9 tot 10", ""]]) assert.equal(readHours(start, end, ""), null, `${start} | ${end}`);
});

test("AI: wat het model aanwijst, moet uit de zin komen", () => {
  const sentence = "ik moet vrijdag om 13u30 naar de tandarst, daarna 9u les";
  assert.ok(fromSentence("vrijdag", sentence));
  assert.ok(fromSentence("13u30", sentence));
  // Dezelfde cijfers, anders geschreven, is hetzelfde uur.
  assert.ok(fromSentence("13:30", sentence));
  assert.ok(fromSentence("09:00", sentence));
  // Een tikfout verbeteren mag.
  assert.ok(fromSentence("tandarts", sentence));
  // Verzinnen niet: een ander uur, een andere dag, een woord dat er niet staat.
  assert.ok(!fromSentence("15:00", sentence));
  assert.ok(!fromSentence("14u", sentence));
  assert.ok(!fromSentence("zaterdag", sentence));
  assert.ok(!fromSentence("morgen", sentence));
  assert.ok(!fromSentence("les bij oma", sentence));

  const parts = (text, answer) => resolveAi(checkAiAnswer(aiAnswer(answer)), text, "2026-12-15");
  assert.deepEqual(parts("we gaan zaterdagavond om half negen naar de cinema", { action: "add", title: "cinema", day: "zaterdagavond", start: "half negen" }), {
    action: "add", title: "cinema", date: "2026-12-19", start: "20:30", end: "", to: null, shift: 0,
  });
  assert.deepEqual(parts("we hebben vrijdag teamvergadering van twee tot half vier", { action: "add", title: "teamvergadering", day: "vrijdag", start: "twee", end: "half vier" }), {
    action: "add", title: "teamvergadering", date: "2026-12-18", start: "14:00", end: "15:30", to: null, shift: 0,
  });
  // "'s Avonds" telt voor beide uren, ook als het model het niet mee aanwees.
  for (const end of ["10 's avonds", "10"]) {
    const bowling = parts("bowlen zaterdag van 8 tot 10 's avonds", { action: "add", title: "bowlen", day: "zaterdag", start: "8", end });
    assert.deepEqual([bowling.start, bowling.end], ["20:00", "22:00"]);
  }
  // Bij verplaatsen telt het dagdeel van de oude plaats niet voor het nieuwe uur.
  assert.equal(parts("zet de les van morgenochtend naar 4 uur", { action: "move", title: "les", day: "morgenochtend", to_start: "4 uur" }).to.start, "16:00");
  // Een verbindingswoord in de naam van iets nieuws mag ("with"). Een verzonnen woord niet.
  const coffee = { action: "add", day: "thursday", start: "half past ten" };
  assert.equal(parts("I'm meeting Tom for coffee on Thursday at half past ten", { ...coffee, title: "coffee with Tom" }).start, "10:30");
  assert.equal(parts("I'm meeting Tom for coffee on Thursday at half past ten", { ...coffee, title: "coffee with Sarah" }), null);
  // Het uur stond bij de dag: de gsm splitst op "at" of "om".
  const split = parts("I have a dentist appointment on Thursday at half past two", { action: "add", title: "dentist appointment", day: "thursday at half past two" });
  assert.deepEqual([split.date, split.start], ["2026-12-17", "14:30"]);
  assert.equal(parts("zet de les van morgen naar vrijdag om 9u", { action: "move", title: "les", day: "morgen", to_day: "vrijdag om 9u" }).to.start, "09:00");
  // Het model rekende zelf (15:00 staat niet in de zin), of verzon een uur: geen blad.
  assert.equal(parts("ik moet vrijdag om 3 uur naar de tandarts", { action: "add", title: "tandarts", day: "vrijdag", start: "15:00" }), null);
  assert.equal(parts("kan de training van donderdag een half uur vroeger", { action: "move", title: "training", day: "donderdag", to_start: "09:30" }), null);
  assert.equal(parts("op kerstavond eten bij oma om zes uur", { action: "add", title: "eten bij oma", day: "vandaag", start: "zes uur" }), null);
  // Een einde voor het begin klopt niet.
  assert.equal(parts("werk zaterdag van 14 tot 10", { action: "add", title: "werk", day: "zaterdag", start: "14", end: "10" }), null);
});

test("AI: toevoegen loopt door dezelfde regels als een getypte zin", () => {
  const dentist = aiRead("ik moet vrijdag om 3 uur naar de tandarts", { action: "add", title: "tandarts", day: "vrijdag", start: "3 uur" });
  assert.deepEqual([dentist.state, dentist.quick.title, dentist.quick.date, dentist.quick.start, dentist.quick.end], ["add", "tandarts", "2026-12-18", "15:00", "16:00"]);
  // De naam van een sjabloon kiest dat sjabloon, met zijn uren als de zin er geen had.
  const work = aiRead("ik moet zaterdag gaan werken, zet werk erin", { action: "add", title: "werk", day: "zaterdag" });
  assert.deepEqual([work.quick.templateId, work.quick.date, work.quick.start, work.quick.end], [1, "2026-12-19", "09:00", "17:00"]);
  // Zonder dag: vandaag, zoals bij "concert 20u".
  assert.equal(aiRead("we gaan naar een concert van 20u tot 22u30", { action: "add", title: "concert", start: "20u", end: "22u30" }).quick.date, "2026-12-15");
  assert.equal(aiRead("de 23e ga ik naar de kerstmarkt", { action: "add", title: "kerstmarkt", day: "de 23e" }).quick.date, "2026-12-23");
  // Woorden die geen dag zijn: de gsm raadt niet.
  assert.deepEqual(aiRead("ooit naar de tandarts om 3 uur", { action: "add", title: "tandarts", day: "ooit", start: "3 uur" }), { state: "unknown" });
});

test("AI: een wijziging zoekt het blok in de kopie, het model kent de agenda niet", () => {
  const later = aiRead("zet de training van vrijdag een uurtje later", { action: "move", title: "training", day: "vrijdag", shift_minutes: 60 });
  assert.deepEqual([later.state, later.change.block.key, later.change.to], ["ready", "activity:3", { date: "2026-12-18", start_time: "20:00", end_time: "21:30" }]);
  // De richting staat in de zin: geeft het model ze verkeerd, dan telt het woord.
  assert.equal(aiRead("zet de training van vrijdag een half uurtje later", { action: "move", title: "training", day: "vrijdag", shift_minutes: -30 }).change.to.start_time, "19:30");
  assert.equal(aiRead("can the training on friday start an hour earlier", { action: "move", title: "training", day: "friday", shift_minutes: 60 }).change.to.start_time, "18:00");
  // Een week later, en een half uur vroeger.
  assert.equal(aiRead("de training is een week later", { action: "move", title: "training", shift_minutes: 7 * 24 * 60 }).change.to.date, "2026-12-25");
  assert.equal(aiRead("de movie begint een half uur vroeger", { action: "move", title: "movie", shift_minutes: -30 }).change.to.start_time, "15:30");
  // Een woord te veel van het model ("film" staat niet in de titel van het blok): het andere woord vindt het.
  const moved = aiRead("de film doomsdag van morgen begint pas om 18u", { action: "move", title: "film doomsdag", day: "morgen", to_start: "18u" });
  assert.deepEqual([moved.change.block.key, moved.change.to], ["activity:9", { date: "2026-12-16", start_time: "18:00", end_time: "19:00" }]);
  // Een losse dagnaam als nieuwe dag is die dag in de week van het blok, zoals bij een getypte zin.
  assert.deepEqual(
    aiRead("zet werk van zaterdag op zondag van 10 tot 14", { action: "move", title: "werk", day: "zaterdag", to_day: "zondag", to_start: "10", to_end: "14" }).change.to,
    { date: "2026-12-20", start_time: "10:00", end_time: "14:00" },
  );
  assert.equal(aiRead("de training gaat door op volgende week vrijdag", { action: "move", title: "training", to_day: "volgende week vrijdag" }).change.to.date, "2026-12-25");
  // "Cancel" bij een eigen activiteit is verwijderen, bij een les doorstrepen: zoals bij de regels.
  assert.equal(aiRead("I can't go to training on friday", { action: "cancel", title: "training", day: "friday" }).change.kind, "delete");
  assert.equal(aiRead("er is geen testvak", { action: "cancel", title: "testvak" }).change.kind, "cancel");
  assert.equal(aiRead("haal testvak eruit", { action: "delete", title: "testvak" }).change.kind, "delete");
  // Meer blokken: kiezen. Geen blok: zeggen. Nooit raden.
  assert.equal(aiRead("haal werk eruit", { action: "delete", title: "werk" }).state, "choose");
  assert.deepEqual(aiRead("haal yoga eruit", { action: "delete", title: "yoga" }), { state: "problem", text: 'Ik vind geen "yoga" in de komende acht weken.' });
  assert.equal(aiRead("training vier uur later", { action: "move", title: "training", shift_minutes: 4 * 60 }).text, "Dat loopt over middernacht. Verplaats het op je pc, in de agenda.");
  assert.equal(aiRead("training een week vroeger", { action: "move", title: "training", shift_minutes: -7 * 24 * 60 }).text, "Die dag is al voorbij.");
  assert.match(aiRead("haal training eruit", { action: "delete", title: "training" }, null).text, /Je pc stuurde je agenda nog niet/);
  // Het model noemt een blok dat niet in de zin staat: de gsm doet er niets mee.
  assert.deepEqual(aiRead("haal dat ding van morgen eruit", { action: "delete", title: "training", day: "morgen" }), { state: "unknown" });
});

test("AI: niet begrepen, en wat de gsm zegt als het model niet kan helpen", () => {
  assert.deepEqual(readAi({ action: "unknown" }, "hoe gaat het", askNow, AI_TEMPLATES, changeAgenda), { state: "unknown" });
  assert.equal(checkAiAnswer(null), null);
  assert.equal(checkAiAnswer({ action: "add", title: "x" }), null);
  // Uren bij een wijziging horen er niet: dat stuurt de Worker nooit.
  assert.equal(checkAiAnswer(aiAnswer({ action: "delete", title: "training", start: "19u" })), null);
  assert.equal(checkAiAnswer(aiAnswer({ action: "delete", title: "training", day: "<b>" })), null);
  assert.match(aiProblem(0), /Geen internet/);
  assert.match(aiProblem(429), /op voor vandaag/);
  assert.match(aiProblem(503), /antwoordt nu niet/);
  assert.match(AI_UNKNOWN, /begrijpt het AI-model ook niet/);
});
