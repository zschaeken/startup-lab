<script lang="ts" module>
  /** De kaarten die met dit venster ingesteld worden. */
  export type SetupKind = "train" | "github" | "savings" | "feed";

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
  import type { StartExtras } from "./types.ts";

  // Een venster voor de kaarten die iets moeten weten voor ze iets tonen: twee stations,
  // een GitHub-project, een spaardoel of de link van een feed. Een venster in plaats van
  // velden in de kaart zelf: zo werkt het ook als de kaart klein is.
  let {
    kind,
    extras,
    onclose,
    onsave,
  }: {
    kind: SetupKind;
    extras: StartExtras | null;
    onclose: () => void;
    /** Bewaart. Geeft een foutzin terug als het niet lukte: dan blijft het venster open. */
    onsave: (values: SetupValues) => Promise<string | null>;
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
    github: {
      title: "GitHub-project",
      intro: "Een publiek project: de laatste commit, open issues en pull requests. Een privé-project kan (nog) niet.",
      fields: [{ name: "repo", label: "Project", placeholder: "eigenaar/naam of de link" }],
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
    if (kind === "github") return { repo: extras?.github ?? "" };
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

  async function save(event: SubmitEvent) {
    event.preventDefault();
    saving = true;
    problem = await onsave(values);
    saving = false;
    if (problem === null) onclose();
  }
</script>

<div class="dialog-backdrop" role="presentation" in:fade|global out:fade|global={{ duration: FAST }} onclick={() => !touched && onclose()}></div>

<form
  class="dialog"
  aria-label={setup.title}
  in:pop|global
  out:pop|global={{ duration: FAST }}
  use:modal={onclose}
  oninput={() => (touched = true)}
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
        inputmode={field.money ? "decimal" : undefined}
        bind:value={values[field.name]}
        placeholder={field.placeholder}
        spellcheck="false"
        autocomplete="off"
        autofocus={index === 0}
      />
    </label>
    {#if field.hint}<p class="hint">{field.hint}</p>{/if}
  {/each}

  {#if problem}<p class="problem">{problem}</p>{/if}

  <footer class="dialog-foot">
    <span class="grow"></span>
    <button type="button" class="btn" onclick={onclose}>Annuleren</button>
    <button type="submit" class="btn primary" disabled={saving}>{saving ? "Bezig..." : "Bewaren"}</button>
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

  .problem {
    margin: 0;
    color: var(--status-failed);
    font-size: 12px;
  }
</style>
