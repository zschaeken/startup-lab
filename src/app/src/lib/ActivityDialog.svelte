<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { untrack } from "svelte";
  import DateField from "./DateField.svelte";
  import Icon from "./Icon.svelte";
  import { parseDate, parseTime, timeText } from "./format.ts";
  import type { ActivityDraft, ActivityEditTarget, Template } from "./types.ts";

  let {
    templates,
    draft,
    editing,
    onclose,
    onsaved,
    onmanage,
  }: {
    templates: Template[];
    /** Nieuwe activiteit: wat al ingevuld is. Leeg bij aanpassen. */
    draft: ActivityDraft | null;
    /** Bestaande activiteit om aan te passen. Leeg bij een nieuwe. */
    editing: ActivityEditTarget | null;
    onclose: () => void;
    /** Krijgt de datum mee, zodat de agenda naar die week kan springen. */
    onsaved: (date: string) => Promise<void>;
    onmanage: () => void;
  } = $props();

  // Het venster wordt elke keer opnieuw gemaakt: de beginwaarden lezen we dus maar een keer.
  const start = untrack(() => ({ draft, editing }));
  const isEdit = start.editing !== null;
  const editItem = start.editing?.item ?? null;

  let templateId = $state<number | null>(null);
  let title = $state(editItem?.title ?? "");
  let date = $state(start.editing?.date ?? start.draft?.date ?? "");
  let startTime = $state(editItem?.start_time ?? start.draft?.start_time ?? "");
  let endTime = $state(editItem?.end_time ?? start.draft?.end_time ?? "");
  let allDay = $state(editItem !== null && editItem.start_time === null);
  let location = $state(editItem?.location ?? "");
  let note = $state(editItem?.description ?? "");
  let breakMinutes = $state(0);
  let repeat = $state(false);
  let repeatUntil = $state("");
  let opponent = $state("");
  let away = $state(false);
  let meetTime = $state("");
  let saving = $state(false);
  let formError = $state<string | null>(null);

  const template = $derived(templates.find((entry) => entry.id === templateId) ?? null);
  const kind = $derived(template?.kind ?? "free");

  // Bij een uitmatch hoort niet het adres van de eigen club, dus geen voorbeeld uit het template.
  const locationHint = $derived.by(() => {
    if (kind === "match" && away) return "Adres van de andere club";
    return template?.location ?? "Optioneel";
  });

  // "4 keer" onder de herhaling, zodat je ziet wat er gaat gebeuren voor je bewaart.
  const repeatCount = $derived.by(() => {
    if (!repeat || !date || !repeatUntil) return null;
    const days = Math.round((parseDate(repeatUntil).getTime() - parseDate(date).getTime()) / 86_400_000);
    return days < 0 ? null : Math.floor(days / 7) + 1;
  });

  if (start.draft?.template_id) pick(start.draft.template_id);

  // Een template vult de vaste velden in. De locatie blijft leeg: dan gebruikt
  // Rust die van het template, en de gebruiker ziet hem als voorbeeld in het veld.
  function pick(id: number | null) {
    templateId = id;
    formError = null;
    const chosen = templates.find((entry) => entry.id === id);
    if (!chosen) return;
    if (chosen.start_time && chosen.end_time) {
      startTime = chosen.start_time;
      endTime = chosen.end_time;
      allDay = false;
    }
    breakMinutes = chosen.break_minutes;
    location = "";
  }

  // Wie alleen een beginuur kiest, krijgt er een uur bij als einde.
  function startChanged() {
    const minute = parseTime(startTime);
    if (minute !== null && !endTime) endTime = timeText(minute + 60);
  }

  // Rust geeft fouten in kleine letters ("vul de titel in"): als zin tonen.
  function sentence(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1) + ".";
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (saving) return;
    // De datumkiezer is geen gewoon invoerveld: "verplicht" controleren we dus zelf.
    if (!date) {
      formError = "Kies een datum.";
      return;
    }
    if (repeat && !repeatUntil) {
      formError = "Kies tot wanneer het herhaalt.";
      return;
    }
    saving = true;
    const times = allDay ? { start_time: "", end_time: "" } : { start_time: startTime, end_time: endTime };
    try {
      if (editItem) {
        const edit = { title, date, ...times, location, description: note };
        await invoke("update_activity", { id: editItem.activity_id, edit });
      } else {
        const input = {
          template_id: templateId,
          title,
          date,
          ...times,
          location,
          note,
          break_minutes: kind === "work" ? Number(breakMinutes) || 0 : 0,
          repeat_until: repeat ? repeatUntil : "",
          opponent,
          away,
          meet_time: kind === "match" ? meetTime : "",
        };
        await invoke("add_activities", { input });
      }
      onclose();
      await onsaved(date);
    } catch (err) {
      formError = sentence(String(err));
    } finally {
      saving = false;
    }
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Escape") onclose();
  }
</script>

<svelte:window {onkeydown} />

<div class="backdrop" role="presentation" onclick={onclose}></div>

<form class="sheet" onsubmit={save} aria-label={isEdit ? "Activiteit aanpassen" : "Nieuwe activiteit"}>
  <header>
    <h2>{isEdit ? "Activiteit aanpassen" : "Nieuwe activiteit"}</h2>
    <button type="button" class="close" aria-label="Sluiten" onclick={onclose}><Icon name="close" size={14} /></button>
  </header>

  {#if !isEdit}
    <div class="field">
      <div class="label-row">
        <span class="label">Template</span>
        <button type="button" class="link" onclick={onmanage}>Templates beheren</button>
      </div>
      <div class="chips">
        {#each templates as entry (entry.id)}
          <button
            type="button"
            class="chip"
            class:chosen={templateId === entry.id}
            data-color={entry.color}
            aria-pressed={templateId === entry.id}
            onclick={() => pick(entry.id)}
          >
            <span class="dot"></span>{entry.name}
          </button>
        {/each}
        <button
          type="button"
          class="chip other"
          class:chosen={templateId === null}
          aria-pressed={templateId === null}
          onclick={() => pick(null)}
        >
          Iets anders
        </button>
      </div>
      {#if templates.length === 0}
        <p class="hint">
          Tip: maak een template voor je job of je training. Dan kies je hier alleen nog de datum.
        </p>
      {/if}
    </div>
  {/if}

  {#if isEdit || (kind !== "match" && templateId === null)}
    <label class="field">
      <span class="label">Titel</span>
      <!-- svelte-ignore a11y_autofocus -->
      <input bind:value={title} maxlength="60" required placeholder="Bv. Verjaardag oma" autofocus />
    </label>
  {/if}

  {#if !isEdit && kind === "match"}
    <div class="row">
      <label class="field grow">
        <span class="label">Tegenstander</span>
        <input bind:value={opponent} maxlength="60" required placeholder="Naam van de club" />
      </label>
      <div class="field">
        <span class="label">Waar</span>
        <div class="segmented" role="group" aria-label="Thuis of uit">
          <button type="button" class:selected={!away} aria-pressed={!away} onclick={() => (away = false)}>Thuis</button>
          <button type="button" class:selected={away} aria-pressed={away} onclick={() => (away = true)}>Uit</button>
        </div>
      </div>
    </div>
  {/if}

  <div class="row">
    <div class="field grow">
      <span class="label">Datum</span>
      <DateField bind:value={date} label="Datum" />
    </div>
    {#if !allDay}
      <label class="field">
        <span class="label">Van</span>
        <input type="time" bind:value={startTime} onchange={startChanged} required />
      </label>
      <label class="field">
        <span class="label">Tot</span>
        <input type="time" bind:value={endTime} required />
      </label>
    {/if}
  </div>

  {#if kind !== "work"}
    <label class="check"><input type="checkbox" bind:checked={allDay} /> Hele dag</label>
  {/if}

  {#if !isEdit && kind === "work"}
    <label class="field small">
      <span class="label">Pauze (minuten)</span>
      <input type="number" min="0" max="240" step="5" bind:value={breakMinutes} />
    </label>
  {/if}

  {#if !isEdit && kind === "match"}
    <label class="field small">
      <span class="label">Verzamelen om</span>
      <input type="time" bind:value={meetTime} />
    </label>
  {/if}

  <label class="field">
    <span class="label">{kind === "match" && away ? "Adres" : "Locatie"}</span>
    <input bind:value={location} maxlength="120" placeholder={locationHint} />
  </label>

  {#if !isEdit && (kind === "training" || kind === "free")}
    <div class="field">
      <label class="check"><input type="checkbox" bind:checked={repeat} /> <Icon name="repeat" size={13} /> Elke week herhalen</label>
      {#if repeat}
        <div class="row repeat">
          <div class="field">
            <span class="label">Tot en met</span>
            <DateField bind:value={repeatUntil} min={date} label="Herhalen tot en met" />
          </div>
          {#if repeatCount}<span class="hint">{repeatCount} keer</span>{/if}
        </div>
      {/if}
    </div>
  {/if}

  <label class="field">
    <span class="label">Notitie</span>
    <textarea bind:value={note} rows="2" maxlength="2000" placeholder="Optioneel"></textarea>
  </label>

  {#if formError}<p class="problem">{formError}</p>{/if}

  <footer>
    <button type="button" class="plain" onclick={onclose}>Annuleren</button>
    <button type="submit" class="primary" disabled={saving}>
      {#if saving}Bewaren...{:else}{isEdit ? "Bewaren" : "Toevoegen"}{/if}
    </button>
  </footer>
</form>

<style>
  /* Lichte waas achter het venster: de agenda blijft zichtbaar, maar je weet waar je typt. */
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 20;
    background: rgb(0 0 0 / 0.18);
  }

  /* Midden in het venster met inset en margin auto, niet met transform: een transform
     zou de datumkiezer (position: fixed) binnen dit venster opsluiten en afknippen. */
  .sheet {
    position: fixed;
    z-index: 21;
    inset: 0;
    margin: auto;
    height: fit-content;
    display: flex;
    flex-direction: column;
    gap: 12px;
    width: 440px;
    max-width: calc(100vw - 32px);
    max-height: calc(100vh - 32px);
    overflow-y: auto;
    box-sizing: border-box;
    padding: 18px;
    border-radius: 14px;
    background: var(--bg-card);
    box-shadow: var(--shadow-popover);
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  h2 {
    margin: 0;
    font-size: 17px;
    font-weight: 600;
  }

  .close {
    display: flex;
    padding: 4px;
    border: none;
    border-radius: 6px;
    background: none;
    color: var(--label-2);
  }

  .close:hover {
    background: var(--bg-control);
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .field.small {
    width: 160px;
  }

  .grow {
    flex: 1;
  }

  .row {
    display: flex;
    align-items: flex-end;
    gap: 10px;
  }

  .row.repeat {
    align-items: center;
    padding-left: 22px;
  }

  .label-row {
    display: flex;
    justify-content: space-between;
  }

  .label {
    font-size: 12px;
    color: var(--label-2);
  }

  input:not([type="checkbox"]),
  textarea {
    box-sizing: border-box;
    min-height: 30px;
    padding: 4px 8px;
    border: 1px solid var(--separator);
    border-radius: 8px;
    background: var(--bg-window);
    color: var(--label);
    font: inherit;
  }

  textarea {
    resize: vertical;
  }

  .check {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .chip {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 10px;
    border: 1px solid var(--separator);
    border-radius: 14px;
    background: none;
  }

  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--solid);
  }

  /* Gekozen template in zijn eigen kleur, zoals het blok straks in de agenda. */
  .chip.chosen {
    border-color: var(--solid, var(--accent));
    background: var(--tint, var(--bg-control));
    color: var(--text, var(--label));
    font-weight: 600;
  }

  .segmented {
    display: flex;
    padding: 2px;
    border-radius: 8px;
    background: var(--bg-control);
  }

  .segmented button {
    min-width: 56px;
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

  .hint {
    margin: 0;
    font-size: 12px;
    color: var(--label-2);
  }

  .link {
    padding: 0;
    border: none;
    background: none;
    color: var(--accent);
    font-size: 12px;
  }

  .problem {
    margin: 0;
    padding: 6px 10px;
    border-left: 3px solid var(--status-failed);
    border-radius: 4px;
    background: var(--bg-window);
  }

  footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding-top: 4px;
  }

  .primary,
  .plain {
    height: 30px;
    padding: 0 14px;
    border: none;
    border-radius: 8px;
  }

  .primary {
    background: var(--accent);
    color: #fff;
    font-weight: 600;
  }

  .primary:disabled {
    opacity: 0.6;
  }

  .plain {
    background: var(--bg-control);
  }
</style>
