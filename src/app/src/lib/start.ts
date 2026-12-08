// Indeling van de pagina Start: welke kaarten er staan en in welke volgorde.
// Bewaard als JSON in de tabel `preferences` (sleutel "start_layout", zie store.rs).
import { dayLabel } from "./format.ts";
import type { DatedItem, Link, StartCardId, WeekItem, WeekView } from "./types.ts";

export type CardKind = "canvas" | "outlook" | "clock" | "photo" | "link" | "group";

/** Kaarten die maar een keer op Start kunnen staan. */
export const SINGLE_CARDS: CardKind[] = ["canvas", "outlook", "clock", "photo"];

// Grootte in kolommen (van 12) en rijen, zoals in Figma "1. Start".
const SIZES: Record<CardKind, { cols: number; rows: number }> = {
  canvas: { cols: 4, rows: 2 },
  clock: { cols: 4, rows: 1 },
  outlook: { cols: 4, rows: 1 },
  photo: { cols: 4, rows: 2 },
  // Twee kolommen: zes links naast elkaar, en samen met kaarten van 4 valt er geen gat (V10).
  link: { cols: 2, rows: 1 },
  group: { cols: 4, rows: 2 },
};

// Een bewaarde indeling met meer kaarten is waarschijnlijk kapot: dan beginnen we opnieuw.
const MAX_CARDS = 60;

export function cardKind(id: StartCardId): CardKind {
  if (id.startsWith("link:")) return "link";
  if (id.startsWith("group:")) return "group";
  return id as CardKind;
}

export function cardSize(id: StartCardId) {
  return SIZES[cardKind(id)];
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

/** Wat Start toont zolang de gebruiker niets verplaatste. */
export function defaultLayout(links: Link[], hasPhoto: boolean): StartCardId[] {
  const cards: StartCardId[] = ["canvas", "clock", "outlook"];
  if (hasPhoto) cards.push("photo");
  const favorites = links.filter((link) => link.favorite).slice(0, 4);
  cards.push(...favorites.map((link) => `link:${link.id}`));
  cards.push(...groupNames(links).slice(0, 3).map((name) => `group:${name}`));
  return cards;
}

/** Leest de bewaarde JSON. Null als er niets of iets onbruikbaars bewaard is. */
export function parseLayout(json: string | null): StartCardId[] | null {
  if (!json) return null;
  try {
    const data = JSON.parse(json);
    const cards = data?.cards;
    if (!Array.isArray(cards) || cards.length > MAX_CARDS) return null;
    if (!cards.every((card) => typeof card === "string")) return null;
    return cards;
  } catch {
    return null;
  }
}

export function layoutJson(cards: StartCardId[]): string {
  return JSON.stringify({ version: 1, cards });
}

/** Haalt kaarten weg van links of mappen die niet meer bestaan, en dubbels. */
export function cleanLayout(cards: StartCardId[], links: Link[]): StartCardId[] {
  const groups = new Set(groupNames(links));
  const seen = new Set<StartCardId>();
  return cards.filter((id) => {
    if (seen.has(id)) return false;
    seen.add(id);
    const kind = cardKind(id);
    if (kind === "link") return links.some((link) => link.id === linkId(id));
    if (kind === "group") return groups.has(groupName(id));
    return SINGLE_CARDS.includes(kind);
  });
}

/** Zet de kaart `id` op de plaats van `target`. */
export function moveCard(cards: StartCardId[], id: StartCardId, target: StartCardId): StartCardId[] {
  const from = cards.indexOf(id);
  const to = cards.indexOf(target);
  if (from < 0 || to < 0 || from === to) return cards;
  const result = [...cards];
  result.splice(from, 1);
  result.splice(to, 0, id);
  return result;
}

/** Een stap naar voor (-1) of naar achter (1), voor wie met het toetsenbord werkt. */
export function stepCard(cards: StartCardId[], id: StartCardId, step: number): StartCardId[] {
  const from = cards.indexOf(id);
  const to = from + step;
  if (from < 0 || to < 0 || to >= cards.length) return cards;
  return moveCard(cards, id, cards[to]);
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
export type ActionId = "new" | "link" | "edit" | "agenda" | "sync" | "calendars" | "photo" | "templates" | "settings";
export type StartAction = { id: ActionId; label: string; /** Extra woorden waarop je het ook vindt. */ words: string };

export const ACTIONS: StartAction[] = [
  { id: "new", label: "Nieuwe activiteit", words: "toevoegen afspraak shift training plannen" },
  { id: "link", label: "Link toevoegen", words: "site website bladwijzer" },
  { id: "agenda", label: "Naar Agenda", words: "week maand rooster kalender" },
  { id: "sync", label: "Nu bijwerken", words: "vernieuwen ophalen verversen" },
  { id: "edit", label: "Start aanpassen", words: "kaarten indeling verplaatsen bewerken" },
  { id: "calendars", label: "Agenda's koppelen", words: "canvas outlook ics instellingen" },
  { id: "photo", label: "Achtergrond kiezen", words: "foto weergave glas instellingen" },
  { id: "templates", label: "Sjablonen", words: "sjabloon instellingen" },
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
