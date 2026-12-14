// Het bevestigingsblad op de gsm (plan, punt 3.4): wat de gsm begreep, en hoogstens één andere
// lezing als knop. De gsm raadt nooit: hij toont wat hij las en jij tikt.

import { dateText, longDay, parseDate, timeText } from "../format.ts";
import type { QuickAdd, QuickTemplate } from "../quickadd.ts";

/** Een andere lezing van dezelfde zin, als knop onder het blad. */
export type Other = { label: string; quick: QuickAdd };

/** Naam van wat je toevoegt: de titel, of de naam van het sjabloon, of "Match tegen ...". */
export function sheetName(quick: QuickAdd, templates: QuickTemplate[]): string {
  const template = templates.find((item) => item.id === quick.templateId)?.name ?? quick.templateName ?? "";
  if (quick.kind === "match" && quick.opponent) return `${template || "Match"} tegen ${quick.opponent}`;
  return quick.title || template;
}

/** "Woensdag 16 december", met het jaar erbij als het niet dit jaar is. */
export function sheetDay(quick: QuickAdd, today: string): string {
  const day = longDay(parseDate(quick.date));
  return quick.date.slice(0, 4) === today.slice(0, 4) ? day : `${day} ${quick.date.slice(0, 4)}`;
}

/** "16:00 tot 17:00", of "Hele dag". Met "(al voorbij)" als het vandaag al gebeurd is. */
export function sheetHours(quick: QuickAdd, now: Date): string {
  if (!quick.start) return "Hele dag";
  const hours = `${quick.start} tot ${quick.end}`;
  return isPast(quick, now) ? `${hours} (al voorbij)` : hours;
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Vandaag, en het beginuur is al voorbij. */
export function isPast(quick: QuickAdd, now: Date): boolean {
  return quick.start !== "" && quick.date === dateText(now) && minutes(quick.start) < now.getHours() * 60 + now.getMinutes();
}

/**
 * Hoogstens één andere lezing:
 * - "movie 16:00" terwijl het vandaag al 17:00 is: morgen;
 * - "movie wo 4" (een los getal van 1 tot 7): 16:00 in plaats van 04:00.
 */
export function otherReading(quick: QuickAdd, text: string, now: Date): Other | null {
  const bare = /(?:^|\s)([1-7])(?:[\s.,]|$)/.exec(text);
  if (bare && quick.start === `0${bare[1]}:00`) {
    const start = minutes(quick.start) + 12 * 60;
    const end = Math.min(minutes(quick.end) + 12 * 60, 24 * 60 - 1);
    const later = { ...quick, start: timeText(start), end: timeText(end) };
    return { label: `${later.start}?`, quick: later };
  }
  if (isPast(quick, now)) {
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    return { label: "Morgen", quick: { ...quick, date: dateText(tomorrow) } };
  }
  return null;
}
