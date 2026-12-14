// Het kleine venster "Vandaag": wat nu bezig is, wat vandaag nog komt en de deadlines van
// vandaag. Zonder DOM, zodat `npm test` het kan proberen.

import { durationText, isDone } from "./format.ts";
import type { WeekItem, WeekView } from "./types.ts";

/** Meer regels passen niet in het venster zonder schuiven. */
export const MAX_NEXT = 3;

export type MiniView = {
  /** Wat nu bezig is (twee dingen als ze overlappen). */
  now: WeekItem[];
  /** Wat vandaag nog begint, het eerste eerst, hoogstens `MAX_NEXT`. */
  next: WeekItem[];
  /** Hoeveel er daarna nog komt. */
  more: number;
  /** Deadlines van vandaag die nog niet klaar zijn. */
  deadlines: WeekItem[];
  /** Hoeveel deadlines van vandaag al klaar zijn. */
  done: number;
};

const EMPTY: MiniView = { now: [], next: [], more: 0, deadlines: [], done: 0 };

export function miniView(week: WeekView | null, today: string, minute: number): MiniView {
  const day = week?.days.find((entry) => entry.date === today);
  if (!day) return EMPTY;
  // Wat niet doorgaat of moest wijken voor iets anders, hoort niet in "nu".
  const timed = day.timed.filter((item) => !item.cancelled && !item.yielded && !item.is_deadline);
  const now = timed.filter((item) => (item.start_minute ?? 0) <= minute && (item.end_minute ?? 0) > minute);
  const later = timed.filter((item) => (item.start_minute ?? 0) > minute);
  const deadlines = [...day.top, ...day.timed].filter((item) => item.is_deadline);
  return {
    now,
    next: later.slice(0, MAX_NEXT),
    more: Math.max(0, later.length - MAX_NEXT),
    deadlines: deadlines.filter((item) => !isDone(item)),
    done: deadlines.filter((item) => isDone(item)).length,
  };
}

/** "nog 35 min" voor wat bezig is. */
export function leftText(item: WeekItem, minute: number): string {
  return `nog ${durationText(minute, item.end_minute ?? minute)}`;
}

/** "over 20 min" als het binnen het uur begint, anders niets: het uur staat er al. */
export function soonText(item: WeekItem, minute: number): string {
  const wait = (item.start_minute ?? 0) - minute;
  return wait > 0 && wait < 60 ? `over ${wait} min` : "";
}
