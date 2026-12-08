<script lang="ts">
  import { openUrl } from "@tauri-apps/plugin-opener";
  import Icon from "./Icon.svelte";
  import { COLORS, COLOR_NAMES, durationText, longDay, parseDate } from "./format.ts";
  import type { ColorName, Selection } from "./types.ts";

  let {
    selection,
    onclose,
    oncolor,
  }: {
    selection: Selection;
    onclose: () => void;
    oncolor: (course: string, color: ColorName | null) => void;
  } = $props();

  const WIDTH = 320;
  const MARGIN = 12;

  let height = $state(0);
  const item = $derived(selection.item);

  // Liefst rechts van het blok; past dat niet, dan links. Verticaal altijd binnen het venster.
  const left = $derived.by(() => {
    const rect = selection.anchor;
    const right = rect.right + 10;
    if (right + WIDTH <= window.innerWidth - MARGIN) return right;
    return Math.max(MARGIN, rect.left - 10 - WIDTH);
  });
  const top = $derived(
    Math.max(MARGIN, Math.min(selection.anchor.top - 20, window.innerHeight - height - MARGIN)),
  );

  const when = $derived.by(() => {
    if (item.start_minute !== null && item.end_minute !== null) {
      return `${item.start_time} - ${item.end_time} · ${durationText(item.start_minute, item.end_minute)}`;
    }
    if (item.start_time) return `om ${item.start_time}`;
    return item.is_deadline ? "einde van de dag" : "hele dag";
  });

  // Canvas begint de beschrijving met de kop "Assignment content": die zegt niets extra.
  const description = $derived(item.description?.replace(/^\s*Assignment content\s*/i, "").trim() || null);

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Escape") onclose();
  }
</script>

<svelte:window {onkeydown} />

<!-- Klik naast de popover sluit hem. Het toetsenbord heeft Escape. -->
<div class="backdrop" role="presentation" onclick={onclose}></div>

<div
  class="popover"
  role="dialog"
  aria-label={item.title}
  data-color={item.color}
  style="left: {left}px; top: {top}px; width: {WIDTH}px"
  bind:clientHeight={height}
>
  <div class="head">
    <span class="bar"></span>
    <div class="titles">
      {#if item.course_name}<p class="course">{item.course_name}</p>{/if}
      <h2>{item.title}</h2>
    </div>
    <button class="close" aria-label="Sluiten" onclick={onclose}><Icon name="close" size={14} /></button>
  </div>

  <div class="when">
    <span class="when-label">
      {#if item.is_deadline}<Icon name="flag" size={11} /> Inleveren{:else}Wanneer{/if}
    </span>
    <strong>{longDay(parseDate(selection.date))}</strong>
    <span class="when-time">{when}</span>
  </div>

  {#if item.location}
    <div class="row"><span class="label">Locatie</span><span class="value">{item.location}</span></div>
  {/if}
  {#if description}
    <div class="description">{description}</div>
  {/if}
  {#if item.url}
    <button class="open" onclick={() => openUrl(item.url!)}>
      {item.kind === "canvas" ? "Open in Canvas" : "Link openen"}
      <Icon name="arrowUpRight" size={13} />
    </button>
  {/if}

  <div class="colors">
    <span class="label">Kleur</span>
    <div class="swatches">
      {#each COLORS as color (color)}
        <button
          class="swatch"
          class:chosen={color === item.color}
          data-color={color}
          aria-label={COLOR_NAMES[color]}
          aria-pressed={color === item.color}
          title={COLOR_NAMES[color]}
          onclick={() => oncolor(item.course, color)}
        ></button>
      {/each}
    </div>
    <p class="hint">
      Voor alle lessen en deadlines van {item.course}.
      <button class="link" onclick={() => oncolor(item.course, null)}>Standaardkleur</button>
    </p>
  </div>

  <p class="source">Bron: {item.source}</p>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 10;
  }

  .popover {
    position: fixed;
    z-index: 11;
    display: flex;
    flex-direction: column;
    gap: 12px;
    box-sizing: border-box;
    max-height: calc(100vh - 24px);
    overflow-y: auto;
    padding: 16px;
    border-radius: 14px;
    background: var(--bg-card);
    box-shadow: var(--shadow-popover);
  }

  .head {
    display: flex;
    gap: 10px;
  }

  .bar {
    width: 4px;
    flex-shrink: 0;
    border-radius: 2px;
    background: var(--solid);
  }

  .titles {
    flex: 1;
    min-width: 0;
  }

  /* In de popover altijd de volledige titel, ook als hij lang is. */
  h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  /* Het vak in de kleur van het vak: zo zie je meteen waar de opdracht bij hoort. */
  .course {
    margin: 0 0 2px;
    font-size: 12px;
    font-weight: 600;
    color: var(--text);
  }

  .close {
    align-self: flex-start;
    display: flex;
    padding: 4px;
    border: none;
    border-radius: 6px;
    background: none;
    color: var(--label-2);
  }

  .close:hover {
    background: var(--bg-control);
  }

  .when {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .when-label {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--label-2);
  }

  .when-time {
    color: var(--label-2);
    font-size: 12px;
  }

  .row {
    display: flex;
    gap: 8px;
    padding-top: 10px;
    border-top: 1px solid var(--separator);
  }

  .label {
    width: 64px;
    flex-shrink: 0;
    font-size: 12px;
    color: var(--label-2);
  }

  .value {
    overflow-wrap: anywhere;
  }

  /* Lange beschrijvingen: een flink stuk tonen en dan scrollen. */
  .description {
    max-height: 200px;
    overflow-y: auto;
    padding-top: 10px;
    border-top: 1px solid var(--separator);
    white-space: pre-line;
    overflow-wrap: anywhere;
    font-size: 13px;
    line-height: 1.45;
    color: var(--label);
  }

  .open {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 7px 12px;
    border: none;
    border-radius: 8px;
    background: var(--accent);
    color: #fff;
    font-weight: 600;
  }

  .colors {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-top: 10px;
    border-top: 1px solid var(--separator);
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

  /* Gekozen kleur: een ring rond het bolletje, met een witte rand ertussen. */
  .swatch.chosen {
    border-color: var(--solid);
    padding: 2px;
  }

  .hint {
    margin: 0;
    font-size: 12px;
    color: var(--label-2);
    overflow-wrap: anywhere;
  }

  .source {
    margin: 0;
    font-size: 11px;
    color: var(--label-2);
  }

  .link {
    padding: 0;
    border: none;
    background: none;
    color: var(--accent);
  }
</style>
