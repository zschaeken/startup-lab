<script lang="ts">
  import Icon from "./Icon.svelte";
  import { modal } from "./modal.ts";
  import { FAST, fade, pop } from "./motion.ts";
  import { COLORS, COLOR_NAMES, durationText, longDay, parseDate } from "./format.ts";
  import type { ColorName, Selection, WeekItem } from "./types.ts";

  let {
    selection,
    onclose,
    oncolor,
    onedit,
    ondelete,
    onreset,
    onpriority,
    oncancel,
    onopenurl,
  }: {
    selection: Selection;
    onclose: () => void;
    oncolor: (course: string, color: ColorName | null) => void;
    /** Alleen voor eigen activiteiten. */
    onedit: (item: WeekItem, date: string) => void;
    /** Naar de prullenbak. `following`: ook de volgende activiteiten van dezelfde wekelijkse reeks. */
    ondelete: (item: WeekItem, following: boolean) => void;
    /** Een verplaatste les terug naar het uur van de bron. */
    onreset: (item: WeekItem) => void;
    onpriority: (item: WeekItem, priority: boolean) => void;
    oncancel: (item: WeekItem, cancelled: boolean) => void;
    /** Opent de link in de browser. De pagina toont de fout als dat mislukt. */
    onopenurl: (url: string) => void;
  } = $props();

  const WIDTH = 320;
  const MARGIN = 12;

  let height = $state(0);
  // Weghalen gaat meteen: het ligt nog 30 dagen in de prullenbak. Alleen bij een reeks
  // kies je eerst hoeveel.
  let confirmDelete = $state(false);
  const item = $derived(selection.item);
  const isActivity = $derived(item.activity_id !== null);

  // Wat er bij een overlap staat: wie gaat voor, of dat er nog niets gekozen is.
  const overlapText = $derived.by(() => {
    const names = item.overlaps.map((other) => other.title).join(", ");
    if (item.priority) return `Gaat voor op ${names}.`;
    const winner = item.overlaps.find((other) => other.priority);
    if (winner) return `${winner.title} gaat voor.`;
    return `Overlapt met ${names}. Kies wat voorgaat.`;
  });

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

  // De popover groeit uit de kant waar het blok staat: links als hij rechts van het blok hangt.
  const growFrom = $derived(left > selection.anchor.left ? "left 40px" : "right 40px");

  const when = $derived.by(() => {
    if (item.start_minute !== null && item.end_minute !== null) {
      return `${item.start_time} - ${item.end_time} · ${durationText(item.start_minute, item.end_minute)}`;
    }
    if (item.start_time) return `om ${item.start_time}`;
    return item.is_deadline ? "einde van de dag" : "hele dag";
  });

  // Grijze regel onder de titel: het vak als we het kennen, anders de bron.
  // Een activiteit van een sjabloon heeft vaak dezelfde naam als dat sjabloon: dan niet herhalen.
  const subtitle = $derived.by(() => {
    if (item.course_name && item.course_name !== item.title) return item.course_name;
    return isActivity ? "Eigen activiteit" : item.source;
  });
  const day = $derived(longDay(parseDate(selection.date)));

  // Canvas begint de beschrijving met de kop "Assignment content": die zegt niets extra.
  const description = $derived(item.description?.replace(/^\s*Assignment content\s*/i, "").trim() || null);
</script>

<!-- Klik naast de popover sluit hem. Het toetsenbord heeft Escape. -->
<div class="backdrop" role="presentation" onclick={onclose}></div>

<!-- Rustige popover (Figma "2. Agenda"): kop, wanneer, details, voet. Geen kaders in kaders. -->
<div
  class="popover"
  role="dialog"
  aria-label={item.title}
  data-color={item.color}
  style="left: {left}px; top: {top}px; width: {WIDTH}px"
  bind:clientHeight={height}
  in:pop|global={{ from: 0.94, origin: growFrom }}
  out:fade|global={{ duration: FAST }}
  use:modal={onclose}
>
  <div class="head">
    <span class="bar"></span>
    <div class="titles">
      <h2 class:cancelled={item.cancelled}>{item.title}</h2>
      <p class="subtitle">{subtitle}</p>
    </div>
    <button class="close-btn" aria-label="Sluiten" onclick={onclose}><Icon name="close" size={14} /></button>
  </div>

  <div class="when">
    <span class="day">
      {#if item.is_deadline}<Icon name="flag" size={12} />{/if}
      {day}
    </span>
    <span class="time">{when}</span>
    {#if item.cancelled}<span class="time">Gaat niet door. Het blijft staan tot de bron het weghaalt.</span>{/if}
    {#if item.moved}
      <span class="time">
        Zelf verplaatst.
        <button class="text-btn" onclick={() => onreset(item)}>Terug naar het uur van {item.source}</button>
      </span>
    {/if}
  </div>

  {#if item.overlaps.length > 0}
    <div class="overlap" class:quiet={item.yielded}>
      <span>{overlapText}</span>
      <button class="text-btn" onclick={() => onpriority(item, !item.priority)}>
        {item.priority ? "Voorrang weghalen" : "Voorrang geven"}
      </button>
    </div>
  {/if}

  <div class="details">
    {#if item.activity}
      <div class="row"><span class="label">Type</span><span class="value">{item.activity}</span></div>
    {/if}
    {#if item.location}
      <div class="row"><span class="label">Locatie</span><span class="value">{item.location}</span></div>
    {/if}
    {#if item.teacher}
      <div class="row"><span class="label">Docent</span><span class="value">{item.teacher}</span></div>
    {/if}
    {#if isActivity && item.repeats}
      <div class="row"><span class="label">Herhaalt</span><span class="value">Elke week</span></div>
    {/if}
    {#if description}
      <div class="row"><span class="label">Notitie</span><span class="value description">{description}</span></div>
    {/if}
    <div class="row">
      <span class="label">{isActivity ? "Kleur" : "Vakkleur"}</span>
      <span class="dots" style="--dot-size: 12px">
        {#each COLORS as color (color)}
          <button
            class="dot-btn"
            class:chosen={color === item.color}
            data-color={color}
            aria-label={COLOR_NAMES[color]}
            aria-pressed={color === item.color}
            title="{COLOR_NAMES[color]}, voor alles van {item.course}"
            onclick={() => oncolor(item.course, color)}
          ></button>
        {/each}
        <!-- Klein icoon in plaats van tekst: zo past de rij bolletjes op een lijn. -->
        <button
          class="reset"
          title="Terug naar de standaardkleur"
          aria-label="Standaardkleur"
          onclick={() => oncolor(item.course, null)}
        >
          <Icon name="undo" size={11} />
        </button>
      </span>
    </div>
  </div>

  <footer>
    {#if confirmDelete}
      <button class="btn small" onclick={() => ondelete(item, false)}>Alleen deze</button>
      <button class="btn small danger" onclick={() => ondelete(item, true)}>Deze en volgende</button>
      <span class="grow"></span>
      <button class="btn small" onclick={() => (confirmDelete = false)}>Annuleren</button>
    {:else}
      {#if isActivity}
        <button class="btn small" onclick={() => onedit(item, selection.date)}><Icon name="pencil" size={12} /> Aanpassen</button>
      {/if}
      {#if item.url}
        <button class="btn small" onclick={() => onopenurl(item.url!)}>
          {item.kind === "canvas" ? "Open in Canvas" : "Link openen"} <Icon name="arrowUpRight" size={12} />
        </button>
      {/if}
      <!-- Een deadline gaat niet "niet door": die lever je in of niet. -->
      {#if !item.is_deadline}
        <button class="btn small" onclick={() => oncancel(item, !item.cancelled)}>
          {item.cancelled ? "Gaat toch door" : "Gaat niet door"}
        </button>
      {/if}
      <span class="grow"></span>
      {#if !isActivity}<span class="source">{item.source}</span>{/if}
      <button
        class="btn small icon-only"
        aria-label="Naar de prullenbak"
        title="Naar de prullenbak"
        onclick={() => (item.repeats ? (confirmDelete = true) : ondelete(item, false))}
      >
        <Icon name="trash" size={13} />
      </button>
    {/if}
  </footer>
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
    padding: 14px 16px;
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
    font-size: 15px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  h2.cancelled {
    text-decoration: line-through;
    color: var(--label-2);
  }

  .subtitle {
    margin: 2px 0 0;
    font-size: 12px;
    color: var(--label-2);
  }

  .close-btn {
    align-self: flex-start;
  }

  .when {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .day {
    display: flex;
    align-items: center;
    gap: 5px;
    font-weight: 600;
  }

  /* Maandag, dinsdag... met hoofdletter. */
  .day::first-letter {
    text-transform: uppercase;
  }

  .time {
    font-size: 12px;
    color: var(--label-2);
  }

  /* Zachte oranje melding: opvallen zonder alarm. */
  .overlap {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    padding: 8px 10px;
    border-radius: 8px;
    background: rgb(255 149 0 / 0.12);
    font-size: 12px;
  }

  .overlap.quiet {
    background: var(--bg-window);
  }

  .details {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .row {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }

  .label {
    width: 80px;
    flex-shrink: 0;
    font-size: 12px;
    color: var(--label-2);
  }

  .value {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  /* Lange Canvas-teksten: een paar regels, de rest via scrollen. */
  .description {
    max-height: 96px;
    overflow-y: auto;
    white-space: pre-line;
    font-size: 12px;
  }

  .dots {
    min-height: 0;
    flex-wrap: nowrap;
    gap: 7px;
  }

  .reset {
    display: grid;
    place-items: center;
    width: 18px;
    height: 18px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: none;
    color: var(--label-2);
  }

  .reset:hover {
    background: var(--bg-control);
  }

  footer {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    padding-top: 10px;
    border-top: 1px solid var(--separator);
  }

  .grow {
    flex: 1;
  }

  .source {
    font-size: 11px;
    color: var(--label-2);
  }
</style>
