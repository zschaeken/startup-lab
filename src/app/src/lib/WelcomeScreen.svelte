<script lang="ts">
  import Logo from "./Logo.svelte";
  import { APP_NAME } from "./brand.ts";
  import { KINDS } from "./guide.ts";
  import type { FeedKind } from "./types.ts";

  let {
    onstart,
    onlater,
  }: {
    /** De aangevinkte soorten, in de volgorde van de lijst. */
    onstart: (kinds: FeedKind[]) => void;
    onlater: () => void;
  } = $props();

  // Canvas en Outlook staan aan: dat hebben de meeste studenten. Een andere agenda is extra.
  let picked = $state<Record<FeedKind, boolean>>({ canvas: true, outlook: true, other: false });

  const chosen = $derived(KINDS.map((info) => info.kind).filter((kind) => picked[kind]));
</script>

<section class="welcome" aria-label="Welkom">
  <div class="card">
    <Logo size={56} />
    <h1>Welkom bij {APP_NAME}</h1>
    <p class="intro">
      {APP_NAME} zet je lessen, deadlines en eigen activiteiten samen in een week. Koppel eerst je agenda's. Dat duurt
      een paar minuten, en {APP_NAME} toont stap voor stap waar je elke link vindt.
    </p>

    <div class="options">
      {#each KINDS as info (info.kind)}
        <label class="option">
          <input type="checkbox" bind:checked={picked[info.kind]} />
          <span class="tile" data-color={info.color}>{info.letter}</span>
          <span class="option-text">
            <strong>{info.label}</strong>
            <span>{info.description}</span>
          </span>
        </label>
      {/each}
    </div>

    <button class="primary" onclick={() => onstart(chosen)} disabled={chosen.length === 0}>Start met koppelen</button>
    <button class="link" onclick={onlater}>Later, ik doe het in Instellingen</button>
  </div>
</section>

<style>
  .welcome {
    display: grid;
    place-items: center;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 20px;
    background: var(--bg-content);
  }

  .card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
    width: 420px;
    max-width: 100%;
    padding: 28px;
    box-sizing: border-box;
    border-radius: 16px;
    background: var(--bg-panel);
    text-align: center;
  }

  h1 {
    margin: 0;
    font-size: 24px;
    font-weight: 700;
  }

  .intro {
    margin: 0;
    line-height: 1.45;
    color: var(--label-2);
  }

  .options {
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 100%;
  }

  .option {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 12px;
    border: 1px solid var(--separator);
    border-radius: 10px;
    text-align: left;
    cursor: pointer;
  }

  .option:hover {
    background: var(--bg-window);
  }

  .option input {
    margin: 0;
    accent-color: var(--accent);
  }

  .option-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 12px;
    color: var(--label-2);
  }

  .option-text strong {
    font-size: 13px;
    color: var(--label);
  }

  .tile {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    flex-shrink: 0;
    border-radius: 8px;
    background: var(--solid);
    color: #fff;
    font-weight: 700;
  }

  .primary {
    width: 100%;
    height: 34px;
    border: none;
    border-radius: 8px;
    background: var(--accent);
    color: #fff;
    font-weight: 600;
  }

  .primary:disabled {
    opacity: 0.5;
  }

  .link {
    padding: 0;
    border: none;
    background: none;
    color: var(--accent-text);
  }
</style>
