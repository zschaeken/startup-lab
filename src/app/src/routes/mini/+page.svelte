<script lang="ts">
  import "#lib/theme.css";
  import { invoke } from "@tauri-apps/api/core";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { onMount } from "svelte";
  import Icon from "#lib/Icon.svelte";
  import { dateText, longDay, sentence } from "#lib/format.ts";
  import { leftText, miniView, soonText } from "#lib/mini.ts";
  import type { Appearance, WeekItem, WeekView } from "#lib/types.ts";

  // Het kleine venster "Vandaag", dat boven andere programma's blijft staan. Een eigen, lichte
  // pagina: ze laadt alleen de week van vandaag en tekent drie lijstjes. Niets van Home of de
  // Agenda wordt hier geladen.

  /** Om de vijf minuten opnieuw vragen: zo ziet het venster wat je in de app veranderde. */
  const RELOAD_MS = 5 * 60_000;

  let week = $state.raw<WeekView | null>(null);
  let now = $state(new Date());
  let problem = $state<string | null>(null);

  const today = $derived(dateText(now));
  const minute = $derived(now.getHours() * 60 + now.getMinutes());
  const view = $derived(miniView(week, today, minute));
  const empty = $derived(view.now.length === 0 && view.next.length === 0 && view.deadlines.length === 0);

  async function load() {
    try {
      week = await invoke<WeekView>("load_week", { offsetWeeks: 0 });
      problem = null;
    } catch (err) {
      problem = sentence(err);
    }
  }

  // Thema en accentkleur zoals in het grote venster. Mislukt het, dan blijft het venster licht en oranje.
  async function loadLook() {
    try {
      const look = await invoke<Appearance>("load_appearance");
      document.documentElement.dataset.theme = look.theme;
      document.documentElement.dataset.accent = look.accent;
    } catch {
      // Niets: de standaard is goed genoeg.
    }
  }

  onMount(() => {
    let loadedAt = Date.now();
    const reload = () => {
      loadedAt = Date.now();
      load();
    };
    reload();
    loadLook();
    // Een keer per minuut: de klok van "nu" en "nog 35 min". Alleen zolang dit venster open is.
    const timer = setInterval(() => {
      const before = dateText(now);
      now = new Date();
      if (dateText(now) !== before || Date.now() - loadedAt > RELOAD_MS) reload();
    }, 60_000);
    // Je klikt op het venster: dan meteen vers, ook het thema.
    const onfocus = () => {
      now = new Date();
      reload();
      loadLook();
    };
    window.addEventListener("focus", onfocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onfocus);
    };
  });

  function close() {
    getCurrentWindow()
      .close()
      // In een gewone browser (de demo) bestaat het venster van Tauri niet.
      .catch(() => window.close());
  }

  function where(item: WeekItem): string {
    return [item.end_time ? `tot ${item.end_time}` : "", item.location ?? ""].filter(Boolean).join(" · ");
  }
</script>

<svelte:head><title>Vandaag</title></svelte:head>

<div class="mini">
  <header data-tauri-drag-region>
    <div class="head-text" data-tauri-drag-region>
      <h1 data-tauri-drag-region>Vandaag</h1>
      <span class="quiet" data-tauri-drag-region>{longDay(now)}</span>
    </div>
    <button class="close" aria-label="Sluiten" title="Sluiten" onclick={close}><Icon name="close" size={13} /></button>
  </header>

  <main>
    {#if problem}
      <p class="problem">{problem}</p>
    {:else if !week}
      <p class="quiet">Even laden.</p>
    {:else if empty}
      <p class="rest">Niets meer vandaag.</p>
      {#if view.done > 0}<p class="quiet">{view.done === 1 ? "1 deadline klaar" : `${view.done} deadlines klaar`}</p>{/if}
    {:else}
      {#if view.now.length > 0}
        <section>
          <h2>Nu</h2>
          {#each view.now as item (item.item_key)}
            <div class="now" data-color={item.color}>
              <strong>{item.title}</strong>
              <span>{leftText(item, minute)}{where(item) ? ` · ${where(item)}` : ""}</span>
            </div>
          {/each}
        </section>
      {/if}

      {#if view.next.length > 0}
        <section>
          <h2>Straks</h2>
          {#each view.next as item (item.item_key)}
            <div class="row" data-color={item.color}>
              <span class="time">{item.start_time}</span>
              <span class="bar"></span>
              <span class="title">{item.title}</span>
              <span class="quiet">{soonText(item, minute) || (item.location ?? "")}</span>
            </div>
          {/each}
          {#if view.more > 0}<p class="quiet more">en nog {view.more}</p>{/if}
        </section>
      {/if}

      {#if view.deadlines.length > 0}
        <section>
          <h2>Deadlines vandaag</h2>
          {#each view.deadlines as item (item.item_key)}
            <div class="row" data-color={item.color}>
              <span class="time">{item.start_time ?? ""}</span>
              <span class="bar"></span>
              <span class="title">{item.title}</span>
            </div>
          {/each}
        </section>
      {/if}
    {/if}
  </main>
</div>

<style>
  .mini {
    display: flex;
    flex-direction: column;
    height: 100vh;
    box-sizing: border-box;
    background: var(--bg-card);
    /* Het venster heeft geen balk van het systeem: een dunne rand maakt de vorm zichtbaar. */
    border: 1px solid var(--separator);
    user-select: none;
  }

  header {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 12px 10px 8px 14px;
  }

  .head-text {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  h1 {
    margin: 0;
    font-size: 17px;
    font-weight: 700;
  }

  .quiet {
    font-size: 12px;
    color: var(--label-2);
  }

  .close {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: none;
    border-radius: 6px;
    background: none;
    color: var(--label-2);
  }

  .close:hover {
    background: var(--bg-control);
    color: var(--label);
  }

  main {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 12px;
    min-height: 0;
    padding: 2px 14px 14px;
    overflow-y: auto;
  }

  section {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  h2 {
    margin: 0 0 1px;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--label-2);
  }

  /* Wat nu bezig is: een vlak in de kleur van het vak, zoals een blok in de agenda. */
  .now {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 8px 10px;
    border-left: 3px solid var(--solid);
    border-radius: 7px;
    background: var(--tint);
    color: var(--text);
  }

  .now strong {
    font-size: 14px;
    line-height: 1.25;
  }

  .now span {
    font-size: 12px;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 22px;
    font-size: 13px;
  }

  .time {
    width: 38px;
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
    color: var(--label-2);
  }

  .bar {
    width: 3px;
    height: 16px;
    flex-shrink: 0;
    border-radius: 2px;
    background: var(--solid);
  }

  .title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .row .quiet {
    flex-shrink: 0;
    max-width: 90px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .more {
    margin: 0 0 0 49px;
  }

  .rest {
    margin: 18px 0 0;
    font-size: 14px;
    text-align: center;
  }

  .rest + .quiet {
    margin: 0;
    text-align: center;
  }

  .problem {
    margin: 0;
    font-size: 12px;
    color: var(--status-failed);
  }
</style>
