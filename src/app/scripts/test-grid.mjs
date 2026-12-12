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
