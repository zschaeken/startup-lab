<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { onMount } from "svelte";
  import Icon from "./Icon.svelte";
  import { modal } from "./modal.ts";
  import { FAST, fade, pop } from "./motion.ts";
  import { sentence } from "./format.ts";
  import { ago } from "./news.ts";
  import type { NewsSettings } from "./types.ts";

  // Nieuws aanpassen, vanuit de nieuwskaart op Start: waarover je wil lezen en eigen bronnen.
  // Onderwerpen bewaar je met de knop onderaan. Een eigen bron toevoegen of weghalen gebeurt meteen.
  let {
    now,
    onclose,
    onsaved,
  }: {
    now: Date;
    onclose: () => void;
    /** Er is iets veranderd: de pagina haalt het nieuws opnieuw op. */
    onsaved: () => void;
  } = $props();

  let settings = $state<NewsSettings | null>(null);
  let chosen = $state<string[]>([]);
  // Een eigen onderwerp: een woord typen is genoeg, de app zoekt er zelf een bron bij.
  let word = $state("");
  let name = $state("");
  let url = $state("");
  // Een eigen RSS-feed is voor wie dat kent: eerst alleen een link om het formulier te openen.
  let feedOpen = $state(false);
  let deep = $state(false);
  let busy = $state(false);
  let formError = $state<string | null>(null);
  // Een eigen bron is al bewaard: ook bij "Annuleren" moet de kaart dan vernieuwen.
  let sourcesChanged = false;
  // Wie al iets koos of typte, sluit het venster niet meer per ongeluk met een klik ernaast.
  let touched = false;

  async function load() {
    settings = await invoke<NewsSettings>("load_news_settings");
  }

  onMount(async () => {
    try {
      await load();
      chosen = (settings?.topics ?? []).filter((topic) => topic.chosen).map((topic) => topic.id);
    } catch (err) {
      formError = sentence(err);
    }
  });

  function toggle(id: string) {
    touched = true;
    chosen = chosen.includes(id) ? chosen.filter((entry) => entry !== id) : [...chosen, id];
  }

  /** Voert een opdracht uit en toont de fout van Rust in het venster zelf. */
  async function act(action: () => Promise<void>) {
    if (busy) return;
    busy = true;
    formError = null;
    try {
      await action();
    } catch (err) {
      formError = sentence(err);
    } finally {
      busy = false;
    }
  }

  function addTopic(event: SubmitEvent) {
    event.preventDefault();
    act(async () => {
      await invoke("add_news_topic", { word });
      sourcesChanged = true;
      word = "";
      await load();
    });
  }

  function addSource(event: SubmitEvent) {
    event.preventDefault();
    act(async () => {
      await invoke("add_news_source", { name, url, deep });
      sourcesChanged = true;
      name = "";
      url = "";
      deep = false;
      await load();
    });
  }

  function removeSource(id: number) {
    act(async () => {
      await invoke("delete_news_source", { id });
      sourcesChanged = true;
      await load();
    });
  }

  function save() {
    act(async () => {
      await invoke("save_news_topics", { topics: chosen });
      onclose();
      onsaved();
    });
  }

  function close() {
    onclose();
    if (sourcesChanged) onsaved();
  }

  const picked = $derived((settings?.topics ?? []).filter((topic) => chosen.includes(topic.id)));
</script>

<div class="dialog-backdrop" role="presentation" in:fade|global out:fade|global={{ duration: FAST }} onclick={() => !touched && close()}></div>

<div class="dialog news-dialog" role="dialog" aria-label="Nieuws aanpassen" in:pop|global out:pop|global={{ duration: FAST }} use:modal={close}>
  <header class="dialog-head">
    <h2>Nieuws aanpassen</h2>
    <button type="button" class="close-btn" aria-label="Sluiten" onclick={close}><Icon name="close" size={14} /></button>
  </header>

  <div class="body">
    <section>
      <h3>Waarover wil je lezen?</h3>
      <div class="pills">
        {#each settings?.topics ?? [] as topic (topic.id)}
          <button type="button" class="pill" class:on={chosen.includes(topic.id)} aria-pressed={chosen.includes(topic.id)} onclick={() => toggle(topic.id)}>
            {topic.label}
          </button>
        {/each}
      </div>
      {#each picked as topic (topic.id)}
        <p class="note"><strong>{topic.label}:</strong> {topic.sources.join(", ")}</p>
      {:else}
        <p class="note">Kies een of meer onderwerpen. Zolang je niets kiest, haalt de app niets op.</p>
      {/each}
    </section>

    <section>
      <h3>Iets anders volgen</h3>
      <!-- Elk woord kan: de app maakt er zelf een bron van (de zoekfeed van Google Nieuws). -->
      <form class="add" oninput={() => (touched = true)} onsubmit={addTopic}>
        <input class="input wide" bind:value={word} placeholder="Typ een onderwerp, bv. gezondheid" aria-label="Eigen onderwerp" required maxlength="40" />
        <button type="submit" class="btn" disabled={busy}>Toevoegen</button>
      </form>
      {#each settings?.custom ?? [] as source (source.id)}
        <div class="source">
          <span class="source-name">{source.name}</span>
          <span class="note">{source.host}{source.deep ? " · lange stukken" : ""}</span>
          <button type="button" class="text-btn danger" disabled={busy} onclick={() => removeSource(source.id)}>Weghalen</button>
        </div>
      {/each}
      <p class="note">
        Voor een eigen onderwerp zoekt de app in Google Nieuws. Google ziet dan dat woord, niet wie je bent. Google Nieuws geeft
        geen foto's mee: bij voetbal, sport, wielrennen, formule 1, tennis, politiek, economie en buitenland komt er daarom ook
        nieuws met foto's van HLN of NOS bij.
      </p>
      {#if feedOpen}
        <form class="add" oninput={() => (touched = true)} onsubmit={addSource}>
          <input class="input" bind:value={name} placeholder="Naam" aria-label="Naam van de bron" required maxlength="60" />
          <input class="input wide" bind:value={url} placeholder="Link naar de RSS-feed" aria-label="Link naar de RSS-feed" required />
          <button type="submit" class="btn" disabled={busy}>Toevoegen</button>
          <label class="check"><input type="checkbox" bind:checked={deep} /> Deze bron brengt vooral lange stukken</label>
        </form>
      {:else}
        <button type="button" class="text-btn feed-link" onclick={() => (feedOpen = true)}>Ik heb zelf een RSS-feed</button>
      {/if}
    </section>

    <p class="note">
      De app haalt alleen koppen, een korte tekst en een beeld op, samen met het bijwerken. Die sites zien dan je
      IP-adres, zoals bij een gewoon bezoek.
      {#if settings?.checked}Laatst opgehaald: {ago(settings.checked, now)}.{/if}
      {#if settings && settings.failed.length > 0}Geen antwoord van: {settings.failed.join(", ")}.{/if}
    </p>
  </div>

  {#if formError}<p class="problem">{formError}</p>{/if}

  <footer class="dialog-foot">
    <span class="grow"></span>
    <button type="button" class="btn" onclick={close}>Annuleren</button>
    <button type="button" class="btn primary" disabled={busy || !settings} onclick={save}>Bewaren</button>
  </footer>
</div>

<style>
  .news-dialog {
    width: min(520px, calc(100vw - 32px));
  }

  .body {
    display: flex;
    flex-direction: column;
    gap: 16px;
    max-height: min(62vh, 520px);
    overflow-y: auto;
    scrollbar-width: thin;
  }

  section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  h3 {
    margin: 0;
    font-size: 13px;
    font-weight: 600;
  }

  .pills {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .pill {
    padding: 5px 12px;
    border: none;
    border-radius: 999px;
    background: var(--bg-control);
    font-size: 13px;
    color: var(--label);
  }

  .pill.on {
    background: var(--accent);
    color: #fff;
  }

  .note {
    margin: 0;
    font-size: 12px;
    line-height: 1.45;
    color: var(--label-2);
  }

  .note strong {
    font-weight: 600;
    color: var(--label);
  }

  .source {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
  }

  .source-name {
    font-size: 13px;
    font-weight: 600;
  }

  .source .note {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .add {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .add .input {
    flex: 1 1 120px;
    min-width: 0;
  }

  .add .input.wide {
    flex: 2 1 200px;
  }

  .add .check {
    flex-basis: 100%;
    font-size: 12px;
  }

  .feed-link {
    align-self: flex-start;
  }
</style>
