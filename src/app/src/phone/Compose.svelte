<script lang="ts">
  import { hasWhen, parseQuickAdd, type QuickAdd, type QuickTemplate } from "../lib/quickadd.ts";
  import { dateText, parseDate } from "../lib/format.ts";

  // Het invoerveld onderaan. Typen of dicteren (de microfoon van het toetsenbord) en dan Verder.
  // Hier gaat nog niets de gsm uit: Verder opent alleen het blad om na te kijken.
  let {
    text = $bindable(),
    today,
    templates,
    onready,
  }: {
    text: string;
    today: string;
    templates: QuickTemplate[];
    onready: (quick: QuickAdd, text: string) => void;
  } = $props();

  let problem = $state<string | null>(null);
  // Geen dag en geen uur ("movie"): eerst vragen wanneer, nooit raden.
  let askWhen = $state(false);
  let otherDay = $state("");

  function next() {
    const typed = text.trim();
    if (!typed) return;
    askWhen = false;
    const quick = parseQuickAdd(typed, today, templates);
    if (quick?.problem) {
      problem = quick.problem;
      return;
    }
    if (quick) {
      problem = null;
      onready(quick, typed);
      return;
    }
    if (hasWhen(typed, today)) {
      problem = 'Typ ook wat je doet, bv. "werk za 9-17".';
      return;
    }
    problem = null;
    askWhen = true;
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
    onready({ ...quick, date }, typed);
  }

  function tomorrow(): string {
    const day = parseDate(today);
    day.setDate(day.getDate() + 1);
    return dateText(day);
  }
</script>

<div class="compose">
  {#if askWhen}
    <div class="when" role="group" aria-label="Wanneer?">
      <span>Wanneer?</span>
      <button class="chip" onclick={() => pickDay(today)}>Vandaag</button>
      <button class="chip" onclick={() => pickDay(tomorrow())}>Morgen</button>
      <label class="chip pick">
        Kies een dag
        <input type="date" min={today} bind:value={otherDay} onchange={() => pickDay(otherDay)} />
      </label>
    </div>
  {/if}
  {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
  <form
    onsubmit={(event) => {
      event.preventDefault();
      next();
    }}
  >
    <textarea
      bind:value={text}
      rows="2"
      maxlength="300"
      enterkeyhint="send"
      placeholder="Wat wil je toevoegen?"
      aria-label="Wat wil je toevoegen?"
      oninput={() => {
        problem = null;
        askWhen = false;
      }}
      onkeydown={(event) => {
        if (event.key === "Enter" && !event.shiftKey) {
          event.preventDefault();
          next();
        }
      }}
    ></textarea>
    <button class="send" type="submit" aria-label="Verder" disabled={!text.trim()}>
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
    </button>
  </form>
</div>

<style>
  .compose {
    position: sticky;
    bottom: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0 -16px;
    padding: 10px 16px calc(env(safe-area-inset-bottom) + 10px);
    background: var(--bg-window);
  }

  form {
    display: flex;
    align-items: flex-end;
    gap: 8px;
  }

  textarea {
    flex: 1;
    min-height: 48px;
    max-height: 140px;
    box-sizing: border-box;
    padding: 12px 14px;
    border: 1px solid var(--separator);
    border-radius: 22px;
    background: var(--bg-card);
    color: var(--label);
    font: inherit;
    /* 16 px: kleiner en iOS zoomt in zodra je in het veld tikt. */
    font-size: 16px;
    line-height: 1.35;
    resize: none;
  }

  textarea::placeholder {
    color: var(--placeholder);
  }

  .send {
    display: grid;
    flex: none;
    place-items: center;
    width: 48px;
    height: 48px;
    border: 0;
    border-radius: 50%;
    background: var(--accent);
    color: #fff;
  }

  .send:disabled {
    opacity: 0.4;
  }

  .send svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 2.2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .when {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    font-size: 15px;
    font-weight: 600;
  }

  .chip {
    position: relative;
    padding: 8px 14px;
    border: 0;
    border-radius: 18px;
    background: var(--bg-card);
    color: var(--accent-text);
    font-size: 15px;
    font-weight: 600;
  }

  .pick input {
    position: absolute;
    inset: 0;
    opacity: 0;
  }

  .problem {
    margin: 0;
    color: var(--status-failed);
    font-size: 14px;
  }
</style>
