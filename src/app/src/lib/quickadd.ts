// Snel toevoegen in de zoekbalk (Ctrl K): "werk za 9-17", "training morgen 19u-21u",
// "match zo 14:30 tegen Lierse". Zonder DOM, zodat `npm test` elke regel kan proberen.
// De gsm-app gebruikt dezelfde parser, dus ook Engels ("wednesday movie 4pm") en gedicteerde
// tekst ("Friday, 4 PM, dentist.") moeten lukken. De woorden staan in quickwords.ts.
//
// Wat niet als activiteit te lezen is, blijft gewoon een zoekopdracht: de parser geeft dan null.

import { dateText, longDay, mondayOf, parseDate, weekdayIndex } from "./format.ts";
import {
  AGAINST,
  ASK_FIRST,
  ASK_RANGES,
  ASKING_PAIRS,
  ASKING_PERSONS,
  CHANGE_FIRST,
  CHANGE_PHRASES,
  CHANGE_WORDS,
  LOOKUP_FIRST,
  MY_WORDS,
  DAY_PHRASES,
  DAY_WORDS,
  END_WORDS,
  FILLER,
  HOUR_SUFFIX,
  KIND_WORDS,
  MONTHS_BEFORE_NUMBER,
  MONTH_WORDS,
  NEXT_WEEK,
  QUESTION_WORDS,
  WAT_VERBS,
  WEEKDAYS_FULL,
  WEEKDAYS_SHORT,
} from "./quickwords.ts";
import type { ActivityKind } from "./types.ts";

/** Wat de parser van een sjabloon nodig heeft. */
export type QuickTemplate = {
  id: number;
  name: string;
  kind: ActivityKind;
  start_time: string | null;
  end_time: string | null;
};

export type QuickAdd = {
  /** Leeg met een sjabloon: dan wordt het de naam van het sjabloon. */
  title: string;
  templateId: number | null;
  /** Naam van het sjabloon, voor de regel met de voorbeeldtekst. */
  templateName: string | null;
  kind: ActivityKind;
  /** "2026-12-19". */
  date: string;
  /** "09:00", of leeg voor een hele dag. */
  start: string;
  end: string;
  /** Alleen bij een match: tegen wie. */
  opponent: string;
  /** Wat nog ontbreekt of niet klopt. Dan kan Enter nog niet toevoegen. */
  problem: string | null;
};

/** Zonder uur duurt iets met alleen een beginuur een uur, zoals bij dubbelklikken in de week. */
const DEFAULT_MINUTES = 60;

/**
 * "9", "9u", "9h", "9:30", "9.30", "09u30", "4pm", "4:30pm", "9am" als minuten sinds
 * middernacht, anders null.
 */
export function readTime(word: string): number | null {
  const match = /^(\d{1,2})(?:[:.hu](\d{2})?)?(am|pm)?$/.exec(word);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = match[2] ? Number(match[2]) : 0;
  if (match[3]) {
    // 12am is middernacht, 12pm is de middag. "16pm" bestaat niet.
    if (hours < 1 || hours > 12) return null;
    hours = (hours % 12) + (match[3] === "pm" ? 12 : 0);
  }
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** "9-17", "9u-17u", "19:30-21", "9am-5pm" als begin en einde. Een einde voor het begin is geen reeks uren. */
function readRange(word: string): [number, number] | null {
  const parts = word.split("-");
  if (parts.length !== 2) return null;
  const end = readTime(parts[1]);
  const start = pmStart(readTime(parts[0]), parts[0], end, parts[1]);
  if (start === null || end === null || end <= start) return null;
  return [start, end];
}

/**
 * "from 7 to 9 PM" en "7-9pm": staat pm alleen bij het einde, dan hoort het ook bij het begin,
 * als dat een uur na de middag blijft voor het einde. "9 to 5pm" blijft 9 uur 's ochtends.
 */
function pmStart(start: number | null, startWord: string, end: number | null, endWord: string): number | null {
  if (start === null || end === null) return start;
  const bare = !/(am|pm)$/.test(startWord);
  if (bare && endWord.endsWith("pm") && start < 12 * 60 && start + 12 * 60 < end) return start + 12 * 60;
  return start;
}

function timeText(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** Een datum die bestaat: 31/2 wordt geen 3 maart. */
function realDate(year: number, month: number, day: number): Date | null {
  const date = new Date(year, month - 1, day);
  return date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

/** Dag en maand zonder jaar: dit jaar, of volgend jaar als die dag al voorbij is. */
function nextDate(today: Date, month: number, day: number, year: number | null): Date | null {
  if (year !== null) return realDate(year < 100 ? 2000 + year : year, month, day);
  const thisYear = realDate(today.getFullYear(), month, day);
  if (thisYear && thisYear >= today) return thisYear;
  return realDate(today.getFullYear() + 1, month, day);
}

/** "14/12", "14-12", "14/12/2027" of "14.12" als datum. */
function readNumericDate(word: string, today: Date): Date | null {
  const match = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?$/.exec(word);
  if (!match) return null;
  return nextDate(today, Number(match[2]), Number(match[1]), match[3] ? Number(match[3]) : null);
}

/** "16", "16th", "1st", "3e", "1ste" als dag van de maand, anders null. */
function dayNumber(word: string | undefined): number | null {
  const match = /^(\d{1,2})(?:st|nd|rd|th|e|ste|de)?$/.exec(word ?? "");
  return match ? Number(match[1]) : null;
}

/** "2027" na een maand: een jaar. */
function yearWord(word: string | undefined): number | null {
  return /^20\d{2}$/.test(word ?? "") ? Number(word) : null;
}

/** De eerstvolgende dag met die naam. Vandaag telt mee: "za" op zaterdag is vandaag. */
function nextWeekday(today: Date, weekday: number): Date {
  return addDays(today, (weekday - weekdayIndex(today) + 7) % 7);
}

/**
 * Maakt gedicteerde of slordige tekst klaar: leestekens aan het einde van een woord weg,
 * "4 PM" wordt "4pm", "16 uur" wordt "16u", "9 - 17" wordt "9-17". Hoofdletters blijven:
 * die horen bij de titel.
 */
export function tidyWords(text: string): string[] {
  const joined = text
    .replace(/\b([ap])\.\s?m\b\.?/gi, "$1m")
    .replace(/(\d)\s*-\s*(\d)/g, "$1-$2")
    .replace(/(\d)\s*o'clock\b/gi, "$1");
  const words = joined
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/^["'(]+/, "").replace(/[.,!?;:"')]+$/, ""))
    .filter(Boolean);
  const tidy: string[] = [];
  for (const word of words) {
    const suffix = HOUR_SUFFIX[word.toLowerCase()];
    const previous = tidy[tidy.length - 1];
    if (suffix && previous && /\d$/.test(previous)) {
      tidy[tidy.length - 1] = previous + suffix;
      continue;
    }
    tidy.push(word);
  }
  return tidy;
}

/** Staat de zin `phrase` vanaf `index`? */
function phraseAt(lower: string[], index: number, phrase: string[]): boolean {
  return phrase.every((word, offset) => lower[index + offset] === word);
}

/**
 * Staat er een woord dat zeker een dag is: een volledige dagnaam, "morgen", "tomorrow" of een
 * datum? Dan zijn korte vormen als "do" of "sun" gewoon woorden van de titel.
 */
function hasStrongDay(lower: string[], today: Date): boolean {
  return lower.some(
    (word, index) =>
      word in WEEKDAYS_FULL ||
      word in DAY_WORDS ||
      DAY_PHRASES.some((phrase) => phraseAt(lower, index, phrase.words)) ||
      (readNumericDate(word, today) !== null && readRange(word) === null) ||
      (dayNumber(word) !== null && lower[index + 1] in MONTH_WORDS),
  );
}

type Found = {
  date: Date | null;
  /** Een dagnaam: de datum wordt pas op het einde gekozen, door "volgende week". */
  weekday: number | null;
  start: number | null;
  end: number | null;
  rest: string[];
  /** De datum komt van een losse dagnaam ("donderdag"), zonder "volgende week" of een datum erbij. */
  plainWeekday: boolean;
};

/** Loopt de woorden af en haalt de datum en de uren eruit. De rest is de titel. */
function scan(words: string[], today: Date): Found {
  const lower = words.map((word) => word.toLowerCase());
  const strong = hasStrongDay(lower, today);
  // Een korte dag vlak voor een datum ("tue 15 dec") is wel een dag: hij zegt hetzelfde.
  const dateNext = (index: number) =>
    readNumericDate(lower[index + 1] ?? "", today) !== null ||
    (dayNumber(lower[index + 1]) !== null && lower[index + 2] in MONTH_WORDS) ||
    MONTHS_BEFORE_NUMBER.has(lower[index + 1] ?? "");
  const isWeekday = (word: string, index: number) =>
    word in WEEKDAYS_FULL || (word in WEEKDAYS_SHORT && (!strong || dateNext(index)));
  const found: Found = { date: null, weekday: null, start: null, end: null, rest: [], plainWeekday: false };
  const used = words.map(() => false);
  let nextWeek = false;
  let startWord = "";
  // Een dagnaam en een datum samen ("Tuesday, December 15th"): de datum wint, de dagnaam valt weg.
  // Daarom kijken de datums hieronder alleen naar found.date.
  const hasDate = () => found.date !== null || found.weekday !== null;

  for (let index = 0; index < words.length; index += 1) {
    const word = lower[index];
    const next = lower[index + 1];
    const take = (count: number) => {
      for (let step = 0; step < count; step += 1) used[index + step] = true;
      index += count - 1;
    };

    const phrase = hasDate() ? undefined : DAY_PHRASES.find((entry) => phraseAt(lower, index, entry.words));
    if (phrase) {
      found.date = addDays(today, phrase.days);
      take(phrase.words.length);
      continue;
    }
    // "volgende week vrijdag": alleen als er ook een dagnaam staat, anders blijft het tekst.
    if (!nextWeek && NEXT_WEEK.some((entry) => phraseAt(lower, index, entry)) && lower.some(isWeekday)) {
      nextWeek = true;
      take(2);
      continue;
    }
    if (!hasDate() && word in DAY_WORDS) {
      found.date = addDays(today, DAY_WORDS[word]);
      take(1);
      continue;
    }
    if (!hasDate() && isWeekday(word, index)) {
      found.weekday = WEEKDAYS_FULL[word] ?? WEEKDAYS_SHORT[word];
      take(1);
      continue;
    }
    // "14 dec", "16th of December", "3 januari 2027": een getal met een maand erachter.
    const day = dayNumber(word);
    if (found.date === null && day !== null) {
      const of = next === "of" ? 1 : 0;
      const month = MONTH_WORDS[lower[index + 1 + of]];
      if (month) {
        const year = yearWord(lower[index + 2 + of]);
        const date = nextDate(today, month, day, year);
        if (date) {
          found.date = date;
          take(2 + of + (year === null ? 0 : 1));
          continue;
        }
      }
    }
    // "December 16th": de maand voluit, dan het getal.
    if (found.date === null && MONTHS_BEFORE_NUMBER.has(word) && dayNumber(next) !== null) {
      const year = yearWord(lower[index + 2]);
      const date = nextDate(today, MONTH_WORDS[word], dayNumber(next) as number, year);
      if (date) {
        found.date = date;
        take(year === null ? 2 : 3);
        continue;
      }
    }
    if (found.start === null) {
      const range = readRange(word);
      if (range) {
        [found.start, found.end] = range;
        startWord = word;
        take(1);
        continue;
      }
    }
    if (found.date === null) {
      const date = readNumericDate(word, today);
      if (date) {
        found.date = date;
        take(1);
        continue;
      }
    }
    const time = readTime(word);
    if (time !== null && found.start === null) {
      found.start = time;
      startWord = word;
      take(1);
      continue;
    }
    // "van 9 tot 17", "from 9 to 5pm": het tweede uur na "tot" of "to" is het einde.
    if (time !== null && found.end === null && END_WORDS.has(lower[index - 1] ?? "")) {
      found.end = time;
      found.start = pmStart(found.start, startWord, time, word);
      take(1);
      continue;
    }
  }

  if (found.date === null && found.weekday !== null) {
    found.date = nextWeek ? addDays(mondayOf(today), 7 + found.weekday) : nextWeekday(today, found.weekday);
    found.plainWeekday = !nextWeek;
  }
  found.rest = titleWords(words, lower, used);
  return found;
}

/**
 * De woorden die over zijn. Een tussenwoord valt weg als het vlak voor een dag of uur staat,
 * of voor een ander tussenwoord dat wegvalt ("on the day after tomorrow"). Een los "-" altijd.
 */
function titleWords(words: string[], lower: string[], used: boolean[]): string[] {
  const drop = words.map(() => false);
  for (let index = words.length - 1; index >= 0; index -= 1) {
    if (used[index] || !FILLER.has(lower[index])) continue;
    drop[index] = lower[index] === "-" || used[index + 1] === true || drop[index + 1] === true;
  }
  return words.filter((_, index) => !used[index] && !drop[index]);
}

/** Het sjabloon waarvan de naam vooraan staat, het langste eerst ("Werk Delhaize" voor "Werk"). */
function findTemplate(rest: string[], templates: QuickTemplate[]): { template: QuickTemplate; used: number } | null {
  const byLength = [...templates].sort((a, b) => b.name.length - a.name.length);
  for (const template of byLength) {
    const nameWords = template.name.toLowerCase().split(/\s+/).filter(Boolean);
    if (nameWords.length === 0 || nameWords.length > rest.length) continue;
    const same = nameWords.every((word, index) => rest[index].toLowerCase() === word);
    if (same) return { template, used: nameWords.length };
  }
  // Geen naam gevonden: het woord voor de soort ("training", "werk", "shift") kiest het sjabloon
  // van die soort, maar alleen als er daar precies een van is. Bij twee weten we niet welk je bedoelt.
  const kind = rest.length > 0 ? KIND_WORDS[rest[0].toLowerCase()] : undefined;
  const ofKind = kind ? templates.filter((template) => template.kind === kind) : [];
  return ofKind.length === 1 ? { template: ofKind[0], used: 1 } : null;
}

/**
 * Is dit een vraag ("wat heb ik morgen te doen", "werk ik zaterdag?", "what do I have tomorrow")?
 * Een vraag wordt nooit een activiteit. "Morgen werk ik" is geen vraag: daar staat een dag vooraan.
 */
export function isQuestion(text: string, today: string): boolean {
  if (isChange(text)) return false;
  if (/\?\s*$/.test(text)) return true;
  const lower = tidyWords(text).map((word) => word.toLowerCase());
  const [first, second] = lower;
  if (!first) return false;
  if (QUESTION_WORDS.has(first) || LOOKUP_FIRST.has(first)) return true;
  if (MY_WORDS.has(first) && second !== undefined && LOOKUP_FIRST.has(second)) return true;
  // "Gaat data engineering morgen door?": of iets doorgaat.
  if ((first === "gaat" || first === "gaan") && lower.includes("door")) return true;
  // "Volgende les", "next class". Maar "volgende week vrijdag training" is toevoegen.
  if (ASK_FIRST.has(first) && second !== "week" && second !== "weekend") return true;
  if (onlyWhen(lower, today)) return true;
  if (first === "wat" && second !== undefined && WAT_VERBS.has(second)) return true;
  if (ASKING_PAIRS.some((pair) => phraseAt(lower, 0, pair))) return true;
  // "Heb ik", "werk ik": een werkwoord met de persoon erachter. Een dag of uur vooraan
  // ("zaterdag werk ik 9-17") is gewoon een zin om toe te voegen.
  return second !== undefined && ASKING_PERSONS.has(second) && !hasWhen(first, today);
}

/**
 * Alleen een dag of periode, zonder iets om toe te voegen: "morgen", "deze week", "vrijdag?".
 * Dat is een vraag. Met een uur erbij ("morgen 9u") vraagt de gsm wat je doet.
 */
function onlyWhen(lower: string[], today: string): boolean {
  const used = lower.map(() => false);
  for (let index = 0; index < lower.length; index += 1) {
    const range = ASK_RANGES.find((entry) => phraseAt(lower, index, entry.words));
    if (range) range.words.forEach((_, offset) => (used[index + offset] = true));
  }
  const hadRange = used.some(Boolean);
  const rest = lower.filter((_, index) => !used[index]);
  if (rest.length === 0) return hadRange;
  const found = scan(rest, parseDate(today));
  return (hadRange || found.date !== null) && found.start === null && found.rest.length === 0;
}

/** Iets aanpassen of weghalen ("verwijder data engineering van morgen"). Nooit iets om toe te voegen. */
export function isChange(text: string): boolean {
  const lower = tidyWords(text).map((word) => word.toLowerCase());
  if (lower.length === 0) return false;
  if (CHANGE_FIRST.has(lower[0])) return true;
  return lower.some((word, index) => CHANGE_WORDS.has(word) || CHANGE_PHRASES.some((phrase) => phraseAt(lower, index, phrase)));
}

/** Staat er een dag of een uur in de tekst? Zo weet de gsm of hij "Wanneer?" moet vragen. */
export function hasWhen(text: string, today: string): boolean {
  const found = scan(tidyWords(text), parseDate(today));
  return found.date !== null || found.start !== null;
}

/**
 * Voor een vraag op de gsm: de dag die erin staat ("morgen", "vrijdag", "14/12") of null, en de
 * woorden die overblijven, klein geschreven. "do" in "what do I have" is hier geen donderdag.
 */
export function questionParts(text: string, today: string): { date: string | null; rest: string[] } {
  const words = tidyWords(text).filter(
    (word, index, all) => !(word.toLowerCase() === "do" && ASKING_PERSONS_EN.has((all[index + 1] ?? "").toLowerCase())),
  );
  const found = scan(words, parseDate(today));
  return { date: found.date ? dateText(found.date) : null, rest: found.rest.map((word) => word.toLowerCase()) };
}

const ASKING_PERSONS_EN = new Set(["i", "we", "you"]);

/** Wat `readWhen` uit een stuk zin haalde. Uren als "18:00", of leeg als ze er niet stonden. */
export type When = {
  /** "2026-12-17", of null zonder dag. */
  date: string | null;
  /**
   * 0 (maandag) tot 6 als de dag een losse dagnaam was. Bij verplaatsen bedoel je dan die dag in
   * de week van het blok, niet de eerstvolgende vanaf vandaag.
   */
  weekday: number | null;
  start: string;
  end: string;
  /** De woorden die geen dag of uur zijn, klein geschreven. */
  rest: string[];
};

/**
 * De dag en de uren in een stuk van een zin, met dezelfde regels als toevoegen. Voor wijzigingen
 * op de gsm (stap 3): "training van vrijdag" en "donderdag 20u" lezen we elk apart.
 */
export function readWhen(words: string[], today: string): When {
  const found = scan(words, parseDate(today));
  return {
    date: found.date ? dateText(found.date) : null,
    weekday: found.plainWeekday ? found.weekday : null,
    start: found.start === null ? "" : timeText(found.start),
    end: found.end === null ? "" : timeText(found.end),
    rest: found.rest.map((word) => word.toLowerCase()),
  };
}

/**
 * Leest een snelle invoer. Null als het geen activiteit is: er moet een titel of sjabloon
 * staan, en een dag of een uur. `today` als "2026-12-14".
 */
export function parseQuickAdd(text: string, today: string, templates: QuickTemplate[]): QuickAdd | null {
  const words = tidyWords(text);
  if (words.length < 2) return null;
  if (isChange(text) || isQuestion(text, today)) return null;
  const found = scan(words, parseDate(today));
  if (found.date === null && found.start === null) return null;

  return build(found.rest, dateText(found.date ?? parseDate(today)), found.start, found.end, templates);
}

/**
 * Dezelfde activiteit, maar uit losse stukken: de naam, de dag en de uren ("14:30" of leeg).
 * Voor het AI-model op de gsm (stap 3): dat geeft stukken, en het sjabloon, het uur dat erbij
 * hoort en de controles moeten dezelfde zijn als bij een getypte zin.
 */
export function quickFromParts(title: string, date: string, start: string, end: string, templates: QuickTemplate[]): QuickAdd | null {
  return build(tidyWords(title), date, start ? readTime(start) : null, end ? readTime(end) : null, templates);
}

/** Maakt de activiteit uit de woorden van de naam, de dag en de uren in minuten (of null). */
function build(rest: string[], date: string, foundStart: number | null, foundEnd: number | null, templates: QuickTemplate[]): QuickAdd | null {
  const match = findTemplate(rest, templates);
  const template = match?.template ?? null;
  let titleWords = match ? rest.slice(match.used) : rest;
  if (!template && titleWords.length === 0) return null;

  // Bij een match zijn de woorden na "tegen" of "against" de tegenstander, niet de titel.
  let opponent = "";
  const kind = template?.kind ?? "free";
  if (kind === "match") {
    const against = titleWords.findIndex((word) => AGAINST.has(word.toLowerCase()));
    const named = against >= 0 ? titleWords.slice(against + 1) : titleWords;
    opponent = named.join(" ");
    titleWords = [];
  }

  let start = foundStart;
  let end = foundEnd;
  // Alleen een dag bij een sjabloon met uren: de uren van het sjabloon.
  if (start === null && template?.start_time) {
    start = readTime(template.start_time);
    end = template.end_time ? readTime(template.end_time) : null;
  }
  if (start !== null && end === null) end = Math.min(start + DEFAULT_MINUTES, 24 * 60 - 1);

  let problem: string | null = null;
  if (start !== null && end !== null && end <= start) problem = "Het einduur moet na het beginuur liggen.";
  if (kind === "match" && opponent === "") problem = "Typ ook tegen wie, bv. tegen Lierse.";

  return {
    title: titleWords.join(" "),
    templateId: template?.id ?? null,
    templateName: template?.name ?? null,
    kind,
    date,
    start: start === null ? "" : timeText(start),
    end: end === null ? "" : timeText(end),
    opponent,
    problem,
  };
}

/** De regel onder de zoekbalk: "Werk, zaterdag 19 december, 09:00 tot 17:00". */
export function quickText(quick: QuickAdd): string {
  let name = quick.title || quick.templateName || "";
  if (quick.kind === "match" && quick.opponent) name = `${quick.templateName ?? "Match"} tegen ${quick.opponent}`;
  const day = longDay(parseDate(quick.date)).toLowerCase();
  const hours = quick.start ? `${quick.start} tot ${quick.end}` : "hele dag";
  return `${name}, ${day}, ${hours}`;
}

/** De invoer voor `add_activities`, met dezelfde velden als het venster Nieuwe activiteit. */
export function quickInput(quick: QuickAdd) {
  return {
    template_id: quick.templateId,
    title: quick.title,
    date: quick.date,
    start_time: quick.start,
    end_time: quick.end,
    location: "",
    note: "",
    break_minutes: 0,
    repeat_until: "",
    opponent: quick.opponent,
    away: false,
    meet_time: "",
  };
}
