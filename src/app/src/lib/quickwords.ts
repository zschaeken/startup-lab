// De woorden die snel toevoegen (quickadd.ts) kent, Nederlands en Engels naast elkaar.
// Gedeeld door Ctrl K op de pc en de gsm-app: één lijst, zodat ze niet uit elkaar groeien.
// Alles in kleine letters, de parser maakt de getypte woorden ook klein.

import type { ActivityKind } from "./types.ts";

/** Dagen vanaf vandaag. "Vanavond" en "tonight" zijn gewoon vandaag. */
export const DAY_WORDS: Record<string, number> = {
  vandaag: 0,
  vanavond: 0,
  morgen: 1,
  overmorgen: 2,
  today: 0,
  tonight: 0,
  tomorrow: 1,
};

/** "Day after tomorrow" is drie woorden: die leest de parser als één geheel. */
export const DAY_PHRASES: { words: string[]; days: number }[] = [{ words: ["day", "after", "tomorrow"], days: 2 }];

/** Volledige dagnamen. Die winnen altijd van een korte vorm (zie SHORT_WEEKDAYS). 0 = maandag. */
export const WEEKDAYS_FULL: Record<string, number> = {
  maandag: 0,
  dinsdag: 1,
  woensdag: 2,
  donderdag: 3,
  vrijdag: 4,
  zaterdag: 5,
  zondag: 6,
  monday: 0,
  tuesday: 1,
  wednesday: 2,
  thursday: 3,
  friday: 4,
  saturday: 5,
  sunday: 6,
};

/**
 * Korte dagen. Sommige zijn ook een gewoon woord ("do laundry", "sun", "wed"). Daarom tellen ze
 * alleen als dag als er nergens een sterker woord voor de dag staat (een volledige dagnaam,
 * "morgen", "tomorrow" of een datum).
 */
export const WEEKDAYS_SHORT: Record<string, number> = {
  ma: 0,
  di: 1,
  wo: 2,
  do: 3,
  vr: 4,
  za: 5,
  zo: 6,
  mon: 0,
  tue: 1,
  tues: 1,
  wed: 2,
  thu: 3,
  thur: 3,
  thurs: 3,
  fri: 4,
  sat: 5,
  sun: 6,
};

/** Maanden, alleen gelezen naast een getal ("14 dec", "3 march", "december 16th"). */
export const MONTH_WORDS: Record<string, number> = {
  jan: 1,
  januari: 1,
  january: 1,
  feb: 2,
  februari: 2,
  february: 2,
  mrt: 3,
  mar: 3,
  maart: 3,
  march: 3,
  apr: 4,
  april: 4,
  mei: 5,
  may: 5,
  jun: 6,
  juni: 6,
  june: 6,
  jul: 7,
  juli: 7,
  july: 7,
  aug: 8,
  augustus: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  okt: 10,
  oct: 10,
  oktober: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

/**
 * Een maand mag ook voor het getal staan ("December 16th", zo schrijft Engels dicteren het).
 * Alleen voluit: "mar 3" of "jun 4" zou te snel iets anders zijn.
 */
export const MONTHS_BEFORE_NUMBER = new Set([
  "januari", "january", "februari", "february", "maart", "march", "april", "mei", "may", "juni", "june",
  "juli", "july", "augustus", "august", "september", "oktober", "october", "november", "december",
]);

/**
 * Tussenwoorden: "om 14:30", "van 9 tot 17", "on friday at 4pm". Ze vallen alleen weg vlak voor
 * een dag of een uur. Zo houdt "back to the future" en "Van Gogh museum" zijn naam.
 */
export const FILLER = new Set([
  "om", "van", "vanaf", "op", "tot", "deze", "at", "from", "to", "until", "till", "on", "the", "this", "-", "@",
]);

/**
 * Een vraag is nooit iets om toe te voegen: "wat heb ik morgen te doen" mag geen activiteit
 * "wat heb ik te doen" worden (Zjef, 2026-12-15). Een vraag herken je aan het vraagteken, aan het
 * eerste woord, of aan de omgekeerde volgorde "heb ik", "do I".
 */
export const QUESTION_WORDS = new Set([
  "wanneer", "waar", "wie", "hoeveel", "hoelang", "hoe", "welke", "welk", "waarom",
  "when", "where", "who", "what", "whats", "what's", "which", "how", "why",
]);

/** "Wat" alleen met een werkwoord erna: "wat heb ik", maar "wat drinken met Lisa" is een activiteit. */
export const WAT_VERBS = new Set([
  "heb", "hebben", "heeft", "moet", "moeten", "staat", "staan", "is", "zijn", "doe", "doen", "komt",
  "komen", "ligt", "gebeurt", "plan", "planning",
]);

/** Omgekeerde volgorde aan het begin: "heb ik", "werk ik", "do I", "is there". */
export const ASKING_PERSONS = new Set(["ik", "we", "wij", "jij", "je"]);
export const ASKING_PAIRS: string[][] = [
  ["do", "i"], ["am", "i"], ["have", "i"], ["can", "i"], ["will", "i"], ["should", "i"], ["do", "we"],
  ["are", "we"], ["is", "there"], ["are", "there"], ["is", "it"], ["any", "plans"],
];

/** Na deze woorden is een uur het einde: "van 9 tot 17", "from 9 to 5pm". */
export const END_WORDS = new Set(["tot", "to", "until", "till"]);

/** "Volgende week vrijdag", "next week friday": de vrijdag van de week na deze. */
export const NEXT_WEEK: string[][] = [
  ["volgende", "week"],
  ["next", "week"],
];

/** Woorden na een uur die bij dat uur horen (gedicteerd: "4 PM", "16 uur"). */
export const HOUR_SUFFIX: Record<string, string> = { am: "am", pm: "pm", uur: "u", u: "u", h: "h" };

/** Woorden voor een soort activiteit. "Match" staat er niet bij: dat is vaak ook de naam. */
export const KIND_WORDS: Record<string, ActivityKind> = {
  werk: "work",
  werken: "work",
  shift: "work",
  work: "work",
  training: "training",
  trainen: "training",
  practice: "training",
  wedstrijd: "match",
  game: "match",
};

/** Bij een match: wat hierna staat is de tegenstander. */
export const AGAINST = new Set(["tegen", "against", "vs", "versus"]);
