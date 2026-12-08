<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { onMount } from "svelte";

  // Zelfde vorm als de structs in hub-core (week.rs en status.rs).
  type WeekItem = {
    source: string;
    kind: string;
    title: string;
    location: string | null;
    url: string | null;
    start_time: string | null;
    end_time: string | null;
  };
  type DayView = { date: string; is_today: boolean; all_day: WeekItem[]; timed: WeekItem[] };
  type WeekView = { start: string; days: DayView[] };
  type StatusView = { name: string; state: "ok" | "old" | "failed" | "never"; label: string };
  type Overview = { settings_path: string; problem: string | null; feeds: StatusView[]; needs_sync: boolean };

  // Hoe vaak de statusteksten ("5 min geleden") vernieuwd worden zolang het venster open is.
  const REFRESH_MS = 60_000;

  let offset = $state(0);
  let week = $state<WeekView | null>(null);
  let overview = $state<Overview | null>(null);
  let syncing = $state(false);
  let error = $state<string | null>(null);

  const dayFormat = new Intl.DateTimeFormat("nl-BE", { weekday: "short", day: "numeric", month: "short" });
  const titleFormat = new Intl.DateTimeFormat("nl-BE", { day: "numeric", month: "long", year: "numeric" });

  // "2026-12-07" met new Date() lezen geeft UTC-middernacht, wat in sommige
  // tijdzones de vorige dag is. Daarom bouwen we de datum zelf in lokale tijd.
  function parseDate(text: string): Date {
    const [year, month, day] = text.split("-").map(Number);
    return new Date(year, month - 1, day);
  }

  function timeText(item: WeekItem): string {
    if (!item.start_time) return "";
    return item.end_time ? `${item.start_time} - ${item.end_time}` : item.start_time;
  }

  async function loadWeek() {
    try {
      week = await invoke<WeekView>("load_week", { offsetWeeks: offset });
      error = null;
    } catch (err) {
      error = String(err);
    }
  }

  async function loadOverview() {
    try {
      overview = await invoke<Overview>("load_overview");
    } catch (err) {
      error = String(err);
    }
  }

  async function syncNow() {
    // Een tweede klik tijdens een sync zou dezelfde feeds dubbel ophalen.
    if (syncing) return;
    syncing = true;
    try {
      await invoke("sync_now");
    } catch (err) {
      error = String(err);
    } finally {
      syncing = false;
    }
    await Promise.all([loadOverview(), loadWeek()]);
  }

  // Bij openen en elke minuut: status vernieuwen en syncen als de data te oud is.
  async function refresh() {
    await loadOverview();
    if (overview?.needs_sync) await syncNow();
  }

  function goToWeek(newOffset: number) {
    offset = newOffset;
    loadWeek();
  }

  onMount(() => {
    loadWeek();
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  });
</script>

<main>
  <header>
    <h1>
      {#if week}Week van {titleFormat.format(parseDate(week.start))}{:else}Student Hub{/if}
    </h1>
    <nav>
      <button onclick={() => goToWeek(offset - 1)}>&lsaquo; Vorige</button>
      <button onclick={() => goToWeek(0)} disabled={offset === 0}>Deze week</button>
      <button onclick={() => goToWeek(offset + 1)}>Volgende &rsaquo;</button>
      <button class="sync" onclick={syncNow} disabled={syncing}>
        {syncing ? "Bezig met syncen..." : "Sync nu"}
      </button>
    </nav>
  </header>

  <section class="status" aria-label="Status per bron">
    {#if overview?.problem}
      <p class="problem">{overview.problem}<br /><code>{overview.settings_path}</code></p>
    {/if}
    {#each overview?.feeds ?? [] as feed (feed.name)}
      <span class="feed {feed.state}"><span class="dot"></span><strong>{feed.name}</strong> {feed.label}</span>
    {/each}
  </section>

  {#if error}
    <p class="problem">{error}</p>
  {/if}

  {#if week}
    <section class="week">
      {#each week.days as day (day.date)}
        <div class="day" class:today={day.is_today}>
          <h2>{dayFormat.format(parseDate(day.date))}</h2>

          {#each day.all_day as item, index (index)}
            {@render event(item)}
          {/each}
          {#each day.timed as item, index (index)}
            {@render event(item)}
          {/each}
          {#if day.all_day.length === 0 && day.timed.length === 0}
            <p class="empty">Niets gepland</p>
          {/if}
        </div>
      {/each}
    </section>
  {/if}
</main>

{#snippet event(item: WeekItem)}
  <article class="event {item.kind}" class:all-day={!item.start_time}>
    {#if item.start_time}<span class="time">{timeText(item)}</span>{/if}
    {#if item.url}
      <!-- Link openen in de gewone browser, niet in het app-venster. -->
      <button class="title link" onclick={() => openUrl(item.url!)}>{item.title}</button>
    {:else}
      <span class="title">{item.title}</span>
    {/if}
    {#if item.location}<span class="location">{item.location}</span>{/if}
  </article>
{/snippet}

<style>
  :global(body) {
    margin: 0;
    font-family: "Segoe UI", -apple-system, system-ui, sans-serif;
    font-size: 14px;
    color: #1a1a1a;
    background: #f5f5f5;
  }

  main {
    display: flex;
    flex-direction: column;
    height: 100vh;
    padding: 12px 16px;
    box-sizing: border-box;
    gap: 8px;
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  h1 {
    font-size: 20px;
    margin: 0;
  }

  nav {
    display: flex;
    gap: 6px;
  }

  button {
    font: inherit;
    padding: 4px 10px;
    border: 1px solid #c8c8c8;
    border-radius: 4px;
    background: #fff;
    cursor: pointer;
  }

  button:disabled {
    cursor: default;
    opacity: 0.5;
  }

  .sync {
    margin-left: 12px;
  }

  .status {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
    font-size: 13px;
    color: #555;
  }

  .feed {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #999;
  }

  .ok .dot {
    background: #2e8b57;
  }

  .old .dot {
    background: #d49a00;
  }

  .failed .dot {
    background: #c0392b;
  }

  .problem {
    margin: 0;
    padding: 6px 10px;
    border-left: 3px solid #c0392b;
    background: #fff;
  }

  .week {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 6px;
  }

  .day {
    background: #fff;
    border: 1px solid #ddd;
    border-radius: 4px;
    padding: 6px;
    overflow-y: auto;
  }

  .day.today {
    border-color: #2b6cb0;
    box-shadow: inset 0 3px 0 #2b6cb0;
  }

  h2 {
    font-size: 13px;
    margin: 0 0 6px;
    text-transform: capitalize;
  }

  .event {
    display: flex;
    flex-direction: column;
    padding: 4px 6px;
    margin-bottom: 4px;
    border-left: 3px solid #999;
    background: #fafafa;
    font-size: 12px;
    overflow-wrap: anywhere;
  }

  .event.outlook {
    border-left-color: #2b6cb0;
  }

  .event.canvas {
    border-left-color: #d9534f;
  }

  .event.all-day {
    background: #fff4f0;
  }

  .time {
    color: #555;
  }

  .title {
    font-weight: 600;
  }

  .title.link {
    padding: 0;
    border: none;
    background: none;
    text-align: left;
    color: inherit;
    text-decoration: underline dotted;
  }

  .location {
    color: #666;
  }

  .empty {
    color: #999;
    font-size: 12px;
    margin: 0;
  }

  @media (prefers-color-scheme: dark) {
    :global(body) {
      color: #eee;
      background: #1e1e1e;
    }

    button,
    .day,
    .problem {
      background: #2a2a2a;
      border-color: #444;
      color: inherit;
    }

    .event {
      background: #333;
    }

    .event.all-day {
      background: #3a2c28;
    }

    .status,
    .time,
    .location {
      color: #aaa;
    }
  }
</style>
