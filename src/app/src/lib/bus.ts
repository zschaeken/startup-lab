// Kaart "Bus": leest de antwoorden van onze Worker (worker/index.js, via hub-core/src/bus.rs).
// Zonder DOM, zodat `npm test` het kan proberen.

/** De gekozen halte, bewaard als JSON in kaart "bus". `to` filtert op bestemming ("Station"). */
export type BusStop = { stop: string; name: string; to: string };

export type StopChoice = { stop: string; name: string; town: string };

export type Bus = {
  /** Het nummer op de bus: "2", "N1". */
  line: string;
  destination: string;
  /** Vertrek zoals gepland, "17:42". */
  departure: string;
  /** Minuten later dan gepland, 0 als er geen live tijd is. */
  delay: number;
  /** Er is een live tijd van De Lijn (anders alleen de dienstregeling). */
  live: boolean;
  canceled: boolean;
  /** Echt vertrek (met vertraging) in ms, om met de trein te combineren. */
  leavesAt: number;
  /** Aankomst aan de tweede halte in ms (kaart Route), null als De Lijn ze niet kent. */
  arrivesAt: number | null;
};

export function parseBusStop(json: string | null): BusStop | null {
  try {
    const data = json ? JSON.parse(json) : null;
    const stop = typeof data?.stop === "string" ? data.stop.trim() : "";
    if (!/^\d{5,6}$/.test(stop)) return null;
    const name = typeof data?.name === "string" ? data.name.trim() : "";
    const to = typeof data?.to === "string" ? data.to.trim() : "";
    return { stop, name: name || `Halte ${stop}`, to };
  } catch {
    return null;
  }
}

export function busStopJson(stop: BusStop): string {
  return JSON.stringify({ stop: stop.stop, name: stop.name.trim().slice(0, 80), to: stop.to.trim().slice(0, 40) });
}

function parse(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

/** De haltes uit een zoekantwoord. "Leuven Station perron 3 (Leuven)" als naam en gemeente verschillen. */
export function parseStops(json: string): StopChoice[] {
  const list = (parse(json) as { haltes?: unknown })?.haltes;
  if (!Array.isArray(list)) return [];
  const stops: StopChoice[] = [];
  for (const entry of list) {
    const stop = String(entry?.nummer ?? "");
    const name = String(entry?.naam ?? "").trim();
    if (!/^\d{5,6}$/.test(stop) || !name) continue;
    stops.push({ stop, name, town: String(entry?.gemeente ?? "").trim() });
  }
  return stops;
}

function clock(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** De Lijn geeft tijden zonder zone ("2026-12-14T17:42:00"): dat is Belgische tijd, zoals hier. */
function moment(text: unknown): Date | null {
  if (typeof text !== "string" || !text) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Hoort de bestemming bij het filter? Hoofdletters en accenten tellen niet mee. */
function goesTo(destination: string, filter: string): boolean {
  const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  return !filter.trim() || plain(destination).includes(plain(filter.trim()));
}

/**
 * De bussen uit het antwoord, gesorteerd op het echte vertrek. Wat al weg is valt weg, en
 * met een filter alleen de bussen naar die bestemming. Hoogstens `max`.
 */
export function parseBuses(json: string, now: Date, filter = "", max = 3): Bus[] {
  const list = (parse(json) as { vertrek?: unknown })?.vertrek;
  if (!Array.isArray(list)) return [];
  const buses: Bus[] = [];
  for (const entry of list) {
    const planned = moment(entry?.gepland);
    if (!planned) continue;
    const expected = moment(entry?.verwacht);
    const leaves = (expected ?? planned).getTime();
    if (leaves < now.getTime() - 30_000) continue;
    const destination = String(entry?.bestemming ?? "").trim();
    if (!goesTo(destination, filter)) continue;
    buses.push({
      line: String(entry?.lijn ?? "").trim(),
      destination,
      departure: clock(planned),
      delay: expected ? Math.max(0, Math.round((expected.getTime() - planned.getTime()) / 60_000)) : 0,
      live: expected !== null,
      canceled: entry?.geschrapt === true,
      leavesAt: leaves,
      arrivesAt: moment(entry?.aankomst)?.getTime() ?? null,
    });
  }
  buses.sort((a, b) => a.leavesAt - b.leavesAt);
  return buses.slice(0, max);
}

/** "over 4 min" voor een bus (of trein) die bijna vertrekt, anders niets (dan toont de kaart het uur). */
export function minutesLeft(bus: Pick<Bus, "departure" | "delay">, now: Date): number | null {
  const [hours, minutes] = bus.departure.split(":").map(Number);
  const leaves = new Date(now);
  leaves.setHours(hours, minutes + bus.delay, 0, 0);
  // Na middernacht: een bus om 00:10 gezien om 23:55 is morgen.
  if (leaves.getTime() < now.getTime() - 12 * 3_600_000) leaves.setDate(leaves.getDate() + 1);
  const left = Math.round((leaves.getTime() - now.getTime()) / 60_000);
  return left >= 0 && left <= 15 ? left : null;
}
