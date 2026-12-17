// Onefold op je gsm, stap 3 deel 2: één zin laten lezen door een klein AI-model (plan, punt 4.4).
//
// Dit is de enige plaats waar de Worker iets leesbaars van een gebruiker ziet: de zin die hij
// typte. Geen agenda, geen sjablonen, geen datum, geen id van de koppeling. De Worker bewaart de
// zin niet en logt hem niet. Het model draait bij Cloudflare zelf (Workers AI, binding `AI`):
// geen sleutel, geen ander bedrijf, en gratis tot 10.000 Neurons per dag.
//
// Het model geeft een voorstel, nooit een opdracht. Wat het antwoordt, kijkt `readAnswer` hier na
// en de gsm daarna opnieuw (`lib/phone/ai.ts`). Pas na een tik op het blad gaat er iets naar de pc.

/** Het model dat de meting won (scripts/eval-ai.mjs, cijfers in REPORT.md). */
export const AI_MODEL = "@cf/meta/llama-3.1-8b-instruct-fp8-fast";

export const AI_LIMITS = {
  /** AI-zinnen per gsm per dag. */
  perPhone: 20,
  /** AI-zinnen per dag voor iedereen samen: zo blijven we ver onder de gratis Neurons. */
  perDay: 300,
  /** Zo lang mag een zin zijn, zoals het veld op de gsm. */
  sentence: 300,
  /** Meer dan dit mag het model niet schrijven: het antwoord is één kort JSON-object. */
  tokens: 220,
};

export const ACTIONS = ["add", "move", "delete", "cancel", "unknown"];

/** Woorden uit de zin: letters, cijfers, spaties en wat in "24/12", "13:30" of "m'n" staat. Kort, en zonder rare tekens. */
const WORDS = /^[\p{L}\d][\p{L}\d \-\/.:']{0,39}$/u;
const MAX_TITLE = 120;
/** Verschuiven met "een uur later" of "een week later": hoogstens vier weken. */
const MAX_SHIFT = 28 * 24 * 60;

// Het model rekent niet. In de meting ging dat te vaak fout: "overmorgen" werd de dag erna en
// "half vier" werd 16:30. Het wijst alleen aan welke woorden van de zin de dag, het uur en de
// naam zijn. De datum en het uur rekent de gsm zelf uit (lib/phone/ai.ts, hours.ts), en wat niet
// in de zin staat, weigert hij. Daarom gaat ook de datum van vandaag niet mee naar het model.
const RULES = `You read one sentence that a student typed on a phone, in Dutch or English, and split it into the parts of one calendar command. You never calculate and never translate: you copy words from the sentence. Answer with one JSON object and nothing else.

The JSON object has exactly these fields:
"action": "add" = put something new in the calendar. "move" = give something that is already in the calendar another day or hour. "delete" = remove something from the calendar. "cancel" = something in the calendar will not happen, or the person will not go. "unknown" = anything else: questions, small talk, text without a plan.
"title": for add: a short name for the activity, in the words of the sentence, without the day, the hour and without filler such as "ik moet", "we gaan", "remind me to", "zet erin". For move, delete and cancel: only the one or two words that name the existing item ("training", "film", "dentist", "shift"). Never "" when the sentence names the item.
"day": the words in the sentence that say which day, copied exactly, with the part of the day when it is there: "morgen", "zaterdagavond", "friday evening", "volgende week dinsdag", "over twee dagen", "de 23e", "tonight". For add: the day it happens. For move, delete and cancel: the day the item is on now. "" when the sentence names no day.
"start" and "end": only for add: the words in the sentence that say the hour it starts and the hour it ends, copied exactly, without "om" or "at": "3 uur", "half drie", "kwart voor vijf", "13u30", "8pm", "10 in the morning", "zeven uur 's avonds". Do not turn them into a clock time. "" when not said.
"to_day", "to_start", "to_end": only for move: the words for the new day and the new hours, copied the same way. "" for what the sentence does not change. For move, "start" and "end" stay "".
"shift_minutes": only for move, when the sentence says how much later or earlier and names no new day or hour: 60 for "een uur later", -30 for "half an hour earlier", 1440 for "a day later", 10080 for "a week later". Otherwise 0, also when the sentence names a new hour.`;

const EXAMPLES = [
  ["ik moet donderdag om 2 uur naar de bakker", { action: "add", title: "bakker", day: "donderdag", start: "2 uur" }],
  ["we gaan zaterdagavond om half negen naar de cinema", { action: "add", title: "cinema", day: "zaterdagavond", start: "half negen" }],
  ["swimming with Noor tomorrow morning from 9 to 10", { action: "add", title: "swimming with Noor", day: "tomorrow morning", start: "9", end: "10" }],
  ["over twee dagen om kwart over vier naar de fietsenmaker", { action: "add", title: "fietsenmaker", day: "over twee dagen", start: "kwart over vier" }],
  ["zet de les van woensdag een uur later", { action: "move", title: "les", day: "woensdag", shift_minutes: 60 }],
  ["kan je het etentje van vrijdag naar zaterdag van 19 tot 22 zetten", { action: "move", title: "etentje", day: "vrijdag", to_day: "zaterdag", to_start: "19", to_end: "22" }],
  ["the concert on Sunday starts at 8pm instead", { action: "move", title: "concert", day: "sunday", to_start: "8pm" }],
  ["haal de tandarts van morgen uit mijn agenda", { action: "delete", title: "tandarts", day: "morgen" }],
  ["I can't go to practice on Friday", { action: "cancel", title: "practice", day: "friday" }],
  ["hoe is het weer morgen", { action: "unknown" }],
];

const EMPTY = { action: "", title: "", day: "", start: "", end: "", to_day: "", to_start: "", to_end: "", shift_minutes: 0 };

/** De voorbeelden met alle velden, in een vaste volgorde: zo ziet het model altijd dezelfde vorm. */
const EXAMPLE_TEXT = EXAMPLES.map(([sentence, parts]) => `Sentence: ${sentence}\n${JSON.stringify({ ...EMPTY, ...parts })}`).join("\n\n");

/** Wat naar het model gaat: de uitleg, voorbeelden, en dan de zin. Verder niets. */
export function buildMessages(sentence) {
  return [
    { role: "system", content: `${RULES}\n\nExamples:\n\n${EXAMPLE_TEXT}` },
    { role: "user", content: `Sentence: ${sentence}` },
  ];
}

/** Woorden uit de zin, klein geschreven. Geen tekst: null. Wat ze betekenen, rekent de gsm uit. */
function words(value) {
  if (value === "" || value === null || value === undefined) return "";
  const text = typeof value === "string" ? value.trim().replace(/\s+/g, " ").toLowerCase() : "";
  return WORDS.test(text) ? text : null;
}

/** Het eerste JSON-object in de tekst: een model zet er soms ```json of een zin rond. */
function firstObject(text) {
  if (typeof text === "object" && text !== null) return text;
  if (typeof text !== "string") return null;
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const value = JSON.parse(text.slice(start, end + 1));
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * Kijkt de vorm van het antwoord na en maakt het netjes. Null als het niet klopt: dan zegt de gsm
 * "Dat begrijp ik niet". Of de woorden echt in de zin staan en een dag of een uur zijn, kijkt de
 * gsm na: die heeft de regels daarvoor al.
 */
export function readAnswer(text) {
  const raw = firstObject(text);
  if (!raw || !ACTIONS.includes(raw.action)) return null;
  if (raw.action === "unknown") return { action: "unknown" };

  const title = typeof raw.title === "string" ? raw.title.trim().replace(/\s+/g, " ") : "";
  const [on, start, end] = [words(raw.day), words(raw.start), words(raw.end)];
  const [toDay, toStart, toEnd] = [words(raw.to_day), words(raw.to_start), words(raw.to_end)];
  const shift = Number.isInteger(raw.shift_minutes) ? raw.shift_minutes : 0;
  if ([on, start, end, toDay, toStart, toEnd].includes(null)) return null;
  if (title.length > MAX_TITLE || Math.abs(shift) > MAX_SHIFT) return null;

  const answer = { action: raw.action, title, day: on, start: "", end: "", to_day: "", to_start: "", to_end: "", shift_minutes: 0 };
  if (raw.action === "add") {
    // Iets nieuws heeft een naam, en een dag of een uur. Een einde zonder begin klopt niet.
    if (title === "" || (on === "" && start === "")) return null;
    if (end !== "" && start === "") return null;
    return { ...answer, start, end };
  }
  // Een wijziging moet zeggen welk blok: een naam, of minstens de dag.
  if (title === "" && on === "") return null;
  if (raw.action !== "move") return answer;
  // Verplaatsen: een nieuwe dag, een nieuw uur, of zoveel later.
  if (toEnd !== "" && toStart === "") return null;
  if (toDay === "" && toStart === "" && shift === 0) return null;
  // Een nieuw uur en ook "zoveel later": een van de twee is verzonnen, en we weten niet welke
  // (gezien in de meting: "een half uur vroeger" kreeg er zomaar 09:30 bij). Dan liever niets.
  if (toStart !== "" && shift !== 0) return null;
  // Een nieuwe dag en ook "later": de dag staat letterlijk in de zin, die telt.
  return { ...answer, to_day: toDay, to_start: toStart, to_end: toEnd, shift_minutes: toDay === "" ? shift : 0 };
}

/** De tekst uit het antwoord van Workers AI. Oudere modellen geven `response`, nieuwere `choices`. */
function answerText(result) {
  if (result === null || typeof result !== "object") return null;
  if (result.response !== undefined && result.response !== null) return result.response;
  return result.choices?.[0]?.message?.content ?? null;
}

/**
 * Vraagt het model één zin. Geeft het nagekeken antwoord (of null), en voor de meting ook de ruwe
 * tekst en de tokens. Gooit een fout als Workers AI zelf niet antwoordt (bv. de Neurons zijn op).
 */
export async function understand(ai, model, sentence) {
  const result = await ai.run(model, {
    messages: buildMessages(sentence),
    temperature: 0,
    max_tokens: AI_LIMITS.tokens,
  });
  const text = answerText(result);
  const usage = result?.usage ?? null;
  return {
    answer: readAnswer(text),
    text: typeof text === "string" ? text : JSON.stringify(text),
    tokens: usage ? { in: Number(usage.prompt_tokens ?? 0), out: Number(usage.completion_tokens ?? 0) } : null,
  };
}
