// Verzonnen demo-data voor `npm run dev` in een gewone browser (zonder Tauri en zonder Rust).
// Zo kan je schermen, maten en lege toestanden nakijken zonder een zware build.
// Dit bestand laadt alleen in dev (zie routes/+layout.ts) en zit dus niet in de app.
//
// Kies een scenario in de adresbalk, bv. http://localhost:1420/?demo=many
//   full (standaard), late, many, empty, welcome, failed, syncfail, savefail
import type { ColorName, DayView, FeedRow, Link, Template, WeekItem, WeekView } from "../types.ts";

const COLORS: ColorName[] = ["blue", "green", "indigo", "purple", "pink", "orange", "teal", "brown"];

function scenario(): string {
  return new URLSearchParams(location.search).get("demo") ?? "full";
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
    const first = lesson("Cloud Platforms", 600, 720, "orange", { lane: 0, lanes: 2, item_key: "demo-overlap-1" });
    const second = activity("Tandarts", 630, 690, "pink", 7, { lane: 1, lanes: 2, item_key: "demo-overlap-2", location: "Geel" });
    first.overlaps = [{ key: second.item_key, title: second.title, priority: false }];
    second.overlaps = [{ key: first.item_key, title: first.title, priority: false }];
    day.timed.push(first, second, lesson("Kort overleg", 780, 810, "brown"));
    day.top.push(item({ title: "Studiedag (geen les voor het eerste jaar)", color: "green" }));
    day.top.push(deadline("Quiz hoofdstuk 5", "Data Science", "green", "12:00"));
  }
  if (index === 3) {
    day.timed.push(lesson("Data Science", 510, 750, "green"));
    day.timed.push(activity("Training", 1140, 1230, "green", 3, { course: "tpl:2", course_name: "Voetbal", repeats: true, location: "Sportpark" }));
  }
  if (index === 4) {
    day.timed.push(lesson("IT Project", 540, 720, "purple"));
    for (let count = 1; count <= 5; count++) {
      day.top.push(deadline(`Opdracht ${count}: een titel die vrij lang is`, "IT Project", "purple", count % 2 ? "17:00" : null));
    }
  }
  if (index === 5) {
    day.timed.push(activity("Winkel", 540, 1020, "blue", 1, { course: "tpl:1", course_name: "Winkel", location: "Turnhout" }));
  }
}

// "late": drie lessen laat op de avond, zodat de kaart Vandaag ook 's avonds gevuld is.
function addLateLessons(day: DayView) {
  day.timed.push(lesson("Avondles recht en ethiek in de informatica", 1380, 1400, "blue"));
  day.timed.push(lesson("Avondles twee", 1400, 1420, "green"), lesson("Avondles drie", 1420, 1439, "orange"));
}

function buildWeek(start: Date): WeekView {
  const today = dateText(new Date());
  const days: DayView[] = [];
  for (let index = 0; index < 7; index++) {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    const day: DayView = { date: dateText(date), is_today: dateText(date) === today, top: [], timed: [] };
    if (!isEmpty()) fillDay(day, index);
    if (scenario() === "late" && day.is_today) addLateLessons(day);
    days.push(day);
  }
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
  const school = ["Canvas", "Outlook", "Teams", "Rooster", "Bibliotheek", "Printen op school", "Studentenkaart", "Een link met een heel lange naam"];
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

let layout: string | null = null;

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
      return buildTemplates();
    case "load_feeds":
      return buildFeeds();
    case "load_appearance":
      return { background: "plain", photo_style: "soft" };
    case "load_background_photo":
      return new ArrayBuffer(0);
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
    case "add_activities":
    case "update_activity":
      if (scenario() === "savefail") throw "het einduur moet na het beginuur liggen";
      return 1;
    case "add_feed":
      throw "dit is geen Canvas-link. Kopieer de link onder Kalenderfeed";
    case "add_link":
      return { id: 99, name: args.name, url: args.url, group: args.group || "Overig", favorite: args.favorite, color: "blue", letter: "X", icon: null };
    default:
      return null;
  }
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
