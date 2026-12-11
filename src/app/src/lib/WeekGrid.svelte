<script lang="ts">
  import Icon from "./Icon.svelte";
  import { WEEKDAYS, isDone, pad, parseDate, timeText } from "./format.ts";
  import { MEDIUM, ms } from "./motion.ts";
  import type { DayView, DragState, WeekItem, WeekView } from "./types.ts";

  let {
    week,
    now,
    trash,
    onselect,
    onadd,
    onmove,
    onresize,
    ontrash,
    ondrag,
  }: {
    week: WeekView;
    now: Date;
    /** De prullenbakknop van de werkbalk: daar kan je een blok op laten vallen. */
    trash: HTMLElement | null;
    onselect: (item: WeekItem, date: string, element: HTMLElement) => void;
    /** Dubbelklik op een lege plek: nieuwe activiteit op die dag en dat uur. */
    onadd: (date: string, minute: number) => void;
    /** Een blok is versleept naar een andere dag of een ander uur. */
    onmove: (item: WeekItem, from: string, to: string, minute: number) => Promise<void>;
    /** Een blok is langer of korter getrokken aan zijn boven- of onderrand. */
    onresize: (item: WeekItem, date: string, start: number, end: number) => Promise<void>;
    /** Een blok is op de prullenbak losgelaten. */
    ontrash: (item: WeekItem, date: string) => Promise<void>;
    /** Zegt de pagina of er gesleept wordt, zodat de prullenbak kan oplichten. */
    ondrag: (state: DragState) => void;
  } = $props();

  // Een uur is minstens zo hoog: kleiner wordt een les van een uur onleesbaar.
  const MIN_HOUR_PX = 40;
  // Meer dan 3 vlagjes past niet naast de datum; de rest wordt "+2".
  // In een smalle kolom (klein venster of een week met weekend) is er maar plaats voor 2.
  const MAX_FLAGS = 3;
  const NARROW_FLAGS = 2;
  const WIDE_COLUMN_PX = 150;
  const GUTTER_PX = 52;
  let calendarWidth = $state(0);

  // Hoogte van het zichtbare rooster. Het rooster vult het venster, ook als het gemaximaliseerd is.
  let scrollHeight = $state(0);
  const hourPx = $derived(Math.max(MIN_HOUR_PX, Math.floor((scrollHeight - 16) / (week.last_hour - week.first_hour))));

  const hours = $derived(Array.from({ length: week.last_hour - week.first_hour }, (_, i) => week.first_hour + i));
  const gridHeight = $derived(hours.length * hourPx);
  // Het weekend verschijnt alleen als er iets gepland is (een shift, een match).
  // Anders een werkweek van 5 even brede kolommen: meer plaats voor de titels.
  const showWeekend = $derived(week.days.slice(5).some((day) => day.timed.length > 0 || allDay(day).length > 0));
  const days = $derived(
    week.days.map((day, index) => ({ day, weekday: WEEKDAYS[index] })).filter((_, index) => index < 5 || showWeekend),
  );
  const hasTop = $derived(days.some(({ day }) => allDay(day).length > 0));
  const columns = $derived(`${GUTTER_PX}px repeat(${days.length}, minmax(0, 1fr))`);
  const maxFlags = $derived((calendarWidth - GUTTER_PX) / days.length >= WIDE_COLUMN_PX ? MAX_FLAGS : NARROW_FLAGS);
  const nowMinute = $derived(now.getHours() * 60 + now.getMinutes());
  const showNow = $derived(nowMinute >= week.first_hour * 60 && nowMinute <= week.last_hour * 60);

  // Deadlines staan in de zijbalk. Boven het rooster blijven alleen hele-dag-events, zoals een vakantie.
  function allDay(day: DayView): WeekItem[] {
    return day.top.filter((item) => !item.is_deadline);
  }

  function y(minute: number): number {
    return ((minute - week.first_hour * 60) / 60) * hourPx;
  }

  function deadlinesOf(day: DayView): WeekItem[] {
    return day.top.filter((item) => item.is_deadline);
  }

  // Een korter blok heeft minder regels voor de titel. Zo wordt de titel netjes
  // afgekapt met "..." in plaats van halverwege een letter.
  function titleLines(item: WeekItem): number {
    const height = blockHeight(item);
    return Math.max(1, Math.floor((height - 24) / 16));
  }

  // Tijdens het trekken aan een rand toont het blok al zijn nieuwe uren.
  function startOf(item: WeekItem): number {
    return resize?.item.item_key === item.item_key ? resize.start : (item.start_minute ?? 0);
  }

  function endOf(item: WeekItem): number {
    return resize?.item.item_key === item.item_key ? resize.end : (item.end_minute ?? 0);
  }

  function blockHeight(item: WeekItem): number {
    return Math.max(18, y(endOf(item)) - y(startOf(item)) - 2);
  }

  /** Hoogte van een blok van zoveel minuten (voor het landingsvak en de kopie). */
  function lengthPx(minutes: number): number {
    return Math.max(18, (minutes / 60) * hourPx - 2);
  }

  function metaText(item: WeekItem): string {
    if (resize?.item.item_key === item.item_key) return `${timeText(resize.start)} - ${timeText(resize.end)}`;
    return item.location ? `${item.start_time} · ${item.location}` : (item.start_time ?? "");
  }

  // Afronden op een half uur: zo begint een nieuwe activiteit op een rond uur, zoals in Apple Agenda.
  function addAt(event: MouseEvent, date: string) {
    if ((event.target as HTMLElement).closest(".block")) return;
    const column = event.currentTarget as HTMLElement;
    const offset = event.clientY - column.getBoundingClientRect().top;
    const minute = week.first_hour * 60 + Math.max(0, Math.floor((offset / hourPx) * 2)) * 30;
    onadd(date, minute);
  }

  function blockStyle(item: WeekItem): string {
    const width = 100 / item.lanes;
    return [
      `top: ${y(startOf(item)) + 1}px`,
      `height: ${blockHeight(item)}px`,
      `left: calc(${item.lane * width}% + 2px)`,
      `width: calc(${width}% - 4px)`,
      `--lines: ${titleLines(item)}`,
    ].join("; ");
  }

  // ---- Slepen ----
  // Een blok met een begin- en einduur kan je verslepen: naar een ander uur, een andere dag
  // of naar de prullenbak. Met pointer events, niet met HTML drag and drop: dat start niet in
  // de WebView van Windows. Het blok zelf blijft staan (vager). Wat de muis volgt is een kopie
  // die boven alles ligt, want het rooster knipt af wat buiten zijn rand komt.
  const DRAG_THRESHOLD = 5;
  const SNAP_MINUTES = 15;
  // Zo ver rond de prullenbakknop telt nog als "erop".
  const TRASH_REACH = 16;

  // Een eigen activiteit zonder uur (in de rij "hele dag") sleep je naar een uur: dan duurt ze een uur.
  const DROPPED_MINUTES = 60;

  type Press = { item: WeekItem; date: string; el: HTMLElement; x: number; y: number; allDay: boolean };
  type Drag = {
    item: WeekItem;
    date: string;
    grabX: number;
    grabY: number;
    fromLeft: number;
    fromTop: number;
    /** Duur in minuten van wat er landt. */
    length: number;
    allDay: boolean;
  };
  type Target = { date: string; minute: number };
  // Trekken aan de boven- of onderrand van een blok: begin of einde verschuift per kwartier.
  type Resize = { item: WeekItem; date: string; edge: "start" | "end"; start: number; end: number; column: HTMLElement };

  // Waar de muis neerging. Pas na een paar pixels is het slepen, anders is het een klik.
  let press: Press | null = null;
  let drag = $state.raw<Drag | null>(null);
  let resize = $state.raw<Resize | null>(null);
  // Waar het blok zou landen, afgerond op een kwartier. Leeg buiten het rooster.
  let target = $state.raw<Target | null>(null);
  let overTrash = $state(false);
  // Losgelaten: de kopie vliegt nog naar haar plek en de pagina bewaart. Even niets nieuws oppakken.
  let settling = false;
  // Na het slepen volgt nog een klik op het blok. Die mag de popover niet openen.
  let justDragged = false;
  let flight: Animation | null = null;
  let pointerX = 0;
  let pointerY = 0;
  let trashBox: DOMRect | null = null;
  let bodyEl = $state<HTMLElement | null>(null);
  let scrollEl = $state<HTMLElement | null>(null);
  let ghostEl = $state<HTMLElement | null>(null);

  const ghostTime = $derived.by(() => {
    if (!drag) return "";
    if (overTrash) return "Naar de prullenbak";
    if (!target) return drag.allDay ? "Sleep naar een uur" : `${drag.item.start_time} - ${drag.item.end_time}`;
    return `${timeText(target.minute)} - ${timeText(target.minute + drag.length)}`;
  });

  // Een deadline heeft geen duur en een hele dag geen uur: die versleep je niet.
  function canDrag(item: WeekItem): boolean {
    return item.start_minute !== null && item.end_minute !== null && !item.is_deadline;
  }

  function blockDown(event: PointerEvent, item: WeekItem, date: string) {
    if (event.button !== 0 || drag || resize || settling || !canDrag(item)) return;
    // Geselecteerde tekst laat de WebView zijn eigen tekst-sleep beginnen en breekt de onze af.
    getSelection()?.removeAllRanges();
    press = { item, date, el: event.currentTarget as HTMLElement, x: event.clientX, y: event.clientY, allDay: false };
  }

  // Alleen eigen activiteiten: een hele dag uit een gekoppelde agenda (een vakantie) blijft een hele dag.
  function chipDown(event: PointerEvent, item: WeekItem, date: string) {
    if (event.button !== 0 || drag || resize || settling || item.activity_id === null) return;
    getSelection()?.removeAllRanges();
    press = { item, date, el: event.currentTarget as HTMLElement, x: event.clientX, y: event.clientY, allDay: true };
  }

  // De randen van een blok: daar begint geen verslepen maar langer of korter trekken.
  function gripDown(event: PointerEvent, item: WeekItem, date: string, edge: "start" | "end") {
    if (event.button !== 0 || drag || resize || settling || !canDrag(item)) return;
    event.stopPropagation();
    getSelection()?.removeAllRanges();
    const column = (event.currentTarget as HTMLElement).closest<HTMLElement>(".column");
    if (!column) return;
    resize = { item, date, edge, start: item.start_minute ?? 0, end: item.end_minute ?? 0, column };
  }

  function resizeMove(active: Resize, clientY: number) {
    const first = week.first_hour * 60;
    // Een einduur van 24:00 bestaat niet als uur: het laatste kwartier is 23:45.
    const last = Math.min(week.last_hour * 60, 24 * 60 - SNAP_MINUTES);
    const raw = first + ((clientY - active.column.getBoundingClientRect().top) / hourPx) * 60;
    const minute = Math.round(raw / SNAP_MINUTES) * SNAP_MINUTES;
    let { start, end } = active;
    if (active.edge === "end") end = Math.min(last, Math.max(start + SNAP_MINUTES, minute));
    else start = Math.max(first, Math.min(end - SNAP_MINUTES, minute));
    // Alleen bij een ander kwartier iets veranderen.
    if (start !== active.start || end !== active.end) resize = { ...active, start, end };
  }

  async function resizeUp(active: Resize) {
    justDragged = true;
    setTimeout(() => (justDragged = false), 0);
    const changed = active.start !== active.item.start_minute || active.end !== active.item.end_minute;
    if (changed) {
      settling = true;
      // Het blok houdt zijn nieuwe maat tot de week opnieuw geladen is: geen flits.
      await onresize(active.item, active.date, active.start, active.end);
      settling = false;
    }
    resize = null;
  }

  function startDrag(from: Press): Drag | null {
    if (!ghostEl) return null;
    const box = from.el.getBoundingClientRect();
    let width = box.width;
    let height = box.height;
    let grabX = from.x - box.left;
    let grabY = from.y - box.top;
    if (from.allDay) {
      // De kopie krijgt meteen de maat van een blok van een uur in een dagkolom.
      const column = bodyEl?.querySelector(".column")?.getBoundingClientRect();
      width = (column?.width ?? box.width) - 4;
      height = lengthPx(DROPPED_MINUTES);
      grabX = Math.min(grabX, width - 8);
      grabY = Math.min(grabY, 12);
    }
    ghostEl.style.width = `${width}px`;
    ghostEl.style.height = `${height}px`;
    // Boven de prullenbak krimpt de kopie naar het punt waar je ze vasthebt.
    ghostEl.style.transformOrigin = `${grabX}px ${grabY}px`;
    trashBox = trash?.getBoundingClientRect() ?? null;
    const length = from.allDay ? DROPPED_MINUTES : (from.item.end_minute ?? 0) - (from.item.start_minute ?? 0);
    drag = { item: from.item, date: from.date, grabX, grabY, fromLeft: box.left, fromTop: box.top, length, allDay: from.allDay };
    ondrag("drag");
    return drag;
  }

  function ghostAt(active: Drag): string {
    return `translate(${pointerX - active.grabX}px, ${pointerY - active.grabY}px)`;
  }

  function insideTrash(): boolean {
    const box = trashBox;
    if (!box) return false;
    return (
      pointerX >= box.left - TRASH_REACH &&
      pointerX <= box.right + TRASH_REACH &&
      pointerY >= box.top - TRASH_REACH &&
      pointerY <= box.bottom + TRASH_REACH
    );
  }

  /** De dag en het uur onder het versleepte blok. Het uur volgt de bovenrand van het blok. */
  function findTarget(active: Drag): Target | null {
    const view = scrollEl?.getBoundingClientRect();
    const columns = [...(bodyEl?.querySelectorAll<HTMLElement>(".column") ?? [])];
    if (!view || columns.length === 0) return null;
    if (pointerX < view.left || pointerX > view.right || pointerY < view.top || pointerY > view.bottom) return null;
    // Links van de eerste kolom (bij de uren) telt als de eerste dag.
    let index = 0;
    let top = 0;
    columns.forEach((column, position) => {
      const box = column.getBoundingClientRect();
      if (pointerX >= box.left) index = position;
      top = box.top;
    });
    const first = week.first_hour * 60;
    const last = Math.max(first, week.last_hour * 60 - active.length);
    const raw = first + ((pointerY - active.grabY - top) / hourPx) * 60;
    const minute = Math.min(last, Math.max(first, Math.round(raw / SNAP_MINUTES) * SNAP_MINUTES));
    return { date: days[index].day.date, minute };
  }

  function pointerMove(event: PointerEvent) {
    if (resize && !settling) {
      resizeMove(resize, event.clientY);
      return;
    }
    if (!press || settling) return;
    pointerX = event.clientX;
    pointerY = event.clientY;
    if (!drag && Math.hypot(pointerX - press.x, pointerY - press.y) < DRAG_THRESHOLD) return;
    const active = drag ?? startDrag(press);
    if (!active || !ghostEl) return;
    ghostEl.style.transform = ghostAt(active);

    const inTrash = insideTrash();
    if (inTrash !== overTrash) {
      overTrash = inTrash;
      ondrag(inTrash ? "trash" : "drag");
    }
    // Alleen bij een ander vakje iets veranderen: zo tekent de pagina niet bij elke muisbeweging.
    const next = inTrash ? null : findTarget(active);
    if (next?.date !== target?.date || next?.minute !== target?.minute) target = next;
  }

  /** De kopie vliegt naar `to` en blijft daar tot `endDrag`. Alleen transform en opacity. */
  async function fly(from: string, to: string, fade = false) {
    if (!ghostEl) return;
    flight = ghostEl.animate(
      [{ transform: from }, fade ? { transform: to, opacity: 0 } : { transform: to }],
      { duration: ms(MEDIUM), easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", fill: "forwards" },
    );
    await flight.finished.catch(() => {});
  }

  function endDrag() {
    flight?.cancel();
    flight = null;
    drag = null;
    target = null;
    overTrash = false;
    settling = false;
    ondrag("none");
  }

  function sameSpot(active: Drag, spot: Target): boolean {
    return !active.allDay && spot.date === active.date && spot.minute === active.item.start_minute;
  }

  async function pointerUp() {
    if (resize && !settling) {
      await resizeUp(resize);
      return;
    }
    const active = drag;
    press = null;
    if (!active || settling) return;
    settling = true;
    justDragged = true;
    // Volgt er geen klik, dan mag de volgende klik gewoon weer werken.
    setTimeout(() => (justDragged = false), 0);

    const from = ghostAt(active);
    const home = `translate(${active.fromLeft}px, ${active.fromTop}px)`;
    const spot = target;
    if (overTrash && trashBox) {
      await Promise.all([fly(from, `${from} scale(0.3)`, true), ontrash(active.item, active.date)]);
    } else if (spot && !sameSpot(active, spot)) {
      const slot = bodyEl?.querySelector(".slot")?.getBoundingClientRect();
      const landing = slot ? `translate(${slot.left}px, ${slot.top}px)` : from;
      // De kopie blijft op de nieuwe plek liggen tot de week opnieuw geladen is: geen flits.
      await Promise.all([fly(from, landing), onmove(active.item, active.date, spot.date, spot.minute)]);
    } else {
      await fly(from, home);
    }
    endDrag();
  }

  /** Escape, of de WebView breekt het slepen af: alles terug zoals het stond. */
  async function cancelDrag() {
    press = null;
    if (resize && !settling) resize = null;
    const active = drag;
    if (!active || settling) return;
    settling = true;
    target = null;
    await fly(ghostAt(active), `translate(${active.fromLeft}px, ${active.fromTop}px)`);
    endDrag();
  }

  function dragKey(event: KeyboardEvent) {
    if (event.key !== "Escape" || (!drag && !resize)) return;
    event.preventDefault();
    cancelDrag();
  }

  function blockClick(event: MouseEvent, item: WeekItem, date: string) {
    if (justDragged) {
      justDragged = false;
      return;
    }
    onselect(item, date, event.currentTarget as HTMLElement);
  }
</script>

<svelte:window onpointermove={pointerMove} onpointerup={pointerUp} onpointercancel={cancelDrag} onkeydown={dragKey} />

<div class="calendar" class:dragging={drag !== null} class:resizing={resize !== null} bind:clientWidth={calendarWidth}>
  <div class="row head" style="grid-template-columns: {columns}">
    <div></div>
    {#each days as { day, weekday } (day.date)}
      <div class="day-head" class:today={day.is_today}>
        <span class="number">{parseDate(day.date).getDate()}</span>
        <span class="weekday">{weekday}</span>
        <!-- Een vlagje per deadline: je ziet welke dag iets inleveren is, de details staan in de zijbalk. -->
        <span class="flags">
          {#each deadlinesOf(day).slice(0, maxFlags) as item, index (index)}
            <button
              class="flag"
              class:done={isDone(item)}
              data-color={item.color}
              title="{item.title}{item.course_name ? ` (${item.course_name})` : ''}{isDone(item) ? ', klaar' : ''}"
              aria-label="Deadline: {item.title}{isDone(item) ? ', klaar' : ''}"
              onclick={(event) => onselect(item, day.date, event.currentTarget)}
            >
              <!-- Klaar: een vinkje in plaats van een vlagje, en grijs. -->
              <Icon name={isDone(item) ? "check" : "flag"} size={12} filled={!isDone(item)} />
            </button>
          {/each}
          {#if deadlinesOf(day).length > maxFlags}
            <span class="more">+{deadlinesOf(day).length - maxFlags}</span>
          {/if}
        </span>
      </div>
    {/each}
  </div>

  {#if hasTop}
    <div class="row top" style="grid-template-columns: {columns}">
      <div class="gutter-label">hele dag</div>
      {#each days as { day } (day.date)}
        <div class="top-cell">
          {#each allDay(day) as item, index (index)}
            <button
              class="chip"
              class:cancelled={item.cancelled}
              class:movable={item.activity_id !== null}
              class:lifted={drag?.item.item_key === item.item_key}
              data-color={item.color}
              title={item.activity_id !== null ? `${item.title}. Sleep naar een uur in het rooster.` : item.title}
              onpointerdown={(event) => chipDown(event, item, day.date)}
              onclick={(event) => blockClick(event, item, day.date)}
            >
              <span class="chip-title">{item.title}</span>
            </button>
          {/each}
        </div>
      {/each}
    </div>
  {/if}

  <div class="scroll" bind:clientHeight={scrollHeight} bind:this={scrollEl}>
    <!-- De WebView mag hier nooit zelf iets gaan slepen (tekst): dat breekt ons slepen af. -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="row body"
      style="grid-template-columns: {columns}; height: {gridHeight}px"
      bind:this={bodyEl}
      ondragstart={(event) => event.preventDefault()}
    >
      <div class="hours">
        {#each hours.slice(1) as hour (hour)}
          <span class="hour" style="top: {y(hour * 60)}px">{pad(hour)}:00</span>
        {/each}
      </div>

      {#each days as { day } (day.date)}
        <!-- Dubbelklik is een snelkoppeling voor de muis. Met het toetsenbord: de plusknop of N. -->
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="column" ondblclick={(event) => addAt(event, day.date)}>
          {#each hours.slice(1) as hour (hour)}
            <div class="line" style="top: {y(hour * 60)}px"></div>
          {/each}

          {#each day.timed as item, itemIndex (itemIndex)}
            <button
              class="block"
              class:short={blockHeight(item) < 34}
              class:priority={item.priority && item.overlaps.length > 0}
              class:yielded={item.yielded || item.cancelled}
              class:cancelled={item.cancelled}
              class:lifted={drag?.item.item_key === item.item_key}
              class:stretching={resize?.item.item_key === item.item_key}
              data-color={item.color}
              style={blockStyle(item)}
              title="{item.title}, {item.start_time} - {item.end_time}{item.priority && item.overlaps.length > 0 ? ' (voorrang)' : ''}{item.yielded ? ' (een ander event gaat voor)' : ''}{item.cancelled ? ' (gaat niet door)' : ''}{item.moved ? ' (zelf verplaatst)' : ''}"
              onpointerdown={(event) => blockDown(event, item, day.date)}
              onclick={(event) => blockClick(event, item, day.date)}
            >
              <span class="block-title">{item.title}</span>
              <!-- Als een tekst: binnen een {#if} gooit Svelte de spatie voor het puntje weg. -->
              <span class="block-meta">{metaText(item)}</span>
              {#if canDrag(item)}
                <!-- De randen: trek het blok langer of korter. Het streepje verschijnt onder de muis. -->
                <span class="grip top" onpointerdown={(event) => gripDown(event, item, day.date, "start")}></span>
                <span class="grip bottom" onpointerdown={(event) => gripDown(event, item, day.date, "end")}></span>
              {/if}
            </button>
          {/each}

          {#if drag && target?.date === day.date}
            <!-- Waar het blok landt als je nu loslaat. Een effen vlak, geen lijn of schaduw. -->
            <div class="slot" data-color={drag.item.color} style="top: {y(target.minute) + 1}px; height: {lengthPx(drag.length)}px"></div>
          {/if}

          {#if day.is_today && showNow}
            <div class="now" style="top: {y(nowMinute)}px"><span class="now-dot"></span></div>
          {/if}
        </div>
      {/each}
    </div>
  </div>

  <!-- De kopie die de muis volgt. Ze staat er altijd (onzichtbaar), zodat er bij het oppakken
       niets nieuws opgebouwd moet worden: dat gaf op Start een hapering bij de eerste sleep. -->
  <div class="ghost" class:on={drag !== null} class:binned={overTrash} bind:this={ghostEl} aria-hidden="true">
    <!-- De buitenste laag volgt de muis. De binnenste krimpt boven de prullenbak, met een
         overgang die het volgen van de muis niet vertraagt. -->
    <div class="ghost-card" data-color={drag?.item.color ?? "blue"}>
      <span class="ghost-title">{drag?.item.title ?? ""}</span>
      <span class="ghost-time">{ghostTime}</span>
    </div>
  </div>
</div>

<style>
  .calendar {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    background: var(--bg-panel);
    border-radius: 14px;
    overflow: hidden;
  }

  .row {
    display: grid;
  }

  /* Passen de vlagjes niet meer naast de datum, dan zakken ze naar een tweede regel
     in plaats van afgesneden te worden. */
  .day-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 6px;
    padding: 10px 8px 8px;
    overflow: hidden;
    white-space: nowrap;
  }

  .flags {
    display: flex;
    align-items: center;
    gap: 1px;
    margin-left: auto;
    align-self: center;
  }

  .flag {
    display: flex;
    padding: 3px;
    border: none;
    border-radius: 5px;
    background: none;
    color: var(--solid);
  }

  .flag:hover {
    background: var(--tint);
  }

  .flag.done {
    color: var(--label-3);
  }

  .more {
    font-size: 11px;
    color: var(--label-2);
  }

  .number {
    font-size: 20px;
    font-weight: 600;
  }

  .weekday {
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    color: var(--label-2);
  }

  /* Vandaag: het getal in een gekleurde cirkel, zoals in Apple Agenda. */
  .today .number {
    display: inline-grid;
    place-items: center;
    min-width: 30px;
    height: 30px;
    border-radius: 15px;
    background: var(--accent);
    color: #fff;
    font-size: 17px;
  }

  .today .weekday {
    color: var(--accent);
  }

  .top {
    border-bottom: 1px solid var(--separator);
  }

  .gutter-label {
    padding: 9px 8px 0 0;
    text-align: right;
    font-size: 10px;
    color: var(--label-2);
  }

  .top-cell {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    padding: 6px 4px;
  }

  .chip {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 1px;
    padding: 4px 6px;
    border: none;
    border-radius: 6px;
    background: var(--tint);
    color: var(--text);
    text-align: left;
    min-width: 0;
  }

  .chip-title {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    font-size: 12px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }

  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    border-top: 1px solid var(--separator);
  }

  .body {
    position: relative;
    margin: 8px 0;
  }

  .hours {
    position: relative;
  }

  .hour {
    position: absolute;
    right: 8px;
    transform: translateY(-50%);
    font-size: 11px;
    color: var(--label-2);
  }

  .column {
    position: relative;
    border-left: 1px solid var(--separator);
  }

  .line {
    position: absolute;
    left: 0;
    right: 0;
    height: 1px;
    background: var(--separator);
  }

  .block {
    position: absolute;
    display: flex;
    flex-direction: column;
    gap: 1px;
    box-sizing: border-box;
    padding: 4px 6px 4px 8px;
    border: none;
    border-left: 3px solid var(--solid);
    border-radius: 6px;
    background: var(--tint);
    color: var(--text);
    text-align: left;
    overflow: hidden;
  }

  /* Een blok komt onder de muis 1 px omhoog. Geen filter en geen vergroting: die moet de
     WebView na elke start eerst opbouwen, en dat gaf gehaper bij de eerste hover. */
  .block {
    transition: transform var(--dur-fast) var(--ease-out);
  }

  .block:hover {
    z-index: 2;
    transform: translateY(-1px);
  }

  /* Het blok dat je versleept blijft vaag staan, zodat je ziet waar het vandaan komt.
     Met .calendar ervoor: sterker dan de 0.6 van een blok dat wijkt of niet doorgaat. */
  .calendar .block.lifted {
    opacity: 0.35;
  }

  /* Tijdens het slepen reageren de andere blokken niet op de muis die erover gaat. */
  .dragging {
    cursor: grabbing;
  }

  .dragging .block {
    pointer-events: none;
  }

  /* Geen tekst selecteren in het rooster: een selectie zou het slepen afbreken. */
  .body,
  .top {
    user-select: none;
  }

  /* Boven- en onderrand van een blok: daar trek je het langer of korter. */
  .grip {
    position: absolute;
    left: 0;
    right: 0;
    height: 6px;
    cursor: ns-resize;
  }

  .grip.top {
    top: 0;
  }

  .grip.bottom {
    bottom: 0;
  }

  /* Een klein streepje toont waar je trekt. Het staat er altijd en wordt alleen zichtbaar. */
  .grip::after {
    content: "";
    position: absolute;
    left: 50%;
    width: 18px;
    height: 3px;
    margin-left: -9px;
    border-radius: 2px;
    background: var(--solid);
    opacity: 0;
    transition: opacity var(--dur-fast) var(--ease-out);
  }

  .grip.top::after {
    top: 1px;
  }

  .grip.bottom::after {
    bottom: 1px;
  }

  .block:hover .grip::after,
  .block.stretching .grip::after {
    opacity: 0.55;
  }

  .block.short .grip {
    height: 4px;
  }

  /* Tijdens het trekken: overal de pijl op en neer, en de andere blokken reageren niet. */
  .resizing {
    cursor: ns-resize;
  }

  .resizing .block {
    pointer-events: none;
  }

  .block.stretching {
    z-index: 3;
  }

  /* Een eigen activiteit zonder uur kan je oppakken en in het rooster op een uur zetten. */
  .chip.movable {
    cursor: grab;
  }

  .calendar .chip.lifted {
    opacity: 0.35;
  }

  .slot {
    position: absolute;
    left: 2px;
    right: 2px;
    border-radius: 6px;
    /* In de kleur van het blok zelf, zodat je ziet wat er landt. */
    background: color-mix(in srgb, var(--solid) 24%, transparent);
    pointer-events: none;
  }

  /* position: fixed, zodat de kopie ook buiten het rooster zichtbaar blijft (tot op de
     prullenbak). Ze beweegt alleen met transform. */
  .ghost {
    position: fixed;
    left: 0;
    top: 0;
    z-index: 30;
    opacity: 0;
    pointer-events: none;
    will-change: transform;
  }

  .ghost.on {
    opacity: 0.94;
  }

  .ghost-card {
    display: flex;
    flex-direction: column;
    gap: 1px;
    box-sizing: border-box;
    height: 100%;
    padding: 4px 6px 4px 8px;
    border-left: 3px solid var(--solid);
    border-radius: 6px;
    /* De tint is doorschijnend: een dichte laag eronder houdt de tekst leesbaar boven andere blokken. */
    background: linear-gradient(var(--tint), var(--tint)), var(--bg-card);
    color: var(--text);
    overflow: hidden;
    transform-origin: inherit;
    transition:
      transform var(--dur-fast) var(--ease-out),
      opacity var(--dur-fast) var(--ease-out);
  }

  .ghost.binned .ghost-card {
    transform: scale(0.45);
    opacity: 0.7;
  }

  .ghost-title {
    font-size: 12px;
    font-weight: 600;
    line-height: 16px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ghost-time {
    font-size: 11px;
    line-height: 14px;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .block-title {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: var(--lines);
    line-clamp: var(--lines);
    overflow: hidden;
    font-size: 12px;
    font-weight: 600;
    line-height: 16px;
    overflow-wrap: anywhere;
  }

  .block-meta {
    font-size: 11px;
    line-height: 14px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    opacity: 0.85;
  }

  /* Voorrang: het gekozen blok ligt bovenop en krijgt een schaduw. */
  .block.priority {
    z-index: 1;
    box-shadow: 0 1px 4px rgb(0 0 0 / 0.18);
  }

  /* Wijkt voor een blok met voorrang: gestreept en vager, maar nog leesbaar. */
  .block.yielded {
    background: repeating-linear-gradient(135deg, var(--tint) 0 6px, transparent 6px 12px);
    border-left-style: dashed;
    opacity: 0.6;
  }

  .block.yielded .block-title {
    font-weight: 500;
  }

  /* Gaat niet door: ook doorstreept, zodat je het verschil ziet met een blok dat moet wijken. */
  .block.cancelled .block-title,
  .chip.cancelled .chip-title {
    text-decoration: line-through;
  }

  .chip.cancelled {
    background: repeating-linear-gradient(135deg, var(--tint) 0 6px, transparent 6px 12px);
    opacity: 0.6;
  }

  /* Een kort blok (bv. 30 min) heeft alleen plaats voor de titel. */
  .block.short .block-meta {
    display: none;
  }

  /* Minder ruimte boven en onder, anders wordt de titel van een blok van een half uur afgesneden. */
  .block.short {
    padding-top: 1px;
    padding-bottom: 1px;
  }

  /* De rode lijn van "nu", over de hele kolom van vandaag. */
  .now {
    position: absolute;
    left: 0;
    right: 0;
    height: 2px;
    margin-top: -1px;
    background: var(--status-failed);
    pointer-events: none;
    z-index: 1;
  }

  .now-dot {
    position: absolute;
    left: -4px;
    top: -3px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--status-failed);
  }
</style>
