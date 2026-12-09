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

/** Welk deel van de limiet gedaan en gepland is, elk van 0 tot 1 en samen hoogstens 1. */
export function limitShare(work: WorkHours, limitHours: number): { done: number; planned: number } {
  const limit = limitHours * 60;
  const done = Math.min(1, work.year_done / limit);
  const planned = Math.min(1 - done, work.year_planned / limit);
  return { done, planned };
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
