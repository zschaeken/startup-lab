// Meet welke kleine AI-modellen van Workers AI onze zinnen begrijpen (plan, punt 4.4).
//
//   node scripts/eval-ai.mjs                        alle modellen hieronder, alle zinnen
//   node scripts/eval-ai.mjs --models granite,3b    alleen modellen met dat stuk in hun naam
//   node scripts/eval-ai.mjs --set toets            alleen de toetslijst
//
// Het script start zelf `wrangler dev` met worker/eval.wrangler.jsonc (alleen lokaal, zie
// worker/eval-dev.js). De modellen draaien bij Cloudflare: elke zin kost Neurons van de 10.000
// gratis per dag. Het script telt ze en zegt op het einde hoeveel er op zijn. Betalen kan niet:
// zonder betaald plan geeft Cloudflare gewoon een fout als de Neurons op zijn.
//
// Waarom wrangler 3 en niet 4: versie 4 wil voor de binding AI in `dev` een workers.dev-subdomein
// op het account, en dat is er niet. Versie 3 vraagt het model rechtstreeks met de aanmelding van
// wrangler. npx haalt hem op: het is geen pakket van dit project.
//
// De lijst heeft twee delen. Op "oefen" mag je de uitleg aan het model (worker/ai.js) en de
// rekencode van de gsm (lib/phone/ai.ts, hours.ts) bijsturen. "toets" is om te beslissen: daar
// stuur je niet op bij, anders zegt het cijfer niets meer. Een toetslijst draai je een keer,
// daarna gaat ze naar oefen en schrijf je voor de volgende beslissing een nieuwe.
//
// Alleen verzonnen zinnen (scripts/ai-sentences.json). Nooit echte zinnen van een gebruiker.
import { spawn, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkAiAnswer, resolveAi } from "../src/lib/phone/ai.ts";
import { weekdayFrom } from "../src/lib/phone/change.ts";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const PORT = 8791;

/**
 * Neurons per miljoen tokens (erin, eruit), van de prijspagina van Workers AI op 2026-12-17.
 * Niet meer in de lijst na de eerste meting: llama-3.2-1b, qwen3-30b en llama-3.1-8b-awq (bij
 * Cloudflare uit dienst, fout 5028), en glm-4.7-flash en gemma-4 (denken eerst na en geven binnen
 * 220 tokens geen antwoord, voor 15 tot 20 Neurons en 6 tot 8 seconden per zin).
 */
const MODELS = {
  "@cf/ibm-granite/granite-4.0-h-micro": [1542, 10158],
  "@cf/meta/llama-3.2-3b-instruct": [4625, 30475],
  "@cf/meta/llama-3.1-8b-instruct-fp8-fast": [4119, 34868],
};

function option(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : null;
}

const wanted = option("models")?.split(",") ?? null;
const onlySet = option("set");
const models = Object.keys(MODELS).filter((model) => !wanted || wanted.some((part) => model.includes(part)));
const list = JSON.parse(readFileSync(resolve(here, "ai-sentences.json"), "utf8"));
const sentences = list.sentences.filter((item) => !onlySet || item.set === onlySet);

// ---- Nakijken ----

const FIELDS = ["date", "start", "end", "to_date", "to_start", "to_end", "shift_minutes"];

/**
 * Het model wijst woorden aan ("overmorgen", "half vier"). De gsm rekent daar zelf een datum en
 * een uur mee uit, en dat doen we hier ook, met dezelfde code. Zo meten we wat de gebruiker op
 * het blad zou zien. `unreadable`: de gsm zou "begrijp ik niet" zeggen.
 */
function withDates(raw, sentence) {
  const answer = checkAiAnswer(raw);
  if (!answer || answer.action === "unknown") return answer;
  const parts = resolveAi(answer, sentence, list.today);
  if (!parts) return { unreadable: true };
  const date = parts.date ?? "";
  // Een losse dagnaam als nieuwe dag telt in de week van het blok, zoals op de gsm.
  const to = parts.to;
  const toDate = !to ? "" : to.weekday !== null ? weekdayFrom(date || list.today, to.weekday, list.today) : (to.date ?? "");
  return { action: parts.action, title: parts.title, date, start: parts.start, end: parts.end, to_date: toDate, to_start: to?.start ?? "", to_end: to?.end ?? "", shift_minutes: parts.shift };
}

/** Past het antwoord bij één verwachting? Geeft de reden als het niet past. */
function wrong(answer, expect) {
  if (!answer) return "geen geldig antwoord";
  if (answer.unreadable) return "de gsm kan dit niet uitrekenen (dag, uur, of niet uit de zin)";
  const actions = Array.isArray(expect.action) ? expect.action : [expect.action];
  if (!actions.includes(answer.action)) return `action ${answer.action}`;
  if (answer.action === "unknown") return null;
  const title = answer.title.toLowerCase();
  if (expect.title && !expect.title.some((part) => title.includes(part))) return `titel "${answer.title}"`;
  // Een titel om toe te voegen moet kort zijn: anders heeft het model de zin gewoon overgenomen.
  if (answer.action === "add" && title.split(" ").length > 6) return `titel te lang "${answer.title}"`;
  for (const field of FIELDS) {
    if (expect[field] !== undefined && answer[field] !== expect[field]) return `${field} ${JSON.stringify(answer[field])}`;
  }
  if (answer.action !== "move") return null;
  // Bij verplaatsen mag het model niets verzinnen wat niet in de zin stond.
  if (expect.to_date === undefined && answer.to_date !== "" && answer.to_date !== expect.date) return `to_date ${answer.to_date}`;
  if (expect.to_start === undefined && answer.to_start !== "") return `to_start ${answer.to_start}`;
  if (expect.shift_minutes === undefined && answer.shift_minutes !== 0) return `shift_minutes ${answer.shift_minutes}`;
  return null;
}

/** Een lijst verwachtingen: één die past is genoeg. */
function check(answer, expect) {
  const options = Array.isArray(expect) ? expect : [expect];
  const reasons = options.map((item) => wrong(answer, item));
  return reasons.includes(null) ? null : reasons[0];
}

// ---- wrangler dev starten en stoppen ----

function startWorker() {
  return new Promise((resolveReady, reject) => {
    const child = spawn(`npx wrangler@3 dev -c worker/eval.wrangler.jsonc --port ${PORT} --ip 127.0.0.1`, {
      cwd: root,
      shell: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let log = "";
    const seen = (chunk) => {
      log += chunk;
      if (log.includes("Ready on")) resolveReady(child);
    };
    child.stdout.on("data", seen);
    child.stderr.on("data", seen);
    child.on("exit", (code) => reject(new Error(`wrangler stopte (${code}):\n${log.slice(-2000)}`)));
    setTimeout(() => reject(new Error(`wrangler start niet:\n${log.slice(-2000)}`)), 90_000);
  });
}

/** Alleen het proces dat dit script zelf startte, met wat eronder hangt. */
function stopWorker(child) {
  try {
    if (process.platform === "win32") execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else child.kill("SIGTERM");
  } catch {
    // Al gestopt.
  }
}

async function askModel(model, text) {
  const response = await fetch(`http://127.0.0.1:${PORT}/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, zin: text }),
    signal: AbortSignal.timeout(60_000),
  });
  return response.json();
}

// ---- De meting ----

const percent = (good, total) => (total === 0 ? "-" : `${good}/${total} (${Math.round((good / total) * 100)}%)`);

async function measure(model) {
  const [neuronsIn, neuronsOut] = MODELS[model];
  const score = {};
  const failures = [];
  let tokensIn = 0;
  let tokensOut = 0;
  let counted = 0;
  let ms = 0;
  for (const item of sentences) {
    // "niets": zinnen waar geen opdracht in zit. Die tellen apart: daar mag het model nooit iets verzinnen.
    const single = Array.isArray(item.expect) ? item.expect[0] : item.expect;
    const group = single.action === "unknown" ? `${item.set} niets` : item.set;
    // `wrong`: het blad zou iets fouts tonen. `none`: geen antwoord, de gsm zegt "begrijp ik niet".
    // Dat verschil telt: iets fouts kan je per ongeluk bevestigen, geen antwoord niet.
    score[group] ??= { good: 0, wrong: 0, none: 0, total: 0 };
    score[group].total += 1;
    let result;
    try {
      result = await askModel(model, item.text);
    } catch (err) {
      result = { fout: String(err?.message ?? err) };
    }
    if (result.fout) {
      score[group].none += 1;
      failures.push(`  [${group}] ${item.text}\n      FOUT ${result.fout.slice(0, 200)}`);
      continue;
    }
    ms += result.ms;
    if (result.tokens) {
      tokensIn += result.tokens.in;
      tokensOut += result.tokens.out;
      counted += 1;
    }
    const read = withDates(result.answer, item.text);
    const reason = check(read, item.expect);
    if (reason === null) score[group].good += 1;
    else if (!read || read.unreadable || read.action === "unknown") score[group].none += 1;
    else score[group].wrong += 1;
    if (reason !== null) failures.push(`  [${group}] ${item.text}\n      ${reason}  <=  ${String(result.text).replace(/\s+/g, " ").slice(0, 260)}`);
  }
  const neurons = (tokensIn * neuronsIn + tokensOut * neuronsOut) / 1e6;
  console.log(`\n=== ${model}`);
  for (const [group, value] of Object.entries(score)) {
    console.log(`  ${group.padEnd(12)} ${percent(value.good, value.total)}   fout gelezen: ${value.wrong}   geen antwoord: ${value.none}`);
  }
  if (counted > 0) {
    console.log(`  tokens per zin: ${Math.round(tokensIn / counted)} erin, ${Math.round(tokensOut / counted)} eruit`);
    console.log(`  Neurons per zin: ${(neurons / counted).toFixed(2)}   tijd per zin: ${Math.round(ms / sentences.length)} ms`);
  }
  if (failures.length > 0) console.log(failures.join("\n"));
  return { model, score, neurons, perSentence: counted > 0 ? neurons / counted : null };
}

if (sentences.length === 0) {
  // Een toetslijst die gedraaid is, staat bij oefen. Voor een nieuwe beslissing schrijf je er een.
  console.log(`Geen zinnen${onlySet ? ` in set "${onlySet}"` : ""}. Zie "about" in scripts/ai-sentences.json.`);
  process.exit(0);
}

const child = await startWorker();
let total = 0;
const results = [];
try {
  console.log(`${sentences.length} zinnen, ${models.length} modellen, vandaag is ${list.today}`);
  for (const model of models) {
    const result = await measure(model);
    total += result.neurons;
    results.push(result);
  }
} finally {
  stopWorker(child);
}

console.log("\n=== Samenvatting");
for (const result of results) {
  const parts = Object.entries(result.score).map(([group, value]) => `${group} ${percent(value.good, value.total)}`);
  console.log(`${result.model}\n    ${parts.join("   ")}   ${result.perSentence === null ? "" : `${result.perSentence.toFixed(2)} Neurons per zin`}`);
}
console.log(`\nDeze meting kostte ongeveer ${Math.round(total)} Neurons (gratis: 10.000 per dag).`);
