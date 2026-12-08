<script lang="ts">
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { getVersion } from "@tauri-apps/api/app";
  import Icon, { type IconName } from "./Icon.svelte";
  import Logo from "./Logo.svelte";
  import { APP_NAME } from "./brand.ts";
  import { KIND_LABELS, sentence } from "./format.ts";
  import { kindInfo } from "./guide.ts";
  import { shrinkPhoto } from "./photo.ts";
  import type { Appearance, FeedRow, SettingsCategory, Template } from "./types.ts";

  // Instellingen v2 (Figma "5. Instellingen"): een eigen navigatie in plaats van de zijbalk,
  // met zoeken en vaste categorieen. Een nieuwe instelling wordt een rij in een bestaande
  // categorie. Een nieuwe categorie alleen als er echt geen past.
  let {
    category = $bindable(),
    feeds,
    templates,
    appearance,
    photoUrl,
    onback,
    onaddfeed,
    oneditfeed,
    onedittemplate,
    onchange,
  }: {
    category: SettingsCategory;
    feeds: FeedRow[];
    templates: Template[];
    appearance: Appearance;
    /** De bewaarde foto als blob-URL, of leeg als er geen is. */
    photoUrl: string | null;
    onback: () => void;
    onaddfeed: () => void;
    oneditfeed: (feed: FeedRow) => void;
    /** Leeg = een nieuw sjabloon. */
    onedittemplate: (template: Template | null) => void;
    /** Na bewaren: de pagina laadt de keuze en de foto opnieuw. */
    onchange: () => Promise<void>;
  } = $props();

  const CATEGORIES: { id: SettingsCategory; label: string; icon: IconName }[] = [
    { id: "algemeen", label: "Algemeen", icon: "settings" },
    { id: "weergave", label: "Weergave", icon: "image" },
    { id: "agendas", label: "Agenda's", icon: "calendar" },
    { id: "sjablonen", label: "Sjablonen", icon: "layers" },
  ];

  const TITLES: Record<SettingsCategory, string> = {
    algemeen: "Algemeen",
    weergave: "Weergave",
    agendas: "Agenda's",
    sjablonen: "Sjablonen",
    over: `Over ${APP_NAME}`,
  };

  // ---- Zoeken ----
  // Elke rij met zijn titel en uitleg. Zoeken toont de treffers en dimt de categorieen zonder.
  type SearchRow = { category: SettingsCategory; title: string; hint: string };

  const FIXED_ROWS: SearchRow[] = [
    { category: "algemeen", title: `${APP_NAME} openen als je je aanmeldt`, hint: "Opstarten met Windows of macOS" },
    { category: "algemeen", title: "Op de achtergrond bijwerken", hint: "Elk uur je agenda's ophalen, ook als de app dicht is" },
    { category: "weergave", title: "Achtergrond", hint: "Effen of een eigen foto" },
    { category: "weergave", title: "Foto", hint: "Andere foto kiezen of weghalen" },
    { category: "weergave", title: "Stijl van de foto", hint: "Zacht of duidelijk" },
    { category: "agendas", title: "Agenda toevoegen", hint: "Canvas, Outlook of een andere agenda" },
    { category: "sjablonen", title: "Nieuw sjabloon", hint: "Voor wat vaak terugkomt, zoals je job of training" },
    { category: "over", title: "Versie", hint: `Welke versie van ${APP_NAME} je hebt` },
    { category: "over", title: "Privacy", hint: "Alles blijft op deze computer" },
  ];

  let query = $state("");
  const searching = $derived(query.trim().length > 0);

  const allRows = $derived<SearchRow[]>([
    ...FIXED_ROWS,
    ...feeds.map((feed) => ({ category: "agendas" as const, title: feed.name, hint: kindInfo(feed.kind).label })),
    ...templates.map((template) => ({
      category: "sjablonen" as const,
      title: template.name,
      hint: KIND_LABELS[template.kind],
    })),
  ]);

  const results = $derived.by(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    return allRows.filter((row) => `${row.title} ${row.hint}`.toLowerCase().includes(needle));
  });

  // Treffers per categorie, in de volgorde van de navigatie.
  const resultGroups = $derived(
    [...CATEGORIES.map((entry) => entry.id), "over" as const]
      .map((id) => ({ id, rows: results.filter((row) => row.category === id) }))
      .filter((group) => group.rows.length > 0),
  );

  function hasResults(id: SettingsCategory): boolean {
    return results.some((row) => row.category === id);
  }

  // Het stuk van de titel dat overeenkomt, apart, zodat het in de accentkleur kan.
  function split(text: string): [string, string, string] {
    const needle = query.trim().toLowerCase();
    const at = text.toLowerCase().indexOf(needle);
    if (!needle || at < 0) return [text, "", ""];
    return [text.slice(0, at), text.slice(at, at + needle.length), text.slice(at + needle.length)];
  }

  function open(id: SettingsCategory) {
    query = "";
    category = id;
  }

  // ---- Algemeen ----
  // Null zolang we het systeem nog niet gevraagd hebben: dan staat de schakelaar grijs.
  let backgroundSync = $state<boolean | null>(null);
  let openAtLogin = $state<boolean | null>(null);
  let switchBusy = $state(false);
  let switchProblem = $state<string | null>(null);
  let version = $state("");

  onMount(async () => {
    try {
      [backgroundSync, openAtLogin] = await Promise.all([
        invoke<boolean>("load_background_sync"),
        invoke<boolean>("load_open_at_login"),
      ]);
    } catch (err) {
      switchProblem = sentence(err);
    }
    version = await getVersion().catch(() => "");
  });

  // Een schakelaar die een taak in Windows of macOS maakt. Mislukt het, dan springt
  // hij terug, zodat hij toont wat echt zo is.
  async function toggle(event: Event, command: string, apply: (value: boolean) => void, current: boolean | null) {
    const input = event.currentTarget as HTMLInputElement;
    const wanted = input.checked;
    switchBusy = true;
    try {
      await invoke(command, { enabled: wanted });
      apply(wanted);
      switchProblem = null;
    } catch (err) {
      input.checked = current === true;
      switchProblem = sentence(err);
    } finally {
      switchBusy = false;
    }
  }

  // ---- Weergave ----
  let fileInput = $state<HTMLInputElement | null>(null);
  let busy = $state(false);
  let problem = $state<string | null>(null);

  async function run(action: () => Promise<unknown>) {
    if (busy) return;
    busy = true;
    try {
      await action();
      problem = null;
      await onchange();
    } catch (err) {
      problem = sentence(err);
    } finally {
      busy = false;
    }
  }

  function chooseBackground(background: Appearance["background"]) {
    // Zonder foto opent "Eigen foto" meteen de bestandskeuze.
    if (background === "photo" && !photoUrl) {
      fileInput?.click();
      return;
    }
    run(() => invoke("save_appearance", { appearance: { ...appearance, background } }));
  }

  // Het gewone bestandsvenster van de WebView: geen extra plugin nodig.
  // De bytes gaan ruw naar Rust, dat de soort controleert en de foto kopieert.
  async function photoPicked(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    await run(async () => {
      // Eerst verkleinen: een foto van 5 MB zou anders bij elke start helemaal geladen worden.
      const bytes = await shrinkPhoto(new Uint8Array(await file.arrayBuffer()));
      await invoke("set_background_photo", bytes);
    });
  }

  function chooseStyle(photo_style: Appearance["photo_style"]) {
    run(() => invoke("save_appearance", { appearance: { ...appearance, photo_style } }));
  }

  function hours(template: Template): string {
    const kind = KIND_LABELS[template.kind];
    if (!template.start_time || !template.end_time) return kind;
    return `${kind} · ${template.start_time} - ${template.end_time}`;
  }
</script>

<div class="settings">
  <nav class="side" aria-label="Instellingen">
    <button class="back" onclick={onback}><Icon name="chevronLeft" size={14} /> Terug</button>
    <h1>Instellingen</h1>

    <label class="search">
      <Icon name="search" size={13} />
      <input type="search" placeholder="Zoek in instellingen" bind:value={query} aria-label="Zoek in instellingen" />
    </label>

    {#each CATEGORIES as entry (entry.id)}
      <button
        class="item"
        class:selected={!searching && category === entry.id}
        class:dim={searching && !hasResults(entry.id)}
        aria-current={category === entry.id ? "page" : undefined}
        onclick={() => open(entry.id)}
      >
        <span class="icon"><Icon name={entry.icon} size={15} /></span>
        {entry.label}
      </button>
    {/each}

    <div class="spacer"></div>

    <button
      class="item"
      class:selected={!searching && category === "over"}
      class:dim={searching && !hasResults("over")}
      onclick={() => open("over")}
    >
      <span class="icon"><Icon name="info" size={15} /></span>
      Over {APP_NAME}
    </button>
  </nav>

  <section class="content">
    {#if searching}
      <h2 class="title">Zoeken</h2>
      {#each resultGroups as group (group.id)}
        <h3>{TITLES[group.id]}</h3>
        <div class="group">
          {#each group.rows as row, index (index)}
            {@const [before, hit, after] = split(row.title)}
            <button class="row link" onclick={() => open(row.category)}>
              <span class="text">
                <span class="row-title">{before}<mark>{hit}</mark>{after}</span>
                <span class="hint">{row.hint}</span>
              </span>
              <Icon name="chevronRight" size={13} />
            </button>
          {/each}
        </div>
      {:else}
        <p class="empty">Niets gevonden voor "{query.trim()}".</p>
      {/each}
    {:else}
      <h2 class="title">{TITLES[category]}</h2>

      {#if category === "algemeen"}
        <h3>Opstarten</h3>
        <div class="group">
          <label class="row">
            <span class="text">
              <span class="row-title">{APP_NAME} openen als je je aanmeldt</span>
              <span class="hint">Het venster opent een halve minuut na het aanmelden. Zo staat je week meteen klaar.</span>
            </span>
            <input
              class="switch"
              type="checkbox"
              role="switch"
              checked={openAtLogin === true}
              disabled={openAtLogin === null || switchBusy}
              onchange={(event) => toggle(event, "set_open_at_login", (value) => (openAtLogin = value), openAtLogin)}
            />
          </label>
        </div>

        <h3>Bijwerken</h3>
        <div class="group">
          <label class="row">
            <span class="text">
              <span class="row-title">Op de achtergrond bijwerken</span>
              <span class="hint">
                Elk uur je agenda's ophalen, een paar seconden zonder venster. Ook als de app dicht is.
              </span>
            </span>
            <input
              class="switch"
              type="checkbox"
              role="switch"
              checked={backgroundSync === true}
              disabled={backgroundSync === null || switchBusy}
              onchange={(event) =>
                toggle(event, "set_background_sync", (value) => (backgroundSync = value), backgroundSync)}
            />
          </label>
        </div>
        {#if switchProblem}<p class="problem">{switchProblem}</p>{/if}
      {:else if category === "weergave"}
        <input bind:this={fileInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onchange={photoPicked} />

        <h3>Achtergrond</h3>
        <div class="group">
          <div class="row">
            <span class="text">
              <span class="row-title">Achtergrond</span>
              <span class="hint">Een eigen foto maakt de app acrylic. De foto blijft op deze computer.</span>
            </span>
            <div class="seg" role="group" aria-label="Achtergrond">
              <button
                class:selected={appearance.background === "plain"}
                aria-pressed={appearance.background === "plain"}
                disabled={busy}
                onclick={() => chooseBackground("plain")}>Effen</button
              >
              <button
                class:selected={appearance.background === "photo"}
                aria-pressed={appearance.background === "photo"}
                disabled={busy}
                onclick={() => chooseBackground("photo")}>Eigen foto</button
              >
            </div>
          </div>

          {#if appearance.background === "photo" && photoUrl}
            <div class="row">
              <span class="thumb" style="background-image: url({photoUrl})" role="img" aria-label="Gekozen foto"></span>
              <span class="text">
                <span class="row-title">Foto</span>
                <span class="hint">JPG, PNG of WebP, tot 15 MB</span>
              </span>
              <div class="buttons">
                <button class="btn small" disabled={busy} onclick={() => fileInput?.click()}>Andere foto</button>
                <button class="btn small" disabled={busy} onclick={() => run(() => invoke("remove_background_photo"))}>
                  Weghalen
                </button>
              </div>
            </div>
            <div class="row">
              <span class="text">
                <span class="row-title">Stijl van de foto</span>
                <span class="hint">Zacht maakt je foto wazig en rustig. Bij Duidelijk herken je wat erop staat.</span>
              </span>
              <div class="seg" role="group" aria-label="Stijl van de foto">
                <button
                  class:selected={appearance.photo_style === "soft"}
                  aria-pressed={appearance.photo_style === "soft"}
                  disabled={busy}
                  onclick={() => chooseStyle("soft")}>Zacht</button
                >
                <button
                  class:selected={appearance.photo_style === "clear"}
                  aria-pressed={appearance.photo_style === "clear"}
                  disabled={busy}
                  onclick={() => chooseStyle("clear")}>Duidelijk</button
                >
              </div>
            </div>
          {/if}
        </div>
        {#if busy}<p class="note">Bezig...</p>{/if}
        {#if problem}<p class="problem">{problem}</p>{/if}
      {:else if category === "agendas"}
        <p class="intro">{APP_NAME} haalt je lessen en deadlines uit deze links. Je kan er zoveel toevoegen als je wil.</p>
        <div class="group">
          {#each feeds as feed (feed.id)}
            <div class="row">
              <span class="tile" data-color={kindInfo(feed.kind).color}><Icon name={kindInfo(feed.kind).icon} size={15} /></span>
              <span class="text">
                <span class="row-title">{feed.name}</span>
                <span class="hint status {feed.status.state}">
                  {kindInfo(feed.kind).label} · <span class="dot"></span>{feed.status.label}
                </span>
              </span>
              <button class="btn small" onclick={() => oneditfeed(feed)}>Aanpassen</button>
            </div>
          {/each}
          <button class="row add" onclick={onaddfeed}><Icon name="plus" size={13} /> Agenda toevoegen</button>
        </div>
      {:else if category === "sjablonen"}
        <p class="intro">
          Een sjabloon onthoudt wat vaak terugkomt. Je maakt er een met "Bewaar als sjabloon" als je een activiteit
          toevoegt.
        </p>
        <div class="group">
          {#each templates as template (template.id)}
            <button class="row link" data-color={template.color} onclick={() => onedittemplate(template)}>
              <span class="color-dot"></span>
              <span class="text">
                <span class="row-title">{template.name}</span>
                <span class="hint">{hours(template)}{template.location ? ` · ${template.location}` : ""}</span>
              </span>
              <Icon name="chevronRight" size={13} />
            </button>
          {/each}
          <button class="row add" onclick={() => onedittemplate(null)}><Icon name="plus" size={13} /> Nieuw sjabloon</button>
        </div>
      {:else}
        <div class="group">
          <div class="row">
            <Logo size={32} />
            <span class="text">
              <span class="row-title">{APP_NAME}</span>
              <span class="hint">Versie {version || "onbekend"}</span>
            </span>
          </div>
          <div class="row">
            <span class="text">
              <span class="row-title">Privacy</span>
              <span class="hint">
                Alles blijft op deze computer. Er is geen account en je agenda-links gaan nergens anders heen.
              </span>
            </span>
          </div>
        </div>
      {/if}
    {/if}
  </section>
</div>

<style>
  .settings {
    display: flex;
    flex: 1;
    min-width: 0;
  }

  /* Zelfde plek en vlak als de zijbalk, zodat je voelt dat je in een ander deel van de app zit. */
  .side {
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 240px;
    flex-shrink: 0;
    box-sizing: border-box;
    padding: 14px 12px 12px;
    background: var(--bg-sidebar);
    border-right: var(--sidebar-border);
  }

  .back {
    display: flex;
    align-items: center;
    gap: 2px;
    align-self: flex-start;
    padding: 4px 6px;
    border: none;
    border-radius: 6px;
    background: none;
    color: var(--accent-text);
  }

  .back:hover {
    background: var(--bg-sidebar-selected);
  }

  h1 {
    margin: 0;
    padding: 8px 10px 10px;
    font-size: 22px;
    font-weight: 700;
  }

  .search {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    margin: 0 4px 10px;
    padding: 0 8px;
    border-radius: 7px;
    background: var(--bg-control);
    color: var(--label-2);
  }

  .search input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    background: none;
    color: var(--label);
    font-size: 12px;
  }

  /* De focusrand staat rond het hele zoekvak, niet rond het veld binnenin. */
  .search:focus-within {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .item {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 32px;
    padding: 0 10px;
    border: none;
    border-radius: 8px;
    background: none;
    text-align: left;
    transition: opacity var(--dur-fast);
  }

  .item:hover {
    background: color-mix(in srgb, var(--bg-sidebar-selected) 60%, transparent);
  }

  .item.selected {
    background: var(--bg-sidebar-selected);
    font-weight: 600;
  }

  /* Tijdens het zoeken: categorieen zonder treffer worden vaag. */
  .item.dim {
    opacity: 0.4;
  }

  .icon {
    display: flex;
    color: var(--accent);
  }

  .spacer {
    flex: 1;
  }

  .content {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    overflow-y: auto;
    box-sizing: border-box;
    padding: 24px 32px;
    background: var(--bg-content);
    border-top-left-radius: var(--content-radius);
  }

  .title {
    margin: 0 0 14px;
    font-size: 22px;
    font-weight: 700;
  }

  h3 {
    margin: 14px 0 6px;
    padding-left: 12px;
    font-size: 12px;
    font-weight: 600;
    color: var(--label-2);
  }

  .intro,
  .empty,
  .note {
    max-width: 560px;
    margin: 0 0 12px;
    font-size: 12px;
    color: var(--label-2);
  }

  /* Gegroepeerde lijst zoals in de instellingen van iOS en Windows 11. */
  .group {
    display: flex;
    flex-direction: column;
    max-width: 620px;
    border-radius: 10px;
    background: var(--bg-panel);
    overflow: hidden;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 48px;
    box-sizing: border-box;
    padding: 8px 14px;
    border: none;
    background: none;
    text-align: left;
  }

  /* Dunne lijn tussen rijen, niet boven de eerste. */
  .row + .row {
    border-top: 1px solid var(--separator);
  }

  .row.link {
    color: var(--label-3);
  }

  .row.link:hover,
  .row.add:hover {
    background: color-mix(in srgb, var(--bg-control) 50%, transparent);
  }

  .row.add {
    min-height: 40px;
    gap: 6px;
    color: var(--accent-text);
    font-weight: 600;
  }

  .text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1;
    min-width: 0;
  }

  .row-title {
    color: var(--label);
  }

  mark {
    background: none;
    color: var(--accent-text);
    font-weight: 600;
  }

  .hint {
    font-size: 12px;
    color: var(--label-2);
  }

  .buttons {
    display: flex;
    gap: 6px;
  }

  .thumb {
    width: 56px;
    height: 38px;
    flex-shrink: 0;
    border-radius: 6px;
    background-size: cover;
    background-position: center;
  }

  .tile {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    flex-shrink: 0;
    border-radius: 7px;
    background: var(--solid);
    color: #fff;
    font-weight: 700;
  }

  .color-dot {
    width: 12px;
    height: 12px;
    flex-shrink: 0;
    border-radius: 50%;
    background: var(--solid);
  }

  .status {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  /* Zelfde kleuren als de statusregel onderaan de zijbalk. */
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--status-ok);
  }

  .status.never .dot {
    background: var(--status-never);
  }

  .status.old .dot {
    background: var(--status-old);
  }

  .status.failed {
    color: var(--status-failed);
  }

  .status.failed .dot {
    background: var(--status-failed);
  }

  .problem {
    max-width: 600px;
    margin-top: 10px;
  }
</style>
