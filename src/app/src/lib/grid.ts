// Het raster van Start: elke kaart heeft een eigen plek (x, y) en grootte (w, h) in vakjes.
// Alleen rekenwerk, geen scherm: zo is het los te testen (zie scripts/test-grid.mjs).
import type { ColorName, StartCardId } from "./types.ts";

/** Hoe een kaart eruitziet: doorzichtig glas, een zachte tint van haar kleur, of de volle kleur. */
export type CardStyle = "glass" | "tint" | "solid";

export type StartCard = {
  id: StartCardId;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Leeg: de standaard van dat soort kaart. */
  style?: CardStyle;
  /** Leeg: de kleur van het logo (bij een link) of van het soort kaart. */
  color?: ColorName;
  /** Alleen de fotokaart: welk punt van de foto in beeld blijft, in procent van links en van boven.
   *  Leeg: het midden. */
  focus?: [number, number];
};

export type Box = { x: number; y: number; w: number; h: number };

/** De indeling die we bewaren is gemaakt voor zoveel kolommen (het venster op gewone grootte). */
export const BASE_COLS = 12;

export function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function isFree(cards: Box[], box: Box): boolean {
  return cards.every((card) => !overlaps(card, box));
}

/** Het eerste vrije plekje voor een kaart van w bij h, rij per rij van links naar rechts. */
export function firstFree(cards: Box[], w: number, h: number, cols: number): { x: number; y: number } {
  const width = Math.min(w, cols);
  // Er is altijd plaats onder de laatste kaart, dus deze lus stopt.
  for (let y = 0; ; y++) {
    for (let x = 0; x + width <= cols; x++) {
      if (isFree(cards, { x, y, w: width, h })) return { x, y };
    }
  }
}

/** Zet kaarten zonder plek een voor een op het eerste vrije plekje. */
export function placeAll<T extends { w: number; h: number }>(items: T[], cols: number): (T & Box)[] {
  const placed: (T & Box)[] = [];
  for (const item of items) {
    const w = Math.min(item.w, cols);
    placed.push({ ...item, w, ...firstFree(placed, w, item.h, cols) });
  }
  return placed;
}

/** Leesvolgorde: van boven naar onder, van links naar rechts. */
export function inReadingOrder<T extends Box>(cards: T[]): T[] {
  return [...cards].sort((a, b) => a.y - b.y || a.x - b.x);
}

/** Past de indeling aan een smaller venster aan. Past alles, dan verandert er niets.
 *  Anders schuiven de kaarten in leesvolgorde op, zodat er geen buiten beeld valt. */
export function fitColumns(cards: StartCard[], cols: number): StartCard[] {
  if (cards.every((card) => card.x + card.w <= cols)) return cards;
  return placeAll(inReadingOrder(cards), cols);
}

/** Haalt lege rijen weg, zodat er na het schuiven geen gat over de hele breedte blijft. */
export function trimRows(cards: StartCard[]): StartCard[] {
  const used = new Set<number>();
  for (const card of cards) {
    for (let row = card.y; row < card.y + card.h; row++) used.add(row);
  }
  const emptyAbove = (y: number) => {
    let count = 0;
    for (let row = 0; row < y; row++) if (!used.has(row)) count++;
    return count;
  };
  return cards.map((card) => ({ ...card, y: card.y - emptyAbove(card.y) }));
}

export function rowsUsed(cards: Box[]): number {
  return cards.reduce((rows, card) => Math.max(rows, card.y + card.h), 0);
}

/** Duwt alles wat onder een kaart ligt naar beneden, tot niets meer overlapt.
 *  De kaart `fixedId` blijft liggen: dat is de kaart die de gebruiker vastheeft. */
function pushDown(cards: StartCard[], fixedId: StartCardId): StartCard[] {
  const result = cards.map((card) => ({ ...card }));
  const queue = [fixedId];
  // Elke duw zet een kaart lager, dus dit stopt. De teller is een vangnet tegen een denkfout.
  for (let guard = 0; queue.length > 0 && guard < 2000; guard++) {
    const pusherId = queue.shift();
    const pusher = result.find((card) => card.id === pusherId);
    if (!pusher) continue;
    for (const other of result) {
      if (other.id === pusher.id || other.id === fixedId) continue;
      if (!overlaps(pusher, other)) continue;
      other.y = pusher.y + pusher.h;
      queue.push(other.id);
    }
  }
  return result;
}

/** Zet kaart `id` op (x, y). Ligt daar precies een kaart die op de oude plek past, dan
 *  wisselen ze. Anders schuift wat in de weg ligt naar beneden. */
export function moveCard(cards: StartCard[], id: StartCardId, x: number, y: number, cols: number): StartCard[] {
  const moved = cards.find((card) => card.id === id);
  if (!moved) return cards;
  const target = { ...moved, x: Math.max(0, Math.min(x, cols - moved.w)), y: Math.max(0, y) };
  if (target.x === moved.x && target.y === moved.y) return cards;

  const others = cards.filter((card) => card.id !== id);
  const hit = others.filter((card) => overlaps(card, target));
  if (hit.length === 1) {
    const swapped = { ...hit[0], x: moved.x, y: moved.y };
    const rest = others.filter((card) => card.id !== swapped.id);
    const fits = swapped.x + swapped.w <= cols && !overlaps(swapped, target) && isFree(rest, swapped);
    if (fits) return cards.map((card) => (card.id === id ? target : card.id === swapped.id ? swapped : card));
  }
  return pushDown(cards.map((card) => (card.id === id ? target : card)), id);
}

/** Maakt kaart `id` w bij h groot. Wat in de weg ligt schuift naar beneden. */
export function resizeCard(cards: StartCard[], id: StartCardId, w: number, h: number, cols: number): StartCard[] {
  const card = cards.find((entry) => entry.id === id);
  if (!card) return cards;
  const sized = { ...card, w: Math.max(1, Math.min(w, cols - card.x)), h: Math.max(1, h) };
  if (sized.w === card.w && sized.h === card.h) return cards;
  return pushDown(cards.map((entry) => (entry.id === id ? sized : entry)), id);
}
