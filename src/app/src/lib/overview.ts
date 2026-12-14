// Kaart "Je week": drie korte zinnen over deze week, gemaakt uit je eigen gegevens.
// Geen AI: vaste regels, zodat de zinnen altijd kloppen en niets de computer verlaat.

import { busiest, busyDays, hoursText } from "./cards.ts";
import { isDone, parseDate } from "./format.ts";
import type { WeekItem, WeekView, WorkHours } from "./types.ts";

/** Hoogstens zoveel zinnen: meer leest niemand in een kaart. */
const MAX_SENTENCES = 3;

const weekdayFormat = new Intl.DateTimeFormat("nl-BE", { weekday: "long" });

/** "vandaag", "morgen" of "donderdag". */
function when(date: string, today: string): string {
  const days = Math.round((parseDate(date).getTime() - parseDate(today).getTime()) / 86_400_000);
  if (days === 0) return "vandaag";
  if (days === 1) return "morgen";
  return weekdayFormat.format(parseDate(date));
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Een examen herken je aan het soort les (Outlook) of aan het woord in de titel. */
function isExam(item: WeekItem): boolean {
  return !item.is_deadline && (/exam/i.test(item.title) || /exam/i.test(item.activity ?? ""));
}

type Dated = { date: string; item: WeekItem };

/** Alles van vandaag tot zondag, in volgorde. */
function rest(week: WeekView, today: string): Dated[] {
  return week.days
    .filter((day) => day.date >= today)
    .flatMap((day) => [...day.top, ...day.timed].map((item) => ({ date: day.date, item })));
}

function examSentence(items: Dated[], today: string): string | null {
  const exam = items.find(({ item }) => isExam(item) && !item.cancelled);
  if (!exam) return null;
  const hour = exam.item.start_time ? ` om ${exam.item.start_time}` : "";
  return `${exam.item.title} is ${when(exam.date, today)}${hour}.`;
}

function deadlineSentence(items: Dated[], today: string): string {
  const open = items.filter(({ item }) => item.is_deadline && !isDone(item));
  if (open.length === 0) return "Geen deadlines meer deze week.";
  const first = open[0];
  // De dag voor de titel: een titel kan lang zijn, en dan raakt "morgen" achteraan verloren.
  const day = when(first.date, today);
  if (open.length === 1) return `Nog 1 deadline deze week, ${day}: ${first.item.title}.`;
  return `Nog ${open.length} deadlines deze week, de eerste ${day}: ${first.item.title}.`;
}

function busySentence(week: WeekView, today: string): string | null {
  const top = busiest(busyDays(week).filter((day) => day.date >= today));
  if (!top || top.minutes < 60) return null;
  return `${capital(when(top.date, today))} is je drukste dag, met ${hoursText(top.minutes)} gepland.`;
}

function workSentence(work: WorkHours | null): string | null {
  const minutes = work ? work.week_done + work.week_planned : 0;
  if (minutes === 0) return null;
  return `Je werkt ${hoursText(minutes)} deze week.`;
}

/** De zinnen voor de kaart, de belangrijkste eerst: een examen, de deadlines, de drukste dag, je werk. */
export function weekSentences(week: WeekView | undefined, today: string, work: WorkHours | null): string[] {
  if (!week) return [];
  const items = rest(week, today);
  const sentences = [examSentence(items, today), deadlineSentence(items, today), busySentence(week, today), workSentence(work)];
  return sentences.filter((text): text is string => text !== null).slice(0, MAX_SENTENCES);
}
