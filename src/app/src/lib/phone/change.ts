// Wijzigingen op de gsm (plan, stap 3): "verplaats training naar donderdag", "cancel friday
// training", "verwijder de film van woensdag". De gsm zoekt het blok in zijn kopie van de agenda
// en toont wat er gaat gebeuren. Hij raadt nooit: passen er meer blokken, dan kies je zelf.
// Pas na een tik op het blad gaat er een opdracht naar de pc, en die kijkt alles opnieuw na.
//
// Zonder DOM, zodat `npm test` het met gewone node kan nakijken.

import { dateText, dayLabel, longDay, mondayOf, parseDate, timeText } from "../format.ts";
import { readWhen, tidyWords, type When } from "../quickadd.ts";
import {
  ASK_TOPICS,
  CHANGE_FIRST,
  CHANGE_INTENT,
  CHANGE_PHRASES,
  CHANGE_STOP,
  CHANGE_WORDS,
  MOVE_TO,
  MOVE_UNTIL,
  type ChangeIntent,
} from "../quickwords.ts";
import { fits } from "./answer.ts";
import type { Agenda, CopyBlock, MoveFields } from "./command.ts";

export type ChangeKind = "move" | "delete" | "cancel";

/** Eén wijziging aan één blok uit de kopie. `to` alleen bij verplaatsen. */
export type Change = { kind: ChangeKind; block: CopyBlock; to: MoveFields | null };

export type ChangeRead =
  /** Precies één blok past: het blad kan open. */
  | { state: "ready"; change: Change }
  /** Meer blokken passen: een lijst om uit te kiezen. `more` zijn er nog die niet in de lijst staan. */
  | { state: "choose"; options: Change[]; more: number }
  /** Niets gevonden, of er ontbreekt iets. De tekst zegt wat. */
  | { state: "problem"; text: string };

/** Zoveel blokken in de lijst om uit te kiezen: meer past niet onder het veld. */
const MAX_OPTIONS = 6;

const EXAMPLES: Record<ChangeIntent, string> = {
  move: 'Wat wil je verplaatsen? Typ bv. "verplaats training naar donderdag 20u".',
  edit: 'Wat wil je aanpassen? Typ bv. "verplaats training naar donderdag 20u" of "verwijder training vrijdag".',
  delete: 'Wat wil je verwijderen? Typ bv. "verwijder training vrijdag".',
  off: 'Wat gaat niet door? Typ bv. "training vrijdag gaat niet door".',
};

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const problem = (text: string): ChangeRead => ({ state: "problem", text });

function phraseAt(words: string[], index: number, phrase: string[]): boolean {
  return phrase.every((word, offset) => words[index + offset] === word);
}

/** Welk wijzigingswoord er staat, en welke woorden dat zijn (die horen niet bij de naam). */
function intentOf(lower: string[]): { intent: ChangeIntent; used: boolean[] } | null {
  const used = lower.map(() => false);
  // Engels alleen vooraan, zoals in `isChange`: "Move-in day" blijft een titel.
  if (CHANGE_FIRST.has(lower[0])) {
    used[0] = true;
    return { intent: CHANGE_INTENT[lower[0]], used };
  }
  const index = lower.findIndex((word) => CHANGE_WORDS.has(word));
  if (index >= 0) {
    used[index] = true;
    return { intent: CHANGE_INTENT[lower[index]], used };
  }
  for (let start = 0; start < lower.length; start += 1) {
    const phrase = CHANGE_PHRASES.find((entry) => phraseAt(lower, start, entry));
    if (!phrase) continue;
    phrase.forEach((_, offset) => (used[start + offset] = true));
    return { intent: "off", used };
  }
  return null;
}

/**
 * Knipt "training van vrijdag naar donderdag 20u" in het blok en de nieuwe plaats. We nemen het
 * eerste "naar" of "to" waarna alleen nog een dag of uur staat: zo blijft "trip to Paris to friday"
 * heel. Zonder zo'n woord is er geen nieuwe plaats, en dan vraagt de gsm "Waarheen?".
 */
function splitMove(words: string[], today: string): { target: string[]; to: When | null } {
  const lower = words.map((word) => word.toLowerCase());
  for (const marks of [MOVE_TO, MOVE_UNTIL]) {
    for (let index = 0; index < words.length - 1; index += 1) {
      if (!marks.has(lower[index])) continue;
      const when = readWhen(words.slice(index + 1), today);
      const extra = when.rest.filter((word) => !CHANGE_STOP.has(word));
      if (extra.length === 0 && (when.date !== null || when.start !== "")) return { target: words.slice(0, index), to: when };
    }
  }
  return { target: words, to: null };
}

/** Past het blok bij de woorden? "werk" past ook bij een shift die naar het sjabloon heet. */
function matches(block: CopyBlock, search: string[]): boolean {
  const text = `${block.title} ${block.course ?? ""}`.toLowerCase();
  return search.every((word) => {
    if (text.includes(word)) return true;
    const topic = ASK_TOPICS[word];
    return topic !== undefined && topic !== "free" && topic !== "deadlines" && topic !== "exams" && fits(block, topic);
  });
}

function order(a: CopyBlock, b: CopyBlock): number {
  return a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.title.localeCompare(b.title);
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** "wo 16 dec". */
function shortDay(date: string): string {
  return dayLabel(date, "1900-01-01").toLowerCase();
}

/**
 * De nieuwe dag en uren voor een blok. Een losse dagnaam ("naar donderdag") is die dag in de week
 * van het blok zelf, of een week later als die al voorbij is. Zonder nieuw einduur blijft de duur.
 */
function newPlace(block: CopyBlock, when: When, today: string): MoveFields | string {
  const date = when.weekday !== null ? weekdayFrom(block.date, when.weekday, today) : (when.date ?? block.date);
  if (date < today) return "Die dag is al voorbij.";
  const start = when.start || block.start;
  let end = when.end;
  if (end === "") {
    const length = minutes(block.end) - minutes(block.start);
    const until = minutes(start) + length;
    // De pc zet een blok niet over middernacht vanaf de gsm: dat zou een ander einde raden.
    if (length <= 0 || until >= 24 * 60) return "Dat loopt over middernacht. Verplaats het op je pc, in de agenda.";
    end = timeText(until);
  } else if (end <= start) {
    return "Het einduur moet na het beginuur liggen.";
  }
  if (date === block.date && start === block.start && end === block.end) return "Daar staat het al.";
  return { date, start_time: start, end_time: end };
}

/** Een losse dagnaam (0 = maandag) in de week van die datum, of een week later als die dag al voorbij is. */
export function weekdayFrom(date: string, weekday: number, today: string): string {
  let day = addDays(mondayOf(parseDate(date)), weekday);
  if (dateText(day) < today) day = addDays(day, 7);
  return dateText(day);
}

/**
 * "Een uur later", "een dag later": de nieuwe plaats telt vanaf waar het blok nu staat. De duur
 * blijft. Over middernacht schuiven doet de gsm niet: dat zou een ander einde raden.
 */
function shiftedPlace(block: CopyBlock, shift: number, today: string): MoveFields | string {
  if (shift === 0) return "Daar staat het al.";
  const length = minutes(block.end) - minutes(block.start);
  const moved = minutes(block.start) + shift;
  const days = Math.floor(moved / (24 * 60));
  const start = moved - days * 24 * 60;
  if (length <= 0 || start + length >= 24 * 60) return "Dat loopt over middernacht. Verplaats het op je pc, in de agenda.";
  const date = dateText(addDays(parseDate(block.date), days));
  if (date < today) return "Die dag is al voorbij.";
  return { date, start_time: timeText(start), end_time: timeText(start + length) };
}

function notFound(search: string[], target: Pick<When, "date" | "start">, agenda: Agenda, today: string): string {
  const what = search.length > 0 ? `geen "${search.join(" ")}"` : "niets";
  if (target.date) return `Ik vind ${what} op ${longDay(parseDate(target.date)).toLowerCase()}${target.start ? ` om ${target.start}` : ""}.`;
  const weeks = Math.round((parseDate(agenda.until).getTime() - parseDate(today).getTime()) / (7 * 24 * 60 * 60 * 1000));
  if (weeks >= 7) return `Ik vind ${what} in de komende acht weken.`;
  return `Ik vind ${what} in je agenda tot ${shortDay(agenda.until)}.`;
}

/**
 * Leest een wijziging en zoekt het blok in de kopie. `now` is de tijd op de gsm.
 * Alleen blokken van vandaag of later, en geen deadlines: die pas je aan op je pc.
 */
export function readChange(text: string, now: Date, agenda: Agenda): ChangeRead {
  const today = dateText(now);
  const words = tidyWords(text);
  const asked = intentOf(words.map((word) => word.toLowerCase()));
  if (!asked) return problem(EXAMPLES.edit);
  const left = words.filter((_, index) => !asked.used[index]);
  const moving = asked.intent === "move" || asked.intent === "edit";
  const parts = moving ? splitMove(left, today) : { target: left, to: null };
  const target = readWhen(parts.target, today);
  const search = target.rest.filter((word) => !CHANGE_STOP.has(word) && word.length > 1);

  if (search.length === 0 && target.date === null && target.start === "") return problem(EXAMPLES[asked.intent]);
  if (moving && !parts.to) {
    if (asked.intent === "edit") return problem(EXAMPLES.edit);
    return problem('Waarheen? Typ bv. "verplaats training naar donderdag 20u".');
  }
  return findChange({ intent: asked.intent, search, target, to: parts.to, shift: 0 }, today, agenda);
}

/** Wat er gevraagd is, los van hoe het getypt werd. Zo kan ook het AI-model het aanleveren. */
export type ChangeAsk = {
  intent: ChangeIntent;
  /** De woorden die het blok noemen, klein geschreven. */
  search: string[];
  /** Waar het blok nu staat, als de zin dat zei. */
  target: Pick<When, "date" | "start">;
  /** De nieuwe dag en uren, of null. */
  to: When | null;
  /** Zonder `to`: zoveel minuten later (of vroeger, onder nul). "Een uur later" is 60. */
  shift: number;
};

/**
 * Zoekt het blok in de kopie en maakt de wijziging. Alleen blokken van vandaag of later, en geen
 * deadlines: die pas je aan op je pc. Past er meer dan een blok, dan kiest de gebruiker.
 */
export function findChange(ask: ChangeAsk, today: string, agenda: Agenda): ChangeRead {
  const { search, target } = ask;
  const moving = ask.intent === "move" || ask.intent === "edit";
  if (target.date !== null && target.date < today) return problem("Die dag is al voorbij. Pas dat aan op je pc, in de agenda.");
  if (target.date !== null && target.date > agenda.until) return problem("Zo ver kent je gsm je agenda niet.");

  let found = agenda.blocks
    .filter((block) => block.date >= today && !block.deadline)
    .filter((block) => (target.date === null || block.date === target.date) && (target.start === "" || block.start === target.start))
    .filter((block) => matches(block, search))
    .sort(order);
  if (found.length === 0) return problem(notFound(search, target, agenda, today));

  if (moving) {
    found = found.filter((block) => block.start !== "" && block.end !== "");
    if (found.length === 0) return problem("Iets zonder uren verplaats je op je pc, in de agenda.");
  }
  if (ask.intent === "off") {
    // Een eigen activiteit die niet doorgaat, gaat naar de prullenbak. Daar is niets "al geschrapt".
    found = found.filter((block) => block.own || !block.off);
    if (found.length === 0) return problem('Dat staat al op "gaat niet door".');
  }

  const options: Change[] = [];
  let firstProblem: string | null = null;
  for (const block of found) {
    if (!moving) {
      options.push({ kind: ask.intent === "off" && !block.own ? "cancel" : "delete", block, to: null });
      continue;
    }
    const place = ask.to ? newPlace(block, ask.to, today) : shiftedPlace(block, ask.shift, today);
    if (typeof place === "string") firstProblem ??= place;
    else options.push({ kind: "move", block, to: place });
  }
  if (options.length === 0) return problem(firstProblem ?? notFound(search, target, agenda, today));
  if (options.length === 1) return { state: "ready", change: options[0] };
  return { state: "choose", options: options.slice(0, MAX_OPTIONS), more: Math.max(0, options.length - MAX_OPTIONS) };
}

/**
 * Hoogstens één andere lezing bij verplaatsen, zoals bij toevoegen: een los getal van 1 tot 7
 * ("naar 6") lazen we als 06:00, de knop biedt 18:00 aan.
 */
export function otherMove(change: Change, text: string): Change | null {
  if (change.kind !== "move" || !change.to) return null;
  const bare = /\s(?:naar|to|tot|until|till)\s(?:.*\s)?([1-7])[.,!]?\s*$/i.exec(text);
  if (!bare || change.to.start_time !== `0${bare[1]}:00`) return null;
  const start = minutes(change.to.start_time) + 12 * 60;
  const end = Math.min(minutes(change.to.end_time) + 12 * 60, 24 * 60 - 1);
  return { ...change, to: { ...change.to, start_time: timeText(start), end_time: timeText(end) } };
}

// ---- Wat de gsm toont ----

/** "Vrijdag 18 december", met het jaar erbij als het niet dit jaar is. */
function fullDay(date: string, today: string): string {
  const day = longDay(parseDate(date));
  return date.slice(0, 4) === today.slice(0, 4) ? day : `${day} ${date.slice(0, 4)}`;
}

function hours(start: string, end: string): string {
  if (!start) return "Hele dag";
  return end ? `${start} tot ${end}` : start;
}

/** Het bevestigingsblad voor een wijziging: wat er gaat gebeuren, in gewone woorden. */
export type ChangeSheet = {
  /** De vraag boven de naam. */
  label: string;
  title: string;
  /** `sub` staat op een tweede regel: de uren onder de dag, zodat niets halverwege afbreekt. */
  rows: { name: string; value: string; sub?: string }[];
  /** Wat het gevolg is: prullenbak, of doorstreept. Leeg bij verplaatsen. */
  note: string;
  /** De tekst op de knop. */
  action: string;
};

export function changeSheet(change: Change, today: string): ChangeSheet {
  const { block, to } = change;
  if (change.kind === "move" && to) {
    return {
      label: "Verplaatsen?",
      title: block.title,
      rows: [
        { name: "Van", value: fullDay(block.date, today), sub: hours(block.start, block.end) },
        { name: "Naar", value: fullDay(to.date, today), sub: hours(to.start_time, to.end_time) },
      ],
      note: "",
      action: "Verplaatsen",
    };
  }
  const rows = [
    { name: "Dag", value: fullDay(block.date, today) },
    { name: "Uren", value: hours(block.start, block.end) },
  ];
  if (change.kind === "cancel") {
    return { label: "Gaat niet door?", title: block.title, rows, note: "De les blijft in je agenda staan, doorstreept.", action: "Gaat niet door" };
  }
  return { label: "Verwijderen?", title: block.title, rows, note: "Gaat naar de prullenbak. Je kan het daar 30 dagen terughalen.", action: "Verwijderen" };
}

/** Eén regel voor de lijst om uit te kiezen en voor "Laatst gedaan": "vr 18 dec · 19:00 tot 20:30". */
export function changeWhen(change: Change): string {
  const { block, to } = change;
  const from = block.start ? `${shortDay(block.date)} ${block.start}` : shortDay(block.date);
  if (change.kind === "move" && to) return `${from} naar ${shortDay(to.date)} ${to.start_time}`;
  return block.start ? `${shortDay(block.date)} · ${hours(block.start, block.end)}` : `${shortDay(block.date)} · hele dag`;
}

/** Wat er in de lijst staat als de pc het gedaan heeft. */
export const DONE_TEXT: Record<ChangeKind, string> = {
  move: "Verplaatst",
  delete: "Ligt in de prullenbak",
  cancel: "Staat op gaat niet door",
};

/** Wat de pc moet kunnen, in de zin "Werk Onefold op je pc bij om ...". */
export const NEEDS_TEXT: Record<ChangeKind, string> = {
  move: "te verplaatsen",
  delete: "te verwijderen",
  cancel: "een les te schrappen",
};
