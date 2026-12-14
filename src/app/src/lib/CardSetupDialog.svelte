<script lang="ts" module>
  /** De kaarten die met dit venster ingesteld worden. */
  export type SetupKind = "train" | "bus" | "savings" | "feed";

  /** Wat de gebruiker invulde, per veld. Altijd tekst: bedragen mogen een komma hebben. */
  export type SetupValues = Record<string, string>;
</script>

<script lang="ts">
  import Icon from "./Icon.svelte";
  import { untrack } from "svelte";
  import { modal } from "./modal.ts";
  import { FAST, fade, pop } from "./motion.ts";
  import { parseSavings, parseWage } from "./cards.ts";
  import { parseStations } from "./train.ts";
  import { parseBusStop, type StopChoice } from "./bus.ts";
  import type { StartExtras } from "./types.ts";

  // Een venster voor de kaarten die iets moeten weten voor ze iets tonen: twee stations,
  // een halte, een spaardoel of de link van een feed. Een venster in plaats van
  // velden in de kaart zelf: zo werkt het ook als de kaart klein is.
  let {
    kind,
    extras,
    onclose,
    onsave,
    onsearch,
  }: {
    kind: SetupKind;
    extras: StartExtras | null;
    onclose: () => void;
    /** Bewaart. Geeft een foutzin terug als het niet lukte: dan blijft het venster open. */
    onsave: (values: SetupValues) => Promise<string | null>;
    /** Zoekt haltes (kaart Bus). Geeft de gevonden haltes of een foutzin. */
    onsearch?: (query: string) => Promise<{ stops: StopChoice[]; problem: string | null }>;
  } = $props();

  type Field = { name: string; label: string; placeholder: string; money?: boolean; hint?: string };

  const SETUP: Record<SetupKind, { title: string; intro: string; fields: Field[] }> = {
    train: {
      title: "Trein naar huis",
      intro: "De kaart toont de volgende treinen na je laatste les, met vertraging. Alleen de namen van de stations gaan naar iRail.",
      fields: [
        { name: "from", label: "Van", placeholder: "Bv. Leuven" },
        { name: "to", label: "Naar", placeholder: "Bv. Hasselt" },
      ],
    },
    bus: {
      title: "Bus",
      intro: "De volgende bussen aan je halte, live van De Lijn. Alleen de naam of het nummer van de halte gaat naar buiten, via de server van Onefold.",
      fields: [
        { name: "query", label: "Halte", placeholder: "Bv. Leuven Station", hint: "Een naam, of het nummer van het bordje aan de halte." },
        { name: "to", label: "Richting", placeholder: "Leeg = alle bussen", hint: "Alleen bussen met dit woord in hun bestemming, bv. Station." },
      ],
    },
    savings: {
      title: "Spaardoel",
      intro: "Hoeveel je nog moet werken voor iets dat je wil kopen. Je uurloon staat ook bij Werkuren.",
      fields: [
        { name: "name", label: "Waarvoor", placeholder: "Bv. Nieuwe fiets" },
        { name: "goal", label: "Bedrag €", placeholder: "400", money: true },
        { name: "saved", label: "Al gespaard €", placeholder: "0", money: true },
        { name: "wage", label: "Uurloon €", placeholder: "Bv. 14,50", money: true },
      ],
    },
    feed: {
      title: "Eigen feed",
      intro: "Volg een blog, een club of een site met een RSS- of Atom-feed. De link blijft op deze computer.",
      fields: [
        { name: "url", label: "Link", placeholder: "https://...", hint: "Zoek op de site naar RSS, of plak gewoon de link van de site." },
        { name: "name", label: "Naam", placeholder: "Leeg = de naam van de site" },
      ],
    },
  };

  const setup = $derived(SETUP[kind]);

  /** Wat er al bewaard is, zodat "aanpassen" niet met lege velden begint. */
  function start(): SetupValues {
    if (kind === "train") {
      const stations = parseStations(extras?.train ?? null);
      return { from: stations?.from ?? "", to: stations?.to ?? "" };
    }
    if (kind === "bus") {
      const saved = parseBusStop(extras?.bus ?? null);
      return { query: saved?.name ?? "", stop: saved?.stop ?? "", name: saved?.name ?? "", to: saved?.to ?? "" };
    }
    if (kind === "savings") {
      const savings = parseSavings(extras?.savings ?? null);
      const wage = parseWage(extras?.hours ?? null);
      return {
        name: savings.name,
        goal: savings.goal ? String(savings.goal) : "",
        saved: savings.saved ? String(savings.saved) : "",
        wage: wage ? String(wage) : "",
      };
    }
    return { url: "", name: "" };
  }

  let values = $state<SetupValues>(untrack(start));
  let saving = $state(false);
  let problem = $state<string | null>(null);
  let touched = false;

  // Bus: eerst de halte zoeken. Een treffer wordt meteen gekozen, bij meer kiest de gebruiker.
  let choices = $state<StopChoice[]>([]);

  function pick(choice: StopChoice) {
    values.stop = choice.stop;
    values.name = choice.name;
    values.query = choice.name;
    choices = [];
  }

  /** Zoekt de getypte halte. Geeft true als er een halte gekozen is. */
  async function findStop(): Promise<boolean> {
    const query = values.query?.trim() ?? "";
    if (/^\d{5,6}$/.test(query)) {
      pick({ stop: query, name: `Halte ${query}`, town: "" });
      return true;
    }
    if (!onsearch) return false;
    const found = await onsearch(query);
    problem = found.problem ?? (found.stops.length === 0 ? "Geen halte gevonden. Probeer een ander woord." : null);
    if (found.stops.length === 1) pick(found.stops[0]);
    else choices = found.stops;
    return found.stops.length === 1;
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    saving = true;
    problem = null;
    if (kind === "bus" && !values.stop && !(await findStop())) {
      saving = false;
      return;
    }
    problem = await onsave(values);
    saving = false;
    if (problem === null) onclose();
  }

  // Wie de naam van de halte aanpast, moet opnieuw zoeken.
  function typed(name: string) {
    touched = true;
    if (kind === "bus" && name === "query") {
      values.stop = "";
      choices = [];
    }
  }
</script>

<div class="dialog-backdrop" role="presentation" in:fade|global out:fade|global={{ duration: FAST }} onclick={() => !touched && onclose()}></div>

<form
  class="dialog"
  aria-label={setup.title}
  in:pop|global
  out:pop|global={{ duration: FAST }}
  use:modal={onclose}
  oninput={(event) => typed((event.target as HTMLInputElement).name)}
  onsubmit={save}
>
  <header class="dialog-head">
    <h2>{setup.title}</h2>
    <button type="button" class="close-btn" aria-label="Sluiten" onclick={onclose}><Icon name="close" size={14} /></button>
  </header>

  <p class="intro">{setup.intro}</p>

  {#each setup.fields as field, index (field.name)}
    <label class="form-row">
      <span class="form-label">{field.label}</span>
      <!-- svelte-ignore a11y_autofocus -->
      <input
        class="input"
        name={field.name}
        inputmode={field.money ? "decimal" : undefined}
        bind:value={values[field.name]}
        placeholder={field.placeholder}
        spellcheck="false"
        autocomplete="off"
        autofocus={index === 0}
      />
    </label>
    {#if field.hint}<p class="hint">{field.hint}</p>{/if}
    {#if field.name === "query" && choices.length > 0}
      <div class="choices" role="listbox" aria-label="Kies je halte">
        {#each choices as choice (choice.stop)}
          <button type="button" class="choice" role="option" aria-selected="false" onclick={() => pick(choice)}>
            <span>{choice.name}</span>
            <span class="quiet">{choice.town ? `${choice.town} · ` : ""}{choice.stop}</span>
          </button>
        {/each}
      </div>
    {/if}
  {/each}

  {#if problem}<p class="problem">{problem}</p>{/if}

  <footer class="dialog-foot">
    <span class="grow"></span>
    <button type="button" class="btn" onclick={onclose}>Annuleren</button>
    <button type="submit" class="btn primary" disabled={saving}>
      {saving ? "Bezig..." : kind === "bus" && !values.stop ? "Zoeken" : "Bewaren"}
    </button>
  </footer>
</form>

<style>
  .intro {
    margin: 0;
    color: var(--label-2);
    font-size: 12px;
    line-height: 1.45;
  }

  .hint {
    margin: -4px 0 0;
    color: var(--label-2);
    font-size: 11px;
  }

  .choices {
    display: flex;
    flex-direction: column;
    max-height: 220px;
    overflow-y: auto;
    border: 1px solid var(--separator);
    border-radius: 8px;
  }

  .choice {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    padding: 7px 10px;
    border: none;
    background: none;
    color: inherit;
    font-size: 12.5px;
    text-align: left;
  }

  .choice + .choice {
    border-top: 1px solid var(--separator);
  }

  .choice:hover,
  .choice:focus-visible {
    background: var(--bg-control);
  }

  .quiet {
    color: var(--label-2);
    white-space: nowrap;
  }

  .problem {
    margin: 0;
    color: var(--status-failed);
    font-size: 12px;
  }
</style>
