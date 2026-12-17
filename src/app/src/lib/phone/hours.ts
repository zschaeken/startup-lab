// Uurwoorden lezen voor het AI-model op de gsm (stap 3): "half vier", "kwart over negen", "8pm".
//
// Waarom hier en niet in het model: in de meting rekende het model uren te vaak fout ("half vier"
// werd 16:30). Het model kopieert nu alleen de woorden uit de zin, en deze code rekent. Zo is een
// fout uur iets wat we met een proef kunnen vangen, in plaats van iets wat soms gebeurt.
//
// Zonder DOM, zodat `npm test` het met gewone node kan nakijken.

import { WEEKDAYS_FULL } from "../quickwords.ts";

export type DayPart = "am" | "pm" | "";

export const NUMBERS: Record<string, number> = {
  een: 1, één: 1, twee: 2, drie: 3, vier: 4, vijf: 5, zes: 6, zeven: 7, acht: 8, negen: 9, tien: 10, elf: 11, twaalf: 12,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};

const AM_WORDS = new Set(["ochtend", "ochtends", "morgens", "voormiddag", "voormiddags", "nacht", "nachts", "morning", "am"]);
const PM_WORDS = new Set([
  "middag", "middags", "namiddag", "namiddags", "avond", "avonds", "vanavond", "vanmiddag", "afternoon", "evening", "tonight", "night", "pm",
]);
/** Een dagdeel dat aan een dag plakt: "zaterdagavond", "morgenvoormiddag", "vanochtend". */
const GLUED: [string, DayPart][] = [
  ["voormiddag", "am"],
  ["namiddag", "pm"],
  ["ochtend", "am"],
  ["middag", "pm"],
  ["avond", "pm"],
  ["nacht", "am"],
];
/** Woorden rond een uur die zelf niets zeggen. */
const FILLER = new Set(["om", "at", "uur", "u", "h", "o'clock", "in", "de", "the", "'s", "s", "rond", "around", "about", "tegen", "stipt"]);

/** Is dit woord alleen een dagdeel ("avonds", "morning")? "Vanavond" en "tonight" zijn ook een dag: die niet. */
export function isPartOnly(word: string): boolean {
  if (word === "'s" || word === "s") return true;
  if (word === "vanavond" || word === "vanmiddag" || word === "tonight") return false;
  return AM_WORDS.has(word) || PM_WORDS.has(word);
}

/** Kleine letters, zonder leestekens aan de rand. "'s" blijft een woord. */
export function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[\s,;!?()"]+/)
    .map((word) => (word === "'s" ? word : word.replace(/^['.:]+|['.:]+$/g, "")))
    .filter(Boolean);
}

function partOfWord(word: string): DayPart {
  if (AM_WORDS.has(word)) return "am";
  if (PM_WORDS.has(word)) return "pm";
  for (const [end, part] of GLUED) {
    if (word.length > end.length && word.endsWith(end)) return part;
  }
  // "Vanmorgen" en "vrijdagmorgen" zijn een ochtend. "Morgen" en "overmorgen" zijn een dag.
  if (word === "vanmorgen") return "am";
  if (word.endsWith("morgen") && word.slice(0, -6) in WEEKDAYS_FULL) return "am";
  return "";
}

/** Het dagdeel in de woorden die het model aanwees (de dag en de uren samen). Het eerste telt. */
export function partOf(texts: string[]): DayPart {
  for (const word of texts.flatMap(words)) {
    const part = partOfWord(word);
    if (part) return part;
  }
  return "";
}

/** "3", "vier", "twaalf": een uur van 0 tot 23, of null. */
function hourNumber(word: string | undefined): number | null {
  if (word === undefined) return null;
  if (word in NUMBERS) return NUMBERS[word];
  return /^\d{1,2}$/.test(word) && Number(word) <= 23 ? Number(word) : null;
}

/**
 * Zet een uur zonder "am" of "pm" op de juiste helft van de dag. Met een dagdeel volgen we dat.
 * Zonder dagdeel is een uur van 1 tot 6 de namiddag: niemand zet "om 3 uur naar de tandarts" om
 * drie uur 's nachts. Een uur met een nul ervoor ("06:30") is letterlijk bedoeld.
 */
function place(hour: number, minute: number, part: DayPart, literal: boolean): string | null {
  if (hour > 23 || minute > 59) return null;
  let placed = hour;
  if (hour >= 1 && hour <= 11 && !literal) {
    if (part === "pm") placed = hour + 12;
    if (part === "" && hour <= 6) placed = hour + 12;
  }
  return `${String(placed).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** "15", "15:30", "9.30", "13u30", "15u", "8pm", "3:30pm". */
const DIGITS = /^(\d{1,2})(?:[:.uh](\d{2})|[uh])?(am|pm)?$/;

/**
 * Leest de uurwoorden die het model uit de zin kopieerde. Geeft "15:30", of null als het geen uur
 * is. `shared` is het dagdeel van de rest van de zin ("zaterdagavond" telt ook voor het uur). Een
 * dagdeel bij het uur zelf ("10 in the morning", "8 pm") gaat voor.
 */
export function readHour(text: string, shared: DayPart): string | null {
  const part = partOf([text]) || shared;
  const list = words(text).filter((word) => !FILLER.has(word) && partOfWord(word) === "");
  if (list.length === 0) return null;
  if (list.length === 1 && list[0] === "noon") return "12:00";

  // "half vier" is een half uur voor vier. "half past two" is een half uur na twee.
  if (list[0] === "half") {
    const english = list[1] === "past";
    const hour = hourNumber(list[english ? 2 : 1]);
    if (hour === null || hour > 12 || list.length !== (english ? 3 : 2)) return null;
    return place(english ? hour : before(hour), 30, part, false);
  }
  if ((list[0] === "kwart" || list[0] === "quarter") && list.length === 3) {
    const hour = hourNumber(list[2]);
    if (hour === null || hour > 12) return null;
    if (list[1] === "voor" || list[1] === "to") return place(before(hour), 45, part, false);
    if (list[1] === "over" || list[1] === "na" || list[1] === "past") return place(hour, 15, part, false);
    return null;
  }
  if (list.length !== 1) return null;
  if (list[0] in NUMBERS) return place(NUMBERS[list[0]], 0, part, false);
  const match = DIGITS.exec(list[0]);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2] ?? 0);
  if (match[3] === "pm") return hour > 12 ? null : place(hour === 12 ? 12 : hour + 12, minute, "", true);
  if (match[3] === "am") return hour > 12 ? null : place(hour === 12 ? 0 : hour, minute, "", true);
  return place(hour, minute, part, match[1].length === 2 && match[1].startsWith("0"));
}

/** Tussen twee uren in één stuk tekst: "two to four", "8 tot 10", "5 and 6", "9-17". */
const BETWEEN = / (?:tot|to|until|till|and|en) |-/;

/**
 * Het begin en het einde. Soms zet het model beide in het eerste veld ("two to four in the
 * afternoon"): dan splitsen we, maar alleen als het geheel zelf geen uur is ("quarter to five"
 * is er een) en beide helften wel. Null als het geen uren zijn, of het einde niet na het begin ligt.
 */
export function readHours(startText: string, endText: string, shared: DayPart): { start: string; end: string } | null {
  if (startText === "") return endText === "" ? { start: "", end: "" } : null;
  const part = partOf([startText, endText]) || shared;
  let start = readHour(startText, part);
  let end = endText === "" ? "" : readHour(endText, part);
  if (start === null && endText === "") {
    const pieces = startText.split(BETWEEN);
    if (pieces.length !== 2) return null;
    start = readHour(pieces[0], part);
    end = readHour(pieces[1], part);
  }
  if (start === null || end === null) return null;
  return end !== "" && end <= start ? null : { start, end };
}

/** Het uur ervoor op de klok: voor een is dat twaalf. */
function before(hour: number): number {
  return hour === 1 ? 12 : hour - 1;
}

/** Hoeveel letters verschillen er (toevoegen, weglaten, vervangen)? Voor tikfouten. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

const digits = (word: string) => word.replace(/\D/g, "");

/** Staat dit woord in de zin? Cijfers moeten kloppen, een lang woord mag een tikfout verschillen. */
function inSentence(word: string, sentence: string[]): boolean {
  if (sentence.includes(word)) return true;
  if (/\d/.test(word)) {
    // "13:30" voor "13u30" en "09:00" voor "9u" zijn hetzelfde uur, anders geschreven.
    const own = digits(word);
    const forms = new Set([own, own.replace(/^0/, ""), own.replace(/00$/, ""), own.replace(/^0/, "").replace(/00$/, "")]);
    return sentence.some((other) => /\d/.test(other) && forms.has(digits(other)));
  }
  return word.length >= 5 && sentence.some((other) => Math.abs(other.length - word.length) <= 2 && distance(word, other) <= 2);
}

/**
 * Komt alles wat het model aanwees ook echt uit de zin? Het model mag woorden kopiëren (en een
 * tikfout verbeteren), niets verzinnen. Zo kan er geen uur of dag op het blad komen die de
 * gebruiker niet typte.
 */
export function fromSentence(text: string, sentence: string): boolean {
  const known = words(sentence);
  return words(text).every((word) => inSentence(word, known));
}
