<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { untrack } from "svelte";
  import Icon from "./Icon.svelte";
  import { modal } from "./modal.ts";
  import { FAST, fade, pop } from "./motion.ts";
  import { sentence } from "./format.ts";
  import type { Link } from "./types.ts";

  // Link toevoegen of aanpassen, vanuit Start. Vervangt het formulier van de oude pagina Links.
  let {
    link,
    group: presetGroup = "",
    groups,
    favoritesFull,
    onclose,
    onsaved,
  }: {
    /** Leeg = een nieuwe link. */
    link: Link | null;
    /** Groep die al ingevuld staat, bv. als je vanuit een map toevoegt. */
    group?: string;
    /** Groepen die al bestaan, als voorstel in het veld Map. */
    groups: string[];
    /** De zijbalk zit vol: een link die er nog niet staat kan er niet meer bij. */
    favoritesFull: boolean;
    onclose: () => void;
    /** Krijgt de nieuwe link mee (of null na verwijderen), zodat Start er een kaart van kan maken. */
    onsaved: (saved: Link | null) => Promise<void>;
  } = $props();

  // Voorstellen voor mappen, naast de mappen die de gebruiker zelf al maakte.
  const SUGGESTED_GROUPS = ["School", "Werk", "Tools"];

  const start = untrack(() => ({ link, presetGroup }));
  const options = untrack(() => [...new Set([...groups, ...SUGGESTED_GROUPS])]);

  let name = $state(start.link?.name ?? "");
  let url = $state(start.link?.url ?? "");
  let group = $state(start.link?.group ?? start.presetGroup);
  let favorite = $state(start.link?.favorite ?? false);
  // Een link die al in de zijbalk staat mag je er altijd nog uit halen.
  const sidebarFull = untrack(() => favoritesFull && !favorite);
  let saving = $state(false);
  let confirmDelete = $state(false);
  let formError = $state<string | null>(null);

  async function act(action: () => Promise<Link | null>) {
    if (saving) return;
    saving = true;
    try {
      const saved = await action();
      onclose();
      await onsaved(saved);
    } catch (err) {
      // Rust controleert de naam en de link (alleen http en https). Zijn fouttekst tonen we hier.
      formError = sentence(err);
    } finally {
      saving = false;
    }
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    const old = start.link;
    if (!old) {
      act(() => invoke<Link>("add_link", { name, url, group, favorite }));
      return;
    }
    act(async () => {
      await invoke("update_link", { id: old.id, name, url, group });
      if (favorite !== old.favorite) await invoke("set_link_favorite", { id: old.id, favorite });
      return null;
    });
  }

  function remove() {
    const old = start.link;
    if (old)
      act(async () => {
        await invoke("delete_link", { id: old.id });
        return null;
      });
  }

  // Wie al iets typte, sluit het venster niet meer per ongeluk met een klik ernaast.
  let touched = false;
</script>

<div class="dialog-backdrop" role="presentation" in:fade|global out:fade|global={{ duration: FAST }} onclick={() => !touched && onclose()}></div>

<form class="dialog" in:pop|global out:pop|global={{ duration: FAST }} use:modal={onclose} oninput={() => (touched = true)} onsubmit={save} aria-label={start.link ? "Link aanpassen" : "Link toevoegen"}>
  <header class="dialog-head">
    <h2>{start.link ? "Link aanpassen" : "Link toevoegen"}</h2>
    <button type="button" class="close-btn" aria-label="Sluiten" onclick={onclose}><Icon name="close" size={14} /></button>
  </header>

  <div class="form">
    <label class="form-row">
      <span class="form-label">Naam</span>
      <!-- svelte-ignore a11y_autofocus -->
      <input class="input" bind:value={name} placeholder="Bv. Canvas" required maxlength="60" autofocus />
    </label>
    <label class="form-row">
      <span class="form-label">Link</span>
      <input class="input" bind:value={url} placeholder="canvas.school.be" required />
    </label>
    <label class="form-row">
      <span class="form-label">Map</span>
      <input class="input" bind:value={group} placeholder="Overig" list="link-groups" maxlength="30" />
      <datalist id="link-groups">
        {#each options as option (option)}<option value={option}></option>{/each}
      </datalist>
    </label>
    <div class="form-row">
      <span class="form-label"></span>
      <label class="check" class:off={sidebarFull}>
        <input type="checkbox" bind:checked={favorite} disabled={sidebarFull} /> Ook in de zijbalk tonen
      </label>
    </div>
    {#if sidebarFull}
      <div class="form-row">
        <span class="form-label"></span>
        <span class="note">De zijbalk is vol (5 links). Haal er eerst een uit.</span>
      </div>
    {/if}
  </div>

  {#if formError}<p class="problem">{formError}</p>{/if}

  <footer class="dialog-foot">
    {#if start.link && !confirmDelete}
      <button type="button" class="text-btn danger" onclick={() => (confirmDelete = true)}>Verwijderen</button>
    {:else if start.link}
      <button type="button" class="text-btn danger" onclick={remove}>Echt verwijderen</button>
    {/if}
    <span class="grow"></span>
    <button type="button" class="btn" onclick={onclose}>Annuleren</button>
    <button type="submit" class="btn primary" disabled={saving}>
      {saving ? "Bewaren..." : start.link ? "Bewaren" : "Toevoegen"}
    </button>
  </footer>
</form>

<style>
  .check.off {
    color: var(--label-2);
  }

  .note {
    font-size: 12px;
    color: var(--label-2);
  }
</style>
