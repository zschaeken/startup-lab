// Datums en teksten voor de UI. Alleen opmaak: de regels zelf staan in hub-core.

import type { ActivityKind, ColorName, WeekItem } from "./types.ts";

/**
 * Een deadline die je als klaar aanduidde. Dat gebruikt hetzelfde merkteken als "gaat niet
 * door" bij een les: een deadline kan niet "niet doorgaan", dus daar betekent het "klaar".
 * Zo blijft het bewaard over het bijwerken heen, zonder een extra tabel.
 */
export function isDone(item: WeekItem): boolean {
  return item.is_deadline && item.cancelled;
}

export const WEEKDAYS = ["ma", "di", "wo", "do", "vr", "za", "zo"];

export const COLORS: ColorName[] = ["blue", "green", "indigo", "purple", "pink", "orange", "teal", "brown"];

export const COLOR_NAMES: Record<ColorName, string> = {
  blue: "Blauw",
  green: "Groen",
  indigo: "Indigo",
  purple: "Paars",
  pink: "Roze",
  orange: "Oranje",
  teal: "Blauwgroen",
  brown: "Bruin",
};

export const KIND_LABELS: Record<ActivityKind, string> = {
  work: "Werk",
  training: "Training",
  match: "Match",
  free: "Anders",
};

const monthFormat = new Intl.DateTimeFormat("nl-BE", { month: "long" });
const shortMonthFormat = new Intl.DateTimeFormat("nl-BE", { month: "short" });
const longDayFormat = new Intl.DateTimeFormat("nl-BE", { weekday: "long", day: "numeric", month: "long" });

// "2026-12-07" met new Date() lezen geeft UTC-middernacht, wat in sommige
// tijdzones de vorige dag is. Daarom bouwen we de datum zelf in lokale tijd.
export function parseDate(text: string): Date {
  const [year, month, day] = text.split("-").map(Number);
  return new Date(year, month - 1, day);
}

/** 0 = maandag, 6 = zondag (JavaScript begint zelf op zondag). */
export function weekdayIndex(date: Date): number {
  return (date.getDay() + 6) % 7;
}

export function mondayOf(date: Date): Date {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  monday.setDate(monday.getDate() - weekdayIndex(monday));
  return monday;
}

/** Aantal weken tussen twee maandagen. Afronden, want bij zomertijd is een week geen exact aantal ms. */
export function weeksBetween(from: Date, to: Date): number {
  return Math.round((mondayOf(to).getTime() - mondayOf(from).getTime()) / (7 * 24 * 60 * 60 * 1000));
}

/** Aantal maanden tussen twee datums, bv. van december naar februari = 2. */
export function monthsBetween(from: Date, to: Date): number {
  return (to.getFullYear() - from.getFullYear()) * 12 + (to.getMonth() - from.getMonth());
}

/** "Vandaag", "Morgen", "Gisteren" of "Vr 11 dec". `today` als "2026-12-08". */
export function dayLabel(date: string, today: string): string {
  const day = parseDate(date);
  const difference = Math.round((day.getTime() - parseDate(today).getTime()) / (24 * 60 * 60 * 1000));
  if (difference === 0) return "Vandaag";
  if (difference === 1) return "Morgen";
  if (difference === -1) return "Gisteren";
  const weekday = WEEKDAYS[weekdayIndex(day)];
  const month = shortMonthFormat.format(day).replace(".", "");
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${day.getDate()} ${month}`;
}

export function monthYear(date: Date): string {
  return `${monthFormat.format(date)} ${date.getFullYear()}`;
}

/** "december 2026", of "november - december 2026" als een week over twee maanden loopt. */
export function rangeTitle(first: Date, last: Date): string {
  if (first.getFullYear() !== last.getFullYear()) return `${monthYear(first)} - ${monthYear(last)}`;
  if (first.getMonth() !== last.getMonth()) return `${monthFormat.format(first)} - ${monthYear(last)}`;
  return monthYear(first);
}

/** "Dinsdag 8 december". */
export function longDay(date: Date): string {
  const text = longDayFormat.format(date);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const shortDateFormat = new Intl.DateTimeFormat("nl-BE", {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** "di 8 dec. 2026" zonder punten: "di 8 dec 2026". */
export function shortDate(date: Date): string {
  return shortDateFormat.format(date).replaceAll(".", "");
}

/** "2 uur", "45 min" of "1 u 30 min". */
export function durationText(startMinute: number, endMinute: number): string {
  const total = endMinute - startMinute;
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (hours === 0) return `${minutes} min`;
  if (minutes === 0) return `${hours} uur`;
  return `${hours} u ${minutes} min`;
}

/**
 * Een fout als zin voor de gebruiker. Rust geeft fouten in kleine letters en zonder punt
 * ("vul de titel in"), want daar worden ze soms aan elkaar geplakt.
 */
export function sentence(error: unknown): string {
  const text = String(error).trim();
  if (text === "") return "Er ging iets mis.";
  const end = /[.!?]$/.test(text) ? "" : ".";
  return text.charAt(0).toUpperCase() + text.slice(1) + end;
}

/** Een datum als "2026-12-08", in lokale tijd (toISOString zou naar UTC omrekenen). */
export function dateText(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Minuten sinds middernacht als "14:30". Na middernacht telt hij opnieuw vanaf 00:00. */
export function timeText(minute: number): string {
  const wrapped = ((minute % 1440) + 1440) % 1440;
  return `${pad(Math.floor(wrapped / 60))}:${pad(wrapped % 60)}`;
}

/** "14:30" als minuten sinds middernacht, of null bij lege of foute tekst. */
export function parseTime(text: string): number | null {
  const match = /^(\d{1,2}):(\d{2})/.exec(text.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function pad(value: number): string {
  return String(value).padStart(2, "0");
}
