<script lang="ts">
  import Icon, { type IconName } from "./Icon.svelte";
  import Logo from "./Logo.svelte";
  import { APP_NAME, HOME_NAME } from "./brand.ts";
  import { dayLabel, isDone } from "./format.ts";
  import type { DatedItem, Link, Place, StatusSummary, StatusView, WeekItem } from "./types.ts";

  let {
    place,
    feeds,
    summary,
    syncing,
    favorites,
    deadlines,
    deadlineLabel,
    today,
    onplace,
    onopen,
    onsync,
    ondeadlineweek,
    onselect,
    ondone,
  }: {
    place: Place;
    feeds: StatusView[];
    summary: StatusSummary | null;
    syncing: boolean;
    favorites: Link[];
    deadlines: DatedItem[];
    /** "Deze week", "Volgende week" of "Week 52". */
    deadlineLabel: string;
    /** Vandaag als "2026-12-08": deadlines van eerdere dagen worden grijs. */
    today: string;
    onplace: (place: Place) => void;
    onopen: (link: Link) => void;
    onsync: () => void;
    ondeadlineweek: (step: number) => void;
    onselect: (item: WeekItem, date: string, element: HTMLElement) => void;
    /** Een deadline afvinken als klaar, of het vinkje weer weghalen. */
    ondone: (item: WeekItem, done: boolean) => void;
  } = $props();

  // Alleen plekken waar je naar kijkt (Figma "★ Onefold, huidig ontwerp"). Wat je een keer
  // instelt, staat in Instellingen onderaan. Een nieuwe functie krijgt geen eigen tab.
  const places: { id: Place; label: string; icon: IconName }[] = [
    { id: "start", label: HOME_NAME, icon: "home" },
    { id: "agenda", label: "Agenda", icon: "calendar" },
  ];

  const chosen = $derived(places.findIndex((item) => item.id === place));

  // Deadlines per dag, in de volgorde van de week.
  const groups = $derived.by(() => {
    const result: { date: string; items: WeekItem[] }[] = [];
    for (const { date, item } of deadlines) {
      const last = result.at(-1);
      if (last?.date === date) last.items.push(item);
      else result.push({ date, items: [item] });
    }
    return result;
  });

  // De details per bron staan in de tooltip: de zijbalk zelf blijft rustig.
  const statusTitle = $derived(
    feeds.map((feed) => `${feed.name}: ${feed.label}`).join("\n") + "\n\nKlik om nu bij te werken",
  );
</script>

<nav class="sidebar" aria-label="Navigatie">
  <div class="app-name"><Logo size={22} /> {APP_NAME}</div>

  <!-- Het gekozen vlak is een eigen laagje achter de knoppen: zo kan het van de ene plek
       naar de andere schuiven met alleen transform. -->
  <div class="places" style:--chosen={chosen}>
    {#if chosen >= 0}<span class="marker"></span>{/if}
    {#each places as item (item.id)}
      <button
        class="item"
        class:selected={place === item.id}
        aria-current={place === item.id ? "page" : undefined}
        onclick={() => onplace(item.id)}
      >
        <span class="icon"><Icon name={item.icon} /></span>
        <span class="label">{item.label}</span>
      </button>
    {/each}
  </div>

  <!-- Het midden scrolt als geheel als het venster te laag is. Zo blijven Instellingen en de
       status onderaan altijd in beeld. -->
  <div class="middle">
  <!-- Deadlines alleen bij de agenda: Start toont ze al in de kaart Canvas. -->
  {#if place === "agenda"}
  <div class="section-head">
    <h2>Deadlines</h2>
    <div class="week-nav">
      <button aria-label="Vorige week" onclick={() => ondeadlineweek(-1)}><Icon name="chevronLeft" size={12} /></button>
      <span>{deadlineLabel}</span>
      <button aria-label="Volgende week" onclick={() => ondeadlineweek(1)}><Icon name="chevronRight" size={12} /></button>
    </div>
  </div>

  <div class="deadlines">
    {#each groups as group (group.date)}
      <div class="day" class:past={group.date < today}>
        <h3 class:today={group.date === today}>{dayLabel(group.date, today)}</h3>
        {#each group.items as item, index (index)}
          {@const done = isDone(item)}
          <!-- Het rondje in de kleur van het vak vink je af als de opdracht klaar is. -->
          <div class="deadline" class:done data-color={item.color}>
            <button
              class="tick"
              role="checkbox"
              aria-checked={done}
              aria-label="{item.title}: klaar"
              title={done ? "Toch niet klaar" : "Klaar"}
              onclick={() => ondone(item, !done)}
            >
              <Icon name="check" size={11} />
            </button>
            <button class="text" onclick={(event) => onselect(item, group.date, event.currentTarget)}>
              <span class="title">{item.title}</span>
              <span class="meta">
                <span class="course">{item.course_name ?? item.source}</span>
                {#if item.start_time}<span class="time">· {item.start_time}</span>{/if}
              </span>
            </button>
          </div>
        {/each}
      </div>
    {:else}
      <p class="none">Geen deadlines</p>
    {/each}
  </div>
  {:else}
    <div class="spacer"></div>
  {/if}

  {#if favorites.length > 0}
    <h2>Favorieten</h2>
    {#each favorites as link (link.id)}
      <button class="item" title={link.url} onclick={() => onopen(link)}>
        {#if link.icon}
          <span class="tile logo"><img src={link.icon} alt="" /></span>
        {:else}
          <span class="tile" data-color={link.color}>{link.letter}</span>
        {/if}
        <span class="label">{link.name}</span>
      </button>
    {/each}
  {/if}
  </div>

  <button
    class="item"
    class:selected={place === "settings"}
    aria-current={place === "settings" ? "page" : undefined}
    onclick={() => onplace("settings")}
  >
    <span class="icon"><Icon name="settings" /></span>
    <span class="label">Instellingen</span>
  </button>

  {#if summary}
    <button class="status {summary.state}" title={statusTitle} onclick={onsync} disabled={syncing}>
      <span class="dot"></span>
      <span class="status-text">{syncing ? "Bezig met bijwerken..." : summary.text}</span>
    </button>
  {/if}
</nav>

<style>
  .sidebar {
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 240px;
    flex-shrink: 0;
    box-sizing: border-box;
    padding: 20px 12px 12px;
    /* Bij een eigen foto doorzichtig: de zijbalk ligt dan op de acrylic van het venster. */
    background: var(--bg-sidebar);
    border-right: var(--sidebar-border);
  }

  .app-name {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 10px 14px;
    font-size: 17px;
    font-weight: 600;
  }

  h2 {
    margin: 0;
    padding: 16px 10px 6px;
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--label-2);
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
  }

  .item:hover,
  .status:hover:not(:disabled) {
    background: color-mix(in srgb, var(--bg-sidebar-selected) 60%, transparent);
  }

  .item.selected {
    background: var(--bg-sidebar-selected);
    font-weight: 600;
  }

  /* Het icoon of logo schuift een beetje op onder de muis, net als de tekst van een deadline.
     Niet vergroten: een logo dat groeit moet opnieuw getekend worden en hapert de eerste keer. */
  .item .icon,
  .item .tile,
  .deadline .text {
    transition: transform var(--dur-medium) var(--ease-out);
  }

  .item:hover .icon,
  .item:hover .tile {
    transform: translateX(2px);
  }

  .deadline:hover .text {
    transform: translateX(3px);
  }

  .places {
    position: relative;
    z-index: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .places .item {
    height: 32px;
  }

  /* Hier tekent de markering het vlak, niet de knop zelf. */
  .places .item.selected,
  .places .item.selected:hover {
    background: none;
  }

  /* Een knop is 32 px hoog met 2 px ertussen: per plek schuift het vlak 34 px. */
  .marker {
    position: absolute;
    z-index: -1;
    top: 0;
    left: 0;
    right: 0;
    height: 32px;
    border-radius: 8px;
    background: var(--bg-sidebar-selected);
    transform: translateY(calc(var(--chosen) * 34px));
    transition: transform var(--dur-medium) var(--ease-out);
  }

  .icon {
    display: flex;
    color: var(--accent);
  }

  .label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .section-head {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    padding-right: 4px;
  }

  .week-nav {
    display: flex;
    align-items: center;
    gap: 2px;
    padding-bottom: 3px;
    font-size: 11px;
    white-space: nowrap;
    color: var(--label-2);
  }

  .week-nav button {
    display: flex;
    padding: 3px;
    border: none;
    border-radius: 5px;
    background: none;
    color: var(--accent);
  }

  .week-nav button:hover {
    background: var(--bg-sidebar-selected);
  }

  /* Zonder deadlines duwt deze lege ruimte Instellingen en de status naar onder. */
  .spacer {
    flex: 1;
  }

  .middle {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  .middle > * {
    flex-shrink: 0;
  }

  /* De deadlines krijgen alle vrije hoogte en scrollen zelf als er veel zijn.
     Ze houden plaats voor ongeveer twee deadlines, ook in een laag venster. */
  .middle > .deadlines {
    flex: 1 1 0;
    min-height: 96px;
    overflow-y: auto;
  }

  /* Elke dag is een eigen vlakje. Met een foto als achtergrond is dat bijna wit, zodat de
     deadlines leesbaar blijven, ook in de stand "Duidelijk" (zie --bg-sidebar-card). */
  .day {
    margin-bottom: 6px;
    padding: 2px 0 4px;
    border-radius: 10px;
    background: var(--bg-sidebar-card);
  }

  /* Dagen die al voorbij zijn: nog zichtbaar, maar rustiger. Alleen de tekst wordt grijs:
     een doorzichtig vlak zou op een foto net minder leesbaar zijn. */
  .day.past .title,
  .day.past .course {
    color: var(--label-2);
    font-weight: 400;
  }

  h3 {
    margin: 0;
    padding: 6px 10px 2px;
    font-size: 12px;
    font-weight: 600;
    color: var(--label-2);
  }

  h3.today {
    color: var(--status-failed);
  }

  .deadline {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 5px 8px 5px 10px;
    border-radius: 8px;
  }

  .deadline:hover {
    background: color-mix(in srgb, var(--bg-sidebar-selected) 60%, transparent);
  }

  /* Het rondje in de kleur van het vak: zelfde kleur = zelfde vak, zoals in het rooster. */
  .tick {
    display: grid;
    place-items: center;
    width: 16px;
    height: 16px;
    flex-shrink: 0;
    margin-top: 1px;
    padding: 0;
    border: 2px solid var(--solid);
    border-radius: 50%;
    background: none;
    color: transparent;
  }

  .tick:hover {
    color: var(--solid);
  }

  .done .tick {
    background: var(--solid);
    color: #fff;
  }

  /* Klaar: doorstreept en grijs. De opdracht blijft staan, zodat je ziet wat er af is. */
  .done .title {
    text-decoration: line-through;
    color: var(--label-2);
    font-weight: 400;
  }

  .done .course {
    color: var(--label-2);
    font-weight: 400;
  }

  .text {
    display: flex;
    flex-direction: column;
    gap: 1px;
    flex: 1;
    min-width: 0;
    padding: 0;
    border: none;
    background: none;
    text-align: left;
  }

  /* Twee regels titel is genoeg om een opdracht te herkennen; de rest staat in de popover. */
  .title {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
    line-height: 1.3;
    font-weight: 500;
  }

  .meta {
    display: flex;
    gap: 4px;
    min-width: 0;
    font-size: 11px;
  }

  .course {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text);
    font-weight: 600;
  }

  .time {
    flex-shrink: 0;
    color: var(--label-2);
  }

  .none {
    margin: 0;
    padding: 4px 10px;
    font-size: 12px;
    color: var(--label-2);
  }

  .tile {
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    flex-shrink: 0;
    border-radius: 5px;
    background: var(--solid);
    color: #fff;
    font-size: 11px;
    font-weight: 600;
  }

  /* In de zijbalk staat het logo los, zoals bladwijzers in een browser. */
  .tile.logo {
    background: none;
  }

  .tile.logo img {
    width: 16px;
    height: 16px;
    object-fit: contain;
  }

  /* Statusregel onderaan: grijs als alles goed is, in kleur als er iets mis is. */
  .status {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 8px;
    padding: 8px 10px;
    border: none;
    border-radius: 8px;
    background: none;
    font-size: 12px;
    text-align: left;
    color: var(--label-2);
  }

  .status:disabled {
    cursor: default;
  }

  .status-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .dot {
    width: 7px;
    height: 7px;
    flex-shrink: 0;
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
    font-weight: 600;
  }

  .status.failed .dot {
    background: var(--status-failed);
  }
</style>
