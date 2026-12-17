<script lang="ts">
  import { dayLabel } from "../lib/format.ts";
  import type { Snapshot } from "../lib/phone/command.ts";

  // Het eigen blad Instellingen: thema, van wanneer de kopie is, en ontkoppelen.
  let {
    theme,
    snapshot,
    pcDay,
    today,
    ai,
    onaichange,
    onthemechange,
    onunpair,
    onclose,
  }: {
    theme: "auto" | "light" | "dark";
    snapshot: Snapshot | null;
    pcDay: string | null;
    today: string;
    /** "AI gebruiken": uit tot je het zelf aanzet. */
    ai: boolean;
    onaichange: (on: boolean) => void;
    onthemechange: (theme: "auto" | "light" | "dark") => void;
    onunpair: () => Promise<void>;
    onclose: () => void;
  } = $props();

  const THEMES = [
    { id: "auto", label: "Automatisch" },
    { id: "light", label: "Licht" },
    { id: "dark", label: "Donker" },
  ] as const;

  let asked = $state(false);
  let busy = $state(false);
  let problem = $state<string | null>(null);

  function when(stamp: string): string {
    return `${dayLabel(stamp.slice(0, 10), today).toLowerCase()} om ${stamp.slice(11, 16)}`;
  }

  async function unpair() {
    if (!asked) {
      asked = true;
      return;
    }
    busy = true;
    try {
      await onunpair();
    } catch {
      problem = "Ontkoppelen kan alleen met internet. Ontkoppel anders op je pc.";
      asked = false;
    } finally {
      busy = false;
    }
  }
</script>

<div class="backdrop" role="presentation" onclick={onclose}></div>
<div class="sheet" role="dialog" aria-label="Instellingen">
  <header>
    <h2>Instellingen</h2>
    <button class="done" onclick={onclose}>Klaar</button>
  </header>

  <section>
    <h3>Thema</h3>
    <div class="seg" role="group" aria-label="Thema">
      {#each THEMES as option (option.id)}
        <button class:selected={theme === option.id} aria-pressed={theme === option.id} onclick={() => onthemechange(option.id)}>
          {option.label}
        </button>
      {/each}
    </div>
    <p class="hint">Automatisch volgt je gsm.</p>
  </section>

  <section>
    <h3>Je pc</h3>
    <p class="row">
      {#if snapshot}Je sjablonen kwamen {when(snapshot.made)}.{:else}Je pc stuurde nog niets.{/if}
    </p>
    {#if pcDay}<p class="row">Je pc was laatst online: {dayLabel(pcDay, today).toLowerCase()}.</p>{/if}
  </section>

  <section>
    <h3>AI</h3>
    <label class="row toggle">
      <span>AI gebruiken</span>
      <input class="switch" type="checkbox" checked={ai} onchange={(event) => onaichange(event.currentTarget.checked)} />
    </label>
    <p class="hint">
      Uit: alles gebeurt op je gsm. Aan: begrijp ik een zin niet goed, dan kan je hem met een tik laten lezen door een AI-model op onze
      server. Alleen die zin gaat mee, ook een naam die erin staat. Je agenda gaat nooit mee en onze server bewaart de zin niet.
      Hoogstens 20 zinnen per dag.
    </p>
  </section>

  <section>
    <button class="btn danger wide" disabled={busy} onclick={unpair}>{asked ? "Zeker? Ontkoppel dit toestel" : "Ontkoppel dit toestel"}</button>
    <p class="hint">Alles op de server en op deze gsm is dan weg. Je agenda op je pc blijft.</p>
    {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
  </section>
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
    gap: 18px;
    max-height: 90dvh;
    overflow-y: auto;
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

  section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  h3 {
    margin: 0;
    color: var(--label-2);
    font-size: 13px;
    font-weight: 600;
    text-transform: uppercase;
  }

  .seg button {
    flex: 1;
    min-height: 36px;
    font-size: 15px;
  }

  .row {
    margin: 0;
    padding: 12px 14px;
    border-radius: 12px;
    background: var(--bg-card);
    font-size: 15px;
  }

  .toggle {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .hint {
    margin: 0;
    color: var(--label-2);
    font-size: 13px;
  }

  .wide {
    height: 48px;
    font-size: 16px;
  }

  .problem {
    margin: 0;
    color: var(--status-failed);
    font-size: 14px;
  }
</style>
