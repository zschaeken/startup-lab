// Kaart "Openbaar vervoer": leest de antwoorden van onze Worker (worker/index.js, via
// hub-core/src/travel.rs). De Worker vraagt Transitous, die de reis zelf plant met bus, tram,
// metro en trein samen. Zonder DOM, zodat `npm test` het kan proberen.

export type PlaceKind = "halte" | "adres" | "plek";

export type Place = { name: string; town: string; kind: PlaceKind; lat: number; lon: number };

/** De reis van de kaart, bewaard als JSON in kaart "travel". */
export type Travel = { from: Place; to: Place };

export type PartKind = "wandelen" | "bus" | "tram" | "metro" | "trein" | "boot" | "ander";

/** Een stuk van een reis: te voet, of met een bus, tram, metro of trein. Tijden in ms. */
export type Part = {
  kind: PartKind;
  /** Het bordje: "41", "IC", "R81". Leeg voor wandelen. */
  line: string;
  /** "IC 2611": de trein met nummer. */
  name: string;
  direction: string;
  agency: string;
  from: string;
  to: string;
  /** Perron of spoor waar je opstapt. */
  track: string;
  leaves: number;
  arrives: number;
  /** Minuten later dan gepland (live). */
  delay: number;
  live: boolean;
  canceled: boolean;
  minutes: number;
};

export type Trip = { leaves: number; arrives: number; transfers: number; parts: Part[] };

export type Plan = { trips: Trip[]; later: string | null };

/** Wat de kaart toont: de geladen pagina's met reizen voor een reis, of een foutzin. */
export type TravelView = {
  /** De reis waarvoor gevraagd werd (travelJson). */
  key: string;
  /** Wanneer de eerste pagina gevraagd werd (ms). */
  at: number;
  plans: Plan[];
  problem: string | null;
};

const KINDS: PlaceKind[] = ["halte", "adres", "plek"];
const PART_KINDS: PartKind[] = ["wandelen", "bus", "tram", "metro", "trein", "boot", "ander"];

function parse(json: string | null): unknown {
  try {
    return json ? JSON.parse(json) : null;
  } catch {
    return null;
  }
}

function coordinate(value: unknown, limit: number): number | null {
  const number = Number(value);
  return value !== null && value !== "" && Number.isFinite(number) && Math.abs(number) <= limit ? number : null;
}

function placeOf(value: unknown): Place | null {
  const data = value as Record<string, unknown> | null;
  const name = typeof data?.name === "string" ? data.name.trim() : "";
  const lat = coordinate(data?.lat, 90);
  const lon = coordinate(data?.lon, 180);
  if (!name || lat === null || lon === null) return null;
  return {
    name,
    town: typeof data?.town === "string" ? data.town.trim() : "",
    kind: KINDS.includes(data?.kind as PlaceKind) ? (data?.kind as PlaceKind) : "plek",
    lat,
    lon,
  };
}

export function parseTravel(json: string | null): Travel | null {
  const data = parse(json) as { from?: unknown; to?: unknown } | null;
  const from = placeOf(data?.from);
  const to = placeOf(data?.to);
  if (!from || !to || (from.lat === to.lat && from.lon === to.lon)) return null;
  return { from, to };
}

export function travelJson(travel: Travel): string {
  const keep = (place: Place) => ({ ...place, name: place.name.slice(0, 80), town: place.town.slice(0, 60) });
  return JSON.stringify({ from: keep(travel.from), to: keep(travel.to) });
}

/** Een plaats als JSON voor een veld in het instelvenster. */
export function placeJson(place: Place): string {
  return JSON.stringify(place);
}

export function placeFromJson(json: string | undefined): Place | null {
  return placeOf(parse(json ?? null));
}

/** De plaatsen uit een zoekantwoord van de Worker. */
export function parsePlaces(json: string): Place[] {
  const list = (parse(json) as { plaatsen?: unknown })?.plaatsen;
  if (!Array.isArray(list)) return [];
  return list
    .map((entry) => placeOf({ name: entry?.naam, town: entry?.gemeente, kind: entry?.soort, lat: entry?.lat, lon: entry?.lon }))
    .filter((place): place is Place => place !== null);
}

function time(text: unknown): number | null {
  if (typeof text !== "string" || !text) return null;
  const at = new Date(text).getTime();
  return Number.isNaN(at) ? null : at;
}

function partOf(entry: Record<string, unknown>): Part | null {
  const leaves = time(entry.vertrek);
  const arrives = time(entry.aankomst);
  if (leaves === null || arrives === null) return null;
  const planned = time(entry.gepland) ?? leaves;
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  return {
    kind: PART_KINDS.includes(entry.soort as PartKind) ? (entry.soort as PartKind) : "ander",
    line: text(entry.lijn),
    name: text(entry.naam),
    direction: text(entry.richting),
    agency: text(entry.maatschappij),
    from: text(entry.van),
    to: text(entry.naar),
    track: text(entry.spoor),
    leaves,
    arrives,
    delay: Math.max(0, Math.round((leaves - planned) / 60_000)),
    live: entry.live === true,
    canceled: entry.geschrapt === true,
    minutes: Math.max(0, Math.round(Number(entry.minuten) || 0)),
  };
}

/** De reizen uit een plan, de vroegste eerst. Een kapot antwoord geeft een leeg plan. */
export function parsePlan(json: string | null): Plan {
  const data = parse(json) as { reizen?: unknown; later?: unknown } | null;
  const trips: Trip[] = [];
  for (const entry of Array.isArray(data?.reizen) ? data.reizen : []) {
    const leaves = time(entry?.vertrek);
    const arrives = time(entry?.aankomst);
    const parts = (Array.isArray(entry?.stukken) ? entry.stukken : [])
      .map((part: Record<string, unknown>) => partOf(part ?? {}))
      .filter((part: Part | null): part is Part => part !== null);
    if (leaves === null || arrives === null || parts.length === 0) continue;
    trips.push({ leaves, arrives, transfers: Math.max(0, Number(entry?.overstappen) || 0), parts });
  }
  trips.sort((a, b) => a.leaves - b.leaves);
  return { trips, later: typeof data?.later === "string" && data.later ? data.later : null };
}

/**
 * Alle reizen van de geladen pagina's samen, zonder dubbels en zonder wat al vertrokken is.
 * Een reis telt als vertrokken als je eerste bus of trein weg is (wandelen telt niet mee).
 */
export function joinTrips(plans: Plan[], now: Date): Trip[] {
  const seen = new Set<string>();
  const trips: Trip[] = [];
  for (const trip of plans.flatMap((plan) => plan.trips)) {
    const key = tripKey(trip);
    if (seen.has(key) || firstRide(trip).leaves < now.getTime() - 30_000) continue;
    seen.add(key);
    trips.push(trip);
  }
  return trips.sort((a, b) => a.leaves - b.leaves || a.arrives - b.arrives);
}

/** Een reis herkennen over pagina's en vernieuwingen heen: tijden en lijnen. */
export function tripKey(trip: Trip): string {
  return `${trip.leaves}|${trip.arrives}|${trip.parts.map((part) => part.line).join(",")}`;
}

/** De eerste bus, tram of trein van een reis (of het eerste stuk als je alleen wandelt). */
export function firstRide(trip: Trip): Part {
  return trip.parts.find((part) => part.kind !== "wandelen") ?? trip.parts[0];
}

/** De stukken met een voertuig: die tonen we als bordjes ("41 › IC"). */
export function rides(trip: Trip): Part[] {
  return trip.parts.filter((part) => part.kind !== "wandelen");
}

export function clock(at: number): string {
  const date = new Date(at);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** "1 u 4 min" of "38 min". */
export function duration(trip: Trip): string {
  const minutes = Math.round((trip.arrives - trip.leaves) / 60_000);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} u ${minutes % 60} min` : `${minutes} min`;
}

/** Het bordje van een stuk: het lijnnummer, of het soort als er geen is. */
export function badge(part: Part): string {
  return part.line || part.kind;
}

/** Waar je opstapt: "perron 4" voor een bus of tram, "spoor 7" voor een trein. */
export function boarding(part: Part): string {
  if (!part.track) return part.from;
  return `${part.from}, ${part.kind === "trein" ? "spoor" : "perron"} ${part.track}`;
}

/** "bus 41", "IC 2611", "tram 3": een stuk in een paar woorden. */
export function rideName(part: Part): string {
  if (part.kind === "trein") return part.name || part.line || "trein";
  return `${part.kind === "ander" ? "" : `${part.kind} `}${part.line}`.trim();
}

/** Een reis in de andere richting: van en naar wisselen (naar school, naar huis). */
export function swapped(travel: Travel): Travel {
  return { from: travel.to, to: travel.from };
}

/** Transitous vraagt een zichtbare link naar zijn bronnen (transitous.org/api). */
export const SOURCES_URL = "https://transitous.org/sources/";
