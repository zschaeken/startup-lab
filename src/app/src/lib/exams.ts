// Examenperiode: de gebruiker zegt een keer wanneer de blok en de examens zijn. Daaruit maken we
// het aftellen op de kaart Examens, de naam van de week in de agenda ("Blokweek 2") en een zin
// voor de kaart Je week. Zonder DOM, zodat `npm test` het kan proberen.

import { daysUntil, shiftDate } from "./cards.ts";
import type { WeekItem, WeekView } from "./types.ts";

/** Tussen welke uren je wil studeren en hoe lang een studieblok duurt (minuten). */
export type StudyHours = { from: string; to: string; block: number };

/** Wat de kaart bewaart. `blok` is de eerste dag zonder les, leeg als je die niet invult. */
export type ExamPeriod = { blok: string | null; start: string; end: string; study: StudyHours };

export const DEFAULT_STUDY: StudyHours = { from: "09:00", to: "21:00", block: 90 };
/** De keuzes voor de lengte van een studieblok. */
export const BLOCK_LENGTHS = [60, 90, 120];
/** Langer dan dit is geen examenperiode maar een typfout in het jaar. */
const MAX_PERIOD_DAYS = 120;

/** Een echte dag in de vorm "2026-12-14"? */
export function isDate(text: unknown): text is string {
  if (typeof text !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const time = Date.parse(`${text}T00:00:00Z`);
  // "2026-02-31" wordt door Date naar maart geschoven: dan klopt de tekst niet meer.
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === text;
}

function isTime(text: unknown): text is string {
  return typeof text === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(text);
}

function studyOf(value: unknown): StudyHours {
  const data = (value ?? {}) as Record<string, unknown>;
  const from = isTime(data.from) ? data.from : DEFAULT_STUDY.from;
  const to = isTime(data.to) ? data.to : DEFAULT_STUDY.to;
  const block = BLOCK_LENGTHS.includes(Number(data.block)) ? Number(data.block) : DEFAULT_STUDY.block;
  // Een einde voor het begin: dan gelden de gewone uren.
  return from < to ? { from, to, block } : { ...DEFAULT_STUDY, block };
}

/** Waarom deze dagen geen examenperiode kunnen zijn, of null als ze kloppen. */
export function periodProblem(blok: string, start: string, end: string): string | null {
  if (!isDate(start) || !isDate(end)) return "Kies de eerste en de laatste examendag.";
  if (end < start) return "De laatste examendag ligt voor de eerste.";
  if (daysUntil(end, start) > MAX_PERIOD_DAYS) return "Dat is meer dan vier maanden. Kijk de dagen na.";
  if (blok && !isDate(blok)) return "Kies de dag waarop de blok begint, of laat ze leeg.";
  if (blok && blok >= start) return "De blok begint voor je eerste examen.";
  return null;
}

export function parsePeriod(json: string | null): ExamPeriod | null {
  try {
    const data = json ? (JSON.parse(json) as Record<string, unknown>) : null;
    if (!data || !isDate(data.start) || !isDate(data.end)) return null;
    const blok = isDate(data.blok) ? data.blok : "";
    if (periodProblem(blok, data.start, data.end)) return null;
    return { blok: blok || null, start: data.start, end: data.end, study: studyOf(data.study) };
  } catch {
    return null;
  }
}

export function periodJson(period: ExamPeriod): string {
  return JSON.stringify(period);
}

/** Een examen herken je aan het soort les (Outlook) of aan het woord in de titel. */
export function isExam(item: WeekItem): boolean {
  return !item.is_deadline && (/exam/i.test(item.title) || /exam/i.test(item.activity ?? ""));
}

/** De maandag van de week waarin `date` valt. */
function monday(date: string): string {
  // 1 januari 1970 was een donderdag: dag 4 is dus de eerste maandag.
  const day = Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
  return shiftDate(date, -((day + 3) % 7));
}

/** De hoeveelste week sinds `first` is de week van `weekStart`? (1 is de week van `first` zelf.) */
function weekCount(first: string, weekStart: string): number {
  return Math.round(daysUntil(monday(weekStart), monday(first)) / 7) + 1;
}

/**
 * De naam van een week in de periode: "Blokweek 2", "Examenweek 1", of null als de week er
 * buiten valt. Een week met de laatste blokdagen en het eerste examen is een examenweek.
 */
export function periodLabel(period: ExamPeriod | null, weekStart: string): string | null {
  if (!period) return null;
  const weekEnd = shiftDate(weekStart, 6);
  if (weekStart <= period.end && weekEnd >= period.start) return `Examenweek ${weekCount(period.start, weekStart)}`;
  if (period.blok && weekEnd >= period.blok && weekStart < period.start) return `Blokweek ${weekCount(period.blok, weekStart)}`;
  return null;
}

export type Exam = { key: string; date: string; time: string | null; title: string; color: WeekItem["color"] };

/**
 * De examens die nog komen, de eerste eerst. Met een periode tellen alleen examens in die
 * periode: een proefexamen in oktober hoort er niet bij.
 */
export function findExams(weeks: WeekView[], period: ExamPeriod | null, today: string): Exam[] {
  const seen = new Set<string>();
  const exams: Exam[] = [];
  for (const day of weeks.flatMap((week) => week.days)) {
    if (day.date < today || (period && (day.date < period.start || day.date > period.end))) continue;
    for (const item of [...day.top, ...day.timed]) {
      // Dezelfde week kan twee keer geladen zijn (deze week en de week van de agenda).
      if (!isExam(item) || item.cancelled || seen.has(item.item_key)) continue;
      seen.add(item.item_key);
      exams.push({ key: item.item_key, date: day.date, time: item.start_time, title: item.title, color: item.color });
    }
  }
  return exams.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? ""));
}

export type Countdown = {
  /** Voor de periode, in de blok, tussen de examens, of alles voorbij. */
  state: "before" | "blok" | "exams" | "after";
  /** De dag waar we naar aftellen: het volgende examen, of de eerste examendag als er geen gevonden is. */
  target: string | null;
  days: number;
  /** Dagen tot dan waarop je niet werkt (vandaag telt mee, de examendag niet). */
  free: number;
  next: Exam | null;
};

/** Een dag waarop je een shift hebt die doorgaat. */
function isWorkDay(weeks: WeekView[], date: string): boolean {
  return weeks.some((week) =>
    week.days.some((day) => day.date === date && [...day.top, ...day.timed].some((item) => item.kind === "work" && !item.cancelled)),
  );
}

/** Het aftellen voor de kaart: hoeveel dagen nog, en hoeveel daarvan zonder werk. */
export function countdown(period: ExamPeriod, exams: Exam[], weeks: WeekView[], today: string): Countdown {
  if (today > period.end) return { state: "after", target: null, days: 0, free: 0, next: null };
  const next = exams[0] ?? null;
  // Geen examens gevonden in de agenda: dan tellen we af naar de eerste examendag.
  const target = next?.date ?? (today <= period.start ? period.start : null);
  const days = target ? daysUntil(target, today) : 0;
  let free = 0;
  for (let step = 0; step < days; step++) {
    if (!isWorkDay(weeks, shiftDate(today, step))) free += 1;
  }
  const state = today >= period.start ? "exams" : period.blok && today >= period.blok ? "blok" : "before";
  return { state, target, days, free, next };
}

/** Hoeveel weken de kaart moet laden om tot het einde van de periode te zien (hoogstens 10). */
export function weeksToLoad(period: ExamPeriod | null, today: string): number {
  if (!period || today > period.end) return 0;
  return Math.min(10, Math.max(2, weekCount(today, period.end)));
}

/** Een zin voor de kaart Je week, of null als de periode nog ver weg of voorbij is. */
export function periodSentence(period: ExamPeriod | null, exams: Exam[], weekStart: string, today: string): string | null {
  if (!period || today > period.end) return null;
  const label = periodLabel(period, weekStart);
  const first = exams[0];
  if (today >= period.start) {
    const weekEnd = shiftDate(weekStart, 6);
    const thisWeek = exams.filter((exam) => exam.date <= weekEnd).length;
    if (exams.length === 0) return label ? `${label}: geen examens meer gevonden in je agenda.` : null;
    const count = thisWeek === 1 ? "1 examen" : `${thisWeek} examens`;
    return `${label ?? "Examens"}: nog ${count} deze week, ${exams.length} in totaal.`;
  }
  const days = daysUntil(first?.date ?? period.start, today);
  // Meer dan drie weken vooraf is het nog geen nieuws.
  if (days > 21) return null;
  const text = `${days === 1 ? "1 dag" : `${days} dagen`} tot je eerste examen.`;
  return label ? `${label}: nog ${text}` : `Nog ${text}`;
}
