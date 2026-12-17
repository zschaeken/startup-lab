// Vragen beantwoorden op de gsm (plan, stap 2). Alles gebeurt op de gsm zelf, uit de kopie van
// de agenda die de pc versleuteld stuurt. De vraag gaat nergens heen: ook niet naar de server.
//
// Zonder DOM, zodat `npm test` het met gewone node kan nakijken.

import { dayLabel, durationText, longDay, parseDate, dateText, weekdayIndex } from "../format.ts";
import { questionParts } from "../quickadd.ts";
import {
  ASK_END,
  ASK_FIRST,
  ASK_NOW,
  ASK_PARTS,
  ASK_RANGES,
  ASK_REMAIN,
  ASK_START,
  ASK_STOP,
  ASK_TOPICS,
  TOPIC_ORDER,
  type AskRange,
  type AskTopic,
  type DayPart,
} from "../quickwords.ts";
import type { Agenda, CopyBlock } from "./command.ts";

export type AnswerItem = {
  key: string;
  time: string;
  title: string;
  /** Vak, soort les, plaats. Leeg als er niets is. */
  sub: string;
  off: boolean;
  deadline: boolean;
};

export type AnswerDay = { date: string; label: string; items: AnswerItem[] };

export type Answer = {
  /** Over welke dagen: "Morgen, wo 16 dec", "Deze week". */
  title: string;
  /** Het antwoord in een zin: "3 dingen gepland", "Niets gepland. Je bent vrij." */
  lead: string;
  days: AnswerDay[];
  /** De vraag ging over een dag: de titel noemt die al, dus geen kop per dag. */
  oneDay: boolean;
  /** Iets wat je moet weten: de kopie gaat niet zo ver, of er zijn er nog meer. */
  note: string | null;
};

/** Wat de gsm uit de vraag haalde. Apart, zodat de tests het ook los kunnen nakijken. */
export type Asked = {
  topic: AskTopic | null;
  /** Eerste en laatste dag, of null: dan kiest het onderwerp. */
  from: string | null;
  until: string | null;
  rangeTitle: string | null;
  /** Alleen het eerste dat nog komt. */
  first: boolean;
  /** Zoekwoorden, zoals "oma" of "lisa". */
  search: string[];
  /** De vraag begint met "wanneer" of "when": een enkel blok krijgt dan zijn dag en uur. */
  when: boolean;
  /** "Wat heb ik nu": wat bezig is, anders wat hierna komt. */
  now: boolean;
  /** "Wat moet ik vandaag nog doen": alleen wat nog komt. */
  remain: boolean;
  /** "Hoe laat begin ik", "wanneer ben ik klaar". */
  edge: "start" | "end" | null;
  /** "Vanavond", "'s middags": alleen blokken met uren in dat deel van de dag. */
  part: DayPart | null;
  /** "Gaat ... door?": ja of nee. */
  happens: boolean;
};

const MAX_ITEMS = 25;

function addDays(day: string, days: number): string {
  const date = parseDate(day);
  date.setDate(date.getDate() + days);
  return dateText(date);
}

/** "Morgen, wo 16 dec" of "Vrijdag 18 december". */
export function dayTitle(date: string, today: string): string {
  const label = dayLabel(date, today);
  if (["Vandaag", "Morgen", "Gisteren"].includes(label)) return `${label}, ${shortDay(date)}`;
  return longDay(parseDate(date));
}

/** "wo 16 dec". */
function shortDay(date: string): string {
  return dayLabel(date, "1900-01-01").toLowerCase();
}

function rangeOf(range: AskRange, today: string): { from: string; until: string; title: string } {
  const weekday = weekdayIndex(parseDate(today));
  const sunday = addDays(today, 6 - weekday);
  switch (range) {
    case "week":
      return { from: today, until: sunday, title: "Deze week" };
    case "nextweek":
      return { from: addDays(sunday, 1), until: addDays(sunday, 7), title: "Volgende week" };
    case "weekend":
      // Op zondag is "het weekend" vandaag nog.
      return { from: weekday === 6 ? today : addDays(sunday, -1), until: sunday, title: "Dit weekend" };
    case "nextweekend":
      return { from: addDays(sunday, 6), until: addDays(sunday, 7), title: "Volgend weekend" };
    case "month": {
      const date = parseDate(today);
      const last = dateText(new Date(date.getFullYear(), date.getMonth() + 1, 0));
      return { from: today, until: last, title: "Deze maand" };
    }
    case "soon":
      return { from: today, until: addDays(today, 13), title: "De komende twee weken" };
    case "days":
      return { from: today, until: addDays(today, 6), title: "De komende 7 dagen" };
  }
}

function phraseAt(words: string[], index: number, phrase: string[]): boolean {
  return phrase.every((word, offset) => words[index + offset] === word);
}

/** Leest de vraag: onderwerp, dagen, "het volgende" en zoekwoorden. */
export function readQuestion(text: string, today: string): Asked {
  const { date, rest } = questionParts(text, today);
  const firstWord = text.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  const asked: Asked = { topic: null, from: null, until: null, rangeTitle: null, first: false, search: [], when: firstWord === "wanneer" || firstWord === "when", now: false, remain: false, edge: null, part: null, happens: false };
  const words = text.toLowerCase().split(/[\s?!.,]+/);
  asked.part = words.map((word) => ASK_PARTS[word]).find(Boolean) ?? null;
  asked.happens = (words[0] === "gaat" || words[0] === "gaan") && words.includes("door");
  if (date) {
    asked.from = date;
    asked.until = date;
    asked.rangeTitle = dayTitle(date, today);
  }
  const used = rest.map(() => false);
  // Eerst de stukken van meer woorden ("volgende week"), zodat "volgende" daar niet "het
  // volgende" betekent.
  for (let index = 0; index < rest.length; index += 1) {
    const entry = ASK_RANGES.find((item) => phraseAt(rest, index, item.words));
    if (!entry) continue;
    for (let step = 0; step < entry.words.length; step += 1) used[index + step] = true;
    if (asked.from === null) {
      const range = rangeOf(entry.range, today);
      asked.from = range.from;
      asked.until = range.until;
      asked.rangeTitle = range.title;
    }
    index += entry.words.length - 1;
  }
  const topics = new Set<AskTopic>();
  rest.forEach((word, index) => {
    if (used[index]) return;
    const topic = ASK_TOPICS[word];
    if (topic) {
      topics.add(topic);
      used[index] = true;
    } else if (ASK_FIRST.has(word)) {
      asked.first = true;
      used[index] = true;
    } else if (ASK_NOW.has(word)) {
      asked.now = true;
    } else if (ASK_REMAIN.has(word)) {
      asked.remain = true;
    } else if (ASK_START.has(word)) {
      asked.edge = "start";
      used[index] = true;
    } else if (ASK_END.has(word)) {
      asked.edge = "end";
      used[index] = true;
    }
  });
  // "Hoe laat moet ik morgen ..." zonder ander werkwoord: wanneer je begint.
  if (asked.edge === null && rest[0] === "hoe" && rest[1] === "laat") asked.edge = "start";
  // "Het volgende" is al "wat hierna komt".
  if (asked.now && asked.first) asked.now = false;
  asked.topic = TOPIC_ORDER.find((topic) => topics.has(topic)) ?? null;
  asked.search = rest.filter((word, index) => !used[index] && !ASK_STOP.has(word) && word.length > 1);
  return asked;
}

// ---- Wat bij een onderwerp hoort ----

const EXAM = /exam|toets/i;

export function fits(block: CopyBlock, topic: AskTopic | null): boolean {
  switch (topic) {
    case "deadlines":
      return block.deadline && !block.off;
    case "exams":
      return !block.off && !block.deadline && (EXAM.test(block.title) || EXAM.test(block.type ?? ""));
    case "work":
    case "training":
    case "match":
      return block.own && block.kind === topic;
    case "lessons":
      return !block.own && !block.deadline;
    default:
      return true;
  }
}

function matches(block: CopyBlock, search: string[]): boolean {
  const text = `${block.title} ${block.course ?? ""} ${block.place ?? ""}`.toLowerCase();
  return search.every((word) => text.includes(word));
}

/** Hele dag eerst, dan op uur. */
function order(a: CopyBlock, b: CopyBlock): number {
  return a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || a.title.localeCompare(b.title);
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

function timeText(block: CopyBlock): string {
  if (block.deadline) return block.start ? `Deadline ${block.start}` : "Deadline";
  if (!block.start) return "Hele dag";
  return block.end ? `${block.start}-${block.end}` : block.start;
}

function subText(block: CopyBlock): string {
  if (block.off) return block.deadline ? "Klaar" : "Gaat niet door";
  const parts = [block.course === block.title ? null : block.course, block.type, block.place].filter(Boolean);
  return parts.join(" · ");
}

function item(block: CopyBlock): AnswerItem {
  return { key: block.key, time: timeText(block), title: block.title, sub: subText(block), off: block.off, deadline: block.deadline };
}

function groupByDay(blocks: CopyBlock[], today: string): AnswerDay[] {
  const days: AnswerDay[] = [];
  for (const block of blocks) {
    let day = days[days.length - 1];
    if (!day || day.date !== block.date) {
      day = { date: block.date, label: dayLabel(block.date, today), items: [] };
      days.push(day);
    }
    day.items.push(item(block));
  }
  return days;
}

/** Wat nog komt: vandaag alleen wat nog niet begonnen is (een hele dag telt mee). */
function stillComing(block: CopyBlock, now: Date): boolean {
  const today = dateText(now);
  if (block.date !== today) return block.date > today;
  return !block.start || minutes(block.start) >= now.getHours() * 60 + now.getMinutes();
}

function count(number: number, one: string, more: string): string {
  return `${number} ${number === 1 ? one : more}`;
}

function quoted(search: string[]): string {
  return `"${search.join(" ")}"`;
}

/** Het standaardbereik als de vraag geen dag noemde. */
function defaultRange(asked: Asked, today: string, agenda: Agenda): { from: string; until: string; title: string } {
  if (asked.first || asked.search.length > 0 || asked.topic === "exams") {
    return { from: today, until: agenda.until, title: "" };
  }
  if (asked.topic === "deadlines") return { from: today, until: addDays(today, 13), title: "De komende twee weken" };
  if (asked.topic === "free" || asked.topic === null) return { from: today, until: today, title: dayTitle(today, today) };
  return { from: today, until: addDays(today, 6), title: "De komende 7 dagen" };
}

/** Minuten van en tot, en hoe het heet vandaag en op een andere dag. */
const PARTS: Record<DayPart, { from: number; until: number; today: string; other: string }> = {
  morning: { from: 0, until: 12 * 60, today: "Vanochtend", other: "'s ochtends" },
  afternoon: { from: 12 * 60, until: 18 * 60, today: "Vanmiddag", other: "'s middags" },
  evening: { from: 17 * 60, until: 24 * 60, today: "Vanavond", other: "'s avonds" },
};

const NEXT_TITLES: Record<AskTopic, string> = {
  deadlines: "Volgende deadline",
  exams: "Volgend examen",
  work: "Volgende shift",
  training: "Volgende training",
  match: "Volgende match",
  lessons: "Volgende les",
  free: "Hierna",
};

/** Wat nu bezig is (een blok met uren), en anders het eerste dat nog komt. */
function rightNow(agenda: Agenda, now: Date): Answer {
  const today = dateText(now);
  const minute = now.getHours() * 60 + now.getMinutes();
  const busy = agenda.blocks
    .filter((block) => block.date === today && !block.off && !block.deadline && block.start && block.end)
    .filter((block) => minutes(block.start) <= minute && minutes(block.end) > minute)
    .sort(order);
  if (busy.length > 0) {
    return { title: "Nu", lead: `${busy[0].title}, tot ${busy[0].end}.`, days: groupByDay(busy, today), oneDay: true, note: null };
  }
  const next = agenda.blocks.filter((block) => !block.off && !block.deadline && stillComing(block, now)).sort(order)[0];
  if (!next) return { title: "Nu", lead: "Nu niets, en daarna ook niets meer gepland.", days: [], oneDay: true, note: null };
  return { title: "Nu", lead: `Nu niets. Hierna: ${whenText(next, now).charAt(0).toLowerCase()}${whenText(next, now).slice(1)}.`, days: groupByDay([next], today), oneDay: false, note: null };
}

/** "Hoe laat begin ik morgen": het eerste blok met een uur, of het laatste einde. */
function edgeOf(edge: "start" | "end", found: CopyBlock[], title: string, today: string): Answer {
  const timed = found.filter((block) => !block.off && !block.deadline && block.start);
  if (timed.length === 0) return { title, lead: "Niets gepland met een uur.", days: [], oneDay: true, note: null };
  const pick = edge === "start" ? timed[0] : [...timed].sort((a, b) => (a.end || a.start).localeCompare(b.end || b.start)).pop()!;
  const lead = edge === "start" ? `Je begint om ${pick.start} (${pick.title}).` : `Je bent klaar om ${pick.end || pick.start} (${pick.title}).`;
  return { title, lead, days: groupByDay([pick], today), oneDay: true, note: null };
}

/** "Wanneer ben ik vrij": de dagen zonder iets met uren in de komende twee weken. */
function freeDays(agenda: Agenda, today: string): Answer {
  const free: string[] = [];
  for (let offset = 0; offset < 14; offset += 1) {
    const day = addDays(today, offset);
    if (day > agenda.until) break;
    const busy = agenda.blocks.some((block) => block.date === day && !block.off && !block.deadline && block.start);
    if (!busy) free.push(dayLabel(day, today).toLowerCase());
  }
  const more = free.length > 5 ? ` en ${free.length - 5} meer` : "";
  const lead = free.length === 0 ? "Geen enkele vrije dag." : `${count(free.length, "vrije dag", "vrije dagen")}: ${free.slice(0, 5).join(", ")}${more}.`;
  return { title: "Vrij, de komende twee weken", lead, days: [], oneDay: false, note: "Een dag zonder iets met een uur telt als vrij." };
}

const TOPIC_TITLES: Record<AskTopic, string> = {
  deadlines: "Deadlines",
  exams: "Examens",
  work: "Werk",
  training: "Training",
  match: "Matchen",
  lessons: "Lessen",
  free: "",
};

/**
 * Het antwoord op een vraag, uit de agenda van de kopie. `now` is de tijd op de gsm.
 * Null als de kopie geen agenda heeft (een pc van voor stap 2).
 */
export function answerQuestion(text: string, now: Date, agenda: Agenda | null): Answer | null {
  if (!agenda) return null;
  const today = dateText(now);
  const asked = readQuestion(text, today);
  if (asked.now && !asked.topic && asked.search.length === 0 && !asked.from) return rightNow(agenda, now);
  const range = asked.from && asked.until ? { from: asked.from, until: asked.until, title: asked.rangeTitle ?? "" } : defaultRange(asked, today, agenda);

  if (range.from > agenda.until || range.until < agenda.from) {
    return {
      title: range.title || dayTitle(range.from, today),
      lead: "Zo ver kent je gsm je agenda niet.",
      days: [],
      oneDay: range.from === range.until,
      note: `Je gsm kent je agenda van ${shortDay(agenda.from)} tot ${shortDay(agenda.until)}.`,
    };
  }

  let found = agenda.blocks
    .filter((block) => block.date >= range.from && block.date <= range.until)
    .filter((block) => fits(block, asked.topic) && matches(block, asked.search))
    .sort(order);
  if (asked.first || asked.remain || (asked.search.length > 0 && !asked.from)) found = found.filter((block) => stillComing(block, now));
  if (asked.first) found = found.slice(0, 1);
  if (asked.part) {
    const part = PARTS[asked.part];
    found = found.filter((block) => block.start && block.end && !block.deadline && minutes(block.start) < part.until && minutes(block.end) > part.from);
  }
  // "Gaat data engineering door": over lessen en afspraken, niet over de deadline van dat vak.
  if (asked.happens) found = found.filter((block) => !block.deadline);
  if (asked.edge && range.from === range.until) return edgeOf(asked.edge, found, range.title, today);
  if (asked.topic === "free" && asked.when && !asked.from) return freeDays(agenda, today);

  const shown = found.slice(0, MAX_ITEMS);
  const notes: string[] = [];
  if (found.length > shown.length) notes.push(`En nog ${found.length - shown.length} meer.`);
  if (range.until > agenda.until) notes.push(`Je gsm kent je agenda tot ${shortDay(agenda.until)}.`);
  const title = titleFor(asked, range.title, shown, today);
  const oneDay = range.from === range.until && !asked.first;
  return { title, lead: leadFor(asked, found, now), days: groupByDay(shown, today), oneDay, note: notes.join(" ") || null };
}

function titleFor(asked: Asked, rangeTitle: string, shown: CopyBlock[], today: string): string {
  if (asked.part) {
    const part = PARTS[asked.part];
    if (!asked.from || asked.from === today) return part.today;
    return `${rangeTitle}, ${part.other}`;
  }
  if (asked.first && shown[0]) return asked.topic && asked.topic !== "free" ? NEXT_TITLES[asked.topic] : "Hierna";
  if (asked.search.length > 0 && !asked.topic) return rangeTitle ? `${quoted(asked.search)}, ${rangeTitle.toLowerCase()}` : quoted(asked.search);
  const topic = asked.topic ? TOPIC_TITLES[asked.topic] : "";
  if (topic && rangeTitle) return `${topic}, ${rangeTitle.charAt(0).toLowerCase()}${rangeTitle.slice(1)}`;
  return topic || rangeTitle || dayTitle(today, today);
}

function leadFor(asked: Asked, found: CopyBlock[], now: Date): string {
  const active = found.filter((block) => !block.off);
  if (asked.happens) {
    if (found.length === 0) return asked.search.length > 0 ? `Niets gevonden met ${quoted(asked.search)}.` : "Niets gepland.";
    return active.length === 0 ? "Nee, dat gaat niet door." : "Ja, dat staat gewoon in je agenda.";
  }
  if (asked.first) {
    const next = found[0];
    if (!next) return asked.topic === "exams" ? "Geen examens meer in je agenda." : "Niets meer gepland.";
    return whenText(next, now);
  }
  if (asked.search.length > 0 && !asked.topic) {
    if (found.length === 0) return `Niets gevonden met ${quoted(asked.search)}.`;
    return found.length === 1 ? whenText(found[0], now) : `${count(found.length, "keer", "keer")} gevonden.`;
  }
  // "Wanneer is de match?": een match, dus de dag en het uur. Werk telt liever de uren.
  if (asked.when && active.length === 1 && asked.topic !== "work" && asked.topic !== "free") {
    return whenText(active[0], now);
  }
  switch (asked.topic) {
    case "deadlines":
      return active.length === 0 ? "Geen deadlines. Mooi zo." : `${count(active.length, "deadline", "deadlines")} nog te doen.`;
    case "exams":
      return active.length === 0 ? "Geen examens in je agenda." : `${count(active.length, "examen", "examens")}. Het eerste: ${whenText(active[0], now).toLowerCase()}.`;
    case "work": {
      if (active.length === 0) return "Je werkt niet.";
      const total = active.reduce((sum, block) => sum + (block.start && block.end ? minutes(block.end) - minutes(block.start) : 0), 0);
      const shifts = count(active.length, "shift", "shifts");
      return total > 0 ? `${shifts}, ${durationText(0, total)} samen.` : `${shifts}.`;
    }
    case "training":
      return active.length === 0 ? "Geen training." : `${count(active.length, "training", "trainingen")}.`;
    case "match":
      return active.length === 0 ? "Geen match." : `${count(active.length, "match", "matchen")}.`;
    case "lessons":
      return active.length === 0 ? "Geen les." : `${count(active.length, "les", "lessen")}.`;
    default: {
      const busy = active.filter((block) => !block.deadline);
      const deadlines = active.length - busy.length;
      if (busy.length === 0 && deadlines === 0) return "Niets gepland. Je bent vrij.";
      if (busy.length === 0) return `Niets gepland, wel ${count(deadlines, "deadline", "deadlines")}.`;
      return `${count(busy.length, "ding", "dingen")} gepland${deadlines ? `, en ${count(deadlines, "deadline", "deadlines")}` : ""}.`;
    }
  }
}

/**
 * Van wanneer de kopie is: "Volgens je pc, vandaag om 14:02". De pc stuurt alleen als hij aan staat,
 * dus een kopie van meer dan een dag oud krijgt `old` (de gsm toont dat in rood).
 */
export function copyAge(made: string, now: Date): { text: string; old: boolean } {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(made);
  if (!match) return { text: "", old: true };
  const today = dateText(now);
  const label = dayLabel(match[1], today).toLowerCase();
  const old = parseDate(match[1]).getTime() < parseDate(today).getTime() - 24 * 60 * 60 * 1000;
  return { text: `Volgens je pc, ${label} om ${match[2]}.`, old };
}

/** "Over 2 uur", "Morgen om 09:00", "Vr 18 dec om 13:00", "Vandaag (hele dag)". */
function whenText(block: CopyBlock, now: Date): string {
  const today = dateText(now);
  const label = dayLabel(block.date, today);
  if (block.date === today && block.start) {
    const left = minutes(block.start) - (now.getHours() * 60 + now.getMinutes());
    if (left === 0) return "Nu";
    if (left > 0 && left <= 180) return `Over ${durationText(0, left)}`;
  }
  if (!block.start) return `${label} (hele dag)`;
  return `${label} om ${block.start}`;
}

/**
 * Wat in de kopie samenvalt met wat je toevoegt (plan, stap 2): blokken met een uur op dezelfde
 * dag die echt overlappen. Een hele dag of een deadline zit niemand in de weg. Alleen een
 * waarschuwing: toevoegen mag gewoon.
 */
export function clashes(date: string, start: string, end: string, agenda: Agenda | null): CopyBlock[] {
  if (!agenda || !start || !end) return [];
  const from = minutes(start);
  const until = minutes(end);
  return agenda.blocks
    .filter((block) => block.date === date && !block.off && !block.deadline && block.start && block.end)
    .filter((block) => minutes(block.start) < until && minutes(block.end) > from)
    .sort(order);
}

/** "Valt samen met Werk (13:00-17:00)" of "Valt samen met Werk en 2 andere". */
export function clashText(found: CopyBlock[]): string | null {
  if (found.length === 0) return null;
  const first = `${found[0].title} (${found[0].start}-${found[0].end})`;
  if (found.length === 1) return `Valt samen met ${first}.`;
  return `Valt samen met ${first} en ${count(found.length - 1, "ander blok", "andere blokken")}.`;
}
