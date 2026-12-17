<script lang="ts">
  import { hasWhen, isChange, isQuestion, parseQuickAdd, type QuickAdd, type QuickTemplate } from "../lib/quickadd.ts";
  import { dateText, longDay, parseDate } from "../lib/format.ts";
  import { answerQuestion, copyAge, type Answer } from "../lib/phone/answer.ts";
  import type { Snapshot } from "../lib/phone/command.ts";
  import { NEEDS_TEXT, changeWhen, readChange, type Change } from "../lib/phone/change.ts";
  import { AI_UNKNOWN, aiProblem, checkAiAnswer, readAi, type AiRead } from "../lib/phone/ai.ts";
  import AnswerCard from "./Answer.svelte";

  // Het invoerveld: het enige wat je op het beginscherm echt moet zien. Typen of dicteren (de
  // microfoon van het toetsenbord) en dan Verder. Hier gaat nog niets de gsm uit: Verder opent
  // alleen het blad om na te kijken, of beantwoordt een vraag uit de kopie op de gsm zelf.
  let {
    text = $bindable(),
    answering = $bindable(false),
    today,
    templates,
    snapshot,
    ai = false,
    onask,
    onready,
    onchange,
  }: {
    text: string;
    /** Er staat een antwoord onder het veld: het beginscherm laat dan "Laatst toegevoegd" weg. */
    answering?: boolean;
    today: string;
    templates: QuickTemplate[];
    snapshot: Snapshot | null;
    /** "AI gebruiken" staat aan op deze gsm: dan is er de knop "Vraag het AI-model". */
    ai?: boolean;
    /** Stuurt de zin naar het AI-model. Geeft het antwoord van de server, of waarom het niet lukte. */
    onask: (text: string) => Promise<{ ok: true; value: unknown } | { ok: false; status: number }>;
    /** `byAi`: het AI-model las de zin, niet de regels. Het blad zegt dat erbij. */
    onready: (quick: QuickAdd, text: string, byAi: boolean) => void;
    /** Een wijziging is gelezen en het blok gevonden: het blad om na te kijken mag open. */
    onchange: (change: Change, text: string, byAi: boolean) => void;
  } = $props();

  let field = $state<HTMLTextAreaElement>();
  let problem = $state<string | null>(null);
  // Een vraag zonder antwoord: de pc stuurde nog geen agenda, of hij is ouder dan stap 2.
  let asked = $state<string | null>(null);
  let answer = $state<{ answer: Answer; age: string; old: boolean } | null>(null);
  // Meer blokken passen bij een wijziging ("verplaats werk naar zondag"): je kiest zelf welke.
  let choices = $state<{ options: Change[]; more: number; byAi: boolean } | null>(null);
  // Het AI-model is bezig met de zin. En: voor deze zin is het al eens gevraagd (een keer is genoeg).
  let thinking = $state(false);
  let aiTried = $state(false);
  $effect(() => {
    answering = answer !== null || choices !== null;
  });
  // Geen dag en geen uur ("movie"): eerst vragen wanneer, nooit raden.
  let askWhen = $state(false);
  let otherDay = $state("");
  // De knop staat er alleen als de regels iets toonden onder het veld, en nooit vanzelf: er gaat
  // pas iets naar buiten na een tik.
  const canAskAi = $derived(
    ai && !thinking && !aiTried && text.trim() !== "" && (problem !== null || answer !== null || choices !== null || asked !== null || askWhen),
  );

  // Voorbeelden met je eigen sjablonen, zodat je ziet dat hun naam genoeg is.
  const examples = $derived.by(() => {
    const own = templates.slice(0, 2).map((item, index) => `${item.name.toLowerCase()} ${index === 0 ? "za 9-17" : "morgen 19u"}`);
    const fixed = ["werk za 9-17", "training morgen 19u"];
    const lines = [...own, ...fixed.filter((line) => !own.includes(line))];
    // Twee: die passen naast elkaar op een rij, ook op een smalle gsm.
    return lines.slice(0, 2);
  });

  // Snelle vragen (Zjef, 2026-12-15: "whats next should be a quick option"). Alleen met een
  // agenda op de gsm. Een tik beantwoordt meteen: er gaat niets weg.
  const QUICK = ["Wat is het volgende?", "Morgen?", "Deze week?"];

  /** Het blad sluit met "Aanpassen": terug in het veld, met het toetsenbord. */
  export function focus() {
    field?.focus();
  }

  /** Het blad komt van onder: het toetsenbord moet weg, anders staat het erover. */
  function ready(quick: QuickAdd, typed: string, byAi = false) {
    field?.blur();
    onready(quick, typed, byAi);
  }

  /** Wat onder het veld staat, weg: er komt iets nieuws. */
  function clear() {
    problem = null;
    askWhen = false;
    asked = null;
    answer = null;
    choices = null;
  }

  /**
   * "Vraag het AI-model": nu pas gaat de zin naar onze server, en alleen de zin.
   * Wat terugkomt is een voorstel. De gsm kijkt het na, zoekt zelf het blok in zijn kopie en toont
   * het gewone blad: zonder tik daar gebeurt er niets.
   */
  export async function askAi() {
    const typed = text.trim();
    if (!ai || !typed || thinking) return;
    clear();
    thinking = true;
    aiTried = true;
    const result = await onask(typed);
    thinking = false;
    // Intussen iets anders getypt: het antwoord hoort niet meer bij wat er staat.
    if (text.trim() !== typed) return;
    if (!result.ok) {
      asked = aiProblem(result.status);
      return;
    }
    const checked = checkAiAnswer(result.value);
    const read: AiRead = checked ? readAi(checked, typed, new Date(), templates, snapshot?.agenda ?? null) : { state: "unknown" };
    if (read.state === "add") ready(read.quick, typed, true);
    else if (read.state === "ready") offer(read.change, true);
    else if (read.state === "choose") {
      if (canDo(read.options[0])) choices = { options: read.options, more: read.more, byAi: true };
    } else asked = read.state === "problem" ? read.text : AI_UNKNOWN;
  }

  function next() {
    const typed = text.trim();
    if (!typed || thinking) return;
    askWhen = false;
    asked = null;
    answer = null;
    choices = null;
    if (isChange(typed)) {
      problem = null;
      change(typed);
      return;
    }
    if (isQuestion(typed, today)) {
      problem = null;
      ask(typed);
      return;
    }
    const quick = parseQuickAdd(typed, today, templates);
    if (quick?.problem) {
      problem = quick.problem;
      return;
    }
    if (quick) {
      problem = null;
      ready(quick, typed);
      return;
    }
    if (hasWhen(typed, today)) {
      problem = 'Typ ook wat je doet, bv. "werk za 9-17".';
      return;
    }
    problem = null;
    askWhen = true;
  }

  /**
   * Een wijziging: het blok zoeken we in de kopie op de gsm. Er gaat hier nog niets weg, dat doet
   * pas de knop op het blad.
   */
  function change(typed: string) {
    if (!snapshot) {
      asked = "Je pc stuurde je agenda nog niet. Open Onefold op je pc, dan kan je hier ook aanpassen en verwijderen.";
      return;
    }
    if (!snapshot.agenda) {
      asked = "Werk Onefold op je pc bij, dan kan je hier ook aanpassen en verwijderen.";
      return;
    }
    const read = readChange(typed, new Date(), snapshot.agenda);
    if (read.state === "problem") {
      asked = read.text;
      return;
    }
    if (read.state === "ready") {
      offer(read.change);
      return;
    }
    if (canDo(read.options[0])) choices = { options: read.options, more: read.more, byAi: false };
  }

  /** Alleen wat de pc kan (hij zegt dat in de kopie). Een oudere pc moet eerst bijgewerkt worden. */
  function canDo(found: Change): boolean {
    if (snapshot?.kinds.includes(found.kind)) return true;
    asked = `Werk Onefold op je pc bij om vanaf je gsm ${NEEDS_TEXT[found.kind]}.`;
    return false;
  }

  function offer(found: Change, byAi = false) {
    if (!canDo(found)) return;
    field?.blur();
    onchange(found, text.trim(), byAi);
  }

  /** Een vraag: het antwoord komt uit de kopie op de gsm. Er gaat niets naar buiten. */
  function ask(typed: string) {
    if (!snapshot) {
      asked = "Je pc stuurde je agenda nog niet. Open Onefold op je pc, dan kan ik je vragen beantwoorden.";
      return;
    }
    const now = new Date();
    const found = answerQuestion(typed, now, snapshot.agenda);
    if (!found) {
      asked = "Werk Onefold op je pc bij, dan kan ik vragen over je agenda beantwoorden.";
      return;
    }
    // Het toetsenbord weg, zodat je het antwoord ziet.
    field?.blur();
    const age = copyAge(snapshot.made, now);
    answer = { answer: found, age: age.text, old: age.old };
  }

  /** "Wanneer?" beantwoord: dezelfde zin, met de gekozen dag erbij. */
  function pickDay(date: string) {
    const typed = text.trim();
    const quick = parseQuickAdd(`${typed} vandaag`, today, templates);
    if (!quick || !date) return;
    askWhen = false;
    if (quick.problem) {
      problem = quick.problem;
      return;
    }
    ready({ ...quick, date }, typed);
  }

  /** Een voorbeeld vult alleen het veld. Je tikt zelf nog op Verder. */
  function useExample(line: string) {
    text = line;
    clear();
    aiTried = false;
    // Een voorbeeldvraag stuurt niets weg: meteen beantwoorden mag.
    if (isQuestion(line, today)) {
      ask(line);
      return;
    }
    field?.focus();
  }

  function tomorrow(): string {
    const day = parseDate(today);
    day.setDate(day.getDate() + 1);
    return dateText(day);
  }
</script>

<section class="compose">
  <p class="date">{longDay(parseDate(today))}</p>
  <!-- Losjes, zoals een vriend het vraagt (Zjef, 2026-12-14). Het veld zelf houdt zijn
       duidelijke naam voor een schermlezer. -->
  <h1>What's up?</h1>

  <form
    class="card"
    onsubmit={(event) => {
      event.preventDefault();
      next();
    }}
  >
    <textarea
      bind:this={field}
      bind:value={text}
      rows="3"
      maxlength="300"
      enterkeyhint="send"
      placeholder="Typ het zoals je het zegt"
      aria-label="Wat wil je toevoegen of vragen?"
      oninput={() => {
        clear();
        aiTried = false;
      }}
      onkeydown={(event) => {
        if (event.key === "Enter" && !event.shiftKey) {
          event.preventDefault();
          next();
        }
      }}
    ></textarea>
    <div class="bar">
      <span class="mic">
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"
          ><path d="M12 4a3 3 0 0 0-3 3v4a3 3 0 0 0 6 0V7a3 3 0 0 0-3-3M6 11a6 6 0 0 0 12 0M12 17v3" /></svg
        >
        Dicteren kan via je toetsenbord
      </span>
      <button class="send" type="submit" aria-label="Verder" disabled={!text.trim()}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
      </button>
    </div>
  </form>

  <!-- Onder het veld staat altijd maar een ding: de fout, een antwoord, de vraag Wanneer?, of de voorbeelden. -->
  {#if thinking}
    <p class="asked" role="status">Het AI-model leest je zin…</p>
  {:else if problem}
    <p class="problem" role="alert">{problem}</p>
  {:else if answer}
    <AnswerCard answer={answer.answer} age={answer.age} old={answer.old} />
  {:else if choices}
    <div class="choices" role="group" aria-label="Welke bedoel je?">
      <span class="which">Welke bedoel je?</span>
      {#each choices.options as option (option.block.key + option.block.date)}
        <button class="choice" onclick={() => offer(option, choices?.byAi ?? false)}>
          <strong>{option.block.title}</strong>
          <span>{changeWhen(option)}</span>
        </button>
      {/each}
      {#if choices.more > 0}
        <span class="which">En nog {choices.more} later. Typ de dag erbij om die te kiezen.</span>
      {/if}
    </div>
  {:else if asked}
    <p class="asked" role="status">{asked}</p>
  {:else if askWhen}
    <div class="when" role="group" aria-label="Wanneer?">
      <span>Wanneer?</span>
      <button class="chip strong" onclick={() => pickDay(today)}>Vandaag</button>
      <button class="chip strong" onclick={() => pickDay(tomorrow())}>Morgen</button>
      <label class="chip strong pick">
        Kies een dag
        <input type="date" min={today} bind:value={otherDay} onchange={() => pickDay(otherDay)} />
      </label>
    </div>
  {:else if !text.trim()}
    {#if snapshot?.agenda}
      <div class="examples" role="group" aria-label="Snelle vragen">
        {#each QUICK as line (line)}
          <button class="chip strong" onclick={() => useExample(line)}>{line}</button>
        {/each}
      </div>
    {/if}
    <div class="examples" role="group" aria-label="Voorbeelden">
      {#each examples as line (line)}
        <button class="chip" onclick={() => useExample(line)}>{line}</button>
      {/each}
    </div>
  {/if}
  <!-- Alleen met "AI gebruiken" aan, en alleen als de regels al iets zeiden. De zin gaat pas weg na deze tik. -->
  {#if canAskAi}
    <button class="askai" onclick={askAi}>Niet wat je bedoelt? Vraag het AI-model</button>
  {/if}
</section>

<style>
  .compose {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 100%;
  }

  .date {
    margin: 0;
    color: var(--accent-text);
    font-size: 14px;
    font-weight: 650;
  }

  h1 {
    margin: 6px 0 22px;
    font-size: 30px;
    font-weight: 750;
    line-height: 1.15;
    letter-spacing: -0.025em;
    text-align: center;
    text-wrap: balance;
  }

  .card {
    display: flex;
    flex-direction: column;
    width: 100%;
    box-sizing: border-box;
    padding: 6px 8px 8px 6px;
    border: 1px solid var(--separator);
    border-radius: 24px;
    background: var(--bg-card);
    box-shadow:
      0 1px 2px rgb(0 0 0 / 0.04),
      0 10px 30px rgb(0 0 0 / 0.07);
    transition:
      border-color var(--dur-fast),
      box-shadow var(--dur-fast);
  }

  /* De rand toont waar je typt, niet een kader rond het veld zelf. */
  .card:focus-within {
    border-color: var(--accent);
    box-shadow:
      0 0 0 4px color-mix(in srgb, var(--accent) 16%, transparent),
      0 10px 30px rgb(0 0 0 / 0.07);
  }

  textarea {
    min-height: 84px;
    max-height: 180px;
    box-sizing: border-box;
    padding: 14px 14px 6px;
    border: 0;
    outline: none;
    background: none;
    color: var(--label);
    font: inherit;
    /* Groter dan 16 px: het is het hoofdveld, en iOS zoomt dan ook niet in. */
    font-size: 19px;
    line-height: 1.35;
    resize: none;
    /* Groeit mee met wat je typt, waar de browser dat kan. */
    field-sizing: content;
  }

  textarea::placeholder {
    color: var(--placeholder);
  }

  .bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding-left: 14px;
  }

  .mic {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    color: var(--label-2);
    font-size: 13px;
  }

  .mic svg,
  .send svg {
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .mic svg {
    stroke-width: 1.75;
  }

  .send {
    display: grid;
    flex: none;
    place-items: center;
    width: 44px;
    height: 44px;
    border: 0;
    border-radius: 50%;
    background: var(--accent);
    color: #fff;
    transition:
      background-color var(--dur-fast),
      transform var(--dur-fast);
  }

  .send:active {
    transform: scale(0.94);
  }

  /* Leeg veld: een rustige grijze knop, geen bleek oranje. */
  .send:disabled {
    background: var(--bg-control);
    color: var(--label-3);
  }

  .send svg {
    stroke-width: 2.2;
  }

  .examples,
  .when {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 8px;
    margin-top: 16px;
  }

  /* De voorbeelden om toe te voegen staan vlak onder de snelle vragen. */
  .examples + .examples {
    margin-top: 10px;
  }

  .when {
    font-size: 15px;
    font-weight: 600;
  }

  .chip {
    position: relative;
    padding: 8px 14px;
    border: 1px solid var(--separator);
    border-radius: 999px;
    background: var(--bg-card);
    color: var(--label-2);
    font-size: 14px;
  }

  .chip.strong {
    color: var(--accent-text);
    font-size: 15px;
    font-weight: 600;
  }

  .pick input {
    position: absolute;
    inset: 0;
    opacity: 0;
  }

  .choices {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
    margin-top: 16px;
  }

  .which {
    color: var(--label-2);
    font-size: 14px;
    text-align: center;
  }

  .choice {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 11px 14px;
    border: 1px solid var(--separator);
    border-radius: 14px;
    background: var(--bg-card);
    color: var(--label);
    font-size: 14px;
    text-align: left;
  }

  .choice strong {
    overflow-wrap: anywhere;
    font-size: 16px;
    font-weight: 650;
  }

  .choice span {
    color: var(--label-2);
  }

  .askai {
    margin-top: 12px;
    padding: 8px 14px;
    border: 0;
    background: none;
    color: var(--accent-text);
    font-size: 14px;
    font-weight: 600;
  }

  .asked {
    margin: 16px 0 0;
    color: var(--label-2);
    font-size: 15px;
    line-height: 1.4;
    text-align: center;
    text-wrap: balance;
  }

  .problem {
    margin: 16px 0 0;
    color: var(--status-failed);
    font-size: 15px;
    text-align: center;
  }
</style>
