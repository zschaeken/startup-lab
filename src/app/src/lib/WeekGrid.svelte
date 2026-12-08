<script lang="ts">
  import Icon from "./Icon.svelte";
  import { WEEKDAYS, pad, parseDate } from "./format.ts";
  import type { DayView, WeekItem, WeekView } from "./types.ts";

  let {
    week,
    now,
    onselect,
  }: {
    week: WeekView;
    now: Date;
    onselect: (item: WeekItem, date: string, element: HTMLElement) => void;
  } = $props();

  // Hoogte van een uur in pixels. 8 tot 18 uur past zo zonder scrollen in een venster van 800 px.
  const HOUR_PX = 52;
  // Een leeg weekend krijgt een smalle kolom, zodat de weekdagen meer plaats hebben.
  const EMPTY_WEEKEND_PX = 64;

  const hours = $derived(Array.from({ length: week.last_hour - week.first_hour }, (_, i) => week.first_hour + i));
  const gridHeight = $derived(hours.length * HOUR_PX);
  const hasTop = $derived(week.days.some((day) => day.top.length > 0));
  const columns = $derived(
    "52px " + week.days.map((day, index) => (index >= 5 && isEmpty(day) ? `${EMPTY_WEEKEND_PX}px` : "minmax(0, 1fr)")).join(" "),
  );
  const nowMinute = $derived(now.getHours() * 60 + now.getMinutes());
  const showNow = $derived(nowMinute >= week.first_hour * 60 && nowMinute <= week.last_hour * 60);

  function isEmpty(day: DayView): boolean {
    return day.top.length === 0 && day.timed.length === 0;
  }

  function y(minute: number): number {
    return ((minute - week.first_hour * 60) / 60) * HOUR_PX;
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

<div class="calendar">
  <div class="row head" style="grid-template-columns: {columns}">
    <div></div>
    {#each week.days as day, index (day.date)}
      <div class="day-head" class:today={day.is_today}>
        <span class="number">{parseDate(day.date).getDate()}</span>
        <span class="weekday">{WEEKDAYS[index]}</span>
      </div>
    {/each}
  </div>

  {#if hasTop}
    <div class="row top" style="grid-template-columns: {columns}">
      <div class="gutter-icon" title="Deadlines en hele dagen"><Icon name="flag" size={14} /></div>
      {#each week.days as day (day.date)}
        <div class="top-cell">
          {#each day.top as item, index (index)}
            <button
              class="chip"
              data-color={item.color}
              title={item.title}
              onclick={(event) => onselect(item, day.date, event.currentTarget)}
            >
              <span class="chip-title">
                {#if item.is_deadline}<Icon name="flag" size={11} />{/if}
                {item.title}
              </span>
              {#if item.start_time}<span class="chip-meta">{item.start_time}</span>{/if}
            </button>
          {/each}
        </div>
      {/each}
    </div>
  {/if}

  <div class="scroll">
    <div class="row body" style="grid-template-columns: {columns}; height: {gridHeight}px">
      <div class="hours">
        {#each hours.slice(1) as hour (hour)}
          <span class="hour" style="top: {y(hour * 60)}px">{pad(hour)}:00</span>
        {/each}
      </div>

      {#each week.days as day, index (day.date)}
        <div class="column" class:weekend={index >= 5}>
          {#each hours.slice(1) as hour (hour)}
            <div class="line" style="top: {y(hour * 60)}px"></div>
          {/each}

          {#each day.timed as item, itemIndex (itemIndex)}
            <button
              class="block"
              class:short={blockHeight(item) < 34}
              data-color={item.color}
              style={blockStyle(item)}
              title="{item.title}, {item.start_time} - {item.end_time}"
              onclick={(event) => onselect(item, day.date, event.currentTarget)}
            >
              <span class="block-title">{item.title}</span>
              <span class="block-meta">{item.start_time}{#if item.location} · {item.location}{/if}</span>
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
    background: var(--bg-card);
    border-radius: 14px;
    overflow: hidden;
  }

  .row {
    display: grid;
  }

  .day-head {
    display: flex;
    align-items: baseline;
    gap: 6px;
    padding: 10px 8px 8px;
    overflow: hidden;
    white-space: nowrap;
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

  .gutter-icon {
    display: flex;
    justify-content: flex-end;
    padding: 9px 10px 0 0;
    color: var(--label-3);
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

  .chip-meta {
    font-size: 11px;
    opacity: 0.85;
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

  .column.weekend {
    background: color-mix(in srgb, var(--bg-window) 60%, transparent);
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

  .block:hover {
    filter: brightness(0.97);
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
