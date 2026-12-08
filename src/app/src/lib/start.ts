// Indeling van de pagina Start: welke kaarten er staan en in welke volgorde.
// Bewaard als JSON in de tabel `preferences` (sleutel "start_layout", zie store.rs).
import type { Link, StartCardId } from "./types.ts";

export type CardKind = "canvas" | "outlook" | "clock" | "photo" | "link" | "group";

/** Kaarten die maar een keer op Start kunnen staan. */
export const SINGLE_CARDS: CardKind[] = ["canvas", "outlook", "clock", "photo"];

// Grootte in kolommen (van 12) en rijen, zoals in Figma "1. Start".
const SIZES: Record<CardKind, { cols: number; rows: number }> = {
  canvas: { cols: 4, rows: 2 },
  clock: { cols: 4, rows: 1 },
  outlook: { cols: 4, rows: 1 },
  photo: { cols: 4, rows: 2 },
  link: { cols: 3, rows: 1 },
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
