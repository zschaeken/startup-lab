// Indeling van de pagina Start: welke kaarten er staan, waar, hoe groot en in welke stijl.
// Bewaard als JSON in de tabel `preferences` (sleutel "start_layout", zie store.rs).
import { HOME_NAME } from "./brand.ts";
import { dayLabel } from "./format.ts";
import { BASE_COLS, firstFree, placeAll, type CardStyle, type StartCard } from "./grid.ts";
import type { ColorName, DatedItem, Link, StartCardId, WeekItem, WeekView } from "./types.ts";

export type CardKind =
  | "canvas"
  | "outlook"
  | "clock"
  | "photo"
  | "news"
  | "busy"
  | "countdown"
  | "hours"
  | "notes"
  | "todo"
  | "roll"
  | "savings"
  | "overview"
  | "travel"
  | "exams"
  | "feed"
  | "link"
  | "group";

/** Kaarten die maar een keer op Start kunnen staan. */
export const SINGLE_CARDS: CardKind[] = [
  "canvas",
  "outlook",
  "clock",
  "photo",
  "news",
  "busy",
  "countdown",
  "hours",
  "notes",
  "todo",
  "roll",
  "savings",
  "overview",
  "travel",
  "exams",
];

type Size = { w: number; h: number; minW: number; minH: number; maxW: number; maxH: number };

// Grootte in vakjes: waarmee een kaart begint, en hoe klein of groot je ze mag trekken.
// De kleinste maat is wat de inhoud nog leesbaar houdt.
const SIZES: Record<CardKind, Size> = {
  canvas: { w: 4, h: 2, minW: 3, minH: 2, maxW: 8, maxH: 5 },
  outlook: { w: 4, h: 1, minW: 3, minH: 1, maxW: 8, maxH: 4 },
  clock: { w: 4, h: 1, minW: 2, minH: 1, maxW: 6, maxH: 2 },
  photo: { w: 4, h: 2, minW: 2, minH: 1, maxW: 12, maxH: 5 },
  news: { w: 4, h: 4, minW: 3, minH: 2, maxW: 8, maxH: 5 },
  busy: { w: 4, h: 2, minW: 3, minH: 2, maxW: 8, maxH: 3 },
  countdown: { w: 2, h: 2, minW: 2, minH: 1, maxW: 4, maxH: 3 },
  hours: { w: 3, h: 2, minW: 2, minH: 2, maxW: 6, maxH: 3 },
  notes: { w: 3, h: 2, minW: 2, minH: 1, maxW: 8, maxH: 5 },
  todo: { w: 3, h: 3, minW: 2, minH: 2, maxW: 8, maxH: 5 },
  roll: { w: 4, h: 2, minW: 2, minH: 1, maxW: 12, maxH: 5 },
  savings: { w: 3, h: 2, minW: 2, minH: 2, maxW: 6, maxH: 3 },
  overview: { w: 4, h: 2, minW: 3, minH: 2, maxW: 8, maxH: 3 },
  travel: { w: 4, h: 4, minW: 3, minH: 2, maxW: 8, maxH: 5 },
  exams: { w: 3, h: 2, minW: 2, minH: 2, maxW: 6, maxH: 4 },
  feed: { w: 3, h: 2, minW: 2, minH: 2, maxW: 8, maxH: 5 },
  link: { w: 2, h: 1, minW: 1, minH: 1, maxW: 6, maxH: 3 },
  group: { w: 4, h: 2, minW: 2, minH: 2, maxW: 12, maxH: 5 },
};

// Hoe een kaart eruitziet zolang de gebruiker niets koos. Links krijgen de kleur van hun
// logo, de rest blijft rustig glas.
const STYLES: Record<CardKind, { style: CardStyle; color: ColorName | null }> = {
  canvas: { style: "glass", color: "pink" },
  outlook: { style: "glass", color: "blue" },
  clock: { style: "glass", color: "indigo" },
  photo: { style: "glass", color: null },
  news: { style: "glass", color: "orange" },
  busy: { style: "glass", color: "teal" },
  countdown: { style: "tint", color: "purple" },
  hours: { style: "glass", color: "green" },
  notes: { style: "tint", color: "brown" },
  todo: { style: "glass", color: "green" },
  roll: { style: "glass", color: null },
  savings: { style: "tint", color: "green" },
  overview: { style: "glass", color: "indigo" },
  travel: { style: "glass", color: "blue" },
  exams: { style: "glass", color: "purple" },
  feed: { style: "glass", color: "orange" },
  link: { style: "tint", color: null },
  group: { style: "glass", color: "orange" },
};

// Een bewaarde indeling met meer kaarten is waarschijnlijk kapot: dan beginnen we opnieuw.
const MAX_CARDS = 60;
const MAX_ROW = 400;
const MAX_COL = 48;

export function cardKind(id: StartCardId): CardKind {
  if (id.startsWith("link:")) return "link";
  if (id.startsWith("group:")) return "group";
  if (id.startsWith("feed:")) return "feed";
  return id as CardKind;
}

/** Het nummer van de feed achter een kaart "feed:3". */
export function feedId(id: StartCardId): number {
  return Number(id.slice("feed:".length));
}

export function cardSize(id: StartCardId): Size {
  return SIZES[cardKind(id)];
}

export function cardStyle(card: StartCard): CardStyle {
  return card.style ?? STYLES[cardKind(card.id)].style;
}

/** De gekozen kleur, of de vaste kleur van dat soort kaart. Null: de kleur van het logo. */
export function cardColor(card: StartCard): ColorName | null {
  return card.color ?? STYLES[cardKind(card.id)].color;
}

/** Houdt een gevraagde grootte binnen wat dat soort kaart aankan. */
export function clampSize(id: StartCardId, w: number, h: number): { w: number; h: number } {
  const size = cardSize(id);
  return {
    w: Math.max(size.minW, Math.min(w, size.maxW)),
    h: Math.max(size.minH, Math.min(h, size.maxH)),
  };
}

export function linkId(id: StartCardId): number {
  return Number(id.slice("link:".length));
}

export function groupName(id: StartCardId): string {
  return id.slice("group:".length);
}

/** Mappen in de volgorde waarin hun eerste link toegevoegd is. */
export function groupNames(links: Link[]): string[] {
  return [...new Set(links.map((link) => link.group))];
}

/** Kaarten in hun begingrootte, een voor een op het eerste vrije plekje. */
function placeIds(ids: StartCardId[]): StartCard[] {
  return placeAll(ids.map((id) => ({ id, w: cardSize(id).w, h: cardSize(id).h })), BASE_COLS);
}

/** Wat Start toont zolang de gebruiker niets verplaatste. */
export function defaultLayout(links: Link[], hasPhoto: boolean): StartCard[] {
  const cards: StartCardId[] = ["canvas", "clock", "outlook"];
  if (hasPhoto) cards.push("photo");
  const favorites = links.filter((link) => link.favorite).slice(0, 4);
  cards.push(...favorites.map((link) => `link:${link.id}`));
  cards.push(...groupNames(links).slice(0, 3).map((name) => `group:${name}`));
  return placeIds(cards);
}

/** Een nieuwe kaart erbij, op het eerste vrije plekje. */
export function addCard(cards: StartCard[], id: StartCardId, cols = BASE_COLS): StartCard[] {
  if (cards.some((card) => card.id === id)) return cards;
  const { w, h } = cardSize(id);
  const width = Math.min(w, cols);
  return [...cards, { id, w: width, h, ...firstFree(cards, width, h, cols) }];
}

const STYLE_NAMES: CardStyle[] = ["glass", "tint", "solid"];
const COLOR_NAMES: ColorName[] = ["blue", "green", "indigo", "purple", "pink", "orange", "teal", "brown"];

function whole(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

/** De kaarten Trein, Bus en Route zijn sinds 2026-12-14 samen de kaart Openbaar vervoer.
 *  Wie er een op Home had, krijgt de nieuwe op dezelfde plek (een tweede valt weg als dubbel). */
const RENAMED: Record<string, StartCardId> = { train: "travel", bus: "travel", route: "travel" };

function renamed(id: string): StartCardId {
  return RENAMED[id] ?? id;
}

/** Een kaart uit de bewaarde JSON, of null als er iets niet klopt. */
function readCard(data: unknown): StartCard | null {
  if (typeof data !== "object" || data === null) return null;
  const { id, x, y, w, h, style, color, focus } = data as Record<string, unknown>;
  if (typeof id !== "string" || !whole(x, 0, MAX_COL) || !whole(y, 0, MAX_ROW)) return null;
  if (!whole(w, 1, MAX_COL) || !whole(h, 1, 12)) return null;
  const card: StartCard = { id: renamed(id), x, y, w, h };
  if (STYLE_NAMES.includes(style as CardStyle)) card.style = style as CardStyle;
  if (COLOR_NAMES.includes(color as ColorName)) card.color = color as ColorName;
  if (Array.isArray(focus) && focus.length === 2 && focus.every((part) => whole(part, 0, 100))) {
    card.focus = [focus[0] as number, focus[1] as number];
  }
  return card;
}

/** Leest de bewaarde JSON. Null als er niets of iets onbruikbaars bewaard is.
 *  Versie 1 bewaarde alleen de volgorde: die kaarten krijgen een plek zoals ze toen stonden. */
export function parseLayout(json: string | null): StartCard[] | null {
  if (!json) return null;
  try {
    const data = JSON.parse(json);
    const cards = data?.cards;
    if (!Array.isArray(cards) || cards.length > MAX_CARDS) return null;
    if (cards.every((card) => typeof card === "string")) return placeIds(cards.map(renamed));
    const read = cards.map(readCard);
    return read.every((card) => card !== null) ? (read as StartCard[]) : null;
  } catch {
    return null;
  }
}

export function layoutJson(cards: StartCard[]): string {
  return JSON.stringify({ version: 2, cards });
}

/** Haalt kaarten weg van links, mappen of feeds die niet meer bestaan, en dubbels.
 *  `feeds` null: de feeds zijn nog niet geladen, dan blijven hun kaarten staan. */
export function cleanLayout(cards: StartCard[], links: Link[], feeds: number[] | null = null): StartCard[] {
  const groups = new Set(groupNames(links));
  const seen = new Set<StartCardId>();
  return cards.filter(({ id }) => {
    if (seen.has(id)) return false;
    seen.add(id);
    const kind = cardKind(id);
    if (kind === "link") return links.some((link) => link.id === linkId(id));
    if (kind === "group") return groups.has(groupName(id));
    if (kind === "feed") return feeds === null || feeds.includes(feedId(id));
    return SINGLE_CARDS.includes(kind);
  });
}

// ---- Wat komt er nu ----

/** Alles vanaf vandaag uit de geladen weken, dag per dag. */
function daysFrom(weeks: WeekView[], today: string) {
  return weeks.flatMap((week) => week.days).filter((day) => day.date >= today);
}

/** Wat er vandaag nog loopt of komt, uit alle agenda's en eigen activiteiten (V3). */
export function todayItems(weeks: WeekView[], today: string, minute: number): WeekItem[] {
  const day = weeks.flatMap((week) => week.days).find((entry) => entry.date === today);
  return (day?.timed ?? []).filter((item) => !item.cancelled && (item.end_minute ?? 0) > minute);
}

/** De regel onder de begroeting: een korte aanloop ("Straks om 13:30") en het item zelf. */
export type NextUp = DatedItem & { lead: string };

/** Het eerste dat telt: wat nu bezig is, dan wat vandaag nog komt, dan de eerstvolgende dag. */
export function nextUp(weeks: WeekView[], today: string, minute: number): NextUp | null {
  const coming = todayItems(weeks, today, minute);
  const busy = coming.find((item) => (item.start_minute ?? 0) <= minute);
  if (busy) return { date: today, item: busy, lead: `Nu bezig tot ${busy.end_time}` };
  if (coming[0]) return { date: today, item: coming[0], lead: `Straks om ${coming[0].start_time}` };

  for (const day of daysFrom(weeks, today)) {
    const label = dayLabel(day.date, today);
    const timed = day.date > today ? day.timed.find((item) => !item.cancelled) : undefined;
    if (timed) return { date: day.date, item: timed, lead: `${label} om ${timed.start_time}` };
    const deadline = day.top.find((item) => item.is_deadline);
    if (deadline) return { date: day.date, item: deadline, lead: `${label} inleveren` };
  }
  return null;
}

// ---- Zoeken ----

/** Dingen die je vanuit de zoekbalk kan doen. De pagina voert ze uit. */
export type ActionId = "new" | "link" | "edit" | "agenda" | "sync" | "calendars" | "photo" | "templates" | "news" | "exams" | "study" | "mini" | "phone" | "settings";
export type StartAction = { id: ActionId; label: string; /** Extra woorden waarop je het ook vindt. */ words: string };

export const ACTIONS: StartAction[] = [
  { id: "new", label: "Nieuwe activiteit", words: "toevoegen afspraak shift training plannen" },
  { id: "link", label: "Link toevoegen", words: "site website bladwijzer" },
  { id: "agenda", label: "Naar Agenda", words: "week maand rooster kalender" },
  { id: "sync", label: "Nu bijwerken", words: "vernieuwen ophalen verversen" },
  { id: "edit", label: `${HOME_NAME} aanpassen`, words: "start kaarten indeling verplaatsen bewerken" },
  { id: "calendars", label: "Agenda's koppelen", words: "canvas outlook ics instellingen" },
  { id: "photo", label: "Achtergrond kiezen", words: "foto weergave glas instellingen" },
  { id: "templates", label: "Sjablonen", words: "sjabloon instellingen" },
  { id: "news", label: "Nieuws aanpassen", words: "interesses onderwerpen bronnen rss krant" },
  { id: "exams", label: "Examenperiode instellen", words: "blok blokken examens periode aftellen" },
  { id: "study", label: "Studieblokken plannen", words: "studeren leren blokken examen deadline" },
  { id: "mini", label: "Klein venster Vandaag", words: "mini bovenop vastzetten altijd zichtbaar nu straks" },
  { id: "phone", label: "Gsm koppelen", words: "telefoon iphone android smartphone qr onderweg ontkoppelen" },
  { id: "settings", label: "Instellingen", words: "opties voorkeuren" },
];

export type SearchHit =
  | { type: "link"; key: string; link: Link }
  | { type: "item"; key: string; date: string; item: WeekItem }
  | { type: "action"; key: string; action: StartAction };

const MAX_HITS = 4;

function matches(needle: string, ...texts: (string | null)[]): boolean {
  return texts.some((text) => text?.toLowerCase().includes(needle));
}

/** Zoekt in links, in de agenda van deze en volgende week, en in de acties.
 *  Zonder zoekwoord: alleen de acties, zodat je ziet wat de balk kan. */
export function searchStart(query: string, links: Link[], weeks: WeekView[], today: string): SearchHit[] {
  const needle = query.trim().toLowerCase();
  const actions = ACTIONS.filter((action) => !needle || matches(needle, action.label, action.words));
  const actionHits: SearchHit[] = actions.map((action) => ({ type: "action", key: `action:${action.id}`, action }));
  if (!needle) return actionHits.slice(0, 5);

  const linkHits: SearchHit[] = links
    .filter((link) => matches(needle, link.name, link.url, link.group))
    .slice(0, MAX_HITS)
    .map((link) => ({ type: "link", key: `link:${link.id}`, link }));

  const itemHits: SearchHit[] = daysFrom(weeks, today)
    .flatMap((day) => [...day.top, ...day.timed].map((item) => ({ date: day.date, item })))
    .filter(({ item }) => !item.cancelled && matches(needle, item.title, item.course_name, item.location))
    .slice(0, MAX_HITS)
    .map(({ date, item }) => ({ type: "item", key: `item:${date}:${item.item_key}`, date, item }));

  return [...linkHits, ...itemHits, ...actionHits.slice(0, MAX_HITS)];
}
