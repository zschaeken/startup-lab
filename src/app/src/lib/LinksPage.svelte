<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import Icon from "./Icon.svelte";
  import { hostname } from "./format.ts";
  import type { Link } from "./types.ts";

  let {
    links,
    onchange,
    onopen,
  }: {
    links: Link[];
    onchange: () => Promise<void>;
    onopen: (link: Link) => void;
  } = $props();

  // Voorstellen voor groepen, naast de groepen die de gebruiker zelf al maakte.
  const SUGGESTED_GROUPS = ["School", "Werk", "Tools"];

  let search = $state("");
  let formOpen = $state(false);
  let name = $state("");
  let url = $state("");
  let group = $state("");
  let favorite = $state(false);
  let saving = $state(false);
  let formError = $state<string | null>(null);
  let actionError = $state<string | null>(null);
  // Verwijderen gaat in twee klikken, zodat een misklik geen link wist.
  let confirmDelete = $state<number | null>(null);

  const filtered = $derived.by(() => {
    const query = search.trim().toLowerCase();
    if (!query) return links;
    return links.filter((link) => `${link.name} ${link.url} ${link.group}`.toLowerCase().includes(query));
  });

  // Groepen in de volgorde waarin hun eerste link toegevoegd is.
  const groups = $derived.by(() => {
    const result: { name: string; links: Link[] }[] = [];
    for (const link of filtered) {
      let entry = result.find((g) => g.name === link.group);
      if (!entry) {
        entry = { name: link.group, links: [] };
        result.push(entry);
      }
      entry.links.push(link);
    }
    return result;
  });

  const groupOptions = $derived([...new Set([...links.map((link) => link.group), ...SUGGESTED_GROUPS])]);

  function openForm(presetGroup = "") {
    formOpen = true;
    formError = null;
    name = "";
    url = "";
    group = presetGroup;
    favorite = false;
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving) return;
    saving = true;
    try {
      // Rust controleert de naam en de link (alleen http en https). Zijn fouttekst tonen we hier.
      await invoke("add_link", { name, url, group, favorite });
      formOpen = false;
      await onchange();
    } catch (err) {
      formError = String(err);
    } finally {
      saving = false;
    }
  }

  async function run(command: string, args: Record<string, unknown>) {
    try {
      await invoke(command, args);
      actionError = null;
    } catch (err) {
      actionError = String(err);
    }
    confirmDelete = null;
    await onchange();
  }
</script>

<div class="page">
  <header class="toolbar">
    <div>
      <h1>Links</h1>
      <p class="subtitle">
        {links.length === 1 ? "1 link" : `${links.length} links`} · klik om te openen in je browser
      </p>
    </div>
    <div class="actions">
      <label class="search">
        <Icon name="search" size={14} />
        <input type="search" placeholder="Zoek een link" bind:value={search} aria-label="Zoek een link" />
      </label>
      <button class="primary" onclick={() => openForm()}>Link toevoegen</button>
    </div>
  </header>

  {#if actionError}
    <p class="problem">{actionError}</p>
  {/if}

  {#if formOpen}
    <form class="form" onsubmit={save}>
      <label>Naam <input bind:value={name} placeholder="Canvas" required maxlength="60" /></label>
      <label>Link <input bind:value={url} placeholder="canvas.school.be" required /></label>
      <label>
        Groep
        <input bind:value={group} placeholder="Overig" list="link-groups" maxlength="30" />
        <datalist id="link-groups">
          {#each groupOptions as option (option)}<option value={option}></option>{/each}
        </datalist>
      </label>
      <label class="check"><input type="checkbox" bind:checked={favorite} /> In de zijbalk tonen</label>
      {#if formError}<p class="problem">{formError}</p>{/if}
      <div class="form-buttons">
        <button type="button" class="plain" onclick={() => (formOpen = false)}>Annuleren</button>
        <button type="submit" class="primary" disabled={saving}>{saving ? "Bewaren..." : "Bewaren"}</button>
      </div>
    </form>
  {/if}

  <div class="groups">
    {#if links.length === 0 && !formOpen}
      <div class="empty">
        <p>Nog geen links. Voeg de sites toe die je elke dag opent, zoals Canvas, je lesrooster of je werkplanning.</p>
        <button class="primary" onclick={() => openForm("School")}>Eerste link toevoegen</button>
      </div>
    {:else if groups.length === 0 && links.length > 0}
      <p class="empty">Geen link gevonden voor "{search}".</p>
    {/if}

    {#each groups as entry (entry.name)}
      <section>
        <h2>{entry.name}</h2>
        <div class="grid">
          {#each entry.links as link (link.id)}
            <div class="card">
              <button class="open" title={link.url} onclick={() => onopen(link)}>
                {#if link.icon}
                  <span class="tile logo"><img src={link.icon} alt="" /></span>
                {:else}
                  <span class="tile" data-color={link.color}>{link.letter}</span>
                {/if}
                <span class="name">{link.name}</span>
                <span class="domain">{hostname(link.url)}</span>
              </button>
              <span class="arrow"><Icon name="arrowUpRight" size={14} /></span>
              <div class="card-actions">
                <button
                  class="icon-button"
                  class:on={link.favorite}
                  aria-label={link.favorite ? "Uit de zijbalk halen" : "In de zijbalk tonen"}
                  title={link.favorite ? "Uit de zijbalk halen" : "In de zijbalk tonen"}
                  onclick={() => run("set_link_favorite", { id: link.id, favorite: !link.favorite })}
                >
                  <Icon name="star" size={14} filled={link.favorite} />
                </button>
                {#if confirmDelete === link.id}
                  <button class="danger" onclick={() => run("delete_link", { id: link.id })}>Verwijderen?</button>
                {:else}
                  <button
                    class="icon-button"
                    aria-label="Verwijderen"
                    title="Verwijderen"
                    onclick={() => (confirmDelete = link.id)}
                  >
                    <Icon name="trash" size={14} />
                  </button>
                {/if}
              </div>
            </div>
          {/each}
          {#if !search}
            <button class="card add" onclick={() => openForm(entry.name)}>
              <Icon name="plus" size={18} />
              <span>Link toevoegen</span>
            </button>
          {/if}
        </div>
      </section>
    {/each}
  </div>
</div>

<style>
  .page {
    display: flex;
    flex-direction: column;
    gap: 18px;
    flex: 1;
    min-height: 0;
  }

  .toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  h1 {
    margin: 0;
    font-size: 28px;
    font-weight: 700;
  }

  .subtitle {
    margin: 2px 0 0;
    font-size: 12px;
    color: var(--label-2);
  }

  .actions {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .search {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 220px;
    height: 30px;
    padding: 0 10px;
    box-sizing: border-box;
    border-radius: 8px;
    background: var(--bg-control);
    color: var(--label-2);
  }

  .search input {
    flex: 1;
    min-width: 0;
    border: none;
    background: none;
    outline: none;
    color: var(--label);
  }

  .primary {
    height: 30px;
    padding: 0 14px;
    border: none;
    border-radius: 8px;
    background: var(--accent);
    color: #fff;
    font-weight: 600;
  }

  .primary:disabled {
    opacity: 0.6;
  }

  .plain {
    height: 30px;
    padding: 0 14px;
    border: none;
    border-radius: 8px;
    background: var(--bg-control);
  }

  .form {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px 14px;
    padding: 16px;
    border-radius: 14px;
    background: var(--bg-panel);
  }

  .form label {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 12px;
    color: var(--label-2);
  }

  .form input:not([type="checkbox"]) {
    height: 30px;
    padding: 0 8px;
    border: 1px solid var(--separator);
    border-radius: 8px;
    background: var(--bg-window);
    color: var(--label);
  }

  .form .check {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    grid-column: 1 / -1;
  }

  .form .problem,
  .form-buttons {
    grid-column: 1 / -1;
  }

  .form-buttons {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .problem {
    margin: 0;
    padding: 6px 10px;
    border-left: 3px solid var(--status-failed);
    border-radius: 4px;
    background: var(--bg-card);
  }

  .groups {
    display: flex;
    flex-direction: column;
    gap: 22px;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  h2 {
    margin: 0 0 10px;
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--label-2);
  }

  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
    gap: 12px;
  }

  .card {
    position: relative;
    min-height: 120px;
    border-radius: 14px;
    background: var(--bg-panel);
  }

  .open {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    width: 100%;
    height: 100%;
    box-sizing: border-box;
    padding: 16px;
    border: none;
    border-radius: 14px;
    background: none;
    text-align: left;
  }

  .open:hover {
    box-shadow: 0 2px 10px rgb(0 0 0 / 0.08);
  }

  .tile {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    margin-bottom: 12px;
    border-radius: 10px;
    background: var(--solid);
    color: #fff;
    font-size: 20px;
    font-weight: 600;
  }

  /* Met een logo: wit vlak met een fijne rand, zoals een app-icoon. Het logo zelf
     blijft klein genoeg dat ook een favicon van 32 px niet wazig wordt. */
  .tile.logo {
    background: #fff;
    box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.08);
  }

  .tile.logo img {
    width: 28px;
    height: 28px;
    object-fit: contain;
  }

  .name {
    max-width: 100%;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .domain {
    max-width: 100%;
    font-size: 12px;
    color: var(--label-2);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .arrow {
    position: absolute;
    top: 14px;
    right: 14px;
    color: var(--label-2);
    pointer-events: none;
  }

  /* Acties verschijnen pas bij hover of toetsenbordfocus, zodat de kaarten rustig blijven. */
  .card-actions {
    position: absolute;
    top: 8px;
    right: 8px;
    display: none;
    gap: 4px;
  }

  .card:hover .card-actions,
  .card:focus-within .card-actions {
    display: flex;
  }

  .card:hover .arrow,
  .card:focus-within .arrow {
    display: none;
  }

  .icon-button {
    display: flex;
    padding: 5px;
    border: none;
    border-radius: 6px;
    background: var(--bg-control);
    color: var(--label-2);
  }

  .icon-button.on {
    color: var(--status-old);
  }

  .danger {
    height: 24px;
    padding: 0 8px;
    border: none;
    border-radius: 6px;
    background: var(--status-failed);
    color: #fff;
    font-size: 12px;
    font-weight: 600;
  }

  .add {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    border: 1.5px dashed var(--separator);
    background: none;
    color: var(--label-2);
  }

  .add:hover {
    color: var(--accent);
    border-color: var(--accent);
  }

  .empty {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    max-width: 420px;
    margin: 0;
    color: var(--label-2);
  }

  .empty p {
    margin: 0;
  }
</style>
