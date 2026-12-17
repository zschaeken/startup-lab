// Verzonnen demo-data voor `npm run dev` in een gewone browser (zonder Tauri en zonder Rust).
// Zo kan je schermen, maten en lege toestanden nakijken zonder een zware build.
// Dit bestand laadt alleen in dev (zie routes/+layout.ts) en zit dus niet in de app.
//
// Kies een scenario in de adresbalk, bv. http://localhost:1420/?demo=many
//   full (standaard), late, many, empty, welcome, failed, syncfail, savefail
//   show: een nette week zonder randgevallen, voor schermbeelden (de downloadpagina in site/)
// Met `&photo=soft` of `&photo=clear` erbij krijgt de demo een getekende foto als achtergrond.
// Met `&phone=paired` is er al een gekoppelde gsm met een paar opdrachten, met `&phone=arrive`
// stuurt een gekoppelde gsm meteen bij het openen een opdracht, met `&phone=change` verplaatst
// die gsm een activiteit die er al stond.
import type { ActivityKind, CardFeedView, ColorName, DayView, FeedRow, Link, NewsItem, PhoneView, Template, TrashItem, WeekItem, WeekView } from "../types.ts";

const COLORS: ColorName[] = ["blue", "green", "indigo", "purple", "pink", "orange", "teal", "brown"];

function scenario(): string {
  return new URLSearchParams(location.search).get("demo") ?? "full";
}

/** `&photo=soft` of `&photo=clear`: een getekende foto als achtergrond, om het glas na te kijken. */
function demoGlass(): string | null {
  return new URLSearchParams(location.search).get("photo");
}

function isEmpty(): boolean {
  return scenario() === "empty" || scenario() === "welcome";
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function timeText(minute: number): string {
  return `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
}

function dateText(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

let nextKey = 0;

function item(fields: Partial<WeekItem> & { title: string }): WeekItem {
  return {
    source: "Outlook",
    kind: "outlook",
    course: fields.title,
    course_name: null,
    color: "blue",
    description: null,
    location: null,
    url: null,
    teacher: null,
    activity: null,
    is_deadline: false,
    start_time: null,
    end_time: null,
    start_minute: null,
    end_minute: null,
    lane: 0,
    lanes: 1,
    activity_id: null,
    repeats: false,
    item_key: `demo-${nextKey++}`,
    priority: false,
    yielded: false,
    cancelled: false,
    moved: false,
    overlaps: [],
    ...fields,
  };
}

function timed(title: string, start: number, end: number, extra: Partial<WeekItem> = {}): WeekItem {
  return item({ title, start_minute: start, end_minute: end, start_time: timeText(start), end_time: timeText(end), ...extra });
}

function lesson(title: string, start: number, end: number, color: ColorName, extra: Partial<WeekItem> = {}): WeekItem {
  return timed(title, start, end, { color, location: "B204", teacher: "J. Peeters", activity: "Hoorcollege", ...extra });
}

function activity(title: string, start: number, end: number, color: ColorName, id: number, extra: Partial<WeekItem> = {}): WeekItem {
  return timed(title, start, end, { source: "Eigen", kind: "activity", color, activity_id: id, ...extra });
}

function deadline(title: string, course: string, color: ColorName, time: string | null = null): WeekItem {
  return item({
    source: "Canvas",
    kind: "canvas",
    title,
    course,
    course_name: course,
    color,
    is_deadline: true,
    start_time: time,
    url: "https://example.com/opdracht",
    description: "Assignment content\nLever je verslag in als pdf. Maximum 4 pagina's.",
  });
}

function monday(offsetWeeks: number): Date {
  const now = new Date();
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7) + offsetWeeks * 7);
  return day;
}

/** ISO-weeknummer: de week van de eerste donderdag is week 1. */
function weekNumber(start: Date): number {
  const thursday = new Date(Date.UTC(start.getFullYear(), start.getMonth(), start.getDate() + 3));
  const firstDay = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  return Math.ceil(((thursday.getTime() - firstDay) / 86_400_000 + 1) / 7);
}

// ---- Examenperiode ----
// De blok begint over twee weken, zodat deze en volgende week blijven zoals ze zijn.
function weekDay(offsetWeeks: number, weekday: number): string {
  const day = monday(offsetWeeks);
  day.setDate(day.getDate() + weekday);
  return dateText(day);
}

const demoPeriod =
  isEmpty() || scenario() === "show"
    ? null
    : { blok: weekDay(2, 0), start: weekDay(3, 0), end: weekDay(5, 4), study: { from: "09:00", to: "21:00", block: 90 } };

const DEMO_EXAMS: { date: string; title: string; start: number; end: number; color: ColorName }[] = [
  { date: weekDay(3, 1), title: "Examen Data Science", start: 540, end: 720, color: "green" },
  { date: weekDay(3, 4), title: "Examen Internet of Things", start: 810, end: 990, color: "teal" },
  { date: weekDay(4, 2), title: "Examen Cloud Platforms", start: 540, end: 720, color: "orange" },
  { date: weekDay(5, 0), title: "Examen Security", start: 810, end: 960, color: "pink" },
];

/** In de blok en de examens is er geen les meer: alleen de examens, je werk en je sport. */
function fillPeriod(day: DayView) {
  if (!demoPeriod || day.date < demoPeriod.blok || day.date > demoPeriod.end) return;
  day.timed = day.timed.filter((entry) => entry.source !== "Outlook");
  day.top = day.top.filter((entry) => entry.source !== "Outlook");
  for (const exam of DEMO_EXAMS.filter((entry) => entry.date === day.date)) {
    day.timed.push(lesson(exam.title, exam.start, exam.end, exam.color, { activity: "Examen", location: "Aula 2" }));
  }
}

function fillDay(day: DayView, index: number) {
  if (index === 0) {
    day.timed.push(lesson("Data Science", 510, 630, "green"), lesson("Cloud Platforms", 645, 765, "orange"));
    day.timed.push(lesson("IT Project", 825, 1065, "purple"));
  }
  if (index === 1) {
    day.timed.push(lesson("Internet of Things", 510, 630, "teal"));
    day.timed.push(lesson("Big Data en machine learning met een heel lange vaknaam", 810, 930, "indigo"));
    day.timed.push(lesson("Security", 945, 1065, "pink", { cancelled: true }));
    day.top.push(deadline("Labo 4: sensoren uitlezen en doorsturen naar de cloud met MQTT", "Internet of Things", "teal", "23:59"));
    day.top.push(deadline("Reflectieverslag stage", "Professional Skills", "brown"));
  }
  if (index === 2) {
    // Deze twee overlappen. Banen en "overlapt met" rekent `layoutDay` uit, zoals hub-core.
    day.timed.push(lesson("Cloud Platforms", 600, 720, "orange"), activity("Tandarts", 630, 690, "pink", 7, { location: "Geel" }));
    day.timed.push(lesson("Kort overleg", 780, 810, "brown"));
    day.top.push(item({ title: "Studiedag (geen les voor het eerste jaar)", color: "green" }));
    day.top.push(deadline("Quiz hoofdstuk 5", "Data Science", "green", "12:00"));
  }
  if (index === 3) {
    day.timed.push(lesson("Data Science", 510, 750, "green"));
    // Een eigen activiteit zonder uur: die kan je naar een uur slepen.
    day.top.push(item({ title: "Winkel", source: "Eigen", kind: "work", color: "blue", activity_id: 9, course: "tpl:1", course_name: "Winkel" }));
    day.timed.push(activity("Training", 1140, 1230, "green", 3, { course: "tpl:2", course_name: "Voetbal", repeats: true, location: "Sportpark" }));
  }
  if (index === 4) {
    day.timed.push(lesson("IT Project", 540, 720, "purple"));
    for (let count = 1; count <= 5; count++) {
      day.top.push(deadline(`Opdracht ${count}: een titel die vrij lang is`, "IT Project", "purple", count % 2 ? "17:00" : null));
    }
  }
  if (index === 5) {
    day.timed.push(activity("Winkel", 540, 1020, "blue", 1, { kind: "work", course: "tpl:1", course_name: "Winkel", location: "Turnhout" }));
  }
}

// "show": een gewone week met korte namen. De andere scenario's zoeken net de randgevallen op
// (lange titels, vijf deadlines op een dag), en dat staat raar op een beeld voor de website.
function fillShowDay(day: DayView, index: number) {
  if (index === 0) {
    day.timed.push(lesson("Data Science", 510, 630, "green"), lesson("Cloud Platforms", 645, 765, "orange"));
    day.timed.push(lesson("IT Project", 825, 1020, "purple", { activity: "Werkcollege", location: "C105" }));
  }
  if (index === 1) {
    day.timed.push(lesson("Internet of Things", 510, 630, "teal", { location: "Labo 2" }));
    day.timed.push(lesson("Machine Learning", 810, 930, "indigo"), lesson("Security", 945, 1065, "pink"));
    day.top.push(deadline("Labo 4: sensoren uitlezen", "Internet of Things", "teal", "23:59"));
  }
  if (index === 2) {
    day.timed.push(lesson("Cloud Platforms", 600, 720, "orange"));
    day.timed.push(lesson("Teamoverleg", 810, 870, "purple", { activity: "Overleg", location: "C105" }));
    day.timed.push(activity("Training", 1140, 1230, "green", 3, { course: "tpl:2", course_name: "Voetbal", repeats: true, location: "Sportpark" }));
    day.top.push(deadline("Quiz hoofdstuk 5", "Data Science", "green", "12:00"));
  }
  if (index === 3) {
    day.timed.push(lesson("Data Science", 510, 750, "green"));
    day.timed.push(activity("Winkel", 1020, 1260, "blue", 1, { kind: "work", course: "tpl:1", course_name: "Winkel", location: "Turnhout" }));
  }
  if (index === 4) {
    day.timed.push(lesson("IT Project", 540, 720, "purple", { activity: "Werkcollege", location: "C105" }));
    day.top.push(deadline("Verslag sprint 2", "IT Project", "purple", "17:00"));
    day.top.push(deadline("Reflectieverslag", "Professional Skills", "brown"));
  }
  if (index === 5) {
    day.timed.push(activity("Winkel", 540, 1020, "blue", 1, { kind: "work", course: "tpl:1", course_name: "Winkel", location: "Turnhout" }));
  }
}

// "late": drie lessen laat op de avond, zodat de kaart Vandaag ook 's avonds gevuld is.
function addLateLessons(day: DayView) {
  day.timed.push(lesson("Avondles recht en ethiek in de informatica", 1380, 1400, "blue"));
  day.timed.push(lesson("Avondles twee", 1400, 1420, "green"), lesson("Avondles drie", 1420, 1439, "orange"));
}

// ---- Toevoegen, aanpassen, slepen en de prullenbak, nagespeeld ----
// De echte app bewaart dit in de database. Hier onthouden we het tot de pagina herlaadt.
type Known = { item: WeekItem; date: string };
const known = new Map<string, Known>();
// Wat de gebruiker veranderde aan iets dat al in de agenda stond: een andere dag, andere uren
// of een andere tekst. Per sleutel, zodat het ook in een andere week of maand terugkomt.
type Change = { date: string; start: number | null; end: number | null; fields: Partial<WeekItem> };
const changes = new Map<string, Change>();
// Wat de gebruiker in de demo aanduidde als "gaat niet door" (of, bij een deadline, "klaar").
const marks = new Map<string, boolean>();
const trashed = new Map<string, Known>();
// Eigen activiteiten die in de demo zijn toegevoegd.
const added: Known[] = [];
let nextActivity = 1000;

/** Een vaste sleutel per dag en plaats, zodat een verplaatsing een herlading overleeft. */
function nameItems(day: DayView) {
  [...day.top, ...day.timed].forEach((entry, index) => {
    const own = entry.activity_id !== null;
    entry.item_key = `${own ? "activity" : "feed"}:${day.date}:${index}`;
    // Elke week toont dezelfde demo-activiteiten: een eigen nummer per dag houdt ze uit elkaar.
    if (own) entry.activity_id = Number(day.date.replace(/-/g, "")) * 100 + index;
    known.set(entry.item_key, { item: entry, date: day.date });
  });
}

/** Zet de toegevoegde activiteiten van deze dag erbij. */
function addOwn(day: DayView) {
  for (const { item: entry, date } of added) {
    if (date !== day.date) continue;
    (entry.start_minute === null ? day.top : day.timed).push({ ...entry });
  }
}

/** Het item zoals het nu in de agenda staat: de basis met wat de gebruiker eraan veranderde. */
function shown(key: string): Known | null {
  const base = known.get(key);
  if (!base) return null;
  const change = changes.get(key);
  if (!change) return base;
  const entry: WeekItem = { ...base.item, ...change.fields, start_minute: change.start, end_minute: change.end };
  entry.start_time = change.start === null ? null : timeText(change.start);
  entry.end_time = change.end === null ? null : timeText(change.end);
  // Alleen een les uit een agenda onthoudt dat ze afwijkt van de bron.
  entry.moved = base.item.activity_id === null;
  return { item: entry, date: change.date };
}

/** Haalt weg wat in de prullenbak ligt en zet wat veranderd is op zijn nieuwe dag en uur. */
function applyChanges(days: DayView[]) {
  const gone = (entry: WeekItem) => trashed.has(entry.item_key) || changes.has(entry.item_key);
  for (const day of days) {
    day.top = day.top.filter((entry) => !gone(entry));
    day.timed = day.timed.filter((entry) => !gone(entry));
  }
  // Niet alleen wat in deze week stond: een blok kan ook uit een andere week hierheen gesleept zijn.
  for (const key of changes.keys()) {
    const now = shown(key);
    const target = now && days.find((day) => day.date === now.date);
    if (!now || !target || trashed.has(key)) continue;
    (now.item.start_minute === null ? target.top : target.timed).push({ ...now.item });
  }
  for (const entry of days.flatMap((day) => [...day.top, ...day.timed])) {
    const mark = marks.get(entry.item_key);
    if (mark !== undefined) entry.cancelled = mark;
  }
}

function minuteOf(text: string): number {
  const [hours, minutes] = text.split(":").map(Number);
  return hours * 60 + minutes;
}

/** Begin en einde in minuten, of twee keer null voor "zonder uur". Zelfde regels als hub-core. */
function timePair(startText: string, endText: string): [number | null, number | null] {
  if (!startText && !endText) return [null, null];
  if (!startText || !endText) throw "vul zowel een begin- als een einduur in, of geen van beide voor een hele dag";
  const start = minuteOf(startText);
  const end = minuteOf(endText);
  if (start === end) throw "begin- en einduur zijn hetzelfde";
  // Een einde voor het begin is in de echte app de volgende dag. De demo stopt om middernacht.
  return [start, end < start ? 1440 : end];
}

/** De eerste datum, en bij herhalen elke week dezelfde weekdag tot en met `until`. */
function repeatDates(first: string, until: string): string[] {
  if (!until) return [first];
  if (until < first) throw "de herhaling stopt voor de eerste datum";
  const dates: string[] = [];
  const [year, month, day] = first.split("-").map(Number);
  for (let week = 0; week < 60; week++) {
    const date = dateText(new Date(year, month - 1, day + week * 7));
    if (date > until) break;
    dates.push(date);
  }
  return dates;
}

let templateList: Template[] | null = null;

function templates(): Template[] {
  templateList ??= buildTemplates();
  return templateList;
}

function saveTemplate(id: number | null, input: Record<string, unknown>): Template {
  const text = (name: string) => String(input[name] ?? "").trim();
  const name = text("name");
  if (!name) throw "vul de naam in";
  if (templates().some((entry) => entry.id !== id && entry.name.toLowerCase() === name.toLowerCase())) {
    throw `er bestaat al een sjabloon "${name}"`;
  }
  timePair(text("start_time"), text("end_time"));
  const old = templates().find((entry) => entry.id === id);
  const saved: Template = {
    id: old?.id ?? Math.max(0, ...templates().map((entry) => entry.id)) + 1,
    kind: (text("kind") || "free") as ActivityKind,
    name,
    location: text("location") || null,
    start_time: text("start_time") || null,
    end_time: text("end_time") || null,
    break_minutes: 0,
    color: (text("color") || old?.color || "blue") as ColorName,
  };
  templateList = old ? templates().map((entry) => (entry === old ? saved : entry)) : [...templates(), saved];
  return saved;
}

/** Zoals `plan_activities` in hub-core: een activiteit, of een per week bij herhalen. Geeft de sleutels. */
function addActivities(input: Record<string, unknown>): string[] {
  const text = (name: string) => String(input[name] ?? "").trim();
  const template = templates().find((entry) => entry.id === input.template_id) ?? null;
  const kind = template?.kind ?? "free";
  let title = text("title") || template?.name || "";
  if (kind === "match") {
    if (!text("opponent")) throw "vul de tegenstander in";
    title = input.away ? `Uitmatch bij ${text("opponent")}` : `Thuismatch tegen ${text("opponent")}`;
  }
  if (!title) throw "vul de titel in";
  if (!text("date")) throw "kies een datum";
  const [start, end] = timePair(text("start_time"), text("end_time"));
  const lines: string[] = [];
  if (kind === "match" && text("meet_time")) lines.push(`Verzamelen om ${text("meet_time")}`);
  if (text("note")) lines.push(text("note"));
  const ownPlace = kind === "match" && input.away ? null : (template?.location ?? null);
  const dates = repeatDates(text("date"), text("repeat_until"));
  const keys: string[] = [];
  for (const date of dates) {
    const id = nextActivity++;
    const entry = item({
      title,
      source: "Eigen",
      kind: "activity",
      color: template?.color ?? "blue",
      activity_id: id,
      course: template ? `tpl:${template.id}` : title,
      course_name: template?.name ?? null,
      location: text("location") || ownPlace,
      description: lines.join("\n") || null,
      repeats: dates.length > 1,
      start_minute: start,
      end_minute: end,
      start_time: start === null ? null : timeText(start),
      end_time: end === null ? null : timeText(end),
      item_key: `activity:new:${id}`,
    });
    added.push({ item: entry, date });
    known.set(entry.item_key, { item: entry, date });
    keys.push(entry.item_key);
  }
  return keys;
}

/** Zoals `update_activity`: alle velden van een eigen activiteit in een keer. */
function updateActivity(id: number, edit: Record<string, unknown>) {
  const text = (name: string) => String(edit[name] ?? "").trim();
  const key = [...known.keys()].find((name) => known.get(name)?.item.activity_id === id);
  if (!key) throw "die activiteit bestaat niet meer";
  if (!text("title")) throw "vul de titel in";
  if (!text("date")) throw "kies een datum";
  const [start, end] = timePair(text("start_time"), text("end_time"));
  const fields = { title: text("title"), location: text("location") || null, description: text("description") || null };
  changes.set(key, { date: text("date"), start, end, fields });
}

/** Zoals `move_item`: een andere dag en een ander beginuur. Zonder einde blijft de duur. */
function moveItem(key: string, date: string, startText: string, endText: string | null) {
  const now = shown(key);
  if (!now) throw "dat staat niet meer in de agenda";
  const start = minuteOf(startText);
  // Iets dat een hele dag duurde, krijgt een uur.
  const length = now.item.start_minute === null || now.item.end_minute === null ? 60 : now.item.end_minute - now.item.start_minute;
  const end = endText ? minuteOf(endText) : start + length;
  if (end <= start) throw "het einduur moet na het beginuur liggen";
  changes.set(key, { date, start, end, fields: changes.get(key)?.fields ?? {} });
}

/** Banen naast elkaar voor blokken die overlappen, en wie met wie overlapt. */
function layoutDay(day: DayView) {
  day.timed.sort((a, b) => (a.start_minute ?? 0) - (b.start_minute ?? 0));
  let group: WeekItem[] = [];
  let groupEnd = 0;
  const close = () => {
    const lanes = Math.max(1, ...group.map((entry) => entry.lane + 1));
    for (const entry of group) entry.lanes = lanes;
    group = [];
  };
  for (const entry of day.timed) {
    const start = entry.start_minute ?? 0;
    const end = entry.end_minute ?? start;
    if (group.length > 0 && start >= groupEnd) close();
    const taken = group.filter((other) => (other.end_minute ?? 0) > start).map((other) => other.lane);
    let lane = 0;
    while (taken.includes(lane)) lane++;
    entry.lane = lane;
    entry.overlaps = [];
    group.push(entry);
    groupEnd = Math.max(groupEnd, end);
  }
  close();
  for (const entry of day.timed) {
    if (entry.cancelled) continue;
    entry.overlaps = day.timed
      .filter((other) => other !== entry && !other.cancelled)
      .filter((other) => (other.start_minute ?? 0) < (entry.end_minute ?? 0) && (other.end_minute ?? 0) > (entry.start_minute ?? 0))
      .map((other) => ({ key: other.item_key, title: other.title, priority: other.priority }));
  }
}

function buildTrash(): TrashItem[] {
  return [...trashed.entries()].reverse().map(([key, { item: entry, date }]) => ({
    item_key: key,
    title: entry.title,
    source: entry.source,
    date,
    start_time: entry.start_minute !== null ? entry.start_time : null,
    end_time: entry.end_time,
    days_left: 30,
  }));
}

function buildWeek(start: Date): WeekView {
  const today = dateText(new Date());
  const days: DayView[] = [];
  for (let index = 0; index < 7; index++) {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    const day: DayView = { date: dateText(date), is_today: dateText(date) === today, top: [], timed: [] };
    if (scenario() === "show") fillShowDay(day, index);
    else if (!isEmpty()) fillDay(day, index);
    if (scenario() === "late" && day.is_today) addLateLessons(day);
    fillPeriod(day);
    nameItems(day);
    addOwn(day);
    days.push(day);
  }
  applyChanges(days);
  days.forEach(layoutDay);
  return { start: dateText(start), week_number: weekNumber(start), first_hour: 8, last_hour: scenario() === "late" ? 24 : 21, days };
}

function buildMonth(offsetMonths: number) {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() + offsetMonths, 1);
  const start = new Date(first);
  start.setDate(1 - ((first.getDay() + 6) % 7));
  const weeks: WeekView[] = [];
  for (let index = 0; index < 6; index++) {
    const weekStart = new Date(start);
    weekStart.setDate(start.getDate() + index * 7);
    weeks.push(buildWeek(weekStart));
  }
  return { month: dateText(first), weeks };
}

// Verzonnen logo's voor een paar demo-links, als kleine SVG. De rest houdt een letter.
const DEMO_LOGOS: Record<string, [string, string]> = {
  Canvas: ["#e4060f", "M16 7a9 9 0 1 0 9 9M16 12a4 4 0 1 0 4 4"],
  Outlook: ["#0f6cbd", "M7 10h18v12H7zM7 10l9 7 9-7"],
  Loonbrieven: ["#1f9d55", "M10 7h12v18H10zM13 12h6M13 16h6M13 20h3"],
  Planning: ["#17171a", "M8 9h16v15H8zM8 14h16M12 6v5M20 6v5"],
  Teams: ["#5b5fc7", "M9 11h14M16 11v12"],
};

function demoIcon(name: string): string | null {
  const logo = DEMO_LOGOS[name];
  if (!logo) return null;
  const [color, path] = logo;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="${color}"/><path d="${path}" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function buildLinks(): Link[] {
  if (isEmpty()) return [];
  const links: Link[] = [];
  const add = (name: string, group: string, favorite = false) => {
    const id = links.length + 1;
    const host = name.toLowerCase().replace(/[^a-z]/g, "");
    links.push({ id, name, url: `https://${host}.example.com/`, group, favorite, color: COLORS[id % 8], letter: name[0].toUpperCase(), icon: demoIcon(name) });
  };
  const tidy = ["Canvas", "Outlook", "Teams", "Rooster", "Bibliotheek", "Printen"];
  const school = scenario() === "show" ? tidy : [...tidy.slice(0, 5), "Printen op school", "Studentenkaart", "Een link met een heel lange naam"];
  school.forEach((name, index) => add(name, "School", index < 2));
  add("Loonbrieven", "Werk", true);
  add("Planning", "Werk", true);
  add("GitHub", "Tools", true);
  add("Figma", "Tools");
  add("ChatGPT", "Tools");
  if (scenario() === "many") for (let count = 0; count < 14; count++) add(`Favoriet ${count}`, `Map ${count % 5}`, true);
  return links;
}

function buildTemplates(): Template[] {
  if (isEmpty()) return [];
  return [
    { id: 1, kind: "work", name: "Winkel", location: "Turnhout", start_time: "09:00", end_time: "17:00", break_minutes: 0, color: "blue" },
    { id: 2, kind: "training", name: "Voetbal", location: "Sportpark", start_time: "19:00", end_time: "20:30", break_minutes: 0, color: "green" },
    { id: 3, kind: "match", name: "KFC Demo", location: "Thuisveld", start_time: "15:00", end_time: "17:00", break_minutes: 0, color: "orange" },
    { id: 4, kind: "free", name: "Bijles wiskunde geven aan de buren", location: null, start_time: null, end_time: null, break_minutes: 0, color: "purple" },
    { id: 5, kind: "free", name: "Zwemmen", location: "Zwembad", start_time: "07:00", end_time: "08:00", break_minutes: 0, color: "teal" },
  ];
}

function buildFeeds(): FeedRow[] {
  if (isEmpty()) return [];
  const failed = scenario() === "failed";
  const good = { state: "ok" as const, label: "bijgewerkt 5 min geleden", short: "5 min" };
  const bad = { state: "failed" as const, label: "mislukt: geen verbinding met de server (geen internet?)", short: "mislukt" };
  return [
    { id: 1, name: "Canvas", kind: "canvas", url_hint: "https://school.example.com/...", status: { name: "Canvas", ...good } },
    { id: 2, name: "Outlook", kind: "outlook", url_hint: "https://outlook.example.com/...", status: { name: "Outlook", ...(failed ? bad : good) } },
  ];
}

function buildOverview() {
  const feeds = buildFeeds().map((feed) => feed.status);
  const failed = scenario() === "failed";
  const summary = failed ? { state: "failed", text: "Outlook: bijwerken mislukt" } : { state: "ok", text: "Bijgewerkt 5 min geleden" };
  return { settings_path: "C:\\demo\\settings.toml", problem: null, feeds, summary: feeds.length > 0 ? summary : null, needs_sync: false };
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Een eigen indeling voor de schermafbeeldingen: ?demo=full&cards=travel,savings,overview
// (versie 1 van de indeling: alleen de volgorde, de app zoekt zelf een plek).
let layout: string | null = new URLSearchParams(location.search).get("cards")
  ? JSON.stringify({ version: 1, cards: new URLSearchParams(location.search).get("cards")!.split(",") })
  : null;
let demoBackups: string[] = isEmpty() ? [] : ["2026-12-01 18.04"];

// Accentkleur en tekstgrootte. Ook te kiezen in de link: ?demo=full&accent=teal&text=large
const params = new URLSearchParams(location.search);
let demoStyle = {
  accent: params.get("accent") ?? "orange",
  text_size: params.get("text") === "large" ? "large" : "normal",
  // &theme=dark start de demo donker.
  theme: params.get("theme") === "dark" ? "dark" : "light",
};

type Args = Record<string, unknown>;

// Zelfde namen als de commando's in src-tauri/src/lib.rs. Wat hier niet staat, geeft null.
async function invoke(command: string, args: Args = {}): Promise<unknown> {
  switch (command) {
    case "load_week":
      return buildWeek(monday(Number(args.offsetWeeks)));
    case "load_month":
      return buildMonth(Number(args.offsetMonths));
    case "load_overview":
      return buildOverview();
    case "load_links":
      return buildLinks();
    case "fetch_link_icons":
      return 0;
    case "load_templates":
      return templates().map((entry) => ({ ...entry }));
    case "save_template":
      return saveTemplate(args.id === null || args.id === undefined ? null : Number(args.id), args.input as Args);
    case "delete_template":
      templateList = templates().filter((entry) => entry.id !== Number(args.id));
      return null;
    case "load_start_extras":
      return {
        countdown: cardData.countdown,
        notes: cardData.notes,
        hours: cardData.hours,
        todo: cardData.todo,
        savings: cardData.savings,
        travel: cardData.travel,
        exams: cardData.exams,
        work: { week_done: 270, week_planned: 480, month_done: 1110, month_planned: 960, year_done: 12480, year_planned: 960 },
        roll: [...rollPhotos],
      };
    case "save_card_data":
      cardData[String(args.name)] = String(args.data);
      return null;
    case "load_roll_photo":
      return demoPhoto(Number(args.id));
    case "add_roll_photo":
      rollPhotos.push(Math.max(0, ...rollPhotos) + 1);
      return rollPhotos[rollPhotos.length - 1];
    case "remove_roll_photo":
      rollPhotos = rollPhotos.filter((id) => id !== Number(args.id));
      return null;
    case "load_news":
      return { items: newsTopics.length > 0 ? buildNews() : [], active: newsTopics.length > 0 };
    case "load_news_settings":
      return buildNewsSettings();
    case "save_news_topics":
      newsTopics = args.topics as string[];
      return null;
    case "add_news_source":
      throw "die link geeft geen nieuwsfeed";
    case "add_news_topic": {
      const word = String(args.word).trim();
      newsCustom.push({ id: newsCustom.length + 2, name: word.charAt(0).toUpperCase() + word.slice(1), host: "news.google.com", deep: false });
      return null;
    }
    case "delete_news_source":
      newsCustom = newsCustom.filter((source) => source.id !== Number(args.id));
      return null;
    case "refresh_news":
      return Boolean(args.force);
    case "load_feeds":
      return buildFeeds();
    case "search_places":
      return demoPlaces(String(args.query));
    case "plan_trip":
      return demoPlan(args);
    case "load_card_feeds":
      return demoCardFeeds.map((feed) => ({ ...feed }));
    case "add_card_feed": {
      const url = String(args.url);
      if (!/^(https?:\/\/)?[\w.-]+\.\w+/.test(url) || url.includes("geenfeed")) throw "die link geeft geen feed. Zoek op de site naar RSS";
      const host = url.replace(/^https?:\/\//, "").split("/")[0].replace(/^www\./, "");
      const feed = demoFeed(Math.max(0, ...demoCardFeeds.map((entry) => entry.id)) + 1, String(args.name).trim() || host, host);
      demoCardFeeds.push(feed);
      return { ...feed };
    }
    case "delete_card_feed":
      demoCardFeeds = demoCardFeeds.filter((feed) => feed.id !== Number(args.id));
      return null;
    case "refresh_card_feeds":
      return false;
    case "export_calendar":
      return { path: "C:\\Users\\demo\\Documents\\Onefold-agenda.ics", count: args.withFeeds ? 214 : 37 };
    case "load_backups":
      return { folder: "C:\\Users\\demo\\Documents\\Onefold-backup", items: demoBackups.map((name) => ({ name, size_kb: 412, usable: true })) };
    case "make_backup": {
      const now = new Date();
      const name = `${dayFromNow(0)} ${pad(now.getHours())}.${pad(now.getMinutes())}`;
      demoBackups.unshift(demoBackups.includes(name) ? `${name} (2)` : name);
      return demoBackups[0];
    }
    case "restore_backup":
      // De demo heeft niets om terug te zetten: zeg het eerlijk in plaats van te doen alsof.
      throw "in de demo kan je geen back-up terugzetten";
    case "load_appearance":
      return {
        background: demoGlass() ? "photo" : "plain",
        photo_style: demoGlass() === "clear" ? "clear" : "soft",
        ...demoStyle,
      };
    case "save_appearance": {
      const chosen = args.appearance as Record<string, string>;
      demoStyle = {
        accent: chosen.accent ?? demoStyle.accent,
        text_size: chosen.text_size ?? demoStyle.text_size,
        theme: chosen.theme ?? demoStyle.theme,
      };
      return null;
    }
    case "plugin:webview|set_webview_zoom":
      // De echte app zoomt de WebView. In de browser doet CSS-zoom ongeveer hetzelfde.
      document.documentElement.style.zoom = String(args.value);
      return null;
    case "load_background_photo":
      return demoGlass() ? demoPhoto(1) : new ArrayBuffer(0);
    case "load_onboarding":
      return scenario() === "welcome";
    case "load_start_layout":
      return layout;
    case "save_start_layout":
      layout = String(args.json);
      return null;
    case "load_background_sync":
    case "load_open_at_login":
      return false;
    case "load_feed_url":
      return "https://school.example.com/feeds/calendars/user_DEMO.ics";
    case "plugin:app|version":
      return "0.1.0";
    case "plugin:window|is_maximized":
      return false;
    case "plugin:event|listen":
      return 1;
    case "sync_now":
      await wait(1500);
      if (scenario() === "syncfail") throw "de gegevens zijn even bezet, wellicht werkt de app net bij. Probeer het zo opnieuw";
      return null;
    case "move_item":
      moveItem(String(args.item), String(args.date), String(args.startTime), args.endTime ? String(args.endTime) : null);
      return null;
    case "set_cancelled":
      marks.set(String(args.item), Boolean(args.cancelled));
      return null;
    case "reset_move":
      changes.delete(String(args.item));
      return null;
    case "trash_item": {
      const key = String(args.item);
      // Het uur van nu onthouden, ook als het blok versleept was.
      const found = shown(key);
      if (!found) throw "dat staat niet meer in de agenda";
      trashed.set(key, found);
      return [key];
    }
    case "restore_items":
      for (const key of args.items as string[]) trashed.delete(key);
      return null;
    case "load_trash":
      return buildTrash();
    case "open_mini":
      // In de browser is het kleine venster een gewoon tweede venster met dezelfde demo.
      window.open(`/mini${location.search}`, "onefold-mini", "popup,width=300,height=380");
      return null;
    case "add_activities":
      if (scenario() === "savefail") throw "het einduur moet na het beginuur liggen";
      return addActivities(args.input as Args);
    case "update_activity":
      if (scenario() === "savefail") throw "het einduur moet na het beginuur liggen";
      updateActivity(Number(args.id), args.edit as Args);
      return null;
    case "load_phones":
      return structuredClone(phones);
    case "pair_phone":
      return pairPhone();
    case "phone_status":
      return phoneStatus(String(args.id));
    case "rename_phone": {
      const name = String(args.name ?? "").trim();
      if (!name) throw "Geef je gsm een naam.";
      const phone = phones.find((entry) => entry.id === args.id);
      if (phone) phone.name = name;
      return null;
    }
    case "unpair_phone":
      phones = phones.filter((entry) => entry.id !== args.id);
      return null;
    case "phone_sync":
      return phoneSync();
    case "phone_undo":
      return phoneUndo(String(args.id));
    case "add_feed":
      throw "dit is geen Canvas-link. Kopieer de link onder Kalenderfeed";
    case "add_link":
      return { id: 99, name: args.name, url: args.url, group: args.group || "Overig", favorite: args.favorite, color: "blue", letter: "X", icon: null };
    default:
      return null;
  }
}

// ---- Kleine kaarten: aftellen, kladblok, werkuren en fotorol ----
function dayFromNow(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const cardData: Record<string, string | null> = isEmpty()
  ? { countdown: null, notes: null, hours: null, todo: null, savings: null, travel: null, exams: null }
  : {
      // `&exams=none`: de kaart Examens zoals ze begint, zonder periode.
      exams: demoPeriod && new URLSearchParams(location.search).get("exams") !== "none" ? JSON.stringify(demoPeriod) : null,
      savings: JSON.stringify({ name: "Nieuwe fiets", goal: 400, saved: 120 }),
      travel: JSON.stringify({
        from: { name: "Campus Noord", town: "Voorbeeldstad", kind: "halte", lat: 50.88, lon: 4.67 },
        to: { name: "Thuis", town: "Hasselt", kind: "adres", lat: 50.93, lon: 5.33 },
      }),
      countdown: JSON.stringify([
        { title: "Examen Data Science", date: dayFromNow(5) },
        { title: "Kerstvakantie", date: dayFromNow(10) },
        { title: "Deadline IT Project", date: dayFromNow(23) },
      ]),
      notes: "Boek terugbrengen naar de bib\nVragen aan de docent: mag de bijlage in het Engels?\nMelk kopen",
      hours: JSON.stringify({ limit: 650, wage: 14.5 }),
      todo: JSON.stringify({
        days: {
          [dayFromNow(-1)]: [
            { text: "Samenvatting hoofdstuk 3", done: true },
            { text: "Mail naar stagebegeleider", done: false },
          ],
          [dayFromNow(0)]: [
            { text: "Oefeningen Data Science", done: true },
            { text: "Verslag nalezen", done: false },
            { text: "Sporttas klaarzetten", done: false },
          ],
        },
      }),
    };

let rollPhotos: number[] = isEmpty() ? [] : [1, 2, 3];

// ---- Openbaar vervoer en eigen feeds: verzonnen antwoorden in dezelfde vorm als de echte ----

/** Verzonnen plaatsen, in de vorm van onze Worker. "nergens" vindt niets, "campus" twee haltes. */
function demoPlaces(query: string): string {
  const all = [
    { naam: "Campus Noord", gemeente: "Voorbeeldstad", soort: "halte", lat: 50.88, lon: 4.67 },
    { naam: "Campus Zuid", gemeente: "Voorbeeldstad", soort: "halte", lat: 50.87, lon: 4.68 },
    { naam: "Voorbeeldstad Station", gemeente: "Voorbeeldstad", soort: "halte", lat: 50.882, lon: 4.715 },
    { naam: "Thuis", gemeente: "Hasselt", soort: "adres", lat: 50.93, lon: 5.33 },
  ];
  const words = query.trim().toLowerCase();
  return JSON.stringify({ plaatsen: all.filter((place) => place.naam.toLowerCase().includes(words)) });
}

/** Vijf reizen per pagina, om de kwartier: te voet, bus, te voet, trein, te voet. De tweede
 *  bus heeft vertraging, elke derde reis stapt over in een tweede trein. "verder" is de pagina. */
function demoPlan(args: Args): string {
  const to = args.to as number[];
  if (to?.[0] === 0) throw "die plaats kent de routeplanner niet. Kies een andere";
  const page = Number(args.cursor ?? 0) || 0;
  const start = Math.ceil(Date.now() / 900_000) * 900_000 + page * 5 * 900_000;
  const iso = (at: number) => new Date(at).toISOString();
  const leg = (soort: string, lijn: string, from: number, minutes: number, extra: Record<string, unknown> = {}) => ({
    soort,
    lijn,
    naam: soort === "trein" ? `${lijn} ${2600 + (from / 60_000) % 100}` : lijn,
    richting: soort === "trein" ? (lijn === "L" ? "Aarschot" : "Hasselt") : soort === "bus" ? "Station" : "",
    maatschappij: soort === "trein" ? "NMBS/SNCB" : soort === "bus" ? "De Lijn" : "",
    van: "",
    naar: "",
    spoor: "",
    vertrek: iso(from),
    gepland: iso(from),
    aankomst: iso(from + minutes * 60_000),
    live: soort === "bus",
    geschrapt: false,
    minuten: minutes,
    ...extra,
  });
  const reizen = [0, 1, 2, 3, 4].map((index) => {
    const leaves = start + index * 900_000 - 4 * 60_000;
    const late = page === 0 && index === 1 ? 3 : 0;
    const bus = leaves + 4 * 60_000;
    const train = bus + 22 * 60_000;
    const change = index % 3 === 2;
    const stukken = [
      leg("wandelen", "", leaves, 4, { naar: "Parkstraat" }),
      leg("bus", index % 2 ? "7" : "2", bus + late * 60_000, 12, { van: "Parkstraat", naar: "Voorbeeldstad Station", spoor: "1", gepland: iso(bus) }),
      leg("wandelen", "", bus + (12 + late) * 60_000, 4, { naar: "Voorbeeldstad" }),
      leg("trein", change ? "L" : "IC", train, change ? 18 : 34, { van: "Voorbeeldstad", naar: change ? "Aarschot" : "Hasselt", spoor: String(4 + index) }),
      ...(change ? [leg("trein", "IC", train + 26 * 60_000, 24, { van: "Aarschot", naar: "Hasselt", spoor: "2" })] : []),
      leg("wandelen", "", train + (change ? 50 : 34) * 60_000, 9, { naar: "Thuis" }),
    ];
    return {
      vertrek: iso(leaves),
      aankomst: stukken.at(-1)?.aankomst,
      overstappen: change ? 2 : 1,
      stukken,
    };
  });
  return JSON.stringify({ reizen, later: page < 3 ? String(page + 1) : null });
}

function demoFeed(id: number, name: string, host: string): CardFeedView {
  const titles = ["Uitslagen van het weekend", "Training verplaatst naar donderdag", "Nieuwe shirts te koop", "Verslag van de algemene vergadering", "Kerstfeest op 20 december"];
  return {
    id,
    name,
    host,
    items: titles.map((title, index) => ({
      title,
      link: `https://${host}/bericht-${index + 1}`,
      published: new Date(Date.now() - (index * 26 + 2) * 3_600_000).toISOString(),
    })),
    failed: false,
  };
}

let demoCardFeeds: CardFeedView[] = isEmpty() ? [] : [demoFeed(1, "Sportclub", "club.example.com")];
const ROLL_TONES = [
  ["#f6b26b", "#c2410c"],
  ["#7dd3c0", "#0f766e"],
  ["#a5b4fc", "#4338ca"],
  ["#f9a8d4", "#be185d"],
];

/** Een getekende "foto" als JPEG-bytes, zodat de demo de fotorol toont zonder echte foto's. */
async function demoPhoto(id: number): Promise<ArrayBuffer> {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 360;
  const context = canvas.getContext("2d");
  if (!context) return new ArrayBuffer(0);
  const [from, to] = ROLL_TONES[id % ROLL_TONES.length];
  const gradient = context.createLinearGradient(0, 0, 640, 360);
  gradient.addColorStop(0, from);
  gradient.addColorStop(1, to);
  context.fillStyle = gradient;
  context.fillRect(0, 0, 640, 360);
  // Een zon en twee heuvels, zodat je ziet dat de foto wisselt.
  context.fillStyle = "rgba(255, 255, 255, 0.55)";
  context.beginPath();
  context.arc(120 + id * 90, 110, 46, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "rgba(0, 0, 0, 0.18)";
  context.beginPath();
  context.moveTo(0, 360);
  context.quadraticCurveTo(180, 170 + id * 12, 380, 360);
  context.moveTo(240, 360);
  context.quadraticCurveTo(470, 200 - id * 8, 640, 360);
  context.fill();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  return blob ? blob.arrayBuffer() : new ArrayBuffer(0);
}

// ---- Nieuws: verzonnen koppen en getekende beelden, er gaat niets naar buiten ----
let newsTopics: string[] = isEmpty() ? [] : ["ai", "security"];

const NEWS_TOPICS = [
  { id: "ai", label: "AI", sources: ["Voorbeeld Review", "Het Lab", "AI Vandaag"] },
  { id: "security", label: "Security", sources: ["Slot en Sleutel", "Veilig.nu"] },
  { id: "dev", label: "Programmeren", sources: ["De Compiler", "Codeblad"] },
  { id: "startups", label: "Startups", sources: ["Starters Europa", "Het Groeiblad"] },
  { id: "science", label: "Wetenschap", sources: ["Kwantum Magazine"] },
  { id: "society", label: "Tech en samenleving", sources: ["De Draad"] },
  { id: "tech-nl", label: "Tech in het Nederlands", sources: ["Techblad", "Bits van hier"] },
  { id: "belgie", label: "België", sources: ["Nieuws van hier"] },
];

/** Een getekend beeld als data-adres: zo toont de demo beelden zonder iets op te halen. */
function demoPicture(from: string, to: string, shape: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" preserveAspectRatio="xMidYMid slice">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>` +
    `<rect width="640" height="360" fill="url(#g)"/>${shape}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const DEMO_PICTURES = [
  demoPicture(
    "#1f2a44",
    "#3f6fb5",
    `<g fill="none" stroke="#ffffff" stroke-opacity=".55" stroke-width="3"><path d="M90 250 220 130l110 90 120-140 110 100"/><circle cx="220" cy="130" r="9" fill="#ffffff"/><circle cx="330" cy="220" r="9" fill="#ffffff"/><circle cx="450" cy="80" r="9" fill="#ffffff"/></g>`,
  ),
  demoPicture(
    "#5b2a12",
    "#e07a2f",
    `<g fill="#ffffff" fill-opacity=".22"><rect x="120" y="110" width="150" height="150" rx="18"/><rect x="300" y="70" width="220" height="110" rx="18"/><rect x="300" y="200" width="110" height="90" rx="18"/></g>`,
  ),
  demoPicture(
    "#123a35",
    "#2f9c86",
    `<g fill="none" stroke="#ffffff" stroke-opacity=".5" stroke-width="3"><circle cx="320" cy="180" r="50"/><circle cx="320" cy="180" r="100"/><circle cx="320" cy="180" r="150"/></g>`,
  ),
];

function buildNews(): NewsItem[] {
  const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString().slice(0, 19) + "Z";
  const item = (index: number, topic: string, source: string, title: string, hours: number, extra: Partial<NewsItem> = {}): NewsItem => ({
    link: `https://nieuws.example.com/stuk-${index}`,
    source,
    topic,
    title,
    summary: "",
    image: null,
    published: hoursAgo(hours),
    minutes: null,
    deep: false,
    ...extra,
  });
  const all = [
    item(1, "AI", "Voorbeeld Review", "Waarom kleine taalmodellen het op je laptop beter doen dan je denkt", 3, {
      deep: true,
      minutes: 14,
      image: DEMO_PICTURES[0],
      summary: "Een onderzoeksgroep mat een jaar lang wat modellen op gewone laptops kunnen. De uitkomst verraste ook de makers.",
    }),
    item(2, "Security", "Slot en Sleutel", "Zo raakte een ziekenhuis in drie dagen weer online na een aanval", 5, {
      deep: true,
      minutes: 11,
      image: DEMO_PICTURES[1],
      summary: "Het verslag van de mensen die de systemen een voor een terug opbouwden, met wat ze de volgende keer anders doen.",
    }),
    item(3, "AI", "Het Lab", "Wat een model echt onthoudt van een lang gesprek", 9, {
      deep: true,
      minutes: 9,
      image: DEMO_PICTURES[2],
      summary: "Een uitleg in gewone taal over geheugen bij taalmodellen, met proeven die je zelf kan nadoen.",
    }),
    item(4, "AI", "AI Vandaag", "Nieuwe open spraakherkenner verstaat ook Vlaams dialect", 1),
    item(5, "Security", "Veilig.nu", "Lek in veelgebruikte router: update staat klaar", 2),
    item(6, "AI", "AI Vandaag", "Universiteit laat studenten zelf een chatbot bouwen", 4),
    item(7, "Security", "Veilig.nu", "Valse sms'jes over pakjes nemen weer toe", 7),
    item(8, "Security", "Slot en Sleutel", "Wachtwoordbeheerder krijgt een controle op gelekte codes", 12),
  ];
  const labels = NEWS_TOPICS.filter((topic) => newsTopics.includes(topic.id)).map((topic) => topic.label);
  const chosen = all.filter((entry) => labels.includes(entry.topic));
  // Een ander onderwerp dan de twee uit de demo: toon toch iets, zodat de kaart niet leeg blijft.
  return chosen.length > 0 ? chosen : all;
}

let newsCustom = [{ id: 1, name: "Blog van een prof", host: "blog.example.com", deep: true }];

function buildNewsSettings() {
  return {
    topics: NEWS_TOPICS.map((topic) => ({ ...topic, chosen: newsTopics.includes(topic.id) })),
    custom: [...newsCustom],
    checked: new Date(Date.now() - 25 * 60_000).toISOString().slice(0, 19) + "Z",
    failed: [],
  };
}

/** Zet een nagemaakte Tauri klaar, zodat `invoke` uit @tauri-apps/api demo-data teruggeeft. */
export function installMock() {
  const target = window as unknown as Record<string, unknown>;
  target.__TAURI_INTERNALS__ = {
    invoke,
    transformCallback: () => Math.floor(Math.random() * 1_000_000),
    unregisterCallback: () => {},
    convertFileSrc: (path: string) => path,
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
  };
  target.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
}

// ---- Onefold op je gsm ----
// Koppelen in de demo: na twee vragen van het venster (zes seconden) "scant" de gsm de code, en
// bij de volgende ronde van de minuut komt er een verzonnen opdracht binnen, echt in de agenda.

const phoneDemo = new URLSearchParams(location.search).get("phone");
let phones: PhoneView[] =
  phoneDemo === "arrive" || phoneDemo === "change"
    ? [{ id: "demo-gsm-1", name: "iPhone", paired_at: `${dayFromNow(-3)}T19:02:00`, claimed: true, last_seen: dayFromNow(0), recent: [] }]
    : phoneDemo === "paired"
    ? [
        {
          id: "demo-gsm-1",
          name: "iPhone",
          paired_at: `${dayFromNow(-3)}T19:02:00`,
          claimed: true,
          last_seen: dayFromNow(0),
          recent: [
            { at: `${dayFromNow(0)}T08:12:00`, ok: true, summary: phoneSummary("Tandarts", dayFromNow(2), "14:30") },
            { at: `${dayFromNow(-1)}T17:40:00`, ok: true, summary: phoneSummary("Werk", dayFromNow(4), "09:00") },
            { at: `${dayFromNow(-2)}T12:05:00`, ok: false, summary: "Niet toegevoegd: intussen veranderd op je pc" },
          ],
        },
      ]
    : [];
let phoneAsked = 0;
let phoneDelivered = false;

function pairPhone() {
  phones = phones.filter((entry) => entry.claimed);
  if (phones.length >= 3) throw "Je kan hoogstens drie gsm's koppelen. Ontkoppel er eerst een.";
  const id = `demo-gsm-${Date.now()}`;
  const taken = new Set(phones.map((entry) => entry.name));
  const name = taken.has("Gsm") ? `Gsm ${phones.length + 1}` : "Gsm";
  phones.push({ id, name, paired_at: `${dayFromNow(0)}T${timeText(new Date().getHours() * 60 + new Date().getMinutes())}:00`, claimed: false, last_seen: null, recent: [] });
  phoneAsked = 0;
  return { id, qr: demoQr(id) };
}

function phoneStatus(id: string) {
  const phone = phones.find((entry) => entry.id === id);
  if (!phone) return null;
  phoneAsked += 1;
  if (phoneAsked >= 2) {
    phone.claimed = true;
    phone.last_seen = dayFromNow(0);
  }
  return structuredClone(phone);
}

// Hoe de demo een opdracht van de gsm terugdraait, per opdracht. Zoals de kolom `undo` in Rust.
const phoneUndos = new Map<string, () => void>();
// De activiteit die bij `&phone=change` al in de agenda staat voor de gsm ze verplaatst.
const phoneOwn: string[] = phoneDemo === "change" ? addActivities({ title: "Doomsdag movie", date: dayFromNow(2), start_time: "16:00", end_time: "17:00", template_id: null }) : [];

function phoneSync() {
  const phone = phones.find((entry) => entry.claimed && entry.recent.length === 0);
  if (!phone || phoneDelivered) return { arrived: [], removed: [] };
  phoneDelivered = true;
  const id = `demo-cmd-${Date.now()}`;
  const date = dayFromNow(2);
  const { summary, keys } = phoneDemo === "change" ? phoneMove(id, date) : phoneAdd(id, date);
  phone.recent.unshift({ at: `${dayFromNow(0)}T${timeText(new Date().getHours() * 60 + new Date().getMinutes())}:00`, ok: true, summary });
  return { arrived: [{ summary, keys, phone: phone.id, id, undoable: true }], removed: [] };
}

/** "doomsdag movie woensdag 16u" op de gsm: een nieuwe activiteit. Terugdraaien is de prullenbak. */
function phoneAdd(id: string, date: string) {
  const keys = addActivities({ title: "Doomsdag movie", date, start_time: "16:00", end_time: "17:00", template_id: null });
  phoneUndos.set(id, () => {
    for (const key of keys) {
      const found = shown(key);
      if (found) trashed.set(key, found);
    }
  });
  return { summary: phoneSummary("Doomsdag movie", date, "16:00"), keys };
}

/** "verplaats doomsdag movie naar 18u" op de gsm. Terugdraaien zet het blok op zijn oude uur. */
function phoneMove(id: string, date: string) {
  const key = phoneOwn[0];
  const before = changes.get(key);
  moveItem(key, date, "18:00", "19:00");
  phoneUndos.set(id, () => (before ? changes.set(key, before) : changes.delete(key)));
  return { summary: `Doomsdag movie verplaatst naar ${phoneWhen(date, "18:00")}`, keys: [key] };
}

/** Zoals `undo_command` in phone.rs: een opdracht draai je maar één keer terug. */
function phoneUndo(id: string) {
  const back = phoneUndos.get(id);
  if (!back) throw "dat is al ongedaan gemaakt";
  phoneUndos.delete(id);
  back();
  return null;
}

/** Zoals `summary` in phone.rs: "Doomsdag movie, wo 16 dec 16:00". */
function phoneSummary(name: string, date: string, start: string): string {
  return `${name}, ${phoneWhen(date, start)}`;
}

/** Zoals `when_text` in phone.rs: "wo 16 dec 16:00". */
function phoneWhen(date: string, start: string): string {
  const day = new Date(`${date}T12:00:00`);
  const weekday = ["zo", "ma", "di", "wo", "do", "vr", "za"][day.getDay()];
  const month = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"][day.getMonth()];
  return `${weekday} ${day.getDate()} ${month}${start ? ` ${start}` : ""}`;
}

/**
 * Een plaatje dat op een QR-code lijkt (de drie hoeken en verzonnen vakjes), voor schermbeelden.
 * Een camera leest het niet: de echte code maakt Rust met qrcodegen.
 */
function demoQr(seed: string) {
  const size = 29;
  const dark = (x: number, y: number): boolean => {
    for (const [cx, cy] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx >= -1 && dx <= 7 && dy >= -1 && dy <= 7) {
        const ring = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
        return ring !== 2 && ring <= 3;
      }
    }
    if (x === 6 || y === 6) return (x + y) % 2 === 0;
    let hash = 0;
    for (const char of `${seed}:${x}:${y}`) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    return hash % 7 < 3;
  };
  let path = "";
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (dark(x, y)) path += `M${x + 4},${y + 4}h1v1h-1z`;
  return { size: size + 8, path };
}
