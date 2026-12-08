<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import Icon from "./Icon.svelte";
  import { COLORS, COLOR_NAMES, KIND_LABELS } from "./format.ts";
  import type { ActivityKind, ColorName, Template } from "./types.ts";

  let {
    templates,
    onchange,
    onplan,
  }: {
    templates: Template[];
    onchange: () => Promise<void>;
    /** Meteen een activiteit van dit template inplannen. */
    onplan: (template: Template) => void;
  } = $props();

  const KINDS: ActivityKind[] = ["work", "training", "match", "free"];

  // Uitleg per soort, zodat je weet wat je kiest zonder te moeten proberen.
  const KIND_HINTS: Record<ActivityKind, string> = {
    work: "Vaste uren en pauze. Bij toevoegen kies je alleen de datum.",
    training: "Gewone uren en plaats. Bij toevoegen kan je elke week herhalen.",
    match: "Je club en thuisterrein. Bij toevoegen vul je de tegenstander en thuis of uit in.",
    free: "Al de rest met een vaste naam en plaats.",
  };

  let formOpen = $state(false);
  // Leeg = een nieuw template, anders het nummer van het template dat je aanpast.
  let editId = $state<number | null>(null);
  let kind = $state<ActivityKind>("work");
  let name = $state("");
  let location = $state("");
  let startTime = $state("");
  let endTime = $state("");
  let breakMinutes = $state(0);
  let color = $state<ColorName>("blue");
  let saving = $state(false);
  let formError = $state<string | null>(null);
  let actionError = $state<string | null>(null);
  // Verwijderen in twee klikken, zodat een misklik geen template wist.
  let confirmDelete = $state<number | null>(null);

  function openNew(nextKind: ActivityKind) {
    editId = null;
    kind = nextKind;
    name = "";
    location = "";
    startTime = "";
    endTime = "";
    breakMinutes = nextKind === "work" ? 30 : 0;
    // Een kleur die nog niet gebruikt is, zodat een nieuw template meteen opvalt.
    color = COLORS.find((option) => !templates.some((template) => template.color === option)) ?? "blue";
    formError = null;
    formOpen = true;
  }

  function openEdit(template: Template) {
    editId = template.id;
    kind = template.kind;
    name = template.name;
    location = template.location ?? "";
    startTime = template.start_time ?? "";
    endTime = template.end_time ?? "";
    breakMinutes = template.break_minutes;
    color = template.color;
    formError = null;
    formOpen = true;
  }

  function sentence(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1) + ".";
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving) return;
    saving = true;
    const input = {
      kind,
      name,
      location,
      start_time: startTime,
      end_time: endTime,
      break_minutes: kind === "work" ? Number(breakMinutes) || 0 : 0,
      color,
    };
    try {
      await invoke("save_template", { id: editId, input });
      formOpen = false;
      await onchange();
    } catch (err) {
      formError = sentence(String(err));
    } finally {
      saving = false;
    }
  }

  async function remove(id: number) {
    try {
      await invoke("delete_template", { id });
      actionError = null;
    } catch (err) {
      actionError = sentence(String(err));
    }
    confirmDelete = null;
    await onchange();
  }

  function hours(template: Template): string | null {
    if (!template.start_time || !template.end_time) return null;
    const pause = template.break_minutes > 0 ? ` · ${template.break_minutes} min pauze` : "";
    return `${template.start_time} - ${template.end_time}${pause}`;
  }
</script>

<div class="page">
  <header class="toolbar">
    <div>
      <h1>Templates</h1>
      <p class="subtitle">Wat vaak terugkomt: je job, je training, je matchen</p>
    </div>
    <button class="primary" onclick={() => openNew("work")}>Nieuw template</button>
  </header>

  {#if actionError}<p class="problem">{actionError}</p>{/if}

  {#if formOpen}
    <form class="form" onsubmit={save}>
      <div class="segmented" role="group" aria-label="Soort">
        {#each KINDS as option (option)}
          <button type="button" class:selected={kind === option} aria-pressed={kind === option} onclick={() => (kind = option)}>
            {KIND_LABELS[option]}
          </button>
        {/each}
      </div>
      <p class="hint">{KIND_HINTS[kind]}</p>

      <div class="row">
        <label class="field grow">
          <span class="label">{kind === "work" ? "Werkgever of job" : kind === "free" ? "Naam" : "Club of sport"}</span>
          <!-- svelte-ignore a11y_autofocus -->
          <input bind:value={name} maxlength="60" required autofocus placeholder={kind === "work" ? "Bv. Randstad Magazijn" : "Bv. Voetbal"} />
        </label>
        <label class="field grow">
          <span class="label">{kind === "match" ? "Thuisterrein" : "Locatie"}</span>
          <input bind:value={location} maxlength="120" placeholder="Optioneel" />
        </label>
      </div>

      <div class="row">
        <label class="field">
          <span class="label">{kind === "work" ? "Van" : "Gewoonlijk van"}</span>
          <input type="time" bind:value={startTime} required={kind === "work"} />
        </label>
        <label class="field">
          <span class="label">Tot</span>
          <input type="time" bind:value={endTime} required={kind === "work"} />
        </label>
        {#if kind === "work"}
          <label class="field">
            <span class="label">Pauze (min)</span>
            <input type="number" min="0" max="240" step="5" bind:value={breakMinutes} />
          </label>
        {/if}
      </div>

      <div class="field">
        <span class="label">Kleur in de agenda</span>
        <div class="swatches">
          {#each COLORS as option (option)}
            <button
              type="button"
              class="swatch"
              class:chosen={color === option}
              data-color={option}
              aria-label={COLOR_NAMES[option]}
              aria-pressed={color === option}
              title={COLOR_NAMES[option]}
              onclick={() => (color = option)}
            ></button>
          {/each}
        </div>
      </div>

      {#if editId !== null}
        <p class="hint">
          Toekomstige activiteiten met de oude naam of locatie gaan mee. Uren veranderen niet: een shift die je
          verzette, blijft verzet.
        </p>
      {/if}
      {#if formError}<p class="problem">{formError}</p>{/if}
      <div class="buttons">
        <button type="button" class="plain" onclick={() => (formOpen = false)}>Annuleren</button>
        <button type="submit" class="primary" disabled={saving}>{saving ? "Bewaren..." : "Bewaren"}</button>
      </div>
    </form>
  {/if}

  {#if templates.length === 0 && !formOpen}
    <div class="empty">
      <p>Maak een template voor wat vaak terugkomt. Daarna kies je in de agenda alleen nog de datum.</p>
      <div class="starters">
        <button class="plain" onclick={() => openNew("work")}>Studentenjob</button>
        <button class="plain" onclick={() => openNew("training")}>Training</button>
        <button class="plain" onclick={() => openNew("match")}>Match</button>
      </div>
    </div>
  {/if}

  <div class="grid">
    {#each templates as template (template.id)}
      <div class="card" data-color={template.color}>
        <button class="open" title="Aanpassen" onclick={() => openEdit(template)}>
          <span class="bar"></span>
          <span class="text">
            <span class="kind">{KIND_LABELS[template.kind]}</span>
            <span class="name">{template.name}</span>
            {#if hours(template)}<span class="meta">{hours(template)}</span>{/if}
            {#if template.location}<span class="meta">{template.location}</span>{/if}
          </span>
        </button>
        <div class="card-actions">
          {#if confirmDelete === template.id}
            <button class="danger" onclick={() => remove(template.id)}>Verwijderen?</button>
          {:else}
            <button
              class="icon-button"
              aria-label="Verwijderen"
              title="Verwijderen. Geplande activiteiten blijven staan."
              onclick={() => (confirmDelete = template.id)}
            >
              <Icon name="trash" size={14} />
            </button>
          {/if}
        </div>
        <button class="plan" onclick={() => onplan(template)}><Icon name="plus" size={13} /> Inplannen</button>
      </div>
    {/each}
  </div>
</div>

<style>
  .page {
    display: flex;
    flex-direction: column;
    gap: 18px;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  .toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  h1 {
    margin: 0;
    font-size: 28px;
    font-weight: 700;
  }

  .subtitle {
    margin: 2px 0 0;
    font-size: 12px;
    color: var(--label-2);
  }

  .form {
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-width: 620px;
    padding: 16px;
    border-radius: 14px;
    background: var(--bg-card);
  }

  .row {
    display: flex;
    gap: 12px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .grow {
    flex: 1;
  }

  .label {
    font-size: 12px;
    color: var(--label-2);
  }

  input {
    box-sizing: border-box;
    height: 30px;
    padding: 0 8px;
    border: 1px solid var(--separator);
    border-radius: 8px;
    background: var(--bg-window);
    color: var(--label);
  }

  .segmented {
    display: flex;
    align-self: flex-start;
    padding: 2px;
    border-radius: 8px;
    background: var(--bg-control);
  }

  .segmented button {
    min-width: 76px;
    height: 26px;
    border: none;
    border-radius: 6px;
    background: none;
    color: var(--label-2);
  }

  .segmented button.selected {
    background: var(--bg-card);
    color: var(--label);
    font-weight: 600;
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
  }

  .hint {
    margin: 0;
    font-size: 12px;
    color: var(--label-2);
  }

  .swatches {
    display: flex;
    gap: 6px;
  }

  .swatch {
    width: 24px;
    height: 24px;
    padding: 0;
    border: 2px solid transparent;
    border-radius: 50%;
    background: var(--solid);
    background-clip: content-box;
    box-sizing: border-box;
  }

  .swatch.chosen {
    border-color: var(--solid);
    padding: 2px;
  }

  .buttons {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .primary,
  .plain {
    height: 30px;
    padding: 0 14px;
    border: none;
    border-radius: 8px;
  }

  .primary {
    background: var(--accent);
    color: #fff;
    font-weight: 600;
  }

  .primary:disabled {
    opacity: 0.6;
  }

  .plain {
    background: var(--bg-control);
  }

  .problem {
    margin: 0;
    padding: 6px 10px;
    border-left: 3px solid var(--status-failed);
    border-radius: 4px;
    background: var(--bg-card);
  }

  .empty {
    display: flex;
    flex-direction: column;
    gap: 10px;
    max-width: 440px;
    color: var(--label-2);
  }

  .empty p {
    margin: 0;
  }

  .starters {
    display: flex;
    gap: 8px;
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
    gap: 12px;
  }

  .card {
    position: relative;
    display: flex;
    flex-direction: column;
    border-radius: 14px;
    background: var(--bg-card);
  }

  .open {
    display: flex;
    gap: 10px;
    flex: 1;
    padding: 14px 14px 8px;
    border: none;
    border-radius: 14px 14px 0 0;
    background: none;
    text-align: left;
  }

  .bar {
    width: 4px;
    flex-shrink: 0;
    border-radius: 2px;
    background: var(--solid);
  }

  .text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .kind {
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--text);
  }

  .name {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .meta {
    font-size: 12px;
    color: var(--label-2);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .plan {
    display: flex;
    align-items: center;
    gap: 4px;
    margin: 0 14px 12px 28px;
    align-self: flex-start;
    padding: 4px 8px;
    border: none;
    border-radius: 6px;
    background: var(--tint);
    color: var(--text);
    font-size: 12px;
    font-weight: 600;
  }

  /* Verwijderen verschijnt pas bij hover of toetsenbordfocus: de kaarten blijven rustig. */
  .card-actions {
    position: absolute;
    top: 8px;
    right: 8px;
    display: none;
  }

  .card:hover .card-actions,
  .card:focus-within .card-actions {
    display: flex;
  }

  .icon-button {
    display: flex;
    padding: 5px;
    border: none;
    border-radius: 6px;
    background: var(--bg-control);
    color: var(--label-2);
  }

  .danger {
    height: 24px;
    padding: 0 8px;
    border: none;
    border-radius: 6px;
    background: var(--status-failed);
    color: #fff;
    font-size: 12px;
    font-weight: 600;
  }
</style>
