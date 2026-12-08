<script lang="ts">
  import Icon, { type IconName } from "./Icon.svelte";
  import { dayLabel, dateText, longDay } from "./format.ts";
  import { kindInfo } from "./guide.ts";
  import {
    SINGLE_CARDS,
    cardKind,
    cardSize,
    cleanLayout,
    groupName,
    groupNames,
    linkId,
    moveCard,
    stepCard,
    type CardKind,
  } from "./start.ts";
  import type { ColorName, DatedItem, FeedKind, Link, StartCardId, WeekItem, WeekView } from "./types.ts";

  // Start (Figma "1. Start", Hub v5 rustig): een begroeting, zoeken en kaarten.
  // Achter het potloodje zit de bewerkmodus: slepen, weghalen en kaarten toevoegen.
  let {
    cards,
    links,
    weeks,
    now,
    photoUrl,
    ready,
    modalOpen,
    connected,
    onconnect,
    onsave,
    onopen,
    onlink,
    onselect,
    onphoto,
  }: {
    /** Bewaarde volgorde van de kaarten. */
    cards: StartCardId[];
    links: Link[];
    /** Deze week en volgende week, voor de kaarten Canvas en Outlook. */
    weeks: WeekView[];
    now: Date;
    photoUrl: string | null;
    /** De indeling is geladen. Daarvoor tonen we geen "Start is leeg". */
    ready: boolean;
    /** Er staat een venster of popover open: Escape is dan voor dat venster. */
    modalOpen: boolean;
    /** Welke soorten agenda gekoppeld zijn. Null zolang we dat nog niet weten. */
    connected: FeedKind[] | null;
    /** Opent de gids om een agenda van die soort te koppelen. */
    onconnect: (kind: FeedKind) => void;
    onsave: (cards: StartCardId[]) => void;
    onopen: (link: Link) => void;
    /** Venster om een link toe te voegen (null) of aan te passen. */
    onlink: (link: Link | null, group?: string) => void;
    onselect: (item: WeekItem, date: string, element: HTMLElement) => void;
    /** Naar Instellingen > Weergave om een foto te kiezen. */
    onphoto: () => void;
  } = $props();

  const visible = $derived(cleanLayout(cards, links));
  const today = $derived(dateText(now));

  const greeting = $derived.by(() => {
    const hour = now.getHours();
    if (hour < 6) return "Goedenacht";
    if (hour < 12) return "Goedemorgen";
    if (hour < 18) return "Goedemiddag";
    return "Goedenavond";
  });

  // ---- Kaarten met agenda ----
  // Zoveel regels passen er in een kaart. Is er meer, dan maakt de laatste regel plaats
  // voor "en nog 2", zodat er nooit een halve regel onderaan staat.
  const MAX_DEADLINES = 3;
  const MAX_LESSONS = 2;

  const allDeadlines = $derived<DatedItem[]>(
    weeks
      .flatMap((week) => week.days)
      .filter((day) => day.date >= today)
      .flatMap((day) => day.top.filter((item) => item.is_deadline).map((item) => ({ date: day.date, item }))),
  );
  const deadlines = $derived(allDeadlines.slice(0, MAX_DEADLINES));

  // Zonder gekoppelde agenda zou "Niets in te leveren" een geruststelling zijn die niet klopt.
  function missing(kind: FeedKind): boolean {
    return connected !== null && !connected.includes(kind);
  }

  const nowMinute = $derived(now.getHours() * 60 + now.getMinutes());

  // Alleen de lessen van vandaag die nog niet voorbij zijn, anders staat de kaart 's avonds vol oude lessen.
  const allLessons = $derived(
    (weeks[0]?.days.find((day) => day.date === today)?.timed ?? [])
      .filter((item) => item.kind === "outlook" && !item.cancelled)
      .filter((item) => (item.end_minute ?? 0) > nowMinute),
  );
  const lessons = $derived(allLessons.length <= MAX_LESSONS ? allLessons : allLessons.slice(0, MAX_LESSONS - 1));

  const clock = $derived(`${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`);

  // ---- Zoeken ----
  let query = $state("");
  // De resultaten gaan dicht bij een klik ernaast, maar wat je typte blijft staan.
  let searchOpen = $state(false);
  const found = $derived.by(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    return links.filter((link) => `${link.name} ${link.url} ${link.group}`.toLowerCase().includes(needle)).slice(0, 6);
  });

  function searchKey(event: KeyboardEvent) {
    if (event.key === "Enter" && found.length > 0) {
      onopen(found[0]);
      query = "";
    } else if (event.key === "Escape") {
      query = "";
    }
  }

  // Klik naast het menu of de zoekresultaten: dicht, zoals elk menu.
  function closeOnOutside(event: PointerEvent) {
    const target = event.target as HTMLElement;
    if (adding && !target.closest(".add-wrap")) {
      adding = false;
      pickingGroup = false;
    }
    if (searchOpen && !target.closest(".search-wrap")) searchOpen = false;
  }

  // Escape sluit eerst het menu en pas daarna de bewerkmodus.
  function escapeKey(event: KeyboardEvent) {
    if (event.key !== "Escape" || !editing || modalOpen) return;
    if (adding) {
      adding = false;
      pickingGroup = false;
    } else {
      stopEditing();
    }
  }

  // ---- Bewerkmodus ----
  let editing = $state(false);
  let adding = $state(false);
  let pickingGroup = $state(false);
  // Slepen met pointer events, niet met HTML drag and drop: dat start niet in de WebView van
  // Windows zonder extra Tauri-instelling. Zo werkt het overal hetzelfde.
  const DRAG_THRESHOLD = 5;
  // Waar de muis neerging. Pas na een paar pixels is het slepen, anders is het een klik.
  let press: { id: StartCardId; x: number; y: number } | null = null;
  let dragId = $state<StartCardId | null>(null);
  // Laatste kaart waarover we schoven. Zonder dit springen twee kaarten heen en weer.
  let lastOver: StartCardId | null = null;
  // Volgorde tijdens het slepen. Pas bij loslaten bewaren we ze.
  let dragOrder = $state<StartCardId[] | null>(null);
  // Na het slepen volgt nog een klik op de knop onder de muis. Die mag niets openen.
  let justDragged = false;

  const shown = $derived(dragOrder ?? visible);

  function stopEditing() {
    editing = false;
    adding = false;
    pickingGroup = false;
  }

  function remove(id: StartCardId) {
    onsave(visible.filter((card) => card !== id));
  }

  function add(id: StartCardId) {
    onsave([...visible, id]);
    adding = false;
    pickingGroup = false;
  }

  function pointerDown(event: PointerEvent, id: StartCardId) {
    if (!editing || event.button !== 0) return;
    if ((event.target as HTMLElement).closest(".remove")) return;
    press = { id, x: event.clientX, y: event.clientY };
  }

  function pointerMove(event: PointerEvent) {
    if (!press) return;
    if (!dragId) {
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_THRESHOLD) return;
      dragId = press.id;
      dragOrder = [...visible];
    }
    const under = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-card]");
    const target = under?.dataset.card;
    if (!target || !dragOrder) return;
    // Terug boven de eigen kaart: dan mag dezelfde buurkaart weer wisselen.
    if (target === dragId) {
      lastOver = null;
      return;
    }
    if (target === lastOver) return;
    lastOver = target;
    dragOrder = moveCard(dragOrder, dragId, target);
  }

  function pointerUp() {
    if (dragId && dragOrder) {
      onsave(dragOrder);
      justDragged = true;
      // Volgt er geen klik, dan mag de volgende klik gewoon weer werken.
      setTimeout(() => (justDragged = false), 0);
    }
    press = null;
    dragId = null;
    dragOrder = null;
    lastOver = null;
  }

  function swallowClick(event: MouseEvent) {
    if (!justDragged) return;
    event.stopPropagation();
    event.preventDefault();
    justDragged = false;
  }

  // Ook zonder muis: pijltjes verplaatsen de kaart met de focus, Delete haalt hem weg.
  function cardKey(event: KeyboardEvent, id: StartCardId) {
    if (!editing || event.target !== event.currentTarget) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") onsave(stepCard(visible, id, -1));
    else if (event.key === "ArrowRight" || event.key === "ArrowDown") onsave(stepCard(visible, id, 1));
    else if (event.key === "Delete" || event.key === "Backspace") remove(id);
    else return;
    event.preventDefault();
  }

  // ---- Kaart toevoegen ----
  const CHOICES: { kind: CardKind; label: string; hint: string; color: ColorName; icon: IconName }[] = [
    { kind: "clock", label: "Klok", hint: "Uur en week", color: "indigo", icon: "clock" },
    { kind: "photo", label: "Foto", hint: "Je achtergrond", color: "pink", icon: "image" },
    { kind: "canvas", label: "Canvas", hint: "Wat je moet inleveren", color: kindInfo("canvas").color, icon: kindInfo("canvas").icon },
    { kind: "outlook", label: "Outlook", hint: "Je lessen van vandaag", color: kindInfo("outlook").color, icon: kindInfo("outlook").icon },
    { kind: "link", label: "Link", hint: "Een site die je vaak opent", color: "blue", icon: "link" },
    { kind: "group", label: "Map", hint: "Een groep links", color: "orange", icon: "folder" },
  ];

  const missingGroups = $derived(groupNames(links).filter((name) => !visible.includes(`group:${name}`)));

  function choose(kind: CardKind) {
    if (kind === "link") {
      adding = false;
      onlink(null);
    } else if (kind === "group") {
      pickingGroup = true;
    } else {
      add(kind);
    }
  }

  function chosen(kind: CardKind): boolean {
    return SINGLE_CARDS.includes(kind) && visible.includes(kind);
  }

  function findLink(id: StartCardId): Link | undefined {
    return links.find((link) => link.id === linkId(id));
  }

  function linksOf(id: StartCardId): Link[] {
    return links.filter((link) => link.group === groupName(id));
  }

  // In de bewerkmodus opent een klik op een link het venster om hem aan te passen.
  function clickLink(link: Link) {
    if (editing) onlink(link);
    else onopen(link);
  }
</script>

<svelte:window onpointermove={pointerMove} onpointerup={pointerUp} onpointerdown={closeOnOutside} onkeydown={escapeKey} />

{#snippet tile(link: Link, size: number)}
  {#if link.icon}
    <span class="tile logo" style="--size: {size}px"><img src={link.icon} alt="" /></span>
  {:else}
    <span class="tile" data-color={link.color} style="--size: {size}px">{link.letter}</span>
  {/if}
{/snippet}

<div class="start" class:editing>
  <header class="hero">
    <div class="hello">
      <h1>{greeting}</h1>
      <p class="date">{longDay(now)}</p>
    </div>

    {#if editing}
      <p class="edit-hint">Sleep een kaart om hem te verplaatsen</p>
      <div class="add-wrap">
        <button class="btn" aria-expanded={adding} onclick={() => ((adding = !adding), (pickingGroup = false))}>
          <Icon name="plus" size={13} /> Kaart toevoegen
        </button>
        {#if adding}
          <div class="menu">
            {#if pickingGroup}
              <button class="menu-back" onclick={() => (pickingGroup = false)}>
                <Icon name="chevronLeft" size={13} /> Kies een map
              </button>
              {#each missingGroups as name (name)}
                <button class="choice" onclick={() => add(`group:${name}`)}>
                  <span class="choice-tile" data-color="orange"><Icon name="folder" size={14} /></span>
                  <span class="choice-text"><strong>{name}</strong></span>
                </button>
              {:else}
                <p class="menu-note">Alle mappen staan er al. Een map ontstaat als je een link een map geeft.</p>
              {/each}
            {:else}
              {#each CHOICES as choice (choice.kind)}
                <button class="choice" disabled={chosen(choice.kind)} onclick={() => choose(choice.kind)}>
                  <span class="choice-tile" data-color={choice.color}><Icon name={choice.icon} size={16} /></span>
                  <span class="choice-text">
                    <strong>{choice.label}</strong>
                    <span>{chosen(choice.kind) ? "Staat er al" : choice.hint}</span>
                  </span>
                </button>
              {/each}
            {/if}
          </div>
        {/if}
      </div>
      <button class="btn primary" onclick={stopEditing}>Klaar</button>
    {:else}
      <div class="search-wrap">
        <label class="search">
          <Icon name="search" size={14} />
          <input
            type="search"
            placeholder="Zoek een link"
            bind:value={query}
            onkeydown={searchKey}
            oninput={() => (searchOpen = true)}
            onfocus={() => (searchOpen = true)}
            aria-label="Zoek een link"
          />
        </label>
        {#if searchOpen && query.trim()}
          <div class="results">
            {#each found as link (link.id)}
              <button
                class="result"
                onclick={() => {
                  onopen(link);
                  query = "";
                }}
              >
                {@render tile(link, 18)}
                <span class="result-name">{link.name}</span>
                <span class="result-group">{link.group}</span>
              </button>
            {:else}
              <p class="menu-note">Geen link gevonden.</p>
            {/each}
          </div>
        {/if}
      </div>
      <button class="pencil" title="Start aanpassen" aria-label="Start aanpassen" onclick={() => (editing = true)}>
        <Icon name="pencil" size={14} />
      </button>
    {/if}
  </header>

  <div class="grid" role={editing ? "list" : undefined}>
    {#each shown as id (id)}
      {@const kind = cardKind(id)}
      {@const size = cardSize(id)}
      <!-- In de bewerkmodus krijgt een kaart de focus: pijltjes verplaatsen hem, Delete haalt hem weg. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div
        class="card {kind}"
        class:dragging={dragId === id}
        style="grid-column: span {size.cols}; grid-row: span {size.rows}"
        role={editing ? "listitem" : undefined}
        tabindex={editing ? 0 : undefined}
        data-card={id}
        onpointerdown={(event) => pointerDown(event, id)}
        onclickcapture={swallowClick}
        onkeydown={(event) => cardKey(event, id)}
      >
        {#if editing}
          <button class="remove" aria-label="Kaart weghalen" title="Weghalen" onclick={() => remove(id)}>
            <Icon name="minus" size={12} />
          </button>
        {/if}

        {#if kind === "canvas"}
          <h2><span class="mini" data-color={kindInfo("canvas").color}><Icon name={kindInfo("canvas").icon} size={11} /></span> Canvas</h2>
          {#if missing("canvas")}
            <button class="btn small connect" onclick={() => onconnect("canvas")}>Canvas koppelen</button>
          {:else}
          <div class="list">
            {#each deadlines as { date, item }, index (index)}
              <button class="entry" data-color={item.color} onclick={(event) => onselect(item, date, event.currentTarget)}>
                <span class="bar"></span>
                <span class="entry-text">
                  <span class="entry-title">{item.title}</span>
                  <span class="entry-meta">{dayLabel(date, today)}{item.course_name ? ` · ${item.course_name}` : ""}</span>
                </span>
              </button>
            {:else}
              <p class="quiet">Niets in te leveren</p>
            {/each}
            {#if allDeadlines.length > deadlines.length}
              <p class="quiet rest">en nog {allDeadlines.length - deadlines.length}</p>
            {/if}
          </div>
          {/if}
        {:else if kind === "outlook"}
          <h2><span class="mini" data-color={kindInfo("outlook").color}><Icon name={kindInfo("outlook").icon} size={11} /></span> Vandaag</h2>
          {#if missing("outlook")}
            <button class="btn small connect" onclick={() => onconnect("outlook")}>Outlook koppelen</button>
          {:else}
          <div class="list">
            {#each lessons as item, index (index)}
              <button
                class="lesson"
                class:now={(item.start_minute ?? 0) <= nowMinute}
                onclick={(event) => onselect(item, today, event.currentTarget)}
              >
                <span class="lesson-time">{item.start_time}</span>
                <span class="entry-title">{item.title}</span>
              </button>
            {:else}
              <p class="quiet">Geen lessen meer vandaag</p>
            {/each}
            {#if allLessons.length > lessons.length}
              <p class="quiet rest">en nog {allLessons.length - lessons.length}</p>
            {/if}
          </div>
          {/if}
        {:else if kind === "clock"}
          <div class="clock">
            <span class="time">{clock}</span>
            <span class="quiet">{weeks[0] ? `Week ${weeks[0].week_number}` : ""}</span>
          </div>
        {:else if kind === "photo"}
          {#if photoUrl}
            <div class="photo" style="background-image: url({photoUrl})" role="img" aria-label="Je achtergrond"></div>
            <!-- Nooit tekst rechtstreeks op de foto: het onderschrift staat op een eigen vlak. -->
            <span class="caption">Je achtergrond</span>
          {:else}
            <div class="photo empty">
              <button class="btn small" onclick={onphoto}>Kies een foto</button>
            </div>
          {/if}
        {:else if kind === "link"}
          {@const link = findLink(id)}
          {#if link}
            <button class="link-card" title={link.url} onclick={() => clickLink(link)}>
              {@render tile(link, 30)}
              <span class="link-name">{link.name}</span>
            </button>
          {/if}
        {:else if kind === "group"}
          <h2><Icon name="folder" size={13} /> {groupName(id)}</h2>
          <div class="apps">
            {#each linksOf(id) as link (link.id)}
              <button class="app" title={link.url} onclick={() => clickLink(link)}>
                {@render tile(link, 28)}
                <span class="app-name">{link.name}</span>
              </button>
            {/each}
            {#if editing}
              <button class="app" onclick={() => onlink(null, groupName(id))}>
                <span class="tile add" style="--size: 28px"><Icon name="plus" size={14} /></span>
                <span class="app-name">Toevoegen</span>
              </button>
            {/if}
          </div>
        {/if}
      </div>
    {/each}

    {#if ready && visible.length === 0}
      <p class="quiet empty-start">
        Start is leeg. Klik op het potloodje en daarna op "Kaart toevoegen".
      </p>
    {/if}
  </div>
</div>

<style>
  .start {
    display: flex;
    flex-direction: column;
    gap: 18px;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    /* Wat ruimte opzij binnen het scrollvak, anders snijdt het de min-knopjes van de eerste kolom af. */
    margin: 0 -8px;
    padding: 0 8px;
  }

  .hero {
    display: flex;
    align-items: flex-end;
    gap: 10px;
  }

  .hello {
    flex: 1;
    min-width: 0;
  }

  h1 {
    margin: 0;
    font-size: 28px;
    font-weight: 700;
  }

  .date {
    margin: 2px 0 0;
    font-size: 13px;
    color: var(--label-2);
  }

  /* Eerste letter groot: "dinsdag 8 december" wordt "Dinsdag 8 december". */
  .date::first-letter {
    text-transform: uppercase;
  }

  .edit-hint {
    margin: 0 6px 7px 0;
    font-size: 12px;
    color: var(--label-2);
  }

  .search-wrap,
  .add-wrap {
    position: relative;
  }

  .search {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 260px;
    height: 32px;
    box-sizing: border-box;
    padding: 0 10px;
    border-radius: 8px;
    background: var(--bg-panel);
    color: var(--label-2);
  }

  .search input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    background: none;
    color: var(--label);
  }

  /* De focusrand staat rond het hele zoekvak, niet rond het veld binnenin. */
  .search:focus-within {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  /* Het potloodje is bewust stil: je past Start zelden aan. */
  .pencil {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border: none;
    border-radius: 50%;
    background: none;
    color: var(--label-2);
  }

  .pencil:hover {
    background: var(--bg-panel);
    color: var(--accent);
  }

  .results,
  .menu {
    position: absolute;
    top: calc(100% + 6px);
    right: 0;
    z-index: 5;
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 280px;
    box-sizing: border-box;
    padding: 6px;
    border-radius: 12px;
    background: var(--bg-card);
    box-shadow: var(--shadow-popover);
  }

  .result,
  .choice,
  .menu-back {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 8px;
    border: none;
    border-radius: 8px;
    background: none;
    text-align: left;
  }

  .result:hover,
  .choice:hover:not(:disabled),
  .menu-back:hover {
    background: var(--bg-control);
  }

  .choice:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .menu-back {
    color: var(--accent-text);
    font-size: 12px;
  }

  .result-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .result-group,
  .menu-note {
    font-size: 12px;
    color: var(--label-2);
  }

  .menu-note {
    margin: 0;
    padding: 6px 8px;
  }

  .choice-tile {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    flex-shrink: 0;
    border-radius: 8px;
    background: var(--solid);
    color: #fff;
    font-weight: 700;
  }

  .choice-text {
    display: flex;
    flex-direction: column;
    gap: 1px;
    font-size: 12px;
    color: var(--label-2);
  }

  .choice-text strong {
    font-size: 13px;
    font-weight: 600;
    color: var(--label);
  }

  /* 12 kolommen. "dense" vult gaten op met kleinere kaarten die later komen. */
  .grid {
    display: grid;
    grid-template-columns: repeat(12, minmax(0, 1fr));
    grid-auto-rows: 92px;
    grid-auto-flow: row dense;
    gap: 12px;
  }

  .card {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    box-sizing: border-box;
    padding: 12px 14px;
    border-radius: 14px;
    background: var(--bg-panel);
  }

  /* Bewerkmodus: gestippelde rand, zodat je ziet dat de kaarten nu los liggen. */
  .editing .card {
    outline: 1.5px dashed var(--field-border);
    outline-offset: -1.5px;
    cursor: grab;
    user-select: none;
  }

  .card.dragging {
    opacity: 0.4;
  }

  .remove {
    position: absolute;
    top: -6px;
    left: -6px;
    z-index: 1;
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: var(--label-2);
    color: #fff;
  }

  .remove:hover {
    background: var(--status-failed);
  }

  h2 {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    font-size: 12px;
    font-weight: 600;
    color: var(--label-2);
  }

  .mini {
    display: grid;
    place-items: center;
    width: 16px;
    height: 16px;
    border-radius: 4px;
    background: var(--solid);
    color: #fff;
    font-size: 10px;
    font-weight: 700;
  }

  .list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-height: 0;
    overflow: hidden;
  }

  .entry,
  .lesson {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    padding: 4px 6px;
    margin: 0 -6px;
    border: none;
    border-radius: 7px;
    background: none;
    text-align: left;
  }

  /* Lager dan een deadline: zo passen er twee lessen in de kaart van een rij hoog. */
  .lesson {
    padding: 1px 6px;
  }

  /* Staat gelijk met de titels erboven. */
  .rest {
    padding-left: 11px;
  }

  .lesson + .rest {
    padding-left: 46px;
  }

  .connect {
    align-self: flex-start;
  }

  .entry:hover,
  .lesson:hover {
    background: color-mix(in srgb, var(--bg-control) 60%, transparent);
  }

  .bar {
    align-self: stretch;
    width: 3px;
    flex-shrink: 0;
    border-radius: 2px;
    background: var(--solid);
  }

  .entry-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .entry-title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .entry-meta {
    font-size: 11px;
    color: var(--label-2);
  }

  .lesson-time {
    width: 38px;
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
    color: var(--label-2);
  }

  /* De les van nu in de accentkleur. */
  .lesson.now,
  .lesson.now .lesson-time {
    color: var(--accent-text);
    font-weight: 600;
  }

  .quiet {
    margin: 0;
    font-size: 12px;
    color: var(--label-2);
  }

  .clock {
    display: flex;
    flex-direction: column;
    justify-content: center;
    flex: 1;
  }

  .time {
    font-size: 34px;
    font-weight: 300;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .card.photo {
    padding: 0;
    overflow: hidden;
  }

  .photo {
    flex: 1;
    background-size: cover;
    background-position: center;
  }

  .photo.empty {
    display: grid;
    place-items: center;
    background: linear-gradient(135deg, var(--bg-control), var(--bg-window));
  }

  .caption {
    position: absolute;
    left: 10px;
    bottom: 10px;
    padding: 3px 8px;
    border-radius: 6px;
    background: var(--bg-panel);
    font-size: 11px;
    font-weight: 600;
  }

  .card.link {
    padding: 0;
  }

  .link-card {
    display: flex;
    align-items: center;
    gap: 12px;
    height: 100%;
    padding: 0 14px;
    border: none;
    border-radius: 14px;
    background: none;
    text-align: left;
  }

  .link-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }

  /* Meer dan twee rijen links: de map scrolt, zodat geen link (of "Toevoegen") buiten de kaart valt. */
  .apps {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
    min-height: 0;
    overflow-y: auto;
    scrollbar-width: thin;
  }

  .app {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    min-width: 0;
    padding: 4px 2px;
    border: none;
    border-radius: 8px;
    background: none;
  }

  .app:hover,
  .link-card:hover {
    background: color-mix(in srgb, var(--bg-control) 50%, transparent);
  }

  .app-name {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
  }

  .tile {
    display: grid;
    place-items: center;
    width: var(--size);
    height: var(--size);
    flex-shrink: 0;
    border-radius: calc(var(--size) / 4);
    background: var(--solid);
    color: #fff;
    font-size: calc(var(--size) / 2.2);
    font-weight: 700;
  }

  .tile.logo {
    background: var(--bg-card);
  }

  .tile.logo img {
    width: 70%;
    height: 70%;
    object-fit: contain;
  }

  .tile.add {
    background: var(--bg-control);
    color: var(--label-2);
  }

  .empty-start {
    grid-column: 1 / -1;
  }

</style>
