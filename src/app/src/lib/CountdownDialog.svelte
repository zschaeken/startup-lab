<script lang="ts">
  import DateField from "./DateField.svelte";
  import Icon from "./Icon.svelte";
  import { untrack } from "svelte";
  import { modal } from "./modal.ts";
  import { FAST, fade, pop } from "./motion.ts";
  import { dateText } from "./format.ts";
  import { MAX_COUNTDOWNS, type Countdown } from "./cards.ts";

  // De dagen van de kaart Aftellen: een naam en een datum per regel, hoogstens vier.
  let {
    value,
    now,
    onclose,
    onsave,
  }: {
    value: Countdown[];
    now: Date;
    onclose: () => void;
    onsave: (list: Countdown[]) => void;
  } = $props();

  /** Een nieuwe regel begint een week verder: vandaag aftellen naar vandaag heeft geen zin. */
  function blank(): Countdown {
    const nextWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7);
    return { title: "", date: dateText(nextWeek) };
  }

  // Een kopie van wat bewaard is: het venster past die aan tot je op Bewaren klikt.
  let rows = $state<Countdown[]>(untrack(() => (value.length > 0 ? value.map((entry) => ({ ...entry })) : [blank()])));
  let formError = $state<string | null>(null);
  // Wie al iets typte, sluit het venster niet meer per ongeluk met een klik ernaast.
  let touched = false;

  function remove(index: number) {
    touched = true;
    rows = rows.filter((_, position) => position !== index);
  }

  function save() {
    if (rows.some((row) => row.title.trim() === "")) {
      formError = "Geef elke dag een naam, of haal de regel weg.";
      return;
    }
    onsave(rows.map((row) => ({ title: row.title.trim(), date: row.date })));
    onclose();
  }
</script>

<div class="dialog-backdrop" role="presentation" in:fade|global out:fade|global={{ duration: FAST }} onclick={() => !touched && onclose()}></div>

<div class="dialog" role="dialog" aria-label="Aftellen aanpassen" in:pop|global out:pop|global={{ duration: FAST }} use:modal={onclose}>
  <header class="dialog-head">
    <h2>Aftellen aanpassen</h2>
    <button type="button" class="close-btn" aria-label="Sluiten" onclick={onclose}><Icon name="close" size={14} /></button>
  </header>

  <div class="rows" oninput={() => (touched = true)}>
    {#each rows as row, index (index)}
      <div class="row">
        <input class="input" bind:value={row.title} placeholder="Bv. Examen statistiek" aria-label="Naam" maxlength="60" />
        <span class="date"><DateField bind:value={row.date} label="Datum" /></span>
        <button type="button" class="text-btn danger" onclick={() => remove(index)}>Weghalen</button>
      </div>
    {:else}
      <p class="note">Geen dagen. De kaart blijft leeg tot je er een toevoegt.</p>
    {/each}
    {#if rows.length < MAX_COUNTDOWNS}
      <button type="button" class="btn small add" onclick={() => (rows = [...rows, blank()])}>
        <Icon name="plus" size={12} /> Nog een dag
      </button>
    {/if}
  </div>

  {#if formError}<p class="problem">{formError}</p>{/if}

  <footer class="dialog-foot">
    <span class="grow"></span>
    <button type="button" class="btn" onclick={onclose}>Annuleren</button>
    <button type="button" class="btn primary" onclick={save}>Bewaren</button>
  </footer>
</div>

<style>
  .rows {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .row .input {
    flex: 1;
    min-width: 0;
  }

  .date {
    flex-shrink: 0;
  }

  .add {
    align-self: flex-start;
  }

  .note {
    margin: 0;
    font-size: 12px;
    color: var(--label-2);
  }
</style>
