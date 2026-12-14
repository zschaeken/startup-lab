// Snel toevoegen in de zoekbalk (Ctrl K): "werk za 9-17", "training morgen 19u-21u",
// "match zo 14:30 tegen Lierse". Zonder DOM, zodat `npm test` elke regel kan proberen.
//
// Wat niet als activiteit te lezen is, blijft gewoon een zoekopdracht: de parser geeft dan null.

import { dateText, longDay, parseDate, weekdayIndex } from "./format.ts";
import type { ActivityKind } from "./types.ts";

/** Wat de parser van een sjabloon nodig heeft. */
export type QuickTemplate = {
  id: number;
  name: string;
  kind: ActivityKind;
  start_time: string | null;
  end_time: string | null;
};

export type QuickAdd = {
  /** Leeg met een sjabloon: dan wordt het de naam van het sjabloon. */
  title: string;
  templateId: number | null;
  /** Naam van het sjabloon, voor de regel met de voorbeeldtekst. */
  templateName: string | null;
  kind: ActivityKind;
  /** "2026-12-19". */
  date: string;
  /** "09:00", of leeg voor een hele dag. */
  start: string;
  end: string;
  /** Alleen bij een match: tegen wie. */
  opponent: string;
  /** Wat nog ontbreekt of niet klopt. Dan kan Enter nog niet toevoegen. */
  problem: string | null;
};

const DAY_WORDS: Record<string, number> = { vandaag: 0, morgen: 1, overmorgen: 2 };

const WEEKDAY_WORDS: Record<string, number> = {
  maandag: 0,
  ma: 0,
  dinsdag: 1,
  di: 1,
  woensdag: 2,
  wo: 2,
  donderdag: 3,
  do: 3,
  vrijdag: 4,
  vr: 4,
  zaterdag: 5,
  za: 5,
  zondag: 6,
  zo: 6,
};

const MONTH_WORDS: Record<string, number> = {
  jan: 1,
  januari: 1,
  feb: 2,
  februari: 2,
  mrt: 3,
  maart: 3,
  apr: 4,
  april: 4,
  mei: 5,
  jun: 6,
  juni: 6,
  jul: 7,
  juli: 7,
  aug: 8,
  augustus: 8,
  sep: 9,
  sept: 9,
  september: 9,
  okt: 10,
  oktober: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

// Woordjes die tussen de rest staan maar zelf niets betekenen: "om 14:30", "van 9 tot 17", "op za".
const FILLER = new Set(["om", "van", "op", "tot", "-"]);

/** Zonder uur duurt iets met alleen een beginuur een uur, zoals bij dubbelklikken in de week. */
const DEFAULT_MINUTES = 60;

/** "9", "9u", "9h", "9:30", "9.30", "09u30" als minuten sinds middernacht, anders null. */
export function readTime(word: string): number | null {
  const match = /^(\d{1,2})(?:[:.hu](\d{2})?)?$/.exec(word);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = match[2] ? Number(match[2]) : 0;
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** "9-17", "9u-17u", "19:30-21" als begin en einde. Een einde voor het begin is geen reeks uren. */
function readRange(word: string): [number, number] | null {
  const parts = word.split("-");
  if (parts.length !== 2) return null;
  const start = readTime(parts[0]);
  const end = readTime(parts[1]);
  if (start === null || end === null || end <= start) return null;
  return [start, end];
}

function timeText(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** Een datum die bestaat: 31/2 wordt geen 3 maart. */
function realDate(year: number, month: number, day: number): Date | null {
  const date = new Date(year, month - 1, day);
  return date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

/** Dag en maand zonder jaar: dit jaar, of volgend jaar als die dag al voorbij is. */
function nextDate(today: Date, month: number, day: number, year: number | null): Date | null {
  if (year !== null) return realDate(year < 100 ? 2000 + year : year, month, day);
  const thisYear = realDate(today.getFullYear(), month, day);
  if (thisYear && thisYear >= today) return thisYear;
  return realDate(today.getFullYear() + 1, month, day);
}

/** "14/12", "14-12", "14/12/2027" of "14.12" als datum. */
function readNumericDate(word: string, today: Date): Date | null {
  const match = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/.exec(word);
  if (!match) return null;
  return nextDate(today, Number(match[2]), Number(match[1]), match[3] ? Number(match[3]) : null);
}

/** De eerstvolgende dag met die naam. Vandaag telt mee: "za" op zaterdag is vandaag. */
function nextWeekday(today: Date, weekday: number): Date {
  return addDays(today, (weekday - weekdayIndex(today) + 7) % 7);
}

type Found = { date: Date | null; start: number | null; end: number | null; rest: string[] };

/** Loopt de woorden af en haalt de datum en de uren eruit. De rest is de titel. */
function scan(words: string[], today: Date): Found {
  const found: Found = { date: null, start: null, end: null, rest: [] };
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index];
    const lower = word.toLowerCase();
    const next = words[index + 1]?.toLowerCase() ?? "";

    if (found.date === null && lower in DAY_WORDS) {
      found.date = addDays(today, DAY_WORDS[lower]);
      continue;
    }
    if (found.date === null && lower in WEEKDAY_WORDS) {
      found.date = nextWeekday(today, WEEKDAY_WORDS[lower]);
      continue;
    }
    // "14 dec" of "14 december": een getal met een maand erachter.
    if (found.date === null && /^\d{1,2}$/.test(lower) && next in MONTH_WORDS) {
      const date = nextDate(today, MONTH_WORDS[next], Number(lower), null);
      if (date) {
        found.date = date;
        index += 1;
        continue;
      }
    }
    if (found.start === null) {
      const range = readRange(lower);
      if (range) {
        [found.start, found.end] = range;
        continue;
      }
    }
    if (found.date === null) {
      const date = readNumericDate(lower, today);
      if (date) {
        found.date = date;
        continue;
      }
    }
    const time = readTime(lower);
    if (time !== null && found.start === null) {
      found.start = time;
      continue;
    }
    // "van 9 tot 17": het tweede uur na "tot" is het einde.
    if (time !== null && found.end === null && words[index - 1]?.toLowerCase() === "tot") {
      found.end = time;
      continue;
    }
    found.rest.push(word);
  }
  return found;
}

/** Het sjabloon waarvan de naam vooraan staat, het langste eerst ("Werk Delhaize" voor "Werk"). */
function findTemplate(rest: string[], templates: QuickTemplate[]): { template: QuickTemplate; used: number } | null {
  const byLength = [...templates].sort((a, b) => b.name.length - a.name.length);
  for (const template of byLength) {
    const nameWords = template.name.toLowerCase().split(/\s+/).filter(Boolean);
    if (nameWords.length === 0 || nameWords.length > rest.length) continue;
    const same = nameWords.every((word, index) => rest[index].toLowerCase() === word);
    if (same) return { template, used: nameWords.length };
  }
  // Geen naam gevonden: het woord voor de soort ("training", "werk") kiest het sjabloon van die
  // soort, maar alleen als er daar precies een van is. Bij twee weten we niet welk je bedoelt.
  const kind = rest.length > 0 ? KIND_WORDS[rest[0].toLowerCase()] : undefined;
  const ofKind = kind ? templates.filter((template) => template.kind === kind) : [];
  return ofKind.length === 1 ? { template: ofKind[0], used: 1 } : null;
}

/** Woorden voor een soort activiteit. "Match" staat er niet bij: dat is vaak ook de naam. */
const KIND_WORDS: Record<string, ActivityKind> = {
  werk: "work",
  werken: "work",
  shift: "work",
  training: "training",
  trainen: "training",
  wedstrijd: "match",
};

/**
 * Leest een snelle invoer. Null als het geen activiteit is: er moet een titel of sjabloon
 * staan, en een dag of een uur. `today` als "2026-12-14".
 */
export function parseQuickAdd(text: string, today: string, templates: QuickTemplate[]): QuickAdd | null {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return null;
  const found = scan(words, parseDate(today));
  if (found.date === null && found.start === null) return null;

  const rest = found.rest.filter((word) => !FILLER.has(word.toLowerCase()));
  const match = findTemplate(rest, templates);
  const template = match?.template ?? null;
  let titleWords = match ? rest.slice(match.used) : rest;
  if (!template && titleWords.length === 0) return null;

  // Bij een match zijn de woorden na "tegen" de tegenstander, niet de titel.
  let opponent = "";
  const kind = template?.kind ?? "free";
  if (kind === "match") {
    const against = titleWords.findIndex((word) => word.toLowerCase() === "tegen");
    const named = against >= 0 ? titleWords.slice(against + 1) : titleWords;
    opponent = named.join(" ");
    titleWords = [];
  }

  let start = found.start;
  let end = found.end;
  // Alleen een dag bij een sjabloon met uren: de uren van het sjabloon.
  if (start === null && template?.start_time) {
    start = readTime(template.start_time);
    end = template.end_time ? readTime(template.end_time) : null;
  }
  if (start !== null && end === null) end = Math.min(start + DEFAULT_MINUTES, 24 * 60 - 1);

  let problem: string | null = null;
  if (start !== null && end !== null && end <= start) problem = "Het einduur moet na het beginuur liggen.";
  if (kind === "match" && opponent === "") problem = "Typ ook tegen wie, bv. tegen Lierse.";

  return {
    title: titleWords.join(" "),
    templateId: template?.id ?? null,
    templateName: template?.name ?? null,
    kind,
    date: dateText(found.date ?? parseDate(today)),
    start: start === null ? "" : timeText(start),
    end: end === null ? "" : timeText(end),
    opponent,
    problem,
  };
}

/** De regel onder de zoekbalk: "Werk, zaterdag 19 december, 09:00 tot 17:00". */
export function quickText(quick: QuickAdd): string {
  let name = quick.title || quick.templateName || "";
  if (quick.kind === "match" && quick.opponent) name = `${quick.templateName ?? "Match"} tegen ${quick.opponent}`;
  const day = longDay(parseDate(quick.date)).toLowerCase();
  const hours = quick.start ? `${quick.start} tot ${quick.end}` : "hele dag";
  return `${name}, ${day}, ${hours}`;
}

/** De invoer voor `add_activities`, met dezelfde velden als het venster Nieuwe activiteit. */
export function quickInput(quick: QuickAdd) {
  return {
    template_id: quick.templateId,
    title: quick.title,
    date: quick.date,
    start_time: quick.start,
    end_time: quick.end,
    location: "",
    note: "",
    break_minutes: 0,
    repeat_until: "",
    opponent: quick.opponent,
    away: false,
    meet_time: "",
  };
}
