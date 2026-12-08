<script lang="ts">
  import { WEEKDAYS, parseDate } from "./format.ts";
  import type { DayView, MonthView, WeekItem } from "./types.ts";

  let { month, onday }: { month: MonthView; onday: (date: string) => void } = $props();

  // Meer dan 3 regels per dag tonen we nooit. De rest wordt "+2 meer".
  const MAX_LINES = 3;
  // Hoogte van een regel met zijn tussenruimte, en van wat er altijd staat in een vakje
  // (rand, opvulling en het dagnummer). Moet kloppen met de CSS hieronder.
  const LINE_PX = 15;
  const FIXED_PX = 37;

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
    return count === 0 ? `${date}, niets gepland` : `${date}, ${count} activiteiten. Open de week.`;
  }
</script>

<div class="month">
  <div class="weekdays">
    {#each WEEKDAYS as weekday (weekday)}
      <span>{weekday}</span>
    {/each}
  </div>

  <div
    class="weeks"
    style="grid-template-rows: repeat({month.weeks.length}, minmax(0, 1fr))"
    bind:clientHeight={weeksHeight}
  >
    {#each month.weeks as week (week.start)}
      {#each week.days as day (day.date)}
        {@const all = items(day)}
        {@const shown = shownCount(all.length)}
        <button
          class="day"
          class:outside={parseDate(day.date).getMonth() !== monthIndex}
          class:today={day.is_today}
          aria-label={label(day)}
          onclick={() => onday(day.date)}
        >
          <span class="number">{parseDate(day.date).getDate()}</span>
          {#each all.slice(0, shown) as item, index (index)}
            <span class="line" class:yielded={item.yielded || item.cancelled}
              class:cancelled={item.cancelled} data-color={item.color} title={item.title}>
              <span class="dot"></span>
              {#if item.start_time}<span class="time">{item.start_time}</span>{/if}
              <span class="title">{item.title}</span>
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
    padding: 8px 10px;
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
    gap: 1px;
    min-width: 0;
    min-height: 0;
    padding: 6px;
    overflow: hidden;
    border: none;
    border-right: 1px solid var(--separator);
    border-bottom: 1px solid var(--separator);
    background: none;
    text-align: left;
  }

  .day:hover {
    background: color-mix(in srgb, var(--bg-window) 70%, transparent);
  }

  .number {
    align-self: flex-start;
    display: inline-grid;
    place-items: center;
    min-width: 24px;
    height: 24px;
    flex-shrink: 0;
    border-radius: 12px;
    font-weight: 600;
  }

  .today .number {
    background: var(--accent);
    color: #fff;
  }

  .outside .number,
  .outside .line {
    opacity: 0.4;
  }

  .line {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    flex-shrink: 0;
    font-size: 11px;
    line-height: 14px;
  }

  .dot {
    width: 6px;
    height: 6px;
    flex-shrink: 0;
    border-radius: 50%;
    background: var(--solid);
  }

  .time {
    color: var(--label-2);
    flex-shrink: 0;
  }

  /* In een maandvakje is er plaats voor een regel: de volledige titel staat in de week. */
  .title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .more {
    flex-shrink: 0;
    font-size: 11px;
    line-height: 14px;
    color: var(--label-2);
  }

  /* Wijkt voor een event met voorrang, zoals in de week. */
  .line.yielded {
    opacity: 0.45;
  }

  .line.cancelled .title {
    text-decoration: line-through;
  }
</style>
