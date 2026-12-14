// Kaart "Route": bus en trein samen, zoals een routeplanner, maar voor een vaste route
// (bv. van de campus met de bus naar het station en dan de trein naar huis).
// De bussen komen van De Lijn via onze Worker (lib/bus.ts), de treinen van iRail (lib/train.ts).
// Hier wordt alleen gecombineerd. Zonder DOM, zodat `npm test` het kan proberen.

import type { Bus } from "./bus.ts";
import type { Train } from "./train.ts";

export type RouteOrder = "bus-train" | "train-bus";

export type RouteStop = { stop: string; name: string };

/** De vaste route, bewaard als JSON in kaart "route". */
export type Route = {
  order: RouteOrder;
  /** De bus rijdt van `busFrom` tot `busTo` (de overstap, of de halte bij huis). */
  busFrom: RouteStop;
  busTo: RouteStop;
  trainFrom: string;
  trainTo: string;
  /** Minuten om over te stappen, van de bus naar het perron of omgekeerd. */
  transfer: number;
  /** Hoe lang de busrit duurt. Alleen nodig als de bus aan de overstap eindigt: aan een
   *  eindhalte toont De Lijn geen aankomst (nagekeken op 2026-12-14). Null = niet ingevuld. */
  ride: number | null;
};

/** Een deel van de reis: een bus of een trein, met echte tijden in ms. */
export type Leg = {
  kind: "bus" | "train";
  /** Het bordje: "42" voor een bus, "IC" voor een trein. */
  badge: string;
  departure: string;
  delay: number;
  leavesAt: number;
  /** Null als de aankomst niet gekend is (eindhalte zonder ingevulde rittijd). */
  arrivesAt: number | null;
  /** De aankomst is geschat met de rittijd, niet van De Lijn zelf. */
  guessed: boolean;
  canceled: boolean;
};

export type Journey = {
  first: Leg;
  /** Null als er na deze eerste rit niets meer aansluit. */
  second: Leg | null;
  /** Minuten tussen aankomst van de eerste en vertrek van de tweede. */
  wait: number | null;
  /** Aankomst op de eindbestemming in ms. */
  arrivesAt: number | null;
};

const STOP_NUMBER = /^\d{5,6}$/;
export const DEFAULT_TRANSFER = 5;

function stopOf(value: unknown): RouteStop | null {
  const data = value as { stop?: unknown; name?: unknown } | null;
  const stop = typeof data?.stop === "string" ? data.stop.trim() : "";
  if (!STOP_NUMBER.test(stop)) return null;
  const name = typeof data?.name === "string" && data.name.trim() ? data.name.trim() : `Halte ${stop}`;
  return { stop, name };
}

/** Een aantal minuten tussen 0 en 120, of null. */
function minutes(value: unknown): number | null {
  const parsed = Number(value);
  return value !== null && value !== "" && Number.isFinite(parsed) && parsed >= 0 && parsed <= 120 ? Math.round(parsed) : null;
}

export function parseRoute(json: string | null): Route | null {
  let data: Record<string, unknown> | null;
  try {
    data = json ? JSON.parse(json) : null;
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const busFrom = stopOf(data.busFrom);
  const busTo = stopOf(data.busTo);
  const trainFrom = typeof data.trainFrom === "string" ? data.trainFrom.trim() : "";
  const trainTo = typeof data.trainTo === "string" ? data.trainTo.trim() : "";
  if (!busFrom || !busTo || busFrom.stop === busTo.stop || !trainFrom || !trainTo) return null;
  return {
    order: data.order === "train-bus" ? "train-bus" : "bus-train",
    busFrom,
    busTo,
    trainFrom,
    trainTo,
    transfer: minutes(data.transfer) ?? DEFAULT_TRANSFER,
    ride: minutes(data.ride),
  };
}

export function routeJson(route: Route): string {
  const cut = (text: string, length: number) => text.trim().slice(0, length);
  return JSON.stringify({
    order: route.order,
    busFrom: { stop: route.busFrom.stop, name: cut(route.busFrom.name, 80) },
    busTo: { stop: route.busTo.stop, name: cut(route.busTo.name, 80) },
    trainFrom: cut(route.trainFrom, 60),
    trainTo: cut(route.trainTo, 60),
    transfer: route.transfer,
    ride: route.ride,
  });
}

/** Waar de reis eindigt, voor de titel: "Naar Hasselt". */
export function destination(route: Route): string {
  return route.order === "bus-train" ? route.trainTo : route.busTo.name;
}

export function busLeg(bus: Bus, ride: number | null): Leg {
  const guessed = bus.arrivesAt === null && ride !== null;
  return {
    kind: "bus",
    badge: bus.line,
    departure: bus.departure,
    delay: bus.delay,
    leavesAt: bus.leavesAt,
    arrivesAt: bus.arrivesAt ?? (ride !== null ? bus.leavesAt + ride * 60_000 : null),
    guessed,
    canceled: bus.canceled,
  };
}

export function trainLeg(train: Train): Leg {
  return {
    kind: "train",
    // "IC 2608" wordt "IC": het soort trein zegt meer dan het nummer.
    badge: train.vehicle.split(/\s+/)[0] || "Trein",
    departure: train.departure,
    delay: train.delay,
    leavesAt: train.leavesAt,
    arrivesAt: train.arrivesAt,
    guessed: false,
    canceled: train.canceled,
  };
}

/**
 * Elke eerste rit (die nog niet weg en niet afgeschaft is) met de eerste tweede rit die je na
 * het overstappen nog haalt. Hoogstens `max` reizen. Een eerste rit zonder gekende aankomst
 * krijgt geen aansluiting: dan weten we niet welke trein of bus je haalt.
 */
export function combine(firsts: Leg[], seconds: Leg[], transfer: number, now: Date, max = 3): Journey[] {
  const journeys: Journey[] = [];
  const open = seconds.filter((leg) => !leg.canceled).sort((a, b) => a.leavesAt - b.leavesAt);
  for (const first of firsts) {
    if (first.canceled || first.leavesAt < now.getTime() - 30_000) continue;
    const ready = first.arrivesAt === null ? null : first.arrivesAt + transfer * 60_000;
    const second = ready === null ? null : (open.find((leg) => leg.leavesAt >= ready) ?? null);
    journeys.push({
      first,
      second,
      wait: second && first.arrivesAt !== null ? Math.round((second.leavesAt - first.arrivesAt) / 60_000) : null,
      arrivesAt: second?.arrivesAt ?? null,
    });
    if (journeys.length >= max) break;
  }
  return journeys;
}

/**
 * Vanaf wanneer de trein gevraagd wordt (iRail wil "ddmmjj" en "uumm"). Eerst de bus: na de
 * vroegste aankomst plus overstap. Eerst de trein, of geen aankomst gekend: vanaf nu.
 */
export function trainFrom(firsts: Leg[], transfer: number, now: Date): { date: string; time: string } {
  const arrivals = firsts.map((leg) => leg.arrivesAt).filter((at): at is number => at !== null && at >= now.getTime());
  const start = new Date(arrivals.length > 0 ? Math.min(...arrivals) + transfer * 60_000 : now.getTime());
  const pad = (value: number) => String(value).padStart(2, "0");
  return {
    date: `${pad(start.getDate())}${pad(start.getMonth() + 1)}${String(start.getFullYear()).slice(2)}`,
    time: `${pad(start.getHours())}${pad(start.getMinutes())}`,
  };
}

export function clockOf(at: number): string {
  const date = new Date(at);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/**
 * Dezelfde route in Google Maps (openbaar vervoer), voor als het eens anders moet.
 * Alleen de namen van de haltes en stations gaan mee, en alleen als de gebruiker klikt.
 */
export function mapsUrl(route: Route): string {
  const from = route.order === "bus-train" ? route.busFrom.name : `${route.trainFrom} station`;
  const to = route.order === "bus-train" ? `${route.trainTo} station` : route.busTo.name;
  const query = new URLSearchParams({ api: "1", origin: from, destination: to, travelmode: "transit" });
  return `https://www.google.com/maps/dir/?${query.toString()}`;
}
