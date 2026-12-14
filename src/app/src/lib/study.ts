// Studieblokken: voor een examen of een deadline zoeken we vrije gaten in je agenda en stellen
// daar blokken voor. Alleen voorstellen: de gebruiker vinkt aan wat erbij mag, niets komt
// vanzelf in de agenda. Zonder DOM, zodat `npm test` het kan proberen.

import { daysUntil, shiftDate } from "./cards.ts";
import type { StudyHours } from "./exams.ts";
import type { DayView, WeekView } from "./types.ts";

/** Waarvoor je studeert: een examen of een deadline. */
export type StudyTarget = { key: string; date: string; title: string };

export type Proposal = { date: string; start: string; end: string; title: string; target: string };

/** Zoveel dagen voor het examen beginnen de voorstellen. */
export const DAYS_BEFORE = 7;
/** Meer blokken per dag houdt niemand vol. */
export const BLOCKS_PER_DAY = 2;
/** Tijd tussen een les of shift en een studieblok, en tussen twee blokken. */
export const PAUSE = 15;
/** Blokken beginnen op een kwartier, zoals alles in de agenda. */
const STEP = 15;

export function minutes(time: string): number {
  const [hours, mins] = time.split(":").map(Number);
  return hours * 60 + mins;
}

export function clockText(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

type Span = [number, number];

/** Wat op een dag al vastligt: lessen, shifts en trainingen met een uur die doorgaan. */
function busySpans(day: DayView | undefined): Span[] {
  if (!day) return [];
  return day.timed
    .filter((item) => !item.is_deadline && !item.cancelled && !item.yielded && item.start_minute !== null && item.end_minute !== null)
    .map((item) => [item.start_minute as number, item.end_minute as number]);
}

/**
 * De vrije stukken tussen `from` en `to`, met een pauze voor en na alles wat vastligt.
 * Aanliggende en overlappende dingen tellen als een geheel.
 */
export function freeGaps(busy: Span[], from: number, to: number): Span[] {
  const sorted = busy.map(([start, end]): Span => [start - PAUSE, end + PAUSE]).sort((a, b) => a[0] - b[0]);
  const gaps: Span[] = [];
  let cursor = from;
  for (const [start, end] of sorted) {
    if (start > cursor) gaps.push([cursor, Math.min(start, to)]);
    cursor = Math.max(cursor, end);
    if (cursor >= to) break;
  }
  if (cursor < to) gaps.push([cursor, to]);
  return gaps.filter(([start, end]) => end > start);
}

/** Studieblokken die al in de agenda staan: die tellen mee voor "hoogstens twee per dag". */
function plannedBlocks(day: DayView | undefined): number {
  if (!day) return 0;
  return day.timed.filter((item) => item.activity_id !== null && !item.cancelled && item.title.startsWith(STUDY_PREFIX)).length;
}

/** De blokken die op een dag passen, de vroegste eerst. */
function blocksIn(gaps: Span[], length: number, limit: number): Span[] {
  const blocks: Span[] = [];
  for (const [gapStart, gapEnd] of gaps) {
    let start = Math.ceil(gapStart / STEP) * STEP;
    while (blocks.length < limit && start + length <= gapEnd) {
      blocks.push([start, start + length]);
      start += length + PAUSE;
    }
  }
  return blocks;
}

/** Zo begint de titel van elk studieblok. Daaraan herkennen we ze later in de agenda. */
const STUDY_PREFIX = "Studeren: ";

/** "Examen Data Science" wordt "Studeren: Data Science". */
export function studyTitle(target: string): string {
  const name = target.replace(/^(her)?examen\s*:?\s*/i, "").trim();
  return `${STUDY_PREFIX}${name || target}`;
}

/**
 * Voorstellen voor studieblokken. Per doel de dagen ervoor (hoogstens een week), per dag
 * hoogstens twee blokken in de vrije gaten tussen de uren die de gebruiker koos. Vandaag telt
 * pas vanaf nu, de dag van het examen zelf niet. Twee doelen krijgen nooit hetzelfde blok.
 */
export function proposeBlocks(weeks: WeekView[], targets: StudyTarget[], hours: StudyHours, today: string, nowMinute: number): Proposal[] {
  const days = new Map(weeks.flatMap((week) => week.days).map((day) => [day.date, day]));
  const taken = new Map<string, Span[]>();
  const proposals: Proposal[] = [];
  const from = minutes(hours.from);
  const to = minutes(hours.to);
  // Het vroegste examen kiest eerst: daar is het minst tijd voor.
  for (const target of [...targets].sort((a, b) => a.date.localeCompare(b.date))) {
    const span = Math.min(DAYS_BEFORE, daysUntil(target.date, today));
    for (let back = span; back >= 1; back--) {
      const date = shiftDate(target.date, -back);
      const used = taken.get(date) ?? [];
      // Twee doelen delen een dag: samen met wat al gepland is blijven het hoogstens twee blokken.
      const room = BLOCKS_PER_DAY - used.length - plannedBlocks(days.get(date));
      if (room <= 0) continue;
      const start = date === today ? Math.max(from, nowMinute + PAUSE) : from;
      const gaps = freeGaps([...busySpans(days.get(date)), ...used], start, to);
      for (const [blockStart, blockEnd] of blocksIn(gaps, hours.block, room)) {
        used.push([blockStart, blockEnd]);
        proposals.push({ date, start: clockText(blockStart), end: clockText(blockEnd), title: studyTitle(target.title), target: target.key });
      }
      taken.set(date, used);
    }
  }
  return proposals.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
}

/** De invoer voor `add_activities`: een gewone eigen activiteit, zonder sjabloon. */
export function studyInput(proposal: Proposal) {
  return {
    template_id: null,
    title: proposal.title,
    date: proposal.date,
    start_time: proposal.start,
    end_time: proposal.end,
    location: "",
    note: "",
    break_minutes: 0,
    repeat_until: "",
    opponent: "",
    away: false,
    meet_time: "",
  };
}

/** Open deadlines van de komende twee weken: daar kan je ook een blok voor plannen. */
export function deadlineTargets(weeks: WeekView[], today: string): StudyTarget[] {
  const seen = new Set<string>();
  const targets: StudyTarget[] = [];
  for (const day of weeks.flatMap((week) => week.days)) {
    if (day.date <= today || daysUntil(day.date, today) > 14) continue;
    for (const item of [...day.top, ...day.timed]) {
      if (!item.is_deadline || item.cancelled || seen.has(item.item_key)) continue;
      seen.add(item.item_key);
      targets.push({ key: item.item_key, date: day.date, title: item.title });
    }
  }
  return targets.sort((a, b) => a.date.localeCompare(b.date));
}
