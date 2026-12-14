// Kaart "Trein naar huis": leest het antwoord van iRail (zie hub-core/src/train.rs) en kiest
// het moment waarvoor we vragen. Zonder DOM, zodat `npm test` het kan proberen.

import type { WeekView } from "./types.ts";

/** De twee stations, bewaard als JSON in kaart "train". */
export type Stations = { from: string; to: string };

export type Train = {
  /** Vertrek zoals gepland, "17:42". */
  departure: string;
  /** Vertraging in minuten bij vertrek. */
  delay: number;
  arrival: string;
  /** "IC 2608". */
  vehicle: string;
  platform: string;
  /** Aantal keer overstappen. */
  transfers: number;
  canceled: boolean;
  /** Echt vertrek en echte aankomst (met vertraging) in ms, om met de bus te combineren. */
  leavesAt: number;
  arrivesAt: number;
};

export function parseStations(json: string | null): Stations | null {
  try {
    const data = json ? JSON.parse(json) : null;
    const from = typeof data?.from === "string" ? data.from.trim() : "";
    const to = typeof data?.to === "string" ? data.to.trim() : "";
    return from && to ? { from, to } : null;
  } catch {
    return null;
  }
}

export function stationsJson(from: string, to: string): string {
  return JSON.stringify({ from: from.trim().slice(0, 60), to: to.trim().slice(0, 60) });
}

function clock(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** Een getal uit iRail: daar is alles tekst ("480" seconden, "1" voor waar). */
function number(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * De treinen uit het antwoord van iRail. Een trein die (met zijn vertraging) al weg is, valt weg.
 * Hoogstens `max`. Een kapot antwoord geeft een lege lijst.
 */
export function parseTrains(json: string, now: Date, max = 3): Train[] {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return [];
  }
  const list = (data as { connection?: unknown })?.connection;
  if (!Array.isArray(list)) return [];
  const trains: Train[] = [];
  for (const entry of list) {
    const departure = entry?.departure;
    const arrival = entry?.arrival;
    if (!departure || !arrival) continue;
    const leaves = new Date(number(departure.time) * 1000);
    const delay = Math.round(number(departure.delay) / 60);
    if (leaves.getTime() + delay * 60_000 < now.getTime()) continue;
    trains.push({
      departure: clock(leaves),
      delay,
      arrival: clock(new Date((number(arrival.time) + number(arrival.delay)) * 1000)),
      vehicle: String(departure.vehicleinfo?.shortname ?? "").trim(),
      platform: String(departure.platform ?? "").trim(),
      transfers: number(entry?.vias?.number),
      canceled: String(departure.canceled) === "1",
      leavesAt: leaves.getTime() + delay * 60_000,
      arrivesAt: (number(arrival.time) + number(arrival.delay)) * 1000,
    });
    if (trains.length >= max) break;
  }
  return trains;
}

/** Wanneer we naar treinen vragen: na de laatste les van vandaag, of nu als die al voorbij is.
 *  Nu wordt afgerond op 5 minuten, zodat dezelfde vraag een tijdje hetzelfde blijft. */
export function trainMoment(week: WeekView | undefined, today: string, now: Date): { date: string; time: string; afterLessons: boolean } {
  const day = week?.days.find((entry) => entry.date === today);
  const ends = (day?.timed ?? [])
    .filter((item) => item.activity_id === null && !item.is_deadline && !item.cancelled && item.end_minute !== null)
    .map((item) => item.end_minute as number);
  const lastEnd = ends.length > 0 ? Math.max(...ends) : -1;
  const nowMinute = now.getHours() * 60 + now.getMinutes();
  const afterLessons = lastEnd > nowMinute;
  const minute = afterLessons ? lastEnd : nowMinute - (nowMinute % 5);
  const [year, month, date] = today.split("-");
  return {
    date: `${date}${month}${year.slice(2)}`,
    time: `${String(Math.floor(minute / 60)).padStart(2, "0")}${String(minute % 60).padStart(2, "0")}`,
    afterLessons,
  };
}
