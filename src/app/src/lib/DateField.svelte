<script lang="ts">
  import { tick } from "svelte";
  import Icon from "./Icon.svelte";
  import { FAST, fade } from "./motion.ts";
  import { WEEKDAYS, dateText, mondayOf, monthYear, parseDate, shortDate } from "./format.ts";

  // Eigen datumkiezer in plaats van <input type="date">. Die van de WebView volgt de taal
  // van Windows (bij Zjef Engels, zondag eerst). Hier: Nederlands en maandag eerst, zoals de agenda.
  let {
    value = $bindable(""),
    min = "",
    label,
  }: {
    /** "2026-12-08", of leeg. */
    value: string;
    /** Eerdere dagen zijn niet te kiezen. */
    min?: string;
    /** Voor schermlezers, bv. "Datum". */
    label: string;
  } = $props();

  const WIDTH = 252;
  const MARGIN = 8;
  // Hoogte van de kalender: kop, weekdagen en voet samen, plus een rij per week.
  const FIXED_HEIGHT = 100;
  const ROW_HEIGHT = 32;

  let open = $state(false);
  let button = $state<HTMLButtonElement | null>(null);
  let popup = $state<HTMLDivElement | null>(null);
  let position = $state({ left: 0, top: 0 });
  // De maand die de kalender toont. Los van de gekozen dag: je kan bladeren zonder te kiezen.
  let shown = $state(new Date());
  // De dag met de toetsenbordfocus.
  let focused = $state("");

  const today = dateText(new Date());

  // Alleen de weken die de maand nodig heeft: 4 tot 6 rijen, niet altijd 6.
  const days = $derived.by(() => {
    const first = new Date(shown.getFullYear(), shown.getMonth(), 1);
    const start = mondayOf(first);
    const daysInMonth = new Date(shown.getFullYear(), shown.getMonth() + 1, 0).getDate();
    // Afronden, want bij de overgang naar zomertijd is een dag geen 24 uur.
    const before = Math.round((first.getTime() - start.getTime()) / 86_400_000);
    const count = Math.ceil((before + daysInMonth) / 7) * 7;
    return Array.from({ length: count }, (_, index) => {
      const day = new Date(start);
      day.setDate(start.getDate() + index);
      return day;
    });
  });

  async function toggle() {
    if (open) {
      open = false;
      return;
    }
    const start = value ? parseDate(value) : new Date();
    shown = new Date(start.getFullYear(), start.getMonth(), 1);
    focused = dateText(start);
    // Onder het veld, of erboven als er onderaan geen plaats is. De echte hoogte in plaats
    // van een ruime schatting: anders springt de kalender in een klein venster te snel naar boven.
    const height = FIXED_HEIGHT + (days.length / 7) * ROW_HEIGHT;
    const rect = button!.getBoundingClientRect();
    const below = rect.bottom + 4;
    const top = below + height <= window.innerHeight - MARGIN ? below : Math.max(MARGIN, rect.top - 4 - height);
    const left = Math.min(rect.left, window.innerWidth - WIDTH - MARGIN);
    position = { left, top };
    open = true;
    await focusDay();
  }

  function choose(date: string) {
    if (min && date < min) return;
    value = date;
    open = false;
    button?.focus();
  }

  function moveMonth(step: number) {
    shown = new Date(shown.getFullYear(), shown.getMonth() + step, 1);
  }

  async function focusDay() {
    await tick();
    popup?.querySelector<HTMLButtonElement>(`[data-date="${focused}"]`)?.focus();
  }

  // Pijltjes per dag en per week, Page Up/Down per maand, zoals in een gewone datumkiezer.
  async function onkeydown(event: KeyboardEvent) {
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (event.key === "Escape") {
      // Niet doorgeven: anders sluit ook het venster rond de datumkiezer.
      event.stopPropagation();
      event.preventDefault();
      open = false;
      button?.focus();
      return;
    }
    const day = parseDate(focused || today);
    if (event.key in steps) day.setDate(day.getDate() + steps[event.key]);
    else if (event.key === "PageUp") day.setMonth(day.getMonth() - 1);
    else if (event.key === "PageDown") day.setMonth(day.getMonth() + 1);
    else return;
    event.preventDefault();
    focused = dateText(day);
    shown = new Date(day.getFullYear(), day.getMonth(), 1);
    await focusDay();
  }
</script>

<button type="button" class="field" bind:this={button} aria-label="{label}: {value ? shortDate(parseDate(value)) : 'geen'}" aria-expanded={open} onclick={toggle}>
  <span class="text" class:empty={!value}>{value ? shortDate(parseDate(value)) : "Kies datum"}</span>
  <Icon name="calendar" size={14} />
</button>

{#if open}
  <div class="backdrop" role="presentation" onclick={() => (open = false)}></div>
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <!-- Alleen vervagen: de kiezer meet zijn eigen plaats, een verschuiving zou die meting storen. -->
  <div
    class="popup"
    in:fade={{ duration: FAST }}
    role="dialog"
    aria-label={label}
    tabindex="-1"
    bind:this={popup}
    style="left: {position.left}px; top: {position.top}px; width: {WIDTH}px"
    {onkeydown}
  >
    <div class="head">
      <strong class="month">{monthYear(shown)}</strong>
      <button type="button" class="nav" aria-label="Vorige maand" onclick={() => moveMonth(-1)}>
        <Icon name="chevronLeft" size={14} />
      </button>
      <button type="button" class="nav" aria-label="Volgende maand" onclick={() => moveMonth(1)}>
        <Icon name="chevronRight" size={14} />
      </button>
    </div>
    <div class="grid">
      {#each WEEKDAYS as weekday (weekday)}<span class="weekday">{weekday}</span>{/each}
      {#each days as day (day.getTime())}
        {@const text = dateText(day)}
        <button
          type="button"
          class="day"
          class:outside={day.getMonth() !== shown.getMonth()}
          class:today={text === today}
          class:chosen={text === value}
          data-date={text}
          tabindex={text === focused ? 0 : -1}
          disabled={Boolean(min) && text < min}
          aria-pressed={text === value}
          onclick={() => choose(text)}
        >
          {day.getDate()}
        </button>
      {/each}
    </div>
    <div class="foot">
      <button type="button" class="link" onclick={() => choose(today)} disabled={Boolean(min) && today < min}>Vandaag</button>
    </div>
  </div>
{/if}

<style>
  .field {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    box-sizing: border-box;
    width: 100%;
    height: 30px;
    padding: 0 10px;
    /* Zelfde wit veld met dunne rand als .input in theme.css. */
    border: 1px solid var(--field-border);
    border-radius: 6px;
    background: var(--bg-card);
    color: var(--label);
    text-align: left;
  }

  .field :global(svg) {
    flex-shrink: 0;
    color: var(--label-2);
  }

  /* Altijd op een regel: in een smal veld liep "Kies een datum" over twee regels uit het veld. */
  .text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .empty {
    color: var(--label-2);
  }

  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 30;
  }

  .popup {
    position: fixed;
    z-index: 31;
    box-sizing: border-box;
    padding: 10px;
    border-radius: 12px;
    background: var(--bg-card);
    box-shadow: var(--shadow-popover);
  }

  .head {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 0 2px 8px 6px;
  }

  /* Maandnamen zijn in het Nederlands klein ("december"): hier met hoofdletter. */
  .month {
    flex: 1;
    font-size: 14px;
  }

  .month::first-letter {
    text-transform: uppercase;
  }

  .nav {
    display: flex;
    padding: 5px;
    border: none;
    border-radius: 6px;
    background: none;
    color: var(--accent);
  }

  .nav:hover {
    background: var(--bg-control);
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    gap: 2px;
  }

  .weekday {
    padding-bottom: 4px;
    text-align: center;
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    color: var(--label-2);
  }

  .day {
    height: 30px;
    border: none;
    border-radius: 15px;
    background: none;
    font-size: 13px;
  }

  .day:hover:not(:disabled) {
    background: var(--bg-control);
  }

  .day.outside {
    color: var(--label-3);
  }

  /* Vandaag in de accentkleur, de gekozen dag als gevulde cirkel: zelfde taal als de dagkoppen in de agenda. */
  .day.today {
    color: var(--accent-text);
    font-weight: 600;
  }

  .day.chosen {
    background: var(--accent);
    color: #fff;
    font-weight: 600;
  }

  .day:disabled {
    color: var(--label-3);
    cursor: default;
    text-decoration: line-through;
  }

  .foot {
    display: flex;
    justify-content: flex-end;
    padding-top: 6px;
  }

  .link {
    padding: 2px 4px;
    border: none;
    background: none;
    color: var(--accent-text);
    font-size: 12px;
    font-weight: 600;
  }

  .link:disabled {
    color: var(--label-3);
  }
</style>
