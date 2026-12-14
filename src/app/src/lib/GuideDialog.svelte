<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import Icon from "./Icon.svelte";
  import { modal } from "./modal.ts";
  import { FAST, fade, pop } from "./motion.ts";
  import { APP_NAME } from "./brand.ts";
  import { sentence } from "./format.ts";
  import { GUIDES, GUIDE_CHOICES, LINK_HINTS, guideChoice, type GuideId } from "./guide.ts";
  import type { FeedKind, FeedRow } from "./types.ts";

  let {
    kind,
    feed = null,
    progress = null,
    onclose,
    ondone,
    onskip = null,
  }: {
    /** Leeg = eerst kiezen welke soort agenda ("Agenda toevoegen"). */
    kind: FeedKind | null;
    /** Gezet = de link van een bestaande agenda vervangen ("Hoe vind ik deze link?"). */
    feed?: FeedRow | null;
    /** Bij het welkomstscherm: "Agenda 1 van 2". */
    progress?: string | null;
    onclose: () => void;
    ondone: () => void;
    /** Alleen bij het welkomstscherm: deze agenda overslaan en naar de volgende. */
    onskip?: (() => void) | null;
  } = $props();

  // Svelte waarschuwt dat de prop later kan veranderen. Hier is dat net de bedoeling:
  // de prop is alleen de startkeuze, daarna kiest de gebruiker zelf in dit venster.
  // svelte-ignore state_referenced_locally
  let chosen = $state<GuideId | null>(kind);
  let stepIndex = $state(0);
  let url = $state("");
  let name = $state("");
  let saving = $state(false);
  let problem = $state<string | null>(null);

  const steps = $derived(chosen ? GUIDES[chosen] : []);
  const step = $derived(steps[stepIndex]);
  const isLast = $derived(stepIndex === steps.length - 1);
  const title = $derived.by(() => {
    if (!chosen) return "Agenda toevoegen";
    if (feed) return `Link van ${feed.name}`;
    return `${guideChoice(chosen).label} koppelen`;
  });
  // Google en iCloud zijn voor de app een gewone "andere" agenda.
  const feedKind = $derived<FeedKind | null>(chosen ? guideChoice(chosen).kind : null);

  function choose(next: GuideId) {
    chosen = next;
    name = guideChoice(next).name;
    stepIndex = 0;
    problem = null;
  }

  // Terug vanaf de eerste stap gaat naar de keuze, maar alleen als die er was.
  function back() {
    problem = null;
    if (stepIndex > 0) stepIndex -= 1;
    else if (kind === null) chosen = null;
  }

  const canGoBack = $derived(chosen !== null && (stepIndex > 0 || kind === null));

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (!chosen) return;
    if (!isLast) {
      stepIndex += 1;
      return;
    }
    saving = true;
    try {
      if (feed) {
        await invoke("update_feed", { id: feed.id, name: feed.name, url });
      } else {
        await invoke("add_feed", { name, kind: feedKind, url });
      }
      problem = null;
      ondone();
    } catch (err) {
      problem = sentence(err);
    } finally {
      saving = false;
    }
  }

  function openPage(target: string) {
    openUrl(target).catch((err) => (problem = sentence(err)));
  }

  // Wie al iets typte, sluit het venster niet meer per ongeluk met een klik ernaast.
  let touched = false;
</script>

<div class="dialog-backdrop" role="presentation" in:fade|global out:fade|global={{ duration: FAST }} onclick={() => !touched && onclose()}></div>

<form
  class="dialog"
  in:pop|global
  out:pop|global={{ duration: FAST }}
  class:wide={chosen !== null && step?.image}
  use:modal={onclose}
  oninput={() => (touched = true)}
  onsubmit={save}
  aria-label={title}
>
  <header class="dialog-head">
    <div>
      <h2>{title}</h2>
      {#if chosen && steps.length > 1}
        <p class="subtitle">
          {#if progress}{progress} · {/if}Stap {stepIndex + 1} van {steps.length}
        </p>
      {:else if progress}
        <p class="subtitle">{progress}</p>
      {/if}
    </div>
    <button type="button" class="close-btn" aria-label="Sluiten" onclick={onclose}><Icon name="close" size={14} /></button>
  </header>

  {#if !chosen}
    <p class="text">Welke agenda wil je koppelen? Daarna toont {APP_NAME} stap voor stap waar je de link vindt.</p>
    <div class="options">
      {#each GUIDE_CHOICES as info (info.id)}
        <button type="button" class="option" onclick={() => choose(info.id)}>
          <span class="tile" data-color={info.color}><Icon name={info.icon} size={17} /></span>
          <span class="option-text">
            <strong>{info.label}</strong>
            <span>{info.description}</span>
          </span>
          <Icon name="chevronRight" size={14} />
        </button>
      {/each}
    </div>
    <footer class="dialog-foot">
      <span class="grow"></span>
      <button type="button" class="btn" onclick={onclose}>Annuleren</button>
    </footer>
  {:else if step}
    {#if step.image}
      <div class="shot">
        <img src={step.image} alt="Voorbeeld: {step.title}" />
        {#each step.highlights as [left, top, width, height], index (index)}
          <span class="mark" style="left: {left}%; top: {top}%; width: {width}%; height: {height}%"></span>
        {/each}
      </div>
    {/if}

    <div class="step">
      {#if steps.length > 1}<span class="number">{stepIndex + 1}</span>{/if}
      <div>
        <h3>{step.title}</h3>
        <p class="text">{step.text}</p>
      </div>
    </div>

    {#if step.button}
      {@const target = step.button.url}
      <button type="button" class="btn open" onclick={() => openPage(target)}>
        {step.button.label}
        <Icon name="arrowUpRight" size={13} />
      </button>
    {/if}

    {#if isLast}
      {#if feedKind === "other" && !feed}
        <label class="form-row">
          <span class="form-label">Naam</span>
          <input class="input" bind:value={name} maxlength="40" placeholder="Bv. Voetbalclub" />
        </label>
      {/if}
      <label class="form-row">
        <span class="form-label">Link</span>
        <!-- svelte-ignore a11y_autofocus -->
        <input class="input" bind:value={url} required placeholder="https://..." spellcheck="false" autocomplete="off" autofocus />
      </label>
      <p class="hint">{LINK_HINTS[chosen]}</p>
      <p class="hint">
        <Icon name="lock" size={13} />
        <span>Je link blijft op deze computer. Deel hem met niemand: wie hem heeft, kan je agenda lezen.</span>
      </p>
    {/if}

    {#if problem}<p class="problem">{problem}</p>{/if}

    <footer class="dialog-foot">
      {#if onskip}
        <button type="button" class="text-btn" onclick={onskip}>Overslaan</button>
      {/if}
      <span class="grow"></span>
      {#if canGoBack}
        <button type="button" class="btn" onclick={back}>Terug</button>
      {:else}
        <button type="button" class="btn" onclick={onclose}>Annuleren</button>
      {/if}
      <button type="submit" class="btn primary" disabled={saving}>
        {#if !isLast}Volgende{:else if saving}Bezig...{:else if feed}Bewaren{:else}Koppelen{/if}
      </button>
    </footer>
  {/if}
</form>

<style>
  /* Het venster zelf, de velden en de knoppen komen uit theme.css.
     Met een schermafbeelding breder, zodat de tekst op de afbeelding leesbaar blijft. */
  .dialog.wide {
    width: 600px;
  }

  .subtitle {
    margin: 2px 0 0;
    font-size: 12px;
    color: var(--label-2);
  }

  .text {
    margin: 0;
    line-height: 1.45;
  }

  .options {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .option {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 12px;
    border: 1px solid var(--separator);
    border-radius: 10px;
    background: none;
    color: var(--label-2);
    text-align: left;
  }

  .option:hover {
    background: var(--bg-window);
  }

  .option-text {
    display: flex;
    flex-direction: column;
    flex: 1;
    gap: 2px;
    font-size: 12px;
  }

  .option-text strong {
    font-size: 13px;
    color: var(--label);
  }

  .tile {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    flex-shrink: 0;
    border-radius: 8px;
    background: var(--solid);
    color: #fff;
    font-weight: 700;
  }

  /* Niet krimpen in een laag venster: anders wordt de afbeelding afgesneden en schuiven de
     kaders (in procent van dit vak) naar de verkeerde knop. Het venster scrolt dan zelf. */
  .shot {
    position: relative;
    flex-shrink: 0;
    overflow: hidden;
    border: 1px solid var(--separator);
    border-radius: 10px;
  }

  .shot img {
    display: block;
    width: 100%;
  }

  /* Amber kader, dezelfde kleur als in Figma. */
  .mark {
    position: absolute;
    box-sizing: border-box;
    border: 2px solid #ffb020;
    border-radius: 6px;
    background: rgb(255 176 32 / 0.12);
  }

  .step {
    display: flex;
    gap: 10px;
  }

  .number {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    flex-shrink: 0;
    border-radius: 50%;
    background: var(--accent);
    color: #fff;
    font-size: 12px;
    font-weight: 700;
  }

  h3 {
    margin: 1px 0 4px;
    font-size: 14px;
    font-weight: 600;
  }

  .open {
    display: flex;
    align-items: center;
    gap: 6px;
    align-self: flex-start;
    color: var(--accent-text);
    font-weight: 600;
  }

  .hint {
    display: flex;
    gap: 6px;
    margin: 0;
    font-size: 12px;
    color: var(--label-2);
  }

  /* Het slotje staat op de eerste regel, ook als de tekst over twee regels loopt. */
  .hint :global(svg) {
    flex-shrink: 0;
    margin-top: 2px;
  }

</style>
