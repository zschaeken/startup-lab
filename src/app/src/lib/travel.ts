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

/** "spoor 7" voor een trein, "perron 4" voor een bus of tram. Leeg als het niet bekend is. */
export function trackLabel(part: Part): string {
  if (!part.track) return "";
  return `${part.kind === "trein" ? "spoor" : "perron"} ${part.track}`;
}

/** Onder het bordje van een rit: waar ze heen rijdt en hoe lang je erop zit. */
export function heading(part: Part): string {
  const where = part.direction ? `richting ${part.direction}` : part.kind === "ander" ? "" : part.kind;
  // Een harde spatie: als de tekst naar een tweede regel moet, blijven "12" en "min" samen.
  return [where, `${part.minutes}\u00a0min`].filter(Boolean).join(" · ");
}

/** Alleen het nummer van "spoor 4" of "perron B2", voor een smalle kaart. */
export function shortTrack(label: string): string {
  const rest = label.split(" ").slice(1).join(" ").trim();
  return rest || label;
}

/** "rechtstreeks", "1 overstap", "2 overstappen", of "te voet" als er geen rit in zit. */
export function transfersText(trip: Trip): string {
  const count = rides(trip).length;
  if (count === 0) return "te voet";
  if (count === 1) return "rechtstreeks";
  return count === 2 ? "1 overstap" : `${count - 1} overstappen`;
}

/** Hoe lang het nog duurt tot je weg moet: "nu", "over 8 min", "over 1 u 5 min". */
export function leavesIn(at: number, now: Date): string {
  const minutes = Math.round((at - now.getTime()) / 60_000);
  if (minutes <= 0) return "nu";
  return minutes < 60 ? `over ${minutes} min` : `over ${Math.floor(minutes / 60)} u ${minutes % 60} min`;
}

/**
 * Een regel van de tijdlijn op de kaart, van boven naar beneden zoals je reist:
 * een plaats met een uur (stop), een rit met bus of trein (ride), of wandelen of wachten (walk).
 */
export type Row =
  | { type: "stop"; at: number; name: string; track: string; delay: number; kind: PartKind | null; end: boolean; up: Segment; down: Segment }
  | { type: "ride"; part: Part }
  | { type: "walk"; minutes: number; change: boolean };

/** Het stuk lijn boven of onder een plaats: de kleur van de rit, stippen voor wandelen, of niets. */
export type Segment = PartKind | "walk" | null;

function segment(row: Row | undefined): Segment {
  if (row?.type === "ride") return row.part.kind;
  return row?.type === "walk" ? "walk" : null;
}

function stop(at: number, name: string, kind: PartKind | null, track = "", delay = 0): Row {
  return { type: "stop", at, name, track, delay, kind, end: false, up: null, down: null };
}

/** Wandelen korter dan dit tonen we niet: dat is het perron oversteken. */
const SHORT_WALK = 2;

/**
 * De tijdlijn van een reis: vertrekpunt, wandelen, opstappen, de rit, uitstappen, overstappen,
 * en het einde. Zo lees je in een oogopslag waar je wanneer moet zijn.
 */
export function timeline(trip: Trip, travel: Travel): Row[] {
  const only = trip.parts.length === 1;
  const parts = trip.parts.filter((part) => part.kind !== "wandelen" || part.minutes >= SHORT_WALK || only);
  const rows: Row[] = [];
  parts.forEach((part, at) => {
    const before = parts[at - 1];
    if (part.kind === "wandelen") {
      // Wandelen vanaf het begin: eerst de plaats waar je vertrekt.
      if (at === 0) rows.push(stop(part.leaves, travel.from.name, null));
      rows.push({ type: "walk", minutes: part.minutes, change: false });
      return;
    }
    // Twee ritten na elkaar zonder wandelen: de wachttijd op het perron.
    const wait = before && before.kind !== "wandelen" ? Math.round((part.leaves - before.arrives) / 60_000) : 0;
    if (wait > 0) rows.push({ type: "walk", minutes: wait, change: true });
    rows.push(stop(part.leaves, part.from, part.kind, trackLabel(part), part.delay));
    rows.push({ type: "ride", part });
    rows.push(stop(part.arrives, part.to, part.kind));
  });
  const last = parts.at(-1);
  // Het laatste stuk te voet eindigt op je bestemming.
  if (last?.kind === "wandelen") rows.push(stop(last.arrives, travel.to.name, null));
  // Elke plaats weet welke lijn er boven en onder haar loopt, zodat de kaart ze kan tekenen.
  rows.forEach((row, at) => {
    if (row.type !== "stop") return;
    row.up = segment(rows[at - 1]);
    row.down = segment(rows[at + 1]);
    row.end = at === rows.length - 1;
  });
  return rows;
}

/** Welke reis de kaart toont: null is de eerstvolgende. */
export type Shown = { key: string; index: number } | null;

/**
 * Het nummer van de getoonde reis. Dezelfde reis blijft staan als een vroegere vertrekt.
 * Is ze zelf weg of veranderde haar uur (vertraging), dan blijven we op dezelfde plaats in de rij.
 */
export function shownIndex(trips: Trip[], shown: Shown): number {
  if (!shown || trips.length === 0) return 0;
  const found = trips.findIndex((trip) => tripKey(trip) === shown.key);
  return found >= 0 ? found : Math.min(shown.index, trips.length - 1);
}

/** Een reis in de andere richting: van en naar wisselen (naar school, naar huis). */
export function swapped(travel: Travel): Travel {
  return { from: travel.to, to: travel.from };
}

/** Transitous vraagt een zichtbare link naar zijn bronnen (transitous.org/api). */
export const SOURCES_URL = "https://transitous.org/sources/";
