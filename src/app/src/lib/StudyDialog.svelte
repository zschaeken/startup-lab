<script lang="ts">
  import Icon from "./Icon.svelte";
  import { modal } from "./modal.ts";
  import { FAST, fade, pop } from "./motion.ts";
  import { dateText, parseDate } from "./format.ts";
  import { findExams, type ExamPeriod } from "./exams.ts";
  import { deadlineTargets, proposeBlocks, type Proposal, type StudyTarget } from "./study.ts";
  import type { WeekView } from "./types.ts";

  // Voorstellen voor studieblokken. De app zoekt vrije gaten in de week voor een examen of een
  // deadline; de gebruiker vinkt aan wat erbij mag. Niets komt vanzelf in de agenda.
  let {
    period,
    weeks,
    now,
    onclose,
    onadd,
    onhours,
  }: {
    period: ExamPeriod;
    /** De weken van nu tot het einde van de periode. Leeg zolang ze laden. */
    weeks: WeekView[];
    now: Date;
    onclose: () => void;
    /** Zet de gekozen blokken in de agenda. */
    onadd: (blocks: Proposal[]) => Promise<void>;
    /** Naar het venster van de periode, om de uren aan te passen. */
    onhours: () => void;
  } = $props();

  const today = $derived(dateText(now));

  const targets = $derived<StudyTarget[]>([
    ...findExams(weeks, period, today).map((exam) => ({ key: exam.key, date: exam.date, title: exam.title })),
    ...deadlineTargets(weeks, today),
  ]);

  // Alle doelen samen, zodat twee examens nooit hetzelfde blok krijgen.
  const proposals = $derived(proposeBlocks(weeks, targets, period.study, today, now.getHours() * 60 + now.getMinutes()));

  let chosen = $state<string | null>(null);
  const target = $derived(targets.find((entry) => entry.key === chosen) ?? targets[0] ?? null);
  const shown = $derived(proposals.filter((block) => block.target === target?.key));

  /** Per dag, in volgorde: zo zie je meteen hoe de week voor het examen eruitziet. */
  const days = $derived.by(() => {
    const perDay = new Map<string, Proposal[]>();
    for (const block of shown) perDay.set(block.date, [...(perDay.get(block.date) ?? []), block]);
    return [...perDay.entries()];
  });

  const keyOf = (block: Proposal) => `${block.date} ${block.start}`;
  // Wat aangevinkt is, per doel onthouden: wisselen van examen gooit je keuze niet weg.
  let picked = $state<Record<string, boolean>>({});
  const pickedBlocks = $derived(proposals.filter((block) => picked[keyOf(block)]));
  const allShown = $derived(shown.length > 0 && shown.every((block) => picked[keyOf(block)]));
  let saving = $state(false);

  function toggleAll() {
    const next = !allShown;
    for (const block of shown) picked[keyOf(block)] = next;
  }

  function dayText(date: string): string {
    return parseDate(date).toLocaleDateString("nl-BE", { weekday: "long", day: "numeric", month: "long" });
  }

  function shortDay(date: string): string {
    return parseDate(date).toLocaleDateString("nl-BE", { weekday: "short", day: "numeric", month: "short" });
  }

  async function add() {
    saving = true;
    await onadd(pickedBlocks);
    saving = false;
    onclose();
  }
</script>

<div
  class="dialog-backdrop"
  role="presentation"
  in:fade|global
  out:fade|global={{ duration: FAST }}
  onclick={() => pickedBlocks.length === 0 && onclose()}
></div>

<div class="dialog study" role="dialog" aria-label="Studieblokken plannen" in:pop|global out:pop|global={{ duration: FAST }} use:modal={onclose}>
  <header class="dialog-head">
    <h2>Studieblokken plannen</h2>
    <button type="button" class="close-btn" aria-label="Sluiten" onclick={onclose}><Icon name="close" size={14} /></button>
  </header>

  {#if weeks.length === 0}
    <p class="intro">Even laden.</p>
  {:else if !target}
    <p class="intro">
      Geen examens of deadlines gevonden tot {shortDay(period.end)}. Een examen herkent de app aan "examen" in de titel of in het soort les.
    </p>
  {:else}
    <p class="intro">
      Vrije momenten in de week voor je examen of deadline, tussen {period.study.from} en {period.study.to}. Vink aan wat je wil: alleen dat
      komt in je agenda.
    </p>

    <label class="form-row">
      <span class="form-label">Voor</span>
      <select class="input" value={target.key} onchange={(event) => (chosen = event.currentTarget.value)} aria-label="Waarvoor wil je studeren">
        {#each targets as entry (entry.key)}
          <option value={entry.key}>{entry.title} · {shortDay(entry.date)}</option>
        {/each}
      </select>
    </label>

    <div class="blocks">
      {#each days as [date, blocks] (date)}
        <div class="day">
          <span class="day-name">{dayText(date)}</span>
          <span class="day-blocks">
            {#each blocks as block (keyOf(block))}
              <label class="block" class:on={picked[keyOf(block)]}>
                <input type="checkbox" bind:checked={picked[keyOf(block)]} />
                {block.start} tot {block.end}
              </label>
            {/each}
          </span>
        </div>
      {:else}
        <p class="intro">Geen vrij moment meer gevonden voor {target.title}. Kies ruimere uren, of een korter blok.</p>
      {/each}
    </div>
  {/if}

  <footer class="dialog-foot">
    {#if target && shown.length > 0}
      <button type="button" class="text-btn" onclick={toggleAll}>{allShown ? "Niets kiezen" : "Alles kiezen"}</button>
    {/if}
    <button type="button" class="text-btn" onclick={onhours}>Uren aanpassen</button>
    <span class="grow"></span>
    <button type="button" class="btn" onclick={onclose}>Annuleren</button>
    <button type="button" class="btn primary" disabled={saving || pickedBlocks.length === 0} onclick={add}>
      {saving ? "Bezig..." : pickedBlocks.length > 0 ? `Zet in agenda (${pickedBlocks.length})` : "Zet in agenda"}
    </button>
  </footer>
</div>

<style>
  .study {
    width: min(520px, calc(100vw - 48px));
  }

  .intro {
    margin: 0;
    color: var(--label-2);
    font-size: 12px;
    line-height: 1.45;
  }

  /* De lijst schuift, het venster niet: zo blijven de knoppen onderaan staan. */
  .blocks {
    display: flex;
    flex-direction: column;
    max-height: min(320px, 46vh);
    overflow-y: auto;
    border-top: 1px solid var(--separator);
  }

  .day {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 7px 0;
    border-bottom: 1px solid var(--separator);
  }

  .day-name {
    width: 150px;
    flex-shrink: 0;
    font-size: 12.5px;
  }

  .day-name::first-letter {
    text-transform: uppercase;
  }

  .day-blocks {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .block {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 9px 4px 7px;
    border-radius: 7px;
    background: var(--bg-control);
    font-size: 12.5px;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
  }

  .block.on {
    background: color-mix(in srgb, var(--accent) 16%, var(--bg-control));
  }

  .block input {
    margin: 0;
    accent-color: var(--accent);
  }
</style>
