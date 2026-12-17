// Het AI-model op de gsm (plan, punt 4.4): alleen als "AI gebruiken" aan staat, en alleen na een
// tik op "Vraag het AI-model". De Worker stuurt de zin naar een klein model en geeft terug wat het
// las. Dat is een voorstel: de gsm kijkt het hier opnieuw na, zoekt zelf het blok in zijn kopie en
// toont het gewone blad. Pas na een tik daar gaat er een opdracht naar de pc.
//
// Het model wijst alleen woorden aan in de zin: welke zeggen de dag, welke het uur, welke de naam.
// Rekenen doet de gsm (de datum hier, het uur in hours.ts). In de meting rekende het model te vaak
// fout, en een woord dat niet in de zin staat, weigeren we: zo kan het model niets verzinnen.
//
// Zonder DOM, zodat `npm test` het met gewone node kan nakijken.

import { dateText, parseDate } from "../format.ts";
import { quickFromParts, readWhen, tidyWords, type QuickAdd, type QuickTemplate, type When } from "../quickadd.ts";
import { CHANGE_STOP, WEEKDAYS_FULL, type ChangeIntent } from "../quickwords.ts";
import { findChange, type Change } from "./change.ts";
import { MAX_TITLE, type Agenda } from "./command.ts";
import { NUMBERS, fromSentence, isPartOnly, partOf, readHours, words } from "./hours.ts";

export type AiAction = "add" | "move" | "delete" | "cancel";

/**
 * Wat het model aanwees. Alle velden zijn er altijd, leeg of 0 als de zin het niet zei. De dag en
 * de uren zijn woorden uit de zin ("overmorgen", "half vier"), geen datum en geen "15:30".
 */
export type AiAnswer =
  | { action: "unknown" }
  | {
      action: AiAction;
      title: string;
      day: string;
      start: string;
      end: string;
      to_day: string;
      to_start: string;
      to_end: string;
      shift_minutes: number;
    };

const ACTIONS = ["add", "move", "delete", "cancel"];
/** Zoals in de Worker: korte woorden uit de zin, klein geschreven, zonder rare tekens. */
const WORDS = /^[\p{Ll}\d][\p{Ll}\d \-\/.:']{0,39}$/u;
/** Zoals in de Worker: verschuiven hoogstens vier weken. */
const MAX_SHIFT = 28 * 24 * 60;

const isWords = (value: unknown): value is string => value === "" || (typeof value === "string" && WORDS.test(value) && value === value.trim());

/**
 * Kijkt de vorm van het antwoord na, met dezelfde regels als `readAnswer` in worker/ai.js. De
 * Worker deed dat al, maar de gsm vertrouwt niets wat van buiten komt. Null: "Dat begrijp ik niet".
 */
export function checkAiAnswer(value: unknown): AiAnswer | null {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as Record<string, unknown>;
  if (raw.action === "unknown") return { action: "unknown" };
  if (typeof raw.action !== "string" || !ACTIONS.includes(raw.action)) return null;
  const { title, day, start, end, to_day: toDay, to_start: toStart, to_end: toEnd, shift_minutes: shift } = raw;
  if (typeof title !== "string" || title.length > MAX_TITLE || title !== title.trim()) return null;
  if (![day, start, end, toDay, toStart, toEnd].every(isWords)) return null;
  if (!Number.isInteger(shift) || Math.abs(shift as number) > MAX_SHIFT) return null;

  const answer = { action: raw.action, title, day, start, end, to_day: toDay, to_start: toStart, to_end: toEnd, shift_minutes: shift } as Exclude<AiAnswer, { action: "unknown" }>;
  if (answer.action === "add") {
    if (title === "" || (day === "" && start === "")) return null;
    if (end !== "" && start === "") return null;
    return toDay === "" && toStart === "" && toEnd === "" && shift === 0 ? answer : null;
  }
  // Een wijziging noemt een blok: een naam, of minstens de dag. Uren horen alleen bij toevoegen.
  if ((title === "" && day === "") || start !== "" || end !== "") return null;
  if (answer.action !== "move") return toDay === "" && toStart === "" && toEnd === "" && shift === 0 ? answer : null;
  if (toEnd !== "" && toStart === "") return null;
  if (toDay === "" && toStart === "" && shift === 0) return null;
  // Een nieuwe dag of een nieuw uur samen met "zoveel later" kan niet: welke telt dan?
  return (toDay !== "" || toStart !== "") && shift !== 0 ? null : answer;
}

/** Woorden bij een dag die zelf niets zeggen: "op vrijdag", "this friday", "komende zaterdag". */
const DAY_FILLER = new Set(["op", "on", "deze", "this", "komende", "aanstaande", "coming"]);
/** Een dagdeel dat aan de dag plakt: "vrijdagavond", "morgenvoormiddag", "zondagnamiddag". */
const GLUED_PART = /^(.+?)(voormiddag|namiddag|ochtend|morgen|middag|avond|nacht)$/;
/** "de 23e", "22nd", "the 30th": een dag van de maand zonder maand. */
const DAY_NUMBER = /^(?:de |the )?(\d{1,2})(?:e|de|ste|st|nd|rd|th)?$/;
/** "over twee dagen", "in 3 days", "binnen twee dagen". */
const DAYS_AHEAD = /^(?:over|in|binnen) (\S+) (?:dagen|days)$/;

const isPlainDay = (word: string) => word in WEEKDAYS_FULL || word === "morgen" || word === "overmorgen";
const day = (date: string): When => ({ date, weekday: null, start: "", end: "", rest: [] });

/** De eerstvolgende dag met dat nummer, vandaag meegeteld. "31" slaat maanden zonder 31 over. */
function nextDayOfMonth(number: number, today: string): string | null {
  const from = parseDate(today);
  for (let ahead = 0; ahead < 3; ahead += 1) {
    const candidate = new Date(from.getFullYear(), from.getMonth() + ahead, number);
    if (candidate.getDate() === number && dateText(candidate) >= today) return dateText(candidate);
  }
  return null;
}

/**
 * De dag in de woorden die het model aanwees, gelezen zoals de snelle invoer een dag leest. Null
 * als het geen dag is, of als er meer staat dan een dag: dan gebruiken we het antwoord niet. Een
 * dagdeel ("vrijdagavond", "friday evening") hoort bij het uur en gaat er hier af.
 */
export function dayOf(words: string, today: string): When | null {
  const kept: string[] = [];
  for (const word of tidyWords(words).map((item) => item.toLowerCase())) {
    // Een dagdeel los naast de dag ("friday evening", "overmorgen 's avonds") is voor het uur.
    if (isPartOnly(word) || DAY_FILLER.has(word)) continue;
    const glued = GLUED_PART.exec(word);
    kept.push(glued && isPlainDay(glued[1]) ? glued[1] : word);
  }
  const text = kept.join(" ");
  const number = DAY_NUMBER.exec(text);
  if (number) {
    const date = nextDayOfMonth(Number(number[1]), today);
    return date ? day(date) : null;
  }
  const ahead = DAYS_AHEAD.exec(text);
  if (ahead) {
    const count = NUMBERS[ahead[1]] ?? (/^\d{1,2}$/.test(ahead[1]) ? Number(ahead[1]) : 0);
    if (count < 1 || count > 60) return null;
    const date = parseDate(today);
    date.setDate(date.getDate() + count);
    return day(dateText(date));
  }
  const when = readWhen(kept, today);
  return when.date !== null && when.rest.length === 0 && when.start === "" ? when : null;
}

/**
 * Soms zet het model het uur bij de dag ("thursday at half past two") en laat het uurveld leeg.
 * Dan splitsen we op "at" of "om". Beide stukken moeten daarna nog altijd een dag en een uur zijn.
 */
function splitDay(dayWords: string, hourWords: string): [string, string] {
  const cut = hourWords === "" ? / (?:at|om) /.exec(dayWords) : null;
  return cut ? [dayWords.slice(0, cut.index), dayWords.slice(cut.index + cut[0].length)] : [dayWords, hourWords];
}

/**
 * Kleine woorden die het model in de naam van iets nieuws mag zetten zonder dat ze in de zin staan
 * ("coffee with Tom" voor "meeting Tom for coffee"). Ze veranderen niet wat er op het blad komt.
 */
const JOINERS = new Set(["met", "with", "bij", "at", "en", "and", "naar", "to", "voor", "for", "de", "het", "een", "the", "a", "an", "in", "op", "on", "van", "of"]);

const LATER = new Set(["later"]);
const EARLIER = new Set(["vroeger", "eerder", "earlier", "sooner"]);

/**
 * "Later" of "vroeger" staat letterlijk in de zin, dus de richting nemen we daar en niet van het
 * model (in de meting werd "een half uurtje later" een keer -30). Staan beide woorden er, of geen
 * van de twee, dan blijft het getal van het model.
 */
function shiftFor(minutes: number, sentence: string): number {
  const list = words(sentence);
  const later = list.some((word) => LATER.has(word));
  const earlier = list.some((word) => EARLIER.has(word));
  if (later === earlier) return minutes;
  return later ? Math.abs(minutes) : -Math.abs(minutes);
}

/** Het antwoord, uitgerekend: een datum en uren als "15:30". */
export type AiParts = {
  action: AiAction;
  title: string;
  /** De dag (bij toevoegen), of de dag waarop het blok nu staat. Null: de zin zei het niet. */
  date: string | null;
  start: string;
  end: string;
  /** Bij verplaatsen: de nieuwe dag en uren, of null als het "zoveel later" is. */
  to: When | null;
  shift: number;
};

/**
 * Rekent uit wat het model aanwees. Null als iets niet uit de zin komt, of geen dag of uur is: dan
 * zegt de gsm "begrijp ik niet". Liever geen blad dan een blad met iets wat de gebruiker niet typte.
 */
export function resolveAi(answer: Exclude<AiAnswer, { action: "unknown" }>, sentence: string, today: string): AiParts | null {
  // Bij een wijziging zoekt de naam het blok: daar moet elk woord uit de zin komen.
  const name = answer.action === "add" ? words(answer.title).filter((word) => !JOINERS.has(word)).join(" ") : answer.title;
  const pointed = [name, answer.day, answer.start, answer.end, answer.to_day, answer.to_start, answer.to_end];
  if (!pointed.every((text) => fromSentence(text, sentence))) return null;

  // Bij een wijziging zegt `day` waar het blok nu staat: daar hoort geen uur bij, dus niet splitsen.
  const [dayWords, startWords] = answer.action === "add" ? splitDay(answer.day, answer.start) : [answer.day, answer.start];
  const [toDayWords, toStartWords] = splitDay(answer.to_day, answer.to_start);
  const on = dayWords === "" ? null : dayOf(dayWords, today);
  const toDay = toDayWords === "" ? null : dayOf(toDayWords, today);
  if ((dayWords !== "" && !on) || (toDayWords !== "" && !toDay)) return null;

  // Het dagdeel staat soms bij de dag ("zaterdagavond om acht uur"), of ergens anders in de zin
  // ("van 8 tot 10 's avonds" waar het model alleen "8" en "10" aanwees). Bij toevoegen is er maar
  // één moment, dus daar mag de hele zin meetellen. Bij verplaatsen niet: daar staan er twee.
  const hours = readHours(startWords, answer.end, partOf([dayWords]) || partOf([sentence]));
  const toHours = readHours(toStartWords, answer.to_end, partOf([toDayWords]));
  if (!hours || !toHours) return null;

  const to: When | null =
    toDay || toHours.start !== "" ? { date: toDay?.date ?? null, weekday: toDay?.weekday ?? null, start: toHours.start, end: toHours.end, rest: [] } : null;
  return { action: answer.action, title: answer.title, date: on?.date ?? null, start: hours.start, end: hours.end, to, shift: shiftFor(answer.shift_minutes, sentence) };
}

export type AiRead =
  /** Iets om toe te voegen: het gewone blad "Klopt dit?". */
  | { state: "add"; quick: QuickAdd }
  /** Een wijziging aan precies één blok. */
  | { state: "ready"; change: Change }
  /** Meer blokken passen: de gebruiker kiest. */
  | { state: "choose"; options: Change[]; more: number }
  /** Het model las iets, maar het kan niet. De tekst zegt waarom. */
  | { state: "problem"; text: string }
  /** Het model begreep de zin niet. */
  | { state: "unknown" };

const INTENT: Record<Exclude<AiAction, "add">, ChangeIntent> = { move: "move", delete: "delete", cancel: "off" };

/**
 * Maakt van een nagekeken antwoord wat de gsm kan tonen. `sentence` is wat de gebruiker typte.
 * Toevoegen loopt door dezelfde code als een getypte zin (sjabloon, standaard een uur), een
 * wijziging zoekt het blok in de kopie zoals `readChange`. Het model kent de agenda niet.
 */
export function readAi(answer: AiAnswer, sentence: string, now: Date, templates: QuickTemplate[], agenda: Agenda | null): AiRead {
  if (answer.action === "unknown") return { state: "unknown" };
  const today = dateText(now);
  const parts = resolveAi(answer, sentence, today);
  if (!parts) return { state: "unknown" };

  if (parts.action === "add") {
    const date = parts.date ?? today;
    if (date < today) return { state: "problem", text: "Die dag is al voorbij." };
    const quick = quickFromParts(parts.title, date, parts.start, parts.end, templates);
    if (!quick) return { state: "unknown" };
    return quick.problem ? { state: "problem", text: quick.problem } : { state: "add", quick };
  }
  if (!agenda) return { state: "problem", text: "Je pc stuurde je agenda nog niet. Open Onefold op je pc, dan kan je hier ook aanpassen en verwijderen." };
  const search = parts.title
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 1 && !CHANGE_STOP.has(word));
  const intent = INTENT[parts.action];
  const target = { date: parts.date, start: "" };
  const find = (words: string[]) => findChange({ intent, search: words, target, to: parts.to, shift: parts.shift }, today, agenda);
  const all = find(search);
  if (all.state !== "problem" || search.length < 2) return all;
  // Het model geeft soms een woord te veel ("dentist appointment" voor het blok "Dentist"). Dan
  // proberen we de woorden een voor een. Het blad toont welk blok het werd, dus dit raadt niets weg.
  for (const word of search) {
    const one = find([word]);
    if (one.state !== "problem") return one;
  }
  return all;
}

/** Wat de gsm zegt als het model niet kon helpen. `status` is die van de Worker, 0 zonder internet. */
export function aiProblem(status: number): string {
  if (status === 0) return "Geen internet. Het AI-model kan je zin nu niet lezen.";
  if (status === 429) return "AI is op voor vandaag. Morgen kan het weer.";
  return "Het AI-model antwoordt nu niet. Probeer het later opnieuw.";
}

export const AI_UNKNOWN = 'Dat begrijpt het AI-model ook niet. Typ het korter, bv. "tandarts vrijdag 15u".';
