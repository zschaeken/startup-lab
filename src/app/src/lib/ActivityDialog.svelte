<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { untrack } from "svelte";
  import DateField from "./DateField.svelte";
  import Icon from "./Icon.svelte";
  import { modal } from "./modal.ts";
  import { FAST, drop, fade, pop } from "./motion.ts";
  import { COLORS, COLOR_NAMES, parseDate, parseTime, sentence, timeText } from "./format.ts";
  import type { ActivityDraft, ActivityEditTarget, ColorName, Template, WeekItem } from "./types.ts";

  // Nieuwe activiteit en Activiteit aanpassen (Figma "3. Activiteiten en sjablonen").
  // Overal dezelfde volgorde: wat, wanneer, waar, extra, notitie.
  let {
    templates,
    draft,
    editing,
    onclose,
    onsaved,
    onmanage,
    ondelete,
  }: {
    templates: Template[];
    /** Nieuwe activiteit: wat al ingevuld is. Leeg bij aanpassen. */
    draft: ActivityDraft | null;
    /** Bestaande activiteit om aan te passen. Leeg bij een nieuwe. */
    editing: ActivityEditTarget | null;
    onclose: () => void;
    /** Krijgt de datum mee, zodat de agenda naar die week kan springen. */
    onsaved: (date: string) => Promise<void>;
    /** Naar Instellingen > Sjablonen. */
    onmanage: () => void;
    /** `following`: ook de volgende activiteiten van dezelfde wekelijkse reeks. */
    ondelete: (item: WeekItem, following: boolean) => void;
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
  let repeat = $state(false);
  let repeatUntil = $state("");
  let opponent = $state("");
  let away = $state(false);
  let meetTime = $state("");
  let saveAsTemplate = $state(false);
  let templateColor = $state<ColorName>(
    untrack(() => COLORS.find((option) => !templates.some((entry) => entry.color === option)) ?? "blue"),
  );
  // Sjabloon dat al bewaard is. Mislukt daarna de activiteit, dan maakt opnieuw proberen geen tweede.
  let savedTemplate: Template | null = null;
  let moreOpen = $state(false);
  // Het menu "Meer" hangt links onder zijn knop. Staat de knop te ver naar rechts, dan zou het
  // menu buiten het venster vallen: dan hangt het aan de rechterkant van de knop.
  const MENU_WIDTH = 200;
  let menuAtEnd = $state(false);
  let confirmDelete = $state(false);
  let saving = $state(false);
  let formError = $state<string | null>(null);

  const template = $derived(templates.find((entry) => entry.id === templateId) ?? null);
  const kind = $derived(template?.kind ?? "free");

  // Drie sjablonen als knop, de rest onder "Meer". Een gekozen sjabloon uit "Meer" schuift naar voor.
  const chips = $derived.by(() => {
    const first = templates.slice(0, 3);
    if (!template || first.includes(template)) return first;
    return [...first.slice(0, 2), template];
  });
  const more = $derived(templates.filter((entry) => !chips.includes(entry)));

  // Bij een uitmatch hoort niet het adres van de eigen club, dus geen voorbeeld uit het sjabloon.
  const locationHint = $derived.by(() => {
    if (kind === "match" && away) return "Adres van de andere club";
    return template?.location ?? "Optioneel";
  });

  // "4 keer" naast de herhaling, zodat je ziet wat er gaat gebeuren voor je bewaart.
  const repeatCount = $derived.by(() => {
    if (!repeat || !date || !repeatUntil) return null;
    const days = Math.round((parseDate(repeatUntil).getTime() - parseDate(date).getTime()) / 86_400_000);
    return days < 0 ? null : Math.floor(days / 7) + 1;
  });

  if (start.draft?.template_id) pick(start.draft.template_id);

  // Een sjabloon vult de vaste velden in. De locatie blijft leeg: dan gebruikt
  // Rust die van het sjabloon, en de gebruiker ziet hem als voorbeeld in het veld.
  // Nog eens klikken op het gekozen sjabloon zet het weer af.
  function pick(id: number | null) {
    moreOpen = false;
    templateId = templateId === id ? null : id;
    formError = null;
    const chosen = templates.find((entry) => entry.id === templateId);
    if (!chosen) return;
    saveAsTemplate = false;
    if (chosen.start_time && chosen.end_time) {
      startTime = chosen.start_time;
      endTime = chosen.end_time;
      allDay = false;
    }
    // Een sjabloon zonder uren laat de uren zoals ze zijn. Blijven ze leeg, dan komt de
    // activiteit gewoon op de dag te staan en sleep je ze in de agenda naar haar uur.
    location = "";
  }

  // Wie alleen een beginuur kiest, krijgt er een uur bij als einde.
  function startChanged() {
    const minute = parseTime(startTime);
    if (minute !== null && !endTime) endTime = timeText(minute + 60);
  }

  // "Bewaar als sjabloon": eerst het sjabloon, dan hoort de activiteit er meteen bij
  // en deelt ze zijn kleur.
  async function templateForSave(times: { start_time: string; end_time: string }): Promise<number | null> {
    if (!saveAsTemplate || templateId !== null) return templateId;
    if (!savedTemplate) {
      const input = { kind: "free", name: title, location, ...times, break_minutes: 0, color: templateColor };
      savedTemplate = await invoke<Template>("save_template", { id: null, input });
    }
    return savedTemplate.id;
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
    // Geen uur ingevuld telt als "op de dag": bovenaan in de agenda, klaar om naar een uur te slepen.
    const times = allDay ? { start_time: "", end_time: "" } : { start_time: startTime, end_time: endTime };
    try {
      if (editItem) {
        const edit = { title, date, ...times, location, description: note };
        await invoke("update_activity", { id: editItem.activity_id, edit });
      } else {
        const input = {
          template_id: await templateForSave(times),
          title,
          date,
          ...times,
          location,
          note,
          // Pauze vragen we niet meer (Zjef: niet nodig). Rust kan het nog wel aan.
          break_minutes: 0,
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
      formError = sentence(err);
    } finally {
      saving = false;
    }
  }

  function toggleMore(event: MouseEvent) {
    const button = event.currentTarget as HTMLElement;
    const form = button.closest("form");
    if (form) menuAtEnd = button.getBoundingClientRect().left + MENU_WIDTH > form.getBoundingClientRect().right - 12;
    moreOpen = !moreOpen;
  }

  // Escape sluit eerst het menu "Meer" en pas daarna het venster.
  function escape() {
    if (moreOpen) moreOpen = false;
    else onclose();
  }

  // Wie al iets typte, sluit het venster niet meer per ongeluk met een klik ernaast.
  let touched = false;
</script>

<div class="dialog-backdrop" role="presentation" in:fade|global out:fade|global={{ duration: FAST }} onclick={() => !touched && onclose()}></div>

<form class="dialog" in:pop|global out:pop|global={{ duration: FAST }} use:modal={escape} oninput={() => (touched = true)} onsubmit={save} aria-label={isEdit ? "Activiteit aanpassen" : "Nieuwe activiteit"}>
  <header class="dialog-head">
    <h2>{isEdit ? "Activiteit aanpassen" : "Nieuwe activiteit"}</h2>
    <button type="button" class="close-btn" aria-label="Sluiten" onclick={onclose}><Icon name="close" size={14} /></button>
  </header>

  {#if !isEdit && templates.length > 0}
    <div class="chips" role="group" aria-label="Sjabloon">
      {#each chips as entry (entry.id)}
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
      <div class="more">
        <button type="button" class="chip" aria-expanded={moreOpen} onclick={toggleMore}>
          Meer <Icon name="chevronDown" size={12} />
        </button>
        {#if moreOpen}
          <div class="menu" class:end={menuAtEnd} style="width: {MENU_WIDTH}px" transition:drop>
            {#each more as entry (entry.id)}
              <button type="button" data-color={entry.color} onclick={() => pick(entry.id)}>
                <span class="dot"></span>{entry.name}
              </button>
            {/each}
            {#if more.length > 0}<hr />{/if}
            <button type="button" class="manage" onclick={onmanage}>Sjablonen beheren</button>
          </div>
        {/if}
      </div>
    </div>
  {/if}

  <div class="form">
    {#if !isEdit && kind === "match"}
      <label class="form-row">
        <span class="form-label">Tegenstander</span>
        <!-- svelte-ignore a11y_autofocus -->
        <input class="input" bind:value={opponent} maxlength="60" required placeholder="Naam van de club" autofocus />
      </label>
      <div class="form-row">
        <span class="form-label">Waar</span>
        <div class="seg" role="group" aria-label="Thuis of uit">
          <button type="button" class:selected={!away} aria-pressed={!away} onclick={() => (away = false)}>Thuis</button>
          <button type="button" class:selected={away} aria-pressed={away} onclick={() => (away = true)}>Uit</button>
        </div>
      </div>
    {:else if isEdit || templateId === null}
      <label class="form-row">
        <span class="form-label">Titel</span>
        <!-- svelte-ignore a11y_autofocus -->
        <input class="input" bind:value={title} maxlength="60" required placeholder="Bv. Verjaardag oma" autofocus />
      </label>
    {/if}

    <!-- De notitie staat meteen onder de titel en krijgt ruimte: daar schrijf je wat je moet onthouden. -->
    <label class="form-row">
      <span class="form-label">Notitie</span>
      <textarea class="input note" bind:value={note} rows="3" maxlength="2000" placeholder="Optioneel"></textarea>
    </label>

    <div class="form-row">
      <span class="form-label">Wanneer</span>
      <div class="form-field">
        <div class="form-line when-line">
          <span class="date"><DateField bind:value={date} label="Datum" /></span>
          {#if !allDay}
            <input
              class="input time"
              type="time"
              bind:value={startTime}
              onchange={startChanged}
              aria-label="Van"
            />
            tot
            <input class="input time" type="time" bind:value={endTime} aria-label="Tot" />
          {/if}
        </div>
        <div class="form-line">
          <label class="check"><input type="checkbox" bind:checked={allDay} /> Hele dag</label>
          {#if !isEdit && (kind === "training" || kind === "free")}
            <label class="check"><input type="checkbox" bind:checked={repeat} /> Elke week</label>
          {/if}
        </div>
        {#if !allDay && !startTime && !endTime}
          <p class="hint">Zonder uur komt het bovenaan de dag. In de agenda sleep je het naar een uur.</p>
        {/if}
        {#if repeat}
          <div class="form-line">
            tot en met
            <span class="date"><DateField bind:value={repeatUntil} min={date} label="Herhalen tot en met" /></span>
            {#if repeatCount}· {repeatCount} keer{/if}
          </div>
        {/if}
      </div>
    </div>

    {#if !isEdit && kind === "match"}
      <label class="form-row">
        <span class="form-label">Verzamelen</span>
        <input class="input time" type="time" bind:value={meetTime} />
      </label>
    {/if}

    <label class="form-row">
      <span class="form-label">{kind === "match" && away ? "Adres" : "Locatie"}</span>
      <input class="input" bind:value={location} maxlength="120" placeholder={locationHint} />
    </label>

    {#if saveAsTemplate}
      <div class="form-row">
        <span class="form-label">Kleur</span>
        <div class="dots">
          {#each COLORS as option (option)}
            <button
              type="button"
              class="dot-btn"
              class:chosen={templateColor === option}
              data-color={option}
              aria-label={COLOR_NAMES[option]}
              aria-pressed={templateColor === option}
              title={COLOR_NAMES[option]}
              onclick={() => (templateColor = option)}
            ></button>
          {/each}
        </div>
      </div>
    {/if}

  </div>

  {#if formError}<p class="problem">{formError}</p>{/if}

  <footer class="dialog-foot">
    {#if confirmDelete && editItem}
      <!-- Bij een reeks kies je in de tweede klik hoeveel er weg moet. -->
      <span class="question">{editItem.repeats ? "Welke verwijderen?" : "Echt verwijderen?"}</span>
      <span class="grow"></span>
      {#if editItem.repeats}
        <button type="button" class="btn" onclick={() => ondelete(editItem, false)}>Alleen deze</button>
        <button type="button" class="btn danger" onclick={() => ondelete(editItem, true)}>Deze en volgende</button>
      {:else}
        <button type="button" class="btn danger" onclick={() => ondelete(editItem, false)}>Verwijderen</button>
      {/if}
      <button type="button" class="btn" onclick={() => (confirmDelete = false)}>Annuleren</button>
    {:else}
      {#if isEdit}
        <button type="button" class="text-btn danger" onclick={() => (confirmDelete = true)}>Verwijderen</button>
      {:else if templateId === null}
        <label class="check"><input type="checkbox" bind:checked={saveAsTemplate} /> Bewaar als sjabloon</label>
      {/if}
      <span class="grow"></span>
      <button type="button" class="btn" onclick={onclose}>Annuleren</button>
      <button type="submit" class="btn primary" disabled={saving}>
        {#if saving}Bewaren...{:else}{isEdit ? "Bewaren" : "Toevoegen"}{/if}
      </button>
    {/if}
  </footer>
</form>

<style>
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  /* Niet gekozen: geen vlak, alleen een dunne rand. Zo valt het gekozen sjabloon op. */
  .chip {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 26px;
    padding: 0 10px;
    border: 1px solid var(--field-border);
    border-radius: 13px;
    background: none;
    font-size: 12px;
  }

  .chip:hover {
    background: color-mix(in srgb, var(--bg-control) 50%, transparent);
  }

  /* Gekozen sjabloon in zijn eigen kleur, zoals het blok straks in de agenda. */
  .chip.chosen {
    border-color: transparent;
    background: var(--tint);
    color: var(--text);
    font-weight: 600;
  }

  .dot {
    width: 8px;
    height: 8px;
    flex-shrink: 0;
    border-radius: 50%;
    background: var(--solid);
  }

  .more {
    position: relative;
  }

  .menu {
    position: absolute;
    top: calc(100% + 4px);
    left: 0;
    z-index: 2;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    padding: 4px;
    border-radius: 10px;
    background: var(--bg-card);
    box-shadow: var(--shadow-popover);
  }

  .menu.end {
    left: auto;
    right: 0;
  }

  .menu button {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    border: none;
    border-radius: 6px;
    background: none;
    text-align: left;
  }

  .menu button:hover {
    background: var(--bg-control);
  }

  .menu hr {
    width: 100%;
    margin: 4px 0;
    border: none;
    border-top: 1px solid var(--separator);
  }

  .manage {
    color: var(--accent-text);
  }

  /* Datum, van, "tot" en tot moeten op een regel passen in een venster van 440 px. */
  .when-line {
    flex-wrap: nowrap;
    gap: 6px;
  }

  /* Breed genoeg voor de langste datum ("zo 13 dec 2026") zonder puntjes. */
  .date {
    width: 130px;
  }

  .time {
    width: 68px;
    padding: 0 6px;
  }

  /* Een ruim veld: drie regels om te beginnen, en je kan het zelf groter trekken. */
  .note {
    flex: 1;
    min-height: 68px;
    max-height: 220px;
    resize: vertical;
    line-height: 1.45;
  }

  .hint {
    margin: 0;
    font-size: 12px;
    color: var(--label-2);
  }

  .question {
    font-size: 12px;
    font-weight: 600;
  }
</style>
