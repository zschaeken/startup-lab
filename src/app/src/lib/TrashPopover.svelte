<script lang="ts">
  import Icon from "./Icon.svelte";
  import { modal } from "./modal.ts";
  import { FAST, fade, pop } from "./motion.ts";
  import { parseDate, shortDate } from "./format.ts";
  import type { TrashItem } from "./types.ts";

  let {
    items,
    anchor,
    onclose,
    onrestore,
  }: {
    /** Wat er in de prullenbak ligt. `null` zolang het nog laadt. */
    items: TrashItem[] | null;
    /** De prullenbakknop: de lijst hangt eronder. */
    anchor: DOMRect;
    onclose: () => void;
    onrestore: (item: TrashItem) => void;
  } = $props();

  const WIDTH = 340;
  const MARGIN = 12;

  // Rechts uitgelijnd met de knop, maar altijd binnen het venster.
  const left = $derived(Math.max(MARGIN, Math.min(anchor.right - WIDTH, window.innerWidth - WIDTH - MARGIN)));
  const top = $derived(anchor.bottom + 8);

  function when(item: TrashItem): string {
    // "wo 9 dec 2026" zonder het jaar: dat weet je zelf.
    const day = shortDate(parseDate(item.date)).split(" ").slice(0, 3).join(" ");
    if (!item.start_time) return day;
    return item.end_time ? `${day} · ${item.start_time} - ${item.end_time}` : `${day} · ${item.start_time}`;
  }

  function daysLeft(days: number): string {
    return days === 1 ? "nog 1 dag" : `nog ${days} dagen`;
  }
</script>

<!-- Klik naast de lijst sluit ze. Het toetsenbord heeft Escape. -->
<div class="backdrop" role="presentation" onclick={onclose}></div>

<div
  class="trash"
  role="dialog"
  aria-label="Prullenbak"
  style="left: {left}px; top: {top}px; width: {WIDTH}px; max-height: calc(100vh - {top + MARGIN}px)"
  in:pop|global={{ from: 0.94, origin: "right top" }}
  out:fade|global={{ duration: FAST }}
  use:modal={onclose}
>
  <div class="head">
    <div>
      <h2>Prullenbak</h2>
      <p class="hint">Wat je uit de agenda weghaalt, blijft hier 30 dagen staan.</p>
    </div>
    <button class="close-btn" aria-label="Sluiten" onclick={onclose}><Icon name="close" size={14} /></button>
  </div>

  {#if items === null}
    <!-- Laden duurt maar even: liever niets dan een flits van "leeg". -->
  {:else if items.length === 0}
    <p class="empty">De prullenbak is leeg. Sleep een blok uit de week naar de prullenbak om het weg te halen.</p>
  {:else}
    <ul>
      {#each items as item (item.item_key)}
        <li>
          <div class="text">
            <span class="title">{item.title}</span>
            <span class="meta">{when(item)} · {item.source}</span>
            <span class="meta">{daysLeft(item.days_left)}</span>
          </div>
          <button class="btn small" onclick={() => onrestore(item)}><Icon name="undo" size={12} /> Terugzetten</button>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 10;
  }

  .trash {
    position: fixed;
    z-index: 11;
    display: flex;
    flex-direction: column;
    gap: 10px;
    box-sizing: border-box;
    padding: 14px 16px;
    border-radius: 14px;
    background: var(--bg-card);
    box-shadow: var(--shadow-popover);
  }

  .head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
  }

  h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
  }

  .hint,
  .empty {
    margin: 2px 0 0;
    font-size: 12px;
    color: var(--label-2);
  }

  .empty {
    margin: 0;
    padding: 10px 0 4px;
    border-top: 1px solid var(--separator);
  }

  ul {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
    overflow-y: auto;
    scrollbar-width: thin;
  }

  li {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px 0;
    border-top: 1px solid var(--separator);
  }

  .text {
    display: flex;
    flex-direction: column;
    gap: 1px;
    flex: 1;
    min-width: 0;
  }

  .title {
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .meta {
    font-size: 11px;
    color: var(--label-2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>
