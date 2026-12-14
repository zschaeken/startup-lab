<script lang="ts" module>
  /** De kaarten die met dit venster ingesteld worden. */
  export type SetupKind = "travel" | "savings" | "feed";

  /** Wat de gebruiker invulde, per veld. Altijd tekst: bedragen mogen een komma hebben. */
  export type SetupValues = Record<string, string>;
</script>

<script lang="ts">
  import Icon from "./Icon.svelte";
  import { untrack } from "svelte";
  import { modal } from "./modal.ts";
  import { FAST, fade, pop } from "./motion.ts";
  import { parseSavings, parseWage } from "./cards.ts";
  import { parseTravel, placeFromJson, placeJson, type Place } from "./travel.ts";
  import type { StartExtras } from "./types.ts";

  // Een venster voor de kaarten die iets moeten weten voor ze iets tonen: een reis (van en
  // naar), een spaardoel of de link van een feed. Een venster in plaats van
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
    /** Zoekt plaatsen (kaart Openbaar vervoer). Geeft de gevonden plaatsen of een foutzin. */
    onsearch?: (query: string) => Promise<{ places: Place[]; problem: string | null }>;
  } = $props();

  type Field = {
    name: string;
    label: string;
    placeholder: string;
    money?: boolean;
    hint?: string;
    /** Een plaats (halte, station, adres): zoeken en kiezen. De keuze staat als JSON in `<name>Place`. */
    place?: boolean;
  };

  const SETUP: Record<SetupKind, { title: string; intro: string; fields: Field[] }> = {
    travel: {
      title: "Openbaar vervoer",
      intro: "Van waar naar waar? De app zoekt zelf de snelste weg met bus, tram, metro en trein, live waar het kan. Alleen de twee plaatsen gaan naar buiten, via de server van Onefold naar de routeplanner Transitous.",
      fields: [
        { name: "from", label: "Van", placeholder: "Bv. Campus Gasthuisberg", hint: "Een halte, een station of een adres.", place: true },
        { name: "to", label: "Naar", placeholder: "Bv. Hasselt station of je straat", place: true },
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
    if (kind === "travel") {
      const travel = parseTravel(extras?.travel ?? null);
      return {
        from: travel?.from.name ?? "",
        fromPlace: travel ? placeJson(travel.from) : "",
        to: travel?.to.name ?? "",
        toPlace: travel ? placeJson(travel.to) : "",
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

  // Plaatsen: eerst zoeken. Een treffer wordt meteen gekozen, bij meer kiest de gebruiker uit een lijst.
  let choices = $state<Record<string, Place[]>>({});
  const placeFields = $derived(setup.fields.filter((field) => field.place));
  /** Er is nog een plaats die gezocht moet worden: dan zoekt de knop eerst. */
  const searching = $derived(placeFields.some((field) => !values[`${field.name}Place`]));

  function pick(field: string, choice: Place) {
    values[`${field}Place`] = placeJson(choice);
    values[field] = choice.name;
    choices = { ...choices, [field]: [] };
  }

  /** Zoekt de getypte plaats van een veld. Geeft true als er een plaats gekozen is. */
  async function findPlace(field: Field): Promise<boolean> {
    const query = values[field.name]?.trim() ?? "";
    if (!query) {
      problem = `Vul "${field.label}" in.`;
      return false;
    }
    if (!onsearch) return false;
    const found = await onsearch(query);
    problem = found.problem ?? (found.places.length === 0 ? `Niets gevonden voor "${query}". Probeer een ander woord of de gemeente erbij.` : null);
    if (found.places.length === 1) pick(field.name, found.places[0]);
    else choices = { ...choices, [field.name]: found.places };
    return found.places.length === 1;
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    saving = true;
    problem = null;
    // Elke plaats die nog niet gekozen is: zoeken. Een lijst om uit te kiezen houdt het venster open.
    let ready = true;
    for (const field of placeFields) {
      if (!placeFromJson(values[`${field.name}Place`]) && !(await findPlace(field))) ready = false;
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

  // Wie de naam van een plaats aanpast, moet opnieuw zoeken.
  function typed(name: string) {
    touched = true;
    if (placeFields.some((field) => field.name === name)) {
      values[`${name}Place`] = "";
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
    {#if (choices[field.name] ?? []).length > 0}
      <div class="choices" role="listbox" aria-label="Kies de plaats voor {field.label}">
        {#each choices[field.name] as choice, at (at)}
          <button type="button" class="choice" role="option" aria-selected="false" onclick={() => pick(field.name, choice)}>
            <span>{choice.name}</span>
            <span class="quiet">{choice.town ? `${choice.town} · ` : ""}{choice.kind}</span>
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
