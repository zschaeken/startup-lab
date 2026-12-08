<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import Icon from "./Icon.svelte";
  import { modal } from "./modal.ts";
  import { sentence } from "./format.ts";
  import { kindInfo } from "./guide.ts";
  import type { FeedRow } from "./types.ts";

  let {
    feed,
    onclose,
    onsaved,
    onguide,
  }: {
    feed: FeedRow;
    onclose: () => void;
    /** Na bewaren of verwijderen: de lijst en de agenda opnieuw laden. */
    onsaved: () => void;
    /** "Hoe vind ik deze link?": de gids voor deze soort, die de link meteen vervangt. */
    onguide: (feed: FeedRow) => void;
  } = $props();

  // Startwaarde uit de prop: daarna is het een eigen invulveld.
  // svelte-ignore state_referenced_locally
  let name = $state(feed.name);
  // Leeg = de link blijft dezelfde. Zo komt de link pas in het venster als de
  // gebruiker zelf op "Toon" klikt, en niet bij elke screenshot van dit venster.
  let url = $state("");
  let shown = $state(false);
  let confirmDelete = $state(false);
  let busy = $state(false);
  let problem = $state<string | null>(null);

  async function run(action: () => Promise<unknown>) {
    busy = true;
    try {
      await action();
      problem = null;
      onsaved();
    } catch (err) {
      problem = sentence(err);
    } finally {
      busy = false;
    }
  }

  async function show() {
    try {
      url = await invoke<string>("load_feed_url", { id: feed.id });
      shown = true;
    } catch (err) {
      problem = sentence(err);
    }
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    run(() => invoke("update_feed", { id: feed.id, name, url: url.trim() === "" ? null : url }));
  }

  function remove() {
    run(() => invoke("delete_feed", { id: feed.id }));
  }

  // Wie al iets typte, sluit het venster niet meer per ongeluk met een klik ernaast.
  let touched = false;
</script>

<div class="backdrop" role="presentation" onclick={() => !touched && onclose()}></div>

<form class="sheet" use:modal={onclose} oninput={() => (touched = true)} onsubmit={save} aria-label="Agenda wijzigen">
  <header>
    <div class="heading">
      <span class="tile" data-color={kindInfo(feed.kind).color}>{kindInfo(feed.kind).letter}</span>
      <div>
        <h2>Agenda wijzigen</h2>
        <p class="subtitle">{kindInfo(feed.kind).label}</p>
      </div>
    </div>
    <button type="button" class="close" aria-label="Sluiten" onclick={onclose}><Icon name="close" size={14} /></button>
  </header>

  <label class="field">
    <span class="label">Naam</span>
    <input bind:value={name} maxlength="40" required />
  </label>

  <div class="field">
    <div class="label-row">
      <label class="label" for="feed-url">Link</label>
      {#if !shown}<button type="button" class="link" onclick={show}>Toon</button>{/if}
    </div>
    <input
      id="feed-url"
      bind:value={url}
      placeholder="{feed.url_hint} (verborgen, plak hier een nieuwe link)"
      spellcheck="false"
      autocomplete="off"
    />
    <p class="hint">De link is verborgen, zodat hij niet op een screenshot belandt.</p>
    <button type="button" class="link" onclick={() => onguide(feed)}>Hoe vind ik deze link?</button>
  </div>

  {#if confirmDelete}
    <div class="confirm">
      <p>
        {feed.name} verwijderen? De lessen en deadlines van deze agenda verdwijnen uit de app. Je kan hem later
        opnieuw koppelen.
      </p>
      <div class="buttons">
        <button type="button" class="plain" onclick={() => (confirmDelete = false)} disabled={busy}>Nee</button>
        <button type="button" class="danger" onclick={remove} disabled={busy}>Ja, verwijderen</button>
      </div>
    </div>
  {/if}

  {#if problem}<p class="problem">{problem}</p>{/if}

  <footer>
    <button type="button" class="delete" onclick={() => (confirmDelete = true)} disabled={busy || confirmDelete}>
      Verwijderen
    </button>
    <button type="button" class="plain" onclick={onclose}>Annuleren</button>
    <button type="submit" class="primary" disabled={busy}>{busy ? "Bezig..." : "Bewaren"}</button>
  </footer>
</form>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 20;
    background: rgb(0 0 0 / 0.18);
  }

  /* Midden in het venster met inset en margin auto, niet met transform (zie ActivityDialog). */
  .sheet {
    position: fixed;
    z-index: 21;
    inset: 0;
    margin: auto;
    height: fit-content;
    display: flex;
    flex-direction: column;
    gap: 12px;
    width: 440px;
    max-width: calc(100vw - 32px);
    max-height: calc(100vh - 32px);
    overflow-y: auto;
    box-sizing: border-box;
    padding: 18px;
    border-radius: 14px;
    background: var(--bg-card);
    box-shadow: var(--shadow-popover);
  }

  header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
  }

  .heading {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 600;
  }

  .subtitle {
    margin: 0;
    font-size: 12px;
    color: var(--label-2);
  }

  .tile {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 8px;
    background: var(--solid);
    color: #fff;
    font-weight: 700;
  }

  .close {
    display: flex;
    padding: 4px;
    border: none;
    border-radius: 6px;
    background: none;
    color: var(--label-2);
  }

  .close:hover {
    background: var(--bg-control);
  }

  .field {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 4px;
  }

  .field > .link {
    align-self: flex-start;
  }

  .label-row {
    display: flex;
    justify-content: space-between;
  }

  .label {
    font-size: 12px;
    color: var(--label-2);
  }

  input {
    box-sizing: border-box;
    min-height: 30px;
    padding: 4px 8px;
    border: 1px solid var(--separator);
    border-radius: 8px;
    background: var(--bg-window);
    color: var(--label);
    font: inherit;
  }

  .hint {
    margin: 0;
    font-size: 12px;
    color: var(--label-2);
  }

  .link {
    padding: 0;
    border: none;
    background: none;
    color: var(--accent-text);
    font-size: 12px;
  }

  .confirm {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--bg-window);
  }

  .confirm p {
    margin: 0;
  }

  .buttons {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .problem {
    margin: 0;
    padding: 6px 10px;
    border-left: 3px solid var(--status-failed);
    border-radius: 4px;
    background: var(--bg-window);
  }

  footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding-top: 4px;
  }

  /* Verwijderen links, weg van Bewaren, zodat je er niet per ongeluk op klikt. */
  .delete {
    margin-right: auto;
    padding: 0;
    border: none;
    background: none;
    color: var(--status-failed);
  }

  .primary,
  .plain,
  .danger {
    height: 30px;
    padding: 0 14px;
    border: none;
    border-radius: 8px;
  }

  .primary {
    background: var(--accent);
    color: #fff;
    font-weight: 600;
  }

  .danger {
    background: var(--status-failed);
    color: #fff;
    font-weight: 600;
  }

  .primary:disabled,
  .danger:disabled {
    opacity: 0.6;
  }

  .plain {
    background: var(--bg-control);
  }
</style>
