<script lang="ts">
  import Icon from "./Icon.svelte";
  import { WEEKDAYS, pad, parseDate } from "./format.ts";
  import type { DayView, WeekItem, WeekView } from "./types.ts";

  let {
    week,
    now,
    onselect,
    onadd,
  }: {
    week: WeekView;
    now: Date;
    onselect: (item: WeekItem, date: string, element: HTMLElement) => void;
    /** Dubbelklik op een lege plek: nieuwe activiteit op die dag en dat uur. */
    onadd: (date: string, minute: number) => void;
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

  function blockHeight(item: WeekItem): number {
    return Math.max(18, y(item.end_minute ?? 0) - y(item.start_minute ?? 0) - 2);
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
      `top: ${y(item.start_minute ?? 0) + 1}px`,
      `height: ${blockHeight(item)}px`,
      `left: calc(${item.lane * width}% + 2px)`,
      `width: calc(${width}% - 4px)`,
      `--lines: ${titleLines(item)}`,
    ].join("; ");
  }
</script>

<div class="calendar" bind:clientWidth={calendarWidth}>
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
              data-color={item.color}
              title="{item.title}{item.course_name ? ` (${item.course_name})` : ''}"
              aria-label="Deadline: {item.title}"
              onclick={(event) => onselect(item, day.date, event.currentTarget)}
            >
              <Icon name="flag" size={12} filled />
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
              data-color={item.color}
              title={item.title}
              onclick={(event) => onselect(item, day.date, event.currentTarget)}
            >
              <span class="chip-title">{item.title}</span>
            </button>
          {/each}
        </div>
      {/each}
    </div>
  {/if}

  <div class="scroll" bind:clientHeight={scrollHeight}>
    <div class="row body" style="grid-template-columns: {columns}; height: {gridHeight}px">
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
              data-color={item.color}
              style={blockStyle(item)}
              title="{item.title}, {item.start_time} - {item.end_time}{item.priority && item.overlaps.length > 0 ? ' (voorrang)' : ''}{item.yielded ? ' (een ander event gaat voor)' : ''}{item.cancelled ? ' (gaat niet door)' : ''}"
              onclick={(event) => onselect(item, day.date, event.currentTarget)}
            >
              <span class="block-title">{item.title}</span>
              <!-- Als een tekst: binnen een {#if} gooit Svelte de spatie voor het puntje weg. -->
              <span class="block-meta">{item.location ? `${item.start_time} · ${item.location}` : item.start_time}</span>
            </button>
          {/each}

          {#if day.is_today && showNow}
            <div class="now" style="top: {y(nowMinute)}px"><span class="now-dot"></span></div>
          {/if}
        </div>
      {/each}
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

  /* Een blok komt onder de muis een beetje naar voren. De filter zelf springt (die animeren
     we nooit), alleen de transform loopt vloeiend. */
  .block {
    transition: transform var(--dur-fast) var(--ease-out);
  }

  .block:hover {
    z-index: 2;
    filter: brightness(0.97);
    transform: translateY(-1px) scale(1.02);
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
