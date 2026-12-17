// De woorden die snel toevoegen (quickadd.ts) kent, Nederlands en Engels naast elkaar.
// Gedeeld door Ctrl K op de pc en de gsm-app: één lijst, zodat ze niet uit elkaar groeien.
// Alles in kleine letters, de parser maakt de getypte woorden ook klein.

import type { ActivityKind } from "./types.ts";

/** Dagen vanaf vandaag. "Vanavond" en "tonight" zijn gewoon vandaag. */
export const DAY_WORDS: Record<string, number> = {
  vandaag: 0,
  vanavond: 0,
  vanmiddag: 0,
  vanochtend: 0,
  vanmorgen: 0,
  morgenochtend: 1,
  morgenvroeg: 1,
  morgenmiddag: 1,
  morgenavond: 1,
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

// ---- Vragen op de gsm (plan, stap 2) ----
// De gsm beantwoordt een vraag zelf uit zijn kopie van de agenda. Hieronder de woorden die
// zeggen waarover de vraag gaat en over welke dagen.

export type AskTopic = "deadlines" | "exams" | "work" | "training" | "match" | "lessons" | "free";

/** Waarover de vraag gaat. Staan er twee, dan wint de eerste in `TOPIC_ORDER`. */
export const ASK_TOPICS: Record<string, AskTopic> = {
  deadline: "deadlines", deadlines: "deadlines", indienen: "deadlines", inleveren: "deadlines",
  opdracht: "deadlines", opdrachten: "deadlines", taak: "deadlines", taken: "deadlines",
  due: "deadlines", ingediend: "deadlines", ingeleverd: "deadlines", inlevermoment: "deadlines",
  assignment: "deadlines", assignments: "deadlines", submit: "deadlines",
  examen: "exams", examens: "exams", exam: "exams", exams: "exams", toets: "exams", toetsen: "exams",
  werk: "work", werken: "work", werkuren: "work", shift: "work", shifts: "work", work: "work",
  working: "work", job: "work",
  training: "training", trainingen: "training", trainen: "training", practice: "training",
  match: "match", matchen: "match", wedstrijd: "match", wedstrijden: "match",
  game: "match", games: "match",
  les: "lessons", lessen: "lessons", school: "lessons", college: "lessons", colleges: "lessons",
  rooster: "lessons", uurrooster: "lessons", class: "lessons", classes: "lessons", lesson: "lessons",
  lessons: "lessons", lecture: "lessons", lectures: "lessons",
  vrij: "free", free: "free", bezig: "free", busy: "free", druk: "free", iets: "free", niks: "free",
  niets: "free", anything: "free", something: "free", nothing: "free",
};

export const TOPIC_ORDER: AskTopic[] = ["deadlines", "exams", "work", "training", "match", "lessons", "free"];

/** "Wat is het volgende", "next exam": alleen het eerste dat nog komt. */
export const ASK_FIRST = new Set(["volgende", "eerstvolgende", "next", "first", "eerste", "straks"]);

/** Meer dan één dag. Een dag of datum in de vraag ("vrijdag", "14/12") leest quickadd.ts zelf. */
export type AskRange = "week" | "nextweek" | "weekend" | "nextweekend" | "month" | "soon" | "days";
export const ASK_RANGES: { words: string[]; range: AskRange }[] = [
  { words: ["komende", "dagen"], range: "days" },
  { words: ["komende", "week"], range: "days" },
  { words: ["coming", "days"], range: "days" },
  { words: ["coming", "week"], range: "days" },
  { words: ["next", "few", "days"], range: "days" },
  { words: ["next", "7", "days"], range: "days" },
  { words: ["volgende", "week"], range: "nextweek" },
  { words: ["next", "week"], range: "nextweek" },
  { words: ["volgend", "weekend"], range: "nextweekend" },
  { words: ["next", "weekend"], range: "nextweekend" },
  { words: ["deze", "week"], range: "week" },
  { words: ["this", "week"], range: "week" },
  { words: ["week"], range: "week" },
  { words: ["weekend"], range: "weekend" },
  { words: ["deze", "maand"], range: "month" },
  { words: ["this", "month"], range: "month" },
  { words: ["maand"], range: "month" },
  { words: ["binnenkort"], range: "soon" },
  { words: ["soon"], range: "soon" },
  { words: ["coming", "up"], range: "soon" },
];

/**
 * Woorden die niets zeggen over wat je zoekt. Wat na deze lijst overblijft ("oma", "Lisa") is
 * een zoekwoord: "wanneer is de verjaardag van oma" zoekt "verjaardag oma" in je agenda.
 */
export const ASK_STOP = new Set([
  "wat", "wanneer", "waar", "wie", "hoeveel", "hoelang", "hoe", "welke", "welk", "waarom", "laat",
  "ik", "je", "jij", "we", "wij", "mijn", "m'n", "me", "mij", "heb", "hebben", "heeft", "had", "moet",
  "moeten", "is", "zijn", "ben", "er", "staat", "staan", "te", "doen", "doe", "de", "het", "een", "nog",
  "allemaal", "gepland", "plannen", "planning", "agenda", "programma", "op", "in", "voor", "met", "van",
  "om", "deze", "dit", "die", "dat", "komt", "komen", "eraan", "aan", "ga", "gaan", "nu", "dan", "wel",
  "al", "kan", "uur", "begin", "beginnen", "start", "starten", "gedaan", "klaar", "einde", "eindigen",
  "ligt", "gebeurt", "zo", "eigenlijk", "even", "hier", "daar", "naar", "tijd", "wordt", "zie", "zien",
  "ontmoet", "see", "meet",
  // Algemene woorden voor "iets in je agenda": geen zoekwoord (Zjef, 2026-12-15: "wat is mijn
  // volgende activiteit" zocht naar "activiteit").
  "activiteit", "activiteiten", "afspraak", "afspraken", "ding", "dingen", "blok", "blokken", "item",
  "items", "event", "events", "activity", "activities", "appointment", "appointments", "thing",
  "things", "calendar", "kalender", "plan", "on", "op", "er", "staan", "gepland", "nog", "still",
  "rest", "resterend", "right", "momenteel", "nu", "now", "weg", "vertrekken", "leave",
  "bij", "worden", "happening", "many", "much", "hours", "uren", "veel", "door", "gaat", "gaan",
  "morning", "afternoon", "evening", "night", "avond", "middag", "ochtend", "voormiddag", "namiddag",
  "dagen", "days", "dag", "day", "this", "next", "die", "welke", "want",
  "what", "whats", "what's", "when", "where", "who", "which", "how", "do", "does", "did", "i", "have",
  "has", "is", "are", "am", "my", "the", "a", "an", "on", "in", "at", "for", "with", "any", "plans",
  "planned", "schedule", "there", "it", "me", "up", "going", "can", "should", "will", "got", "to", "of",
  "time", "start", "starts", "begin", "end", "ends", "be", "need", "else", "left", "late", "all",
  "?",
]);

/** "Wat heb ik nu": wat bezig is, en anders wat hierna komt. */
export const ASK_NOW = new Set(["nu", "now", "momenteel", "currently"]);

/** "Wat moet ik vandaag nog doen": alleen wat nog komt. */
export const ASK_REMAIN = new Set(["nog", "still", "left", "rest", "resterend", "remaining"]);

/** "Hoe laat begin ik morgen", "wanneer ben ik klaar": het eerste begin of het laatste einde. */
export const ASK_START = new Set(["begin", "beginnen", "begint", "start", "starten", "starts", "eerst"]);
export const ASK_END = new Set(["gedaan", "klaar", "eindig", "eindigen", "eindigt", "einde", "done", "finish", "finished", "end", "ends", "thuis", "home"]);

/**
 * Woorden vooraan die zeggen dat je iets opzoekt, niet iets toevoegt: "deadlines deze week",
 * "agenda morgen", "nu". "Werk za 9-17" blijft toevoegen: "werk" staat hier bewust niet bij.
 */
export const LOOKUP_FIRST = new Set([
  "deadlines", "examens", "exams", "lessen", "shifts", "agenda", "planning", "rooster", "uurrooster",
  "schedule", "calendar", "kalender", "programma", "nu", "now", "hierna", "straks", "any", "anything",
  "vrij", "free", "busy", "bezig",
]);

/** "Mijn planning", "my schedule": een bezittelijk woord voor een woord uit LOOKUP_FIRST. */
export const MY_WORDS = new Set(["mijn", "m'n", "my"]);

/** Een deel van de dag: alleen blokken met uren die dan bezig zijn. */
export type DayPart = "morning" | "afternoon" | "evening";
export const ASK_PARTS: Record<string, DayPart> = {
  vanochtend: "morning", vanmorgen: "morning", ochtend: "morning", voormiddag: "morning", morning: "morning",
  morgenochtend: "morning", morgenvroeg: "morning",
  vanmiddag: "afternoon", middag: "afternoon", namiddag: "afternoon", afternoon: "afternoon", morgenmiddag: "afternoon",
  vanavond: "evening", avond: "evening", tonight: "evening", evening: "evening", night: "evening", morgenavond: "evening",
};

/**
 * Iets aanpassen of weghalen (plan, stap 3). Dat kan de gsm nog niet, en het mag nooit een nieuwe
 * activiteit worden (Zjef, 2026-12-15: "verwijder data engineering van morgen" werd toevoegen).
 * Het Nederlands telt overal in de zin, het Engels alleen vooraan ("Move-in day" blijft een titel).
 */
export const CHANGE_WORDS = new Set([
  "verwijder", "verwijderen", "verplaats", "verplaatsen", "schrap", "schrappen", "annuleer",
  "annuleren", "wis", "wissen", "afzeggen", "afgelast", "uitstellen", "verzet", "verzetten",
  "aanpassen", "wijzig", "wijzigen", "veranderen", "verander",
]);
export const CHANGE_FIRST = new Set(["delete", "remove", "cancel", "move", "reschedule", "postpone", "change", "edit"]);
export const CHANGE_PHRASES: string[][] = [["gaat", "niet", "door"], ["gaan", "niet", "door"], ["valt", "weg"], ["is", "afgelast"]];

/**
 * Wat een wijzigingswoord wil (stap 3). "off" is "gaat niet door": bij een les uit een agenda blijft
 * ze doorstreept staan, een eigen activiteit gaat naar de prullenbak. "edit" zegt niet wat er
 * verandert ("wijzig training"): alleen met een nieuwe dag of een nieuw uur is dat verplaatsen.
 * Elk woord uit CHANGE_WORDS en CHANGE_FIRST staat hier (npm test kijkt dat na).
 */
export type ChangeIntent = "move" | "delete" | "off" | "edit";
export const CHANGE_INTENT: Record<string, ChangeIntent> = {
  verplaats: "move", verplaatsen: "move", uitstellen: "move", verzet: "move", verzetten: "move",
  move: "move", reschedule: "move", postpone: "move",
  verwijder: "delete", verwijderen: "delete", schrap: "delete", schrappen: "delete", wis: "delete", wissen: "delete",
  delete: "delete", remove: "delete",
  annuleer: "off", annuleren: "off", afzeggen: "off", afgelast: "off", cancel: "off",
  aanpassen: "edit", wijzig: "edit", wijzigen: "edit", veranderen: "edit", verander: "edit", change: "edit", edit: "edit",
};

/** "Verplaats training naar donderdag": na dit woord staat waar het heen moet. */
export const MOVE_TO = new Set(["naar", "to"]);
/** Alleen als er geen "naar" of "to" staat: "stel training uit tot zaterdag", "postpone until 8pm". */
export const MOVE_UNTIL = new Set(["tot", "until", "till"]);

/** Woorden die niet bij de naam van een blok horen: "verwijder de les van morgen". */
export const CHANGE_STOP = new Set([
  "de", "het", "een", "the", "a", "an", "my", "mijn", "m'n", "van", "from", "of", "op", "on", "at", "om", "in",
  "les", "lesson", "class", "is", "it", "dat", "die", "dit", "please", "aub",
]);
