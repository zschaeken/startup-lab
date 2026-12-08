<script lang="ts">
  import Icon, { type IconName } from "./Icon.svelte";
  import type { Link, Place, StatusView } from "./types.ts";

  let {
    place,
    feeds,
    favorites,
    onplace,
    onopen,
  }: {
    place: Place;
    feeds: StatusView[];
    favorites: Link[];
    onplace: (place: Place) => void;
    onopen: (link: Link) => void;
  } = $props();

  // Alleen schermen die al bestaan. Vandaag, Deadlines en Templates komen later.
  const places: { id: Place; label: string; icon: IconName }[] = [
    { id: "agenda", label: "Agenda", icon: "calendar" },
    { id: "links", label: "Links", icon: "globe" },
  ];
</script>

<nav class="sidebar" aria-label="Navigatie">
  <div class="app-name">Student Hub</div>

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

  {#if feeds.length > 0}
    <h2>Bronnen</h2>
    {#each feeds as feed (feed.name)}
      <!-- De volledige uitleg staat in de tooltip, de zijbalk is te smal. -->
      <div class="source" title="{feed.name}: {feed.label}">
        <span class="dot {feed.state}"></span>
        <span class="label">{feed.name}</span>
        <span class="short" class:failed={feed.state === "failed"}>{feed.short}</span>
      </div>
    {/each}
  {/if}

  {#if favorites.length > 0}
    <h2>Favorieten</h2>
    {#each favorites as link (link.id)}
      <button class="item" title={link.url} onclick={() => onopen(link)}>
        <span class="tile" data-color={link.color}>{link.letter}</span>
        <span class="label">{link.name}</span>
      </button>
    {/each}
  {/if}
</nav>

<style>
  .sidebar {
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 224px;
    flex-shrink: 0;
    box-sizing: border-box;
    padding: 20px 12px 16px;
    overflow-y: auto;
    background: var(--bg-sidebar);
    border-right: 1px solid var(--separator);
  }

  .app-name {
    padding: 0 10px 14px;
    font-size: 17px;
    font-weight: 600;
  }

  h2 {
    margin: 0;
    padding: 14px 10px 4px;
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--label-2);
  }

  .item,
  .source {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 32px;
    padding: 0 10px;
    border-radius: 8px;
  }

  .item {
    border: none;
    background: none;
    text-align: left;
  }

  .item:hover {
    background: color-mix(in srgb, var(--bg-sidebar-selected) 60%, transparent);
  }

  .item.selected {
    background: var(--bg-sidebar-selected);
    font-weight: 600;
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

  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
    background: var(--status-never);
  }

  .dot.ok {
    background: var(--status-ok);
  }

  .dot.old {
    background: var(--status-old);
  }

  .dot.failed {
    background: var(--status-failed);
  }

  .short {
    font-size: 12px;
    color: var(--label-2);
  }

  .short.failed {
    color: var(--status-failed);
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
</style>
