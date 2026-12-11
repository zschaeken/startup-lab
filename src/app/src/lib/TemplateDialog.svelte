<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { untrack } from "svelte";
  import Icon from "./Icon.svelte";
  import { modal } from "./modal.ts";
  import { FAST, fade, pop } from "./motion.ts";
  import { COLORS, COLOR_NAMES, KIND_LABELS, sentence } from "./format.ts";
  import type { ActivityKind, ColorName, Template } from "./types.ts";

  // "Sjabloon aanpassen" uit Instellingen > Sjablonen. Vervangt de oude pagina Templates.
  let {
    template,
    templates,
    onclose,
    onsaved,
  }: {
    /** Leeg = een nieuw sjabloon. */
    template: Template | null;
    /** Alle sjablonen: een nieuw sjabloon krijgt een kleur die nog vrij is. */
    templates: Template[];
    onclose: () => void;
    onsaved: () => Promise<void>;
  } = $props();

  const KINDS: ActivityKind[] = ["work", "training", "match", "free"];

  // Uitleg per soort, zodat je weet wat je kiest zonder te moeten proberen.
  const KIND_HINTS: Record<ActivityKind, string> = {
    work: "Vaste uren. Bij toevoegen kies je alleen de datum.",
    training: "Gewone uren en plaats. Je kan elke week herhalen.",
    match: "Je club en thuisterrein. Je vult de tegenstander en thuis of uit in.",
    free: "Al de rest met een vaste naam en plaats.",
  };

  // Het venster wordt elke keer opnieuw gemaakt: de beginwaarden lezen we maar een keer.
  const start = untrack(() => template);
  const freeColor = untrack(() => COLORS.find((option) => !templates.some((entry) => entry.color === option)));

  let kind = $state<ActivityKind>(start?.kind ?? "work");
  let name = $state(start?.name ?? "");
  let location = $state(start?.location ?? "");
  let startTime = $state(start?.start_time ?? "");
  let endTime = $state(start?.end_time ?? "");
  let color = $state<ColorName>(start?.color ?? freeColor ?? "blue");
  let saving = $state(false);
  let confirmDelete = $state(false);
  let formError = $state<string | null>(null);

  async function act(action: () => Promise<unknown>) {
    if (saving) return;
    saving = true;
    try {
      await action();
      onclose();
      await onsaved();
    } catch (err) {
      formError = sentence(err);
    } finally {
      saving = false;
    }
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    // Pauze vragen we niet meer: bij bewaren valt een oude pauze dus weg.
    const input = { kind, name, location, start_time: startTime, end_time: endTime, break_minutes: 0, color };
    act(() => invoke("save_template", { id: start?.id ?? null, input }));
  }

  function remove() {
    if (start) act(() => invoke("delete_template", { id: start.id }));
  }

  // Wie al iets typte, sluit het venster niet meer per ongeluk met een klik ernaast.
  let touched = false;
</script>

<div class="dialog-backdrop" role="presentation" in:fade|global out:fade|global={{ duration: FAST }} onclick={() => !touched && onclose()}></div>

<form class="dialog" in:pop|global out:pop|global={{ duration: FAST }} use:modal={onclose} oninput={() => (touched = true)} onsubmit={save} aria-label={start ? "Sjabloon aanpassen" : "Nieuw sjabloon"}>
  <header class="dialog-head">
    <h2>{start ? "Sjabloon aanpassen" : "Nieuw sjabloon"}</h2>
    <button type="button" class="close-btn" aria-label="Sluiten" onclick={onclose}><Icon name="close" size={14} /></button>
  </header>

  <div class="form">
    <div class="form-row">
      <span class="form-label">Soort</span>
      <div class="form-field">
        <div class="seg" role="group" aria-label="Soort">
          {#each KINDS as option (option)}
            <button type="button" class:selected={kind === option} aria-pressed={kind === option} onclick={() => (kind = option)}>
              {KIND_LABELS[option]}
            </button>
          {/each}
        </div>
        <span class="form-line">{KIND_HINTS[kind]}</span>
      </div>
    </div>

    <label class="form-row">
      <span class="form-label">{kind === "work" ? "Job" : kind === "free" ? "Naam" : "Club of sport"}</span>
      <!-- svelte-ignore a11y_autofocus -->
      <input
        class="input"
        bind:value={name}
        maxlength="60"
        required
        autofocus={!start}
        placeholder={kind === "work" ? "Bv. Winkel" : "Bv. Voetbal"}
      />
    </label>

    <label class="form-row">
      <span class="form-label">{kind === "match" ? "Thuisterrein" : "Locatie"}</span>
      <input class="input" bind:value={location} maxlength="120" placeholder="Optioneel" />
    </label>

    <div class="form-row">
      <span class="form-label">Uren</span>
      <div class="form-field">
        <div class="form-line">
          <input class="input time" type="time" bind:value={startTime} aria-label="Van" />
          tot
          <input class="input time" type="time" bind:value={endTime} aria-label="Tot" />
        </div>
        <!-- Uren zijn nooit verplicht: zonder uren zet je de activiteit op een dag en sleep je ze naar haar uur. -->
        <p class="hint">Laat leeg als het uur elke keer anders is.</p>
      </div>
    </div>

    <div class="form-row">
      <span class="form-label">Kleur</span>
      <div class="dots">
        {#each COLORS as option (option)}
          <button
            type="button"
            class="dot-btn"
            class:chosen={color === option}
            data-color={option}
            aria-label={COLOR_NAMES[option]}
            aria-pressed={color === option}
            title={COLOR_NAMES[option]}
            onclick={() => (color = option)}
          ></button>
        {/each}
      </div>
    </div>

    {#if start}
      <p class="form-line note">
        Toekomstige activiteiten met de oude naam of locatie gaan mee. Uren veranderen niet: een shift die je verzette,
        blijft verzet.
      </p>
    {/if}
  </div>

  {#if formError}<p class="problem">{formError}</p>{/if}

  <footer class="dialog-foot">
    {#if start && !confirmDelete}
      <button type="button" class="text-btn danger" onclick={() => (confirmDelete = true)}>Verwijderen</button>
    {:else if start}
      <!-- Tweede klik: zeggen wat er gebeurt, zodat een misklik geen sjabloon wist. -->
      <span class="form-line">Activiteiten blijven staan.</span>
      <button type="button" class="text-btn danger" onclick={remove}>Echt verwijderen</button>
    {/if}
    <span class="grow"></span>
    <button type="button" class="btn" onclick={onclose}>Annuleren</button>
    <button type="submit" class="btn primary" disabled={saving}>{saving ? "Bewaren..." : "Bewaren"}</button>
  </footer>
</form>

<style>
  .hint {
    margin: 0;
    font-size: 12px;
    color: var(--label-2);
  }

  /* Zelfde maat als in Nieuwe activiteit: met minder opvulling past "22:00" naast het klokje. */
  .time {
    width: 68px;
    padding: 0 6px;
  }

  .note {
    padding-left: 102px;
  }
</style>
