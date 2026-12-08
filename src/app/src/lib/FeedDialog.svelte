<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import Icon from "./Icon.svelte";
  import { modal } from "./modal.ts";
  import { FAST, fade, pop } from "./motion.ts";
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

<div class="dialog-backdrop" role="presentation" in:fade|global out:fade|global={{ duration: FAST }} onclick={() => !touched && onclose()}></div>

<form class="dialog" in:pop|global out:pop|global={{ duration: FAST }} use:modal={onclose} oninput={() => (touched = true)} onsubmit={save} aria-label="Agenda aanpassen">
  <header class="dialog-head">
    <div class="heading">
      <span class="tile" data-color={kindInfo(feed.kind).color}><Icon name={kindInfo(feed.kind).icon} size={17} /></span>
      <div>
        <h2>Agenda aanpassen</h2>
        <p class="subtitle">{kindInfo(feed.kind).label}</p>
      </div>
    </div>
    <button type="button" class="close-btn" aria-label="Sluiten" onclick={onclose}><Icon name="close" size={14} /></button>
  </header>

  <div class="form">
    <label class="form-row">
      <span class="form-label">Naam</span>
      <input class="input" bind:value={name} maxlength="40" required />
    </label>

    <div class="form-row">
      <label class="form-label" for="feed-url">Link</label>
      <div class="form-field">
        <input
          class="input"
          id="feed-url"
          bind:value={url}
          placeholder="Plak hier een nieuwe link"
          spellcheck="false"
          autocomplete="off"
        />
        <p class="hint">Nu: {feed.url_hint} De rest is verborgen, zodat de link niet op een screenshot belandt.</p>
        <div class="form-line">
          {#if !shown}<button type="button" class="text-btn" onclick={show}>Toon de link</button>{/if}
          <button type="button" class="text-btn" onclick={() => onguide(feed)}>Hoe vind ik deze link?</button>
        </div>
      </div>
    </div>
  </div>

  {#if confirmDelete}
    <div class="confirm">
      <p>
        {feed.name} verwijderen? De lessen en deadlines van deze agenda verdwijnen uit de app. Je kan hem later
        opnieuw koppelen.
      </p>
      <div class="buttons">
        <button type="button" class="btn" onclick={() => (confirmDelete = false)} disabled={busy}>Nee</button>
        <button type="button" class="btn danger" onclick={remove} disabled={busy}>Ja, verwijderen</button>
      </div>
    </div>
  {/if}

  {#if problem}<p class="problem">{problem}</p>{/if}

  <footer class="dialog-foot">
    <!-- Verwijderen links, weg van Bewaren, zodat je er niet per ongeluk op klikt. -->
    {#if !confirmDelete}
      <button type="button" class="text-btn danger" onclick={() => (confirmDelete = true)} disabled={busy}>Verwijderen</button>
    {/if}
    <span class="grow"></span>
    <button type="button" class="btn" onclick={onclose}>Annuleren</button>
    <button type="submit" class="btn primary" disabled={busy}>{busy ? "Bewaren..." : "Bewaren"}</button>
  </footer>
</form>

<style>
  /* Het venster zelf, de velden en de knoppen komen uit theme.css, zoals bij de andere vensters. */
  .heading {
    display: flex;
    align-items: center;
    gap: 10px;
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

  .hint {
    margin: 0;
    font-size: 12px;
    color: var(--label-2);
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
</style>
