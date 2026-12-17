<script lang="ts">
  // Het blad "Vanaf je gsm": alles wat je de laatste dagen op deze gsm toevoegde of aanpaste, met
  // zijn status. Het beginscherm toont alleen het laatste, zodat het invoerveld de hoofdzaak blijft.
  export interface Row {
    id: string;
    /** "undone": de pc draaide het terug na "Ongedaan maken". */
    state: "saved" | "waiting" | "done" | "failed" | "undone";
    name: string;
    when: string;
    status: string;
    /** De pc deed het, en hij kan het nog terugdraaien: de knop "Ongedaan maken" staat erbij. */
    canUndo: boolean;
  }

  let { rows, onundo, onclose }: { rows: Row[]; onundo: (id: string) => void; onclose: () => void } = $props();
</script>

<div class="backdrop" role="presentation" onclick={onclose}></div>
<div class="sheet" role="dialog" aria-label="Vanaf je gsm">
  <header>
    <h2>Vanaf je gsm</h2>
    <button class="done" onclick={onclose}>Klaar</button>
  </header>

  <section class="list" aria-label="Wat je toevoegde of aanpaste">
    {#each rows as row (row.id)}
      <article class="item" data-state={row.state}>
        <span class="mark" aria-hidden="true"></span>
        <div class="what">
          <strong>{row.name}</strong>
          <span>{row.when}</span>
          <span class="status">{row.status}</span>
        </div>
        {#if row.canUndo}
          <button class="undo" onclick={() => onundo(row.id)}>Ongedaan maken</button>
        {/if}
      </article>
    {/each}
  </section>

  <p class="hint">Je ziet hier wat je de laatste zeven dagen op deze gsm toevoegde of aanpaste.</p>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 10;
    background: rgb(0 0 0 / 0.3);
  }

  .sheet {
    position: fixed;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: 11;
    display: flex;
    flex-direction: column;
    gap: 14px;
    max-height: 80dvh;
    padding: 16px 20px calc(env(safe-area-inset-bottom) + 20px);
    border-top: 1px solid var(--separator);
    border-radius: 20px 20px 0 0;
    background: var(--bg-window);
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  h2 {
    margin: 0;
    font-size: 20px;
    font-weight: 700;
  }

  .done {
    border: 0;
    background: none;
    color: var(--accent-text);
    font-size: 17px;
    font-weight: 650;
  }

  /* Alleen de lijst schuift: de titel en Klaar blijven staan. */
  .list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 0;
    overflow-y: auto;
  }

  .item {
    display: flex;
    gap: 10px;
    padding: 12px 14px;
    border-radius: 14px;
    background: var(--bg-card);
  }

  .mark {
    flex: none;
    width: 10px;
    height: 10px;
    margin-top: 6px;
    border-radius: 50%;
    background: var(--label-3);
  }

  .item[data-state="waiting"] .mark {
    background: var(--accent);
  }

  .item[data-state="done"] .mark {
    background: var(--status-ok);
  }

  .item[data-state="failed"] .mark {
    background: var(--status-failed);
  }

  .what {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    font-size: 14px;
  }

  /* Tekstknop rechts, groot genoeg om met een duim te raken. */
  .undo {
    flex: none;
    align-self: center;
    min-height: 44px;
    padding: 0 4px;
    border: 0;
    background: none;
    color: var(--accent-text);
    font-size: 14px;
    font-weight: 650;
  }

  .item[data-state="undone"] strong {
    color: var(--label-2);
    text-decoration: line-through;
  }

  .what strong {
    overflow-wrap: anywhere;
    font-size: 16px;
    font-weight: 650;
  }

  .what span {
    color: var(--label-2);
  }

  .what .status {
    color: var(--label);
    font-size: 13px;
  }

  .item[data-state="failed"] .status {
    color: var(--status-failed);
  }

  .hint {
    margin: 0;
    color: var(--label-2);
    font-size: 13px;
  }
</style>
