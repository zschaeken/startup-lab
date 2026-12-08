<script lang="ts">
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { APP_NAME } from "./brand.ts";
  import { kindInfo } from "./guide.ts";
  import type { Appearance, FeedRow } from "./types.ts";

  let {
    feeds,
    onaddfeed,
    oneditfeed,
    appearance,
    photoUrl,
    onchange,
  }: {
    feeds: FeedRow[];
    onaddfeed: () => void;
    oneditfeed: (feed: FeedRow) => void;
    appearance: Appearance;
    /** De bewaarde foto als blob-URL, of leeg als er geen is. */
    photoUrl: string | null;
    /** Na bewaren: de pagina laadt de keuze en de foto opnieuw. */
    onchange: () => Promise<void>;
  } = $props();

  let fileInput = $state<HTMLInputElement | null>(null);
  let busy = $state(false);
  let problem = $state<string | null>(null);

  // Rust geeft fouten in kleine letters ("kies eerst een foto"): als zin tonen.
  function sentence(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1) + ".";
  }

  async function run(action: () => Promise<unknown>) {
    if (busy) return;
    busy = true;
    try {
      await action();
      problem = null;
      await onchange();
    } catch (err) {
      problem = sentence(String(err));
    } finally {
      busy = false;
    }
  }

  function choosePlain() {
    run(() => invoke("save_appearance", { appearance: { ...appearance, background: "plain" } }));
  }

  // Zonder foto opent "Eigen foto" meteen de bestandskeuze.
  function choosePhoto() {
    if (!photoUrl) {
      fileInput?.click();
      return;
    }
    run(() => invoke("save_appearance", { appearance: { ...appearance, background: "photo" } }));
  }

  // Het gewone bestandsvenster van de WebView: geen extra plugin nodig.
  // De bytes gaan ruw naar Rust, dat de soort controleert en de foto kopieert.
  async function photoPicked(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    await run(() => invoke("set_background_photo", bytes));
  }

  function chooseStyle(photo_style: Appearance["photo_style"]) {
    run(() => invoke("save_appearance", { appearance: { ...appearance, photo_style } }));
  }

  function removePhoto() {
    run(() => invoke("remove_background_photo"));
  }

  // Null zolang we het systeem nog niet gevraagd hebben: dan staat de schakelaar grijs.
  let backgroundSync = $state<boolean | null>(null);
  let syncBusy = $state(false);
  let syncProblem = $state<string | null>(null);

  onMount(async () => {
    try {
      backgroundSync = await invoke<boolean>("load_background_sync");
    } catch (err) {
      syncProblem = sentence(String(err));
    }
  });

  // Zelfde werkwijze als hierboven: null = nog niet gevraagd, de schakelaar staat grijs.
  let openAtLogin = $state<boolean | null>(null);
  let loginBusy = $state(false);
  let loginProblem = $state<string | null>(null);

  onMount(async () => {
    try {
      openAtLogin = await invoke<boolean>("load_open_at_login");
    } catch (err) {
      loginProblem = sentence(String(err));
    }
  });

  async function toggleOpenAtLogin(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const wanted = input.checked;
    loginBusy = true;
    try {
      await invoke("set_open_at_login", { enabled: wanted });
      openAtLogin = wanted;
      loginProblem = null;
    } catch (err) {
      input.checked = openAtLogin === true;
      loginProblem = sentence(String(err));
    } finally {
      loginBusy = false;
    }
  }

  async function toggleBackgroundSync(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const wanted = input.checked;
    syncBusy = true;
    try {
      await invoke("set_background_sync", { enabled: wanted });
      backgroundSync = wanted;
      syncProblem = null;
    } catch (err) {
      // Mislukt: de schakelaar terugzetten, zodat hij toont wat echt zo is.
      input.checked = backgroundSync === true;
      syncProblem = sentence(String(err));
    } finally {
      syncBusy = false;
    }
  }

</script>

<div class="page">
  <header>
    <h1>Instellingen</h1>
    <p class="subtitle">Alles blijft op deze computer</p>
  </header>

  <section class="card">
    <div>
      <h2>Agenda's</h2>
      <p class="hint">{APP_NAME} haalt je lessen en deadlines uit deze links. Je kan er zoveel toevoegen als je wil.</p>
    </div>
    {#if feeds.length > 0}
      <ul class="feeds">
        {#each feeds as feed (feed.id)}
          <li>
            <span class="tile" data-color={kindInfo(feed.kind).color}>{kindInfo(feed.kind).letter}</span>
            <span class="feed-text">
              <strong>{feed.name}</strong>
              <span class="feed-status {feed.status.state}">
                {kindInfo(feed.kind).label} · <span class="dot"></span>{feed.status.label}
              </span>
            </span>
            <button class="plain" onclick={() => oneditfeed(feed)}>Wijzigen</button>
          </li>
        {/each}
      </ul>
    {/if}
    <button class="add" onclick={onaddfeed}>+ Agenda toevoegen</button>
  </section>

  <section class="card">
    <h2>Achtergrond</h2>
    <div class="segmented" role="group" aria-label="Achtergrond">
      <button class:selected={appearance.background === "plain"} aria-pressed={appearance.background === "plain"} onclick={choosePlain} disabled={busy}>
        Effen
      </button>
      <button class:selected={appearance.background === "photo"} aria-pressed={appearance.background === "photo"} onclick={choosePhoto} disabled={busy}>
        Eigen foto
      </button>
    </div>

    <input bind:this={fileInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onchange={photoPicked} />

    {#if appearance.background === "photo" && photoUrl}
      <div class="photo">
        <div class="thumb" style="background-image: url({photoUrl})" role="img" aria-label="Gekozen foto"></div>
        <div class="buttons">
          <button class="plain" onclick={() => fileInput?.click()} disabled={busy}>Andere foto</button>
          <button class="plain" onclick={removePhoto} disabled={busy}>Weghalen</button>
        </div>
      </div>

      <div class="segmented" role="group" aria-label="Foto">
        <button
          class:selected={appearance.photo_style === "soft"}
          aria-pressed={appearance.photo_style === "soft"}
          onclick={() => chooseStyle("soft")}
          disabled={busy}
        >
          Zacht
        </button>
        <button
          class:selected={appearance.photo_style === "clear"}
          aria-pressed={appearance.photo_style === "clear"}
          onclick={() => chooseStyle("clear")}
          disabled={busy}
        >
          Duidelijk
        </button>
      </div>
      <p class="hint">
        De zijbalk en de inhoud worden acrylic. Zacht maakt je foto wazig en rustig. Bij Duidelijk herken je wat er
        op je foto staat. Kies Zacht als de tekst moeilijk leesbaar is. De foto wordt naar de map van de app gekopieerd
        en gaat nergens anders heen.
      </p>
    {:else}
      <p class="hint">Kies Eigen foto om een foto achter de agenda te zetten. JPG, PNG of WebP, tot 15 MB.</p>
    {/if}

    {#if busy}<p class="hint">Bezig...</p>{/if}
    {#if problem}<p class="problem">{problem}</p>{/if}
  </section>

  <section class="card">
    <h2>Opstarten</h2>
    <label class="switch-row">
      <input
        type="checkbox"
        role="switch"
        checked={openAtLogin === true}
        disabled={openAtLogin === null || loginBusy}
        onchange={toggleOpenAtLogin}
      />
      <span>{APP_NAME} openen als je je aanmeldt op deze computer</span>
    </label>
    <p class="hint">
      Het venster opent dan vanzelf, een halve minuut na het aanmelden. Zo staat je week meteen klaar.
    </p>
    {#if loginProblem}<p class="problem">{loginProblem}</p>{/if}
  </section>

  <section class="card">
    <h2>Bijwerken</h2>
    <label class="switch-row">
      <input
        type="checkbox"
        role="switch"
        checked={backgroundSync === true}
        disabled={backgroundSync === null || syncBusy}
        onchange={toggleBackgroundSync}
      />
      <span>Op de achtergrond bijwerken, ook als de app dicht is</span>
    </label>
    <p class="hint">
      Je computer start Blok dan elk uur een paar seconden zonder venster om je agenda's op te halen. Zo
      staat alles al klaar als je de app opent. Hoe vaak, staat in het instellingenbestand. Uitzetten haalt die taak
      weer weg.
    </p>
    {#if syncProblem}<p class="problem">{syncProblem}</p>{/if}
  </section>
</div>

<style>
  .page {
    display: flex;
    flex-direction: column;
    gap: 18px;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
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

  .card {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 14px;
    max-width: 620px;
    padding: 16px;
    border-radius: 14px;
    background: var(--bg-panel);
  }

  h2 {
    margin: 0;
    font-size: 13px;
    font-weight: 600;
  }

  .segmented {
    display: flex;
    padding: 2px;
    border-radius: 8px;
    background: var(--bg-control);
  }

  .segmented button {
    min-width: 96px;
    height: 26px;
    border: none;
    border-radius: 6px;
    background: none;
    color: var(--label-2);
  }

  .segmented button.selected {
    background: var(--bg-card);
    color: var(--label);
    font-weight: 600;
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.12);
  }

  .photo {
    display: flex;
    align-items: center;
    gap: 14px;
  }

  .thumb {
    width: 144px;
    height: 96px;
    border-radius: 10px;
    background-size: cover;
    background-position: center;
  }

  .buttons {
    display: flex;
    gap: 8px;
  }

  .plain {
    height: 30px;
    padding: 0 14px;
    border: none;
    border-radius: 8px;
    background: var(--bg-control);
  }

  .feeds {
    display: flex;
    flex-direction: column;
    align-self: stretch;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .feeds li {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 0;
    border-bottom: 1px solid var(--separator);
  }

  .feeds li:first-child {
    padding-top: 0;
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

  .feed-text {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    gap: 2px;
  }

  .feed-status {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    color: var(--label-2);
  }

  /* Zelfde kleuren als de statusregel onderaan de zijbalk. */
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--status-ok);
  }

  .feed-status.never .dot {
    background: var(--status-never);
  }

  .feed-status.old .dot {
    background: var(--status-old);
  }

  .feed-status.failed {
    color: var(--status-failed);
  }

  .feed-status.failed .dot {
    background: var(--status-failed);
  }

  .add {
    padding: 0;
    border: none;
    background: none;
    color: var(--accent);
    font-weight: 600;
  }

  .switch-row {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  /* Een gewone checkbox als iOS-schakelaar: toetsenbord en schermlezer blijven werken. */
  input[role="switch"] {
    appearance: none;
    position: relative;
    width: 38px;
    height: 22px;
    margin: 0;
    flex-shrink: 0;
    border-radius: 11px;
    background: var(--bg-control);
    transition: background 0.15s;
  }

  input[role="switch"]::after {
    content: "";
    position: absolute;
    top: 2px;
    left: 2px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.25);
    transition: left 0.15s;
  }

  input[role="switch"]:checked {
    background: var(--status-ok);
  }

  input[role="switch"]:checked::after {
    left: 18px;
  }

  input[role="switch"]:disabled {
    opacity: 0.5;
  }

  input[role="switch"]:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .hint {
    margin: 0;
    font-size: 12px;
    color: var(--label-2);
  }

  .problem {
    margin: 0;
    padding: 6px 10px;
    border-left: 3px solid var(--status-failed);
    border-radius: 4px;
    background: var(--bg-window);
  }
</style>
