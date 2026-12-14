<script lang="ts" module>
  /** De kaarten die met dit venster ingesteld worden. */
  export type SetupKind = "train" | "bus" | "route" | "savings" | "feed";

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
  import { DEFAULT_TRANSFER, parseRoute } from "./route.ts";
  import type { StartExtras } from "./types.ts";

  // Een venster voor de kaarten die iets moeten weten voor ze iets tonen: twee stations,
  // een halte, een route, een spaardoel of de link van een feed. Een venster in plaats van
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
    /** Zoekt haltes (kaarten Bus en Route). Geeft de gevonden haltes of een foutzin. */
    onsearch?: (query: string) => Promise<{ stops: StopChoice[]; problem: string | null }>;
  } = $props();

  type Field = {
    name: string;
    label: string;
    placeholder: string;
    money?: boolean;
    hint?: string;
    /** Een halte van De Lijn: zoeken en kiezen. De keuze staat in `<name>Stop` en `<name>Name`. */
    stop?: boolean;
    /** Een keuze uit een paar mogelijkheden in plaats van vrije tekst. */
    options?: { value: string; label: string }[];
  };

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
        { name: "query", label: "Halte", placeholder: "Bv. Leuven Station", hint: "Een naam, of het nummer van het bordje aan de halte.", stop: true },
        { name: "to", label: "Richting", placeholder: "Leeg = alle bussen", hint: "Alleen bussen met dit woord in hun bestemming, bv. Station." },
      ],
    },
    route: {
      title: "Route",
      intro: "Bus en trein samen, voor een vaste rit zoals naar huis. Live van De Lijn en iRail. Alleen de haltes en stations gaan naar buiten.",
      fields: [
        {
          name: "order",
          label: "Eerst",
          placeholder: "",
          options: [
            { value: "bus-train", label: "De bus, dan de trein" },
            { value: "train-bus", label: "De trein, dan de bus" },
          ],
        },
        { name: "busFrom", label: "Bus van", placeholder: "Bv. Campus Noord", stop: true },
        { name: "busTo", label: "Bus tot", placeholder: "Bv. Leuven Station perron 2", stop: true },
        { name: "trainFrom", label: "Trein van", placeholder: "Bv. Leuven" },
        { name: "trainTo", label: "Trein naar", placeholder: "Bv. Hasselt" },
        { name: "transfer", label: "Overstap min", placeholder: String(DEFAULT_TRANSFER), money: true },
        {
          name: "ride",
          label: "Busrit min",
          placeholder: "Leeg = De Lijn weet het",
          money: true,
          hint: "Alleen nodig als de bus aan die halte eindigt: daar geeft De Lijn geen aankomst.",
        },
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
      return { query: saved?.name ?? "", queryStop: saved?.stop ?? "", queryName: saved?.name ?? "", to: saved?.to ?? "" };
    }
    if (kind === "route") {
      // Een nieuwe route begint met wat de kaarten Trein en Bus al weten.
      const route = parseRoute(extras?.route ?? null);
      const stations = parseStations(extras?.train ?? null);
      const bus = parseBusStop(extras?.bus ?? null);
      const from = route?.busFrom ?? (bus ? { stop: bus.stop, name: bus.name } : null);
      return {
        order: route?.order ?? "bus-train",
        busFrom: from?.name ?? "",
        busFromStop: from?.stop ?? "",
        busFromName: from?.name ?? "",
        busTo: route?.busTo.name ?? "",
        busToStop: route?.busTo.stop ?? "",
        busToName: route?.busTo.name ?? "",
        trainFrom: route?.trainFrom ?? stations?.from ?? "",
        trainTo: route?.trainTo ?? stations?.to ?? "",
        transfer: String(route?.transfer ?? DEFAULT_TRANSFER),
        ride: route?.ride === null || route?.ride === undefined ? "" : String(route.ride),
      };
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

  // Haltes: eerst zoeken. Een treffer wordt meteen gekozen, bij meer kiest de gebruiker uit een lijst.
  let choices = $state<Record<string, StopChoice[]>>({});
  const stopFields = $derived(setup.fields.filter((field) => field.stop));
  /** Er is nog een halte die gezocht moet worden: dan zoekt de knop eerst. */
  const searching = $derived(stopFields.some((field) => !values[`${field.name}Stop`]));

  function pick(field: string, choice: StopChoice) {
    values[`${field}Stop`] = choice.stop;
    values[`${field}Name`] = choice.name;
    values[field] = choice.name;
    choices = { ...choices, [field]: [] };
  }

  /** Zoekt de getypte halte van een veld. Geeft true als er een halte gekozen is. */
  async function findStop(field: Field): Promise<boolean> {
    const query = values[field.name]?.trim() ?? "";
    if (/^\d{5,6}$/.test(query)) {
      pick(field.name, { stop: query, name: `Halte ${query}`, town: "" });
      return true;
    }
    if (!query) {
      problem = `Vul "${field.label}" in.`;
      return false;
    }
    if (!onsearch) return false;
    const found = await onsearch(query);
    problem = found.problem ?? (found.stops.length === 0 ? `Geen halte gevonden voor "${query}". Probeer een ander woord.` : null);
    if (found.stops.length === 1) pick(field.name, found.stops[0]);
    else choices = { ...choices, [field.name]: found.stops };
    return found.stops.length === 1;
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    saving = true;
    problem = null;
    // Elke halte die nog niet gekozen is: zoeken. Een lijst om uit te kiezen houdt het venster open.
    let ready = true;
    for (const field of stopFields) {
      if (!values[`${field.name}Stop`] && !(await findStop(field))) ready = false;
      if (problem) break;
    }
    if (!ready || problem) {
      saving = false;
      return;
    }
    problem = await onsave(values);
    saving = false;
    if (problem === null) onclose();
  }

  // Wie de naam van een halte aanpast, moet opnieuw zoeken.
  function typed(name: string) {
    touched = true;
    if (stopFields.some((field) => field.name === name)) {
      values[`${name}Stop`] = "";
      choices = { ...choices, [name]: [] };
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
      {#if field.options}
        <select class="input" name={field.name} bind:value={values[field.name]}>
          {#each field.options as option (option.value)}<option value={option.value}>{option.label}</option>{/each}
        </select>
      {:else}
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
      {/if}
    </label>
    {#if field.hint}<p class="hint">{field.hint}</p>{/if}
    {#if (choices[field.name] ?? []).length > 0}
      <div class="choices" role="listbox" aria-label="Kies de halte voor {field.label}">
        {#each choices[field.name] as choice (choice.stop)}
          <button type="button" class="choice" role="option" aria-selected="false" onclick={() => pick(field.name, choice)}>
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
      {saving ? "Bezig..." : searching ? "Zoeken" : "Bewaren"}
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
