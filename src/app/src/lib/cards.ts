// Rekenwerk voor de kleine kaarten op Start: Drukte deze week, Aftellen, Werkuren en Fotorol.
// Zonder DOM, zodat het te testen is (npm run test).
import type { WeekItem, WeekView, WorkHours } from "./types.ts";

// ---- Drukte deze week ----

export type BusyDay = {
  date: string;
  isToday: boolean;
  /** Minuten met iets gepland. Wat overlapt telt een keer. */
  minutes: number;
  deadlines: number;
};

/** Telt een item mee als "bezet"? Niet wat niet doorgaat of moest wijken. */
function counts(item: WeekItem): boolean {
  return !item.cancelled && !item.yielded;
}

/** De minuten van een dag waarop iets gepland staat, zonder overlap dubbel te tellen. */
function plannedMinutes(items: WeekItem[]): number {
  const spans = items
    .filter((item) => counts(item) && !item.is_deadline && item.start_minute !== null && item.end_minute !== null)
    .map((item) => [item.start_minute as number, item.end_minute as number])
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let coveredUntil = -1;
  for (const [start, end] of spans) {
    const from = Math.max(start, coveredUntil);
    if (end > from) total += end - from;
    coveredUntil = Math.max(coveredUntil, end);
  }
  return total;
}

/** De dagen van de week met hun drukte. Het weekend alleen als er dan iets staat. */
export function busyDays(week: WeekView | undefined): BusyDay[] {
  if (!week) return [];
  const days = week.days.map((day) => ({
    date: day.date,
    isToday: day.is_today,
    minutes: plannedMinutes(day.timed),
    deadlines: [...day.top, ...day.timed].filter((item) => item.is_deadline && counts(item)).length,
  }));
  const weekendUsed = days.slice(5).some((day) => day.minutes > 0 || day.deadlines > 0 || day.isToday);
  return weekendUsed ? days : days.slice(0, 5);
}

/** De drukste dag, of null in een week zonder iets met een uur. */
export function busiest(days: BusyDay[]): BusyDay | null {
  const top = days.reduce<BusyDay | null>((best, day) => (day.minutes > (best?.minutes ?? 0) ? day : best), null);
  return top;
}

/** Hoe hoog de balk van een dag is, van 0 tot 1. Een dag van 8 uur is een volle balk,
 *  tenzij de drukste dag nog langer is. */
export function barHeight(day: BusyDay, days: BusyDay[]): number {
  const full = Math.max(8 * 60, ...days.map((entry) => entry.minutes));
  return day.minutes / full;
}

/** "7 u", "7 u 30" of "45 min". */
export function hoursText(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} u` : `${hours} u ${String(rest).padStart(2, "0")}`;
}

// ---- Aftellen ----

export type Countdown = { title: string; date: string };

/** Meer past niet in de kaart. */
export const MAX_COUNTDOWNS = 4;
const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

/** Leest de bewaarde lijst. Wat niet klopt valt weg, zodat een kapotte tekst de kaart niet breekt. */
export function parseCountdowns(json: string | null): Countdown[] {
  if (!json) return [];
  try {
    const data: unknown = JSON.parse(json);
    if (!Array.isArray(data)) return [];
    return data
      .filter((entry): entry is Countdown => typeof entry?.title === "string" && typeof entry?.date === "string" && DATE_SHAPE.test(entry.date))
      .map((entry) => ({ title: entry.title.trim().slice(0, 60), date: entry.date }))
      .filter((entry) => entry.title !== "")
      .slice(0, MAX_COUNTDOWNS);
  } catch {
    return [];
  }
}

/** Hele dagen van `today` tot `date` (beide "2026-12-09"). Negatief als de dag voorbij is. */
export function daysUntil(date: string, today: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/** Wat nog komt (of vandaag is), de dichtste dag eerst. */
export function upcoming(list: Countdown[], today: string): (Countdown & { days: number })[] {
  return list
    .map((entry) => ({ ...entry, days: daysUntil(entry.date, today) }))
    .filter((entry) => entry.days >= 0)
    .sort((a, b) => a.days - b.days);
}

/** "vandaag", "morgen" of "over 12 dagen". */
export function untilText(days: number): string {
  if (days === 0) return "vandaag";
  return days === 1 ? "morgen" : `over ${days} dagen`;
}

// ---- Werkuren ----

/** Uren per jaar die een jobstudent mag werken aan het lage tarief (sinds 2025, bron: vlaanderen.be,
 *  zie docs/brainstorm/research-2026-12.md). De gebruiker kan het getal aanpassen of weglaten. */
export const DEFAULT_HOUR_LIMIT = 650;
const MAX_HOUR_LIMIT = 5000;

/** De bewaarde jaarlimiet in uren. Null: de gebruiker wil geen limiet zien. */
export function parseHourLimit(json: string | null): number | null {
  if (!json) return DEFAULT_HOUR_LIMIT;
  try {
    const limit: unknown = JSON.parse(json)?.limit;
    if (limit === null) return null;
    return typeof limit === "number" && limit > 0 && limit <= MAX_HOUR_LIMIT ? Math.round(limit) : DEFAULT_HOUR_LIMIT;
  } catch {
    return DEFAULT_HOUR_LIMIT;
  }
}

/** Een hoger uurloon dan dit is een tikfout. */
const MAX_WAGE = 200;

/** Het bewaarde uurloon in euro. Null: de gebruiker vulde er geen in. */
export function parseWage(json: string | null): number | null {
  if (!json) return null;
  try {
    const wage: unknown = JSON.parse(json)?.wage;
    return typeof wage === "number" && wage > 0 && wage <= MAX_WAGE ? Math.round(wage * 100) / 100 : null;
  } catch {
    return null;
  }
}

/** De tekst die de kaart Werkuren bewaart: de jaarlimiet en het uurloon samen,
 *  zodat het ene aanpassen het andere niet wist. */
export function hoursData(limit: number | null, wage: number | null): string {
  return JSON.stringify({ limit, wage });
}

/** Wat zoveel minuten werken ongeveer opbrengt, in hele euro. Een schatting: uren maal uurloon,
 *  zonder bijdragen of toeslagen. */
export function earned(minutes: number, wage: number): number {
  return Math.round((minutes / 60) * wage);
}

/** "€ 431" of "€ 1.250". */
export function euroText(amount: number): string {
  return `€ ${String(amount).replace(/\B(?=(\d{3})+$)/g, ".")}`;
}

/** Welk deel van de limiet gedaan en gepland is, elk van 0 tot 1 en samen hoogstens 1. */
export function limitShare(work: WorkHours, limitHours: number): { done: number; planned: number } {
  const limit = limitHours * 60;
  const done = Math.min(1, work.year_done / limit);
  const planned = Math.min(1 - done, work.year_planned / limit);
  return { done, planned };
}

// ---- Takenlijst ----
// Een lijst per dag. Je kan terug naar gisteren om af te vinken of aan te vullen.

export type Task = { text: string; done: boolean };
/** De lijsten per dag, met de dag als sleutel ("2026-12-09"). */
export type TaskLists = Record<string, Task[]>;

export const MAX_TASKS = 30;
export const MAX_TASK_TEXT = 120;
/** Zo ver vooruit kan je al taken klaarzetten. */
export const TASK_DAYS_AHEAD = 7;
/** Oudere lijsten vallen weg bij het bewaren. Zo ver kan je ook terugbladeren. */
export const TASK_DAYS_KEPT = 60;
/** Onder de grens van cards.rs (20 000 bytes) blijven, met wat marge. */
const MAX_TASK_BYTES = 18_000;

/** De dag die `days` dagen na `date` komt (of ervoor, met een negatief getal). */
export function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

function readTask(entry: unknown): Task | null {
  if (typeof entry !== "object" || entry === null) return null;
  const { text, done } = entry as Record<string, unknown>;
  if (typeof text !== "string" || text.trim() === "") return null;
  return { text: text.trim().slice(0, MAX_TASK_TEXT), done: done === true };
}

/** Leest de bewaarde lijsten. Wat niet klopt valt weg, zodat een kapotte tekst de kaart niet breekt. */
export function parseTasks(json: string | null): TaskLists {
  if (!json) return {};
  try {
    const days: unknown = JSON.parse(json)?.days;
    if (typeof days !== "object" || days === null) return {};
    const lists: TaskLists = {};
    for (const [date, entries] of Object.entries(days)) {
      if (!DATE_SHAPE.test(date) || !Array.isArray(entries)) continue;
      const tasks = entries.map(readTask).filter((task): task is Task => task !== null).slice(0, MAX_TASKS);
      if (tasks.length > 0) lists[date] = tasks;
    }
    return lists;
  } catch {
    return {};
  }
}

/** De tekst om te bewaren. Lege en te oude dagen gaan eruit, en wordt het toch te veel,
 *  dan vallen de oudste dagen eerst weg. */
export function tasksJson(lists: TaskLists, today: string): string {
  const oldest = shiftDate(today, -TASK_DAYS_KEPT);
  const dates = Object.keys(lists)
    .filter((date) => date >= oldest && lists[date].length > 0)
    .sort();
  const build = () => JSON.stringify({ days: Object.fromEntries(dates.map((date) => [date, lists[date]])) });
  let json = build();
  while (dates.length > 1 && new TextEncoder().encode(json).length > MAX_TASK_BYTES) {
    dates.shift();
    json = build();
  }
  return json;
}

/** Een taak erbij onderaan de lijst van die dag. Een lege tekst of een volle lijst verandert niets. */
export function addTask(lists: TaskLists, date: string, text: string): TaskLists {
  const clean = text.trim().slice(0, MAX_TASK_TEXT);
  const tasks = lists[date] ?? [];
  if (clean === "" || tasks.length >= MAX_TASKS) return lists;
  return { ...lists, [date]: [...tasks, { text: clean, done: false }] };
}

/** Vinkt een taak af, of haalt het vinkje weer weg. */
export function toggleTask(lists: TaskLists, date: string, index: number): TaskLists {
  const tasks = lists[date] ?? [];
  if (!tasks[index]) return lists;
  return { ...lists, [date]: tasks.map((task, at) => (at === index ? { ...task, done: !task.done } : task)) };
}

export function removeTask(lists: TaskLists, date: string, index: number): TaskLists {
  const tasks = lists[date] ?? [];
  if (!tasks[index]) return lists;
  return { ...lists, [date]: tasks.filter((_, at) => at !== index) };
}

/** De laatste dag voor vandaag waarop nog iets openstaat, met hoeveel taken. */
export function openBefore(lists: TaskLists, today: string): { date: string; count: number } | null {
  const dates = Object.keys(lists)
    .filter((date) => date < today && lists[date].some((task) => !task.done))
    .sort();
  const date = dates[dates.length - 1];
  return date ? { date, count: lists[date].filter((task) => !task.done).length } : null;
}

/** Verhuist wat op `from` nog openstaat naar vandaag. Wat klaar is blijft op zijn dag staan.
 *  Past niet alles in de lijst van vandaag, dan blijft de rest waar het stond. */
export function carryOver(lists: TaskLists, from: string, today: string): TaskLists {
  const open = (lists[from] ?? []).filter((task) => !task.done);
  const target = lists[today] ?? [];
  const moved = open.slice(0, Math.max(0, MAX_TASKS - target.length));
  if (moved.length === 0) return lists;
  const stay = (lists[from] ?? []).filter((task) => !moved.includes(task));
  return { ...lists, [from]: stay, [today]: [...target, ...moved] };
}

// ---- Fotorol ----

/** Zo lang blijft dezelfde foto staan. */
const ROLL_MINUTES = 15;

/** Welke foto de rol nu toont: elk kwartier de volgende, plus de stappen van de gebruiker. */
export function rollIndex(now: Date, step: number, count: number): number {
  if (count <= 0) return 0;
  const slot = Math.floor(now.getTime() / (ROLL_MINUTES * 60_000));
  return (((slot + step) % count) + count) % count;
}

// ---- Spaardoel ----
// Bewaard als JSON in kaart "savings": waarvoor, hoeveel, en wat er al opzij staat.
// Het uurloon komt van de kaart Werkuren (een uurloon, op een plek).

export type Savings = { name: string; goal: number; saved: number };

const MAX_SAVINGS = 1_000_000;
const MAX_SAVINGS_NAME = 40;

function amount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.min(Math.round(value * 100) / 100, MAX_SAVINGS) : 0;
}

export function parseSavings(json: string | null): Savings {
  try {
    const data = json ? JSON.parse(json) : {};
    const name = typeof data?.name === "string" ? data.name.trim().slice(0, MAX_SAVINGS_NAME) : "";
    return { name, goal: amount(data?.goal), saved: amount(data?.saved) };
  } catch {
    return { name: "", goal: 0, saved: 0 };
  }
}

export function savingsJson(savings: Savings): string {
  return JSON.stringify({ name: savings.name.trim().slice(0, MAX_SAVINGS_NAME), goal: amount(savings.goal), saved: amount(savings.saved) });
}

/** Welk deel van het doel al gespaard is, van 0 tot 1. */
export function savedShare(savings: Savings): number {
  return savings.goal > 0 ? Math.min(1, savings.saved / savings.goal) : 0;
}

/** Hoeveel uur je nog moet werken voor de rest van je doel, afgerond naar boven op een half uur.
 *  Null zonder uurloon of zonder doel. 0 als het doel bereikt is. */
export function hoursToGo(savings: Savings, wage: number | null): number | null {
  if (!wage || savings.goal <= 0) return null;
  const left = Math.max(0, savings.goal - savings.saved);
  return Math.ceil((left / wage) * 2) / 2;
}

/** "12 u" of "12,5 u". */
export function halfHours(hours: number): string {
  return `${String(hours).replace(".", ",")} u`;
}
