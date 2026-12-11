<script lang="ts">
  import Icon from "./Icon.svelte";
  import { WEEKDAYS, isDone, parseDate } from "./format.ts";
  import type { DayView, MonthView, WeekItem } from "./types.ts";

  let {
    month,
    onday,
    onadd,
    onmove,
  }: {
    month: MonthView;
    /** Een klik: toon de week van die dag. */
    onday: (date: string) => void;
    /** Een dubbelklik: nieuwe activiteit op die dag, ook in het weekend. */
    onadd: (date: string) => void;
    /** Een regel is naar een andere dag gesleept. Het uur blijft. */
    onmove: (item: WeekItem, from: string, to: string) => Promise<void>;
  } = $props();

  // ---- Slepen naar een andere dag ----
  // Zelfde aanpak als in de week: pointer events, en een kopie die altijd in de pagina staat
  // (onzichtbaar), zodat er bij het oppakken niets nieuws opgebouwd moet worden.
  const DRAG_THRESHOLD = 5;

  type Press = { item: WeekItem; date: string; x: number; y: number };

  let press: Press | null = null;
  let drag = $state.raw<Press | null>(null);
  // De dag waar de regel zou landen.
  let target = $state<string | null>(null);
  let saving = false;
  // Na het slepen volgt soms nog een klik op de dag. Die mag de week niet openen.
  let justDragged = false;
  let weeksEl = $state<HTMLElement | null>(null);
  let ghostEl = $state<HTMLElement | null>(null);
  let box: DOMRect | null = null;

  // Een les of activiteit met een uur, of een eigen activiteit zonder uur. Een deadline of een
  // hele dag uit een gekoppelde agenda (een vakantie) ligt vast.
  function canDrag(item: WeekItem): boolean {
    if (item.is_deadline) return false;
    return item.start_minute !== null || item.activity_id !== null;
  }

  function lineDown(event: PointerEvent, item: WeekItem, date: string) {
    if (event.button !== 0 || drag || saving || !canDrag(item)) return;
    // Geselecteerde tekst laat de WebView zijn eigen tekst-sleep beginnen en breekt de onze af.
    getSelection()?.removeAllRanges();
    press = { item, date, x: event.clientX, y: event.clientY };
  }

  /** De dag onder de muis, uitgerekend uit de maat van het rooster (zonder de pagina te bevragen). */
  function dayAt(x: number, y: number): string | null {
    if (!box || x < box.left || x >= box.right || y < box.top || y >= box.bottom) return null;
    const column = Math.floor(((x - box.left) / box.width) * 7);
    const row = Math.floor(((y - box.top) / box.height) * month.weeks.length);
    return month.weeks[row]?.days[column]?.date ?? null;
  }

  function pointerMove(event: PointerEvent) {
    if (!press || saving) return;
    if (!drag) {
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_THRESHOLD) return;
      box = weeksEl?.getBoundingClientRect() ?? null;
      drag = press;
    }
    if (ghostEl) ghostEl.style.transform = `translate(${event.clientX + 10}px, ${event.clientY - 9}px)`;
    const next = dayAt(event.clientX, event.clientY);
    // Alleen bij een andere dag iets veranderen: zo tekent de pagina niet bij elke muisbeweging.
    if (next !== target) target = next;
  }

  async function pointerUp() {
    const active = drag;
    const to = target;
    press = null;
    if (!active) return;
    justDragged = true;
    setTimeout(() => (justDragged = false), 0);
    if (to && to !== active.date) {
      saving = true;
      await onmove(active.item, active.date, to);
      saving = false;
    }
    drag = null;
    target = null;
  }

  function cancelDrag() {
    press = null;
    if (saving) return;
    drag = null;
    target = null;
  }

  function dragKey(event: KeyboardEvent) {
    if (event.key !== "Escape" || !drag) return;
    event.preventDefault();
    cancelDrag();
  }

  // Een dubbelklik begint met een gewone klik. Die wacht daarom heel even: komt er een
  // tweede klik, dan is het "toevoegen" en openen we de week niet.
  const DOUBLE_CLICK_MS = 230;
  let pending = 0;

  function dayClick(event: MouseEvent, date: string) {
    clearTimeout(pending);
    if (justDragged) {
      justDragged = false;
      return;
    }
    // Met het toetsenbord (Enter) is er geen tweede klik om op te wachten.
    if (event.detail === 0) {
      onday(date);
      return;
    }
    if (event.detail > 1) return;
    pending = window.setTimeout(() => onday(date), DOUBLE_CLICK_MS);
  }

  function dayDouble(date: string) {
    clearTimeout(pending);
    onadd(date);
  }

  // Meer dan 3 regels per dag tonen we nooit. De rest wordt "+2 meer".
  const MAX_LINES = 3;
  // Hoogte van een regel met zijn tussenruimte, en van wat er altijd staat in een vakje
  // (rand, opvulling en het dagnummer). Moet kloppen met de CSS hieronder.
  const LINE_PX = 19;
  const FIXED_PX = 40;

  // In een laag venster of een maand met 6 weken passen er minder regels in een vakje.
  // We tellen ze, zodat "+2 meer" altijd zichtbaar blijft in plaats van afgesneden.
  let weeksHeight = $state(0);
  const rows = $derived.by(() => {
    if (weeksHeight === 0) return MAX_LINES;
    const fits = Math.floor((weeksHeight / month.weeks.length - FIXED_PX) / LINE_PX);
    return Math.max(1, Math.min(MAX_LINES, fits));
  });

  // Past alles, dan alles tonen. Anders een regel opofferen voor "+N meer".
  function shownCount(total: number): number {
    return total <= rows ? total : rows - 1;
  }

  const monthIndex = $derived(parseDate(month.month).getMonth());

  function items(day: DayView): WeekItem[] {
    return [...day.top, ...day.timed];
  }

  function label(day: DayView): string {
    const count = items(day).length;
    const date = parseDate(day.date).getDate();
    const what = count === 0 ? "niets gepland" : `${count} activiteiten`;
    return `${date}, ${what}. Klik voor de week, dubbelklik om iets toe te voegen.`;
  }
</script>

<svelte:window onpointermove={pointerMove} onpointerup={pointerUp} onpointercancel={cancelDrag} onkeydown={dragKey} />

<!-- De WebView mag hier nooit zelf iets gaan slepen (tekst): dat breekt ons slepen af. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="month" class:dragging={drag !== null} ondragstart={(event) => event.preventDefault()}>
  <div class="weekdays">
    {#each WEEKDAYS as weekday (weekday)}
      <span>{weekday}</span>
    {/each}
  </div>

  <div
    class="weeks"
    style="grid-template-rows: repeat({month.weeks.length}, minmax(0, 1fr))"
    bind:clientHeight={weeksHeight}
    bind:this={weeksEl}
  >
    {#each month.weeks as week (week.start)}
      {#each week.days as day (day.date)}
        {@const all = items(day)}
        {@const shown = shownCount(all.length)}
        <button
          class="day"
          class:outside={parseDate(day.date).getMonth() !== monthIndex}
          class:today={day.is_today}
          class:target={drag !== null && target === day.date && target !== drag.date}
          aria-label={label(day)}
          title="Dubbelklik om iets toe te voegen"
          onclick={(event) => dayClick(event, day.date)}
          ondblclick={() => dayDouble(day.date)}
        >
          <span class="number">{parseDate(day.date).getDate()}</span>
          {#each all.slice(0, shown) as item, index (index)}
            <span class="line" class:yielded={(item.yielded || item.cancelled) && !isDone(item)}
              class:cancelled={item.cancelled} class:done={isDone(item)} data-color={item.color}
              class:movable={canDrag(item)} class:lifted={drag?.item.item_key === item.item_key}
              title={isDone(item) ? `${item.title} (klaar)` : item.title}
              onpointerdown={(event) => lineDown(event, item, day.date)}>
              {#if item.is_deadline}<Icon name="flag" size={9} filled />{/if}
              <span class="title">{item.title}</span>
              {#if item.start_time && !item.is_deadline}<span class="time">{item.start_time}</span>{/if}
            </span>
          {/each}
          {#if all.length > shown}
            <!-- Met plaats voor maar een regel: alleen het aantal. -->
            <span class="more">{shown === 0 ? `${all.length} gepland` : `+${all.length - shown} meer`}</span>
          {/if}
        </button>
      {/each}
    {/each}
  </div>

  <!-- De kopie die de muis volgt bij het slepen naar een andere dag. -->
  <div class="ghost" class:on={drag !== null} bind:this={ghostEl} data-color={drag?.item.color ?? "blue"} aria-hidden="true">
    <span class="title">{drag?.item.title ?? ""}</span>
    {#if drag?.item.start_time}<span class="time">{drag.item.start_time}</span>{/if}
  </div>
</div>

<style>
  .month {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    background: var(--bg-panel);
    border-radius: 14px;
    overflow: hidden;
  }

  .weekdays {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    border-bottom: 1px solid var(--separator);
  }

  .weekdays span {
    padding: 10px 8px 8px;
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    color: var(--label-2);
  }

  .weeks {
    flex: 1;
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    min-height: 0;
  }

  .day {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    min-height: 0;
    padding: 5px 4px;
    overflow: hidden;
    border: none;
    border-right: 1px solid var(--separator);
    border-bottom: 1px solid var(--separator);
    background: none;
    text-align: left;
    user-select: none;
  }

  /* De laatste kolom en de laatste rij hebben geen lijn nodig: daar ligt de rand van het vlak. */
  .day:nth-child(7n) {
    border-right: none;
  }

  .day:nth-last-child(-n + 7) {
    border-bottom: none;
  }

  .day:hover {
    background: color-mix(in srgb, var(--bg-window) 70%, transparent);
  }

  /* Hier landt de regel die je versleept: een effen vlak in de accentkleur, geen lijn of schaduw. */
  .day.target {
    background: color-mix(in srgb, var(--accent) 14%, transparent);
  }

  .dragging {
    cursor: grabbing;
  }

  .line.movable {
    cursor: grab;
  }

  .dragging .line {
    cursor: grabbing;
  }

  .month .line.lifted {
    opacity: 0.35;
  }

  /* position: fixed, zodat de kopie ook over de rand van het rooster zichtbaar blijft.
     Ze beweegt alleen met transform. */
  .ghost {
    position: fixed;
    left: 0;
    top: 0;
    z-index: 30;
    display: flex;
    align-items: center;
    gap: 6px;
    box-sizing: border-box;
    max-width: 200px;
    height: 20px;
    padding: 0 6px 0 5px;
    border-left: 3px solid var(--solid);
    border-radius: 4px;
    /* De tint is doorschijnend: een dichte laag eronder houdt de tekst leesbaar. */
    background: linear-gradient(var(--tint), var(--tint)), var(--bg-card);
    color: var(--text);
    font-size: 11px;
    opacity: 0;
    pointer-events: none;
    will-change: transform;
  }

  .ghost.on {
    opacity: 0.94;
  }

  /* Het dagnummer zoals in de koppen van de week: groot en vet, vandaag in een oranje cirkel. */
  .number {
    align-self: flex-start;
    display: inline-grid;
    place-items: center;
    min-width: 26px;
    height: 26px;
    margin: 0 0 1px 2px;
    flex-shrink: 0;
    border-radius: 13px;
    font-size: 15px;
    font-weight: 600;
  }

  .today .number {
    background: var(--accent);
    color: #fff;
    font-size: 14px;
  }

  .outside .number,
  .outside .line {
    opacity: 0.4;
  }

  /* Een regel is een klein blok van de week: zelfde tint, zelfde gekleurde streep links. */
  .line {
    display: flex;
    align-items: center;
    gap: 4px;
    box-sizing: border-box;
    min-width: 0;
    height: 17px;
    flex-shrink: 0;
    padding: 0 5px 0 4px;
    border-left: 3px solid var(--solid);
    border-radius: 4px;
    background: var(--tint);
    color: var(--text);
    font-size: 11px;
    line-height: 17px;
  }

  .line :global(svg) {
    flex-shrink: 0;
    color: var(--solid);
  }

  .time {
    flex-shrink: 0;
    margin-left: auto;
    opacity: 0.85;
    font-variant-numeric: tabular-nums;
  }

  /* In een maandvakje is er plaats voor een regel: de volledige titel staat in de week. */
  .title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }

  .more {
    flex-shrink: 0;
    padding-left: 6px;
    font-size: 11px;
    line-height: 17px;
    color: var(--label-2);
  }

  /* Wijkt voor een event met voorrang of gaat niet door: gestreept en vager, zoals in de week. */
  .line.yielded {
    background: repeating-linear-gradient(135deg, var(--tint) 0 6px, transparent 6px 12px);
    border-left-style: dashed;
    opacity: 0.6;
  }

  .line.yielded .title {
    font-weight: 500;
  }

  .line.cancelled .title {
    text-decoration: line-through;
  }

  /* Een deadline die klaar is: grijs en doorstreept, het vlagje blijft. */
  .line.done {
    background: none;
    border-left-color: var(--label-3);
    color: var(--label-2);
    opacity: 0.8;
  }

  .line.done :global(svg) {
    color: var(--label-3);
  }
</style>
