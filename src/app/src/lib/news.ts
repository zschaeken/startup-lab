// Welke stukken de nieuwskaart op Start toont. Zonder DOM, zodat het te testen is (npm run test).
//
// De kaart toont een uitgelicht stuk (liefst een lang stuk met een beeld) en daaronder een
// paar korte berichten. Om de twee uur schuift alles een plaats op, zonder timer: de keuze
// hangt alleen af van het uur.
import type { NewsItem } from "./types.ts";

/** Zo lang blijft hetzelfde stuk uitgelicht. */
export const SLOT_HOURS = 2;
const HOUR_MS = 3_600_000;
/** Uit zoveel stukken wordt gekozen. Meer zou oud nieuws naar boven halen. */
const POOL = 12;
/** Pas vanaf zoveel stukken met een beeld kiezen we alleen daaruit. */
const MIN_WITH_IMAGE = 3;

/** Het nummer van het blok van twee uur waarin `now` valt. */
export function newsSlot(now: Date): number {
  return Math.floor(now.getTime() / (SLOT_HOURS * HOUR_MS));
}

/** Om de beurt een stuk van elke bron, de bron met het nieuwste stuk eerst.
 *  Zo vult een bron die veel schrijft de kaart niet alleen. */
export function mixSources(items: NewsItem[]): NewsItem[] {
  const bySource = new Map<string, NewsItem[]>();
  const newestFirst = [...items].sort((a, b) => b.published.localeCompare(a.published));
  for (const item of newestFirst) {
    const list = bySource.get(item.source) ?? [];
    list.push(item);
    bySource.set(item.source, list);
  }
  const lists = [...bySource.values()];
  const mixed: NewsItem[] = [];
  for (let round = 0; mixed.length < items.length; round++) {
    for (const list of lists) if (list[round]) mixed.push(list[round]);
  }
  return mixed;
}

export type NewsPick = {
  /** Het uitgelichte stuk, of null als er geen nieuws is. */
  lead: NewsItem | null;
  shorts: NewsItem[];
  /** Uit hoeveel stukken het uitgelichte gekozen is. Bij 1 heeft "volgende" geen zin. */
  leads: number;
};

function wrap(index: number, length: number): number {
  return ((index % length) + length) % length;
}

/** Kiest wat de kaart toont in blok `slot`. `shortCount` is het aantal korte berichten dat past. */
export function pickNews(items: NewsItem[], slot: number, shortCount: number): NewsPick {
  const mixed = mixSources(items);
  if (mixed.length === 0) return { lead: null, shorts: [], leads: 0 };

  const deep = mixed.filter((item) => item.deep);
  const pictured = deep.filter((item) => item.image);
  const withImage = mixed.filter((item) => item.image);
  // Liefst lang en met beeld. Zijn er te weinig, dan elk stuk met een beeld: een kaart met
  // een foto is het doel, en een zoekwoord (Google Nieuws) geeft nooit een foto mee.
  // Daarna elk lang stuk, en anders gewoon alles.
  const candidates =
    pictured.length >= MIN_WITH_IMAGE ? pictured : withImage.length >= MIN_WITH_IMAGE ? withImage : deep.length > 0 ? deep : mixed;
  const leads = candidates.slice(0, POOL);
  const lead = leads[wrap(slot, leads.length)];

  const others = mixed.filter((item) => item !== lead);
  const quick = others.filter((item) => !item.deep);
  const pool = (quick.length >= shortCount ? quick : others).slice(0, POOL);
  const count = Math.min(shortCount, pool.length);
  const shorts: NewsItem[] = [];
  for (let step = 0; step < count; step++) shorts.push(pool[wrap(slot * count + step, pool.length)]);
  return { lead, shorts, leads: leads.length };
}

/** "12 min geleden", "3 uur geleden", "gisteren". */
export function ago(published: string, now: Date): string {
  const minutes = Math.floor((now.getTime() - Date.parse(published)) / 60_000);
  if (!Number.isFinite(minutes) || minutes < 1) return "zonet";
  if (minutes < 60) return `${minutes} min geleden`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} uur geleden`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "gisteren" : `${days} dagen geleden`;
}
