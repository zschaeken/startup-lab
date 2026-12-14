<script lang="ts">
  import DateField from "./DateField.svelte";
  import Icon from "./Icon.svelte";
  import { untrack } from "svelte";
  import { modal } from "./modal.ts";
  import { FAST, fade, pop } from "./motion.ts";
  import { BLOCK_LENGTHS, DEFAULT_STUDY, periodProblem, type ExamPeriod } from "./exams.ts";
  import { minutes } from "./study.ts";

  // De examenperiode: je vult ze een keer per semester in. De app zoekt daarna zelf de examens
  // in je agenda (alles met "examen" in de titel of het soort les) tussen die dagen.
  let {
    period,
    today,
    onclose,
    onsave,
  }: {
    /** Wat bewaard is, of null bij een nieuwe periode. */
    period: ExamPeriod | null;
    today: string;
    onclose: () => void;
    /** Bewaart de periode. Null haalt ze weg. */
    onsave: (period: ExamPeriod | null) => void;
  } = $props();

  // Een kopie van wat bewaard is: het venster past die aan tot je op Bewaren klikt.
  const first = untrack(() => period);
  let blok = $state(first?.blok ?? "");
  let start = $state(first?.start ?? "");
  let end = $state(first?.end ?? "");
  let from = $state(first?.study.from ?? DEFAULT_STUDY.from);
  let to = $state(first?.study.to ?? DEFAULT_STUDY.to);
  let block = $state(first?.study.block ?? DEFAULT_STUDY.block);
  let formError = $state<string | null>(null);
  // Wie al iets koos, sluit het venster niet meer per ongeluk met een klik ernaast.
  let touched = false;

  /** "1 u", "1,5 u" of "2 u". */
  function lengthText(length: number): string {
    return `${String(length / 60).replace(".", ",")} u`;
  }

  function hoursProblem(): string | null {
    if (!from || !to) return "Kies tussen welke uren je wil studeren.";
    if (minutes(to) - minutes(from) < block) return "Tussen die uren past geen enkel studieblok.";
    return null;
  }

  function save() {
    formError = periodProblem(blok, start, end) ?? hoursProblem();
    if (formError) return;
    onsave({ blok: blok || null, start, end, study: { from, to, block } });
    onclose();
  }

  function remove() {
    onsave(null);
    onclose();
  }
</script>

<div class="dialog-backdrop" role="presentation" in:fade|global out:fade|global={{ duration: FAST }} onclick={() => !touched && onclose()}></div>

<div
  class="dialog"
  role="dialog"
  aria-label="Examenperiode"
  in:pop|global
  out:pop|global={{ duration: FAST }}
  use:modal={onclose}
  oninput={() => (touched = true)}
  onchange={() => (touched = true)}
>
  <header class="dialog-head">
    <h2>Examenperiode</h2>
    <button type="button" class="close-btn" aria-label="Sluiten" onclick={onclose}><Icon name="close" size={14} /></button>
  </header>

  <p class="intro">
    Vul de dagen een keer in. De app telt af naar je eerste examen en zoekt je examens zelf in je agenda: alles met "examen" in de titel of
    in het soort les.
  </p>

  <div class="form-row">
    <span class="form-label">Eerste examen</span>
    <div class="form-line"><DateField bind:value={start} min={today} label="Eerste examendag" /></div>
  </div>
  <div class="form-row">
    <span class="form-label">Laatste examen</span>
    <div class="form-line"><DateField bind:value={end} min={start || today} label="Laatste examendag" /></div>
  </div>
  <div class="form-row">
    <span class="form-label">Blok vanaf</span>
    <div class="form-line">
      <DateField bind:value={blok} label="Eerste dag van de blok" />
      {#if blok}<button type="button" class="text-btn" onclick={() => (blok = "")}>Geen blok</button>{/if}
    </div>
  </div>
  <p class="hint">De eerste dag zonder les. Mag leeg blijven.</p>

  <h3>Studeren</h3>
  <div class="form-row">
    <span class="form-label">Tussen</span>
    <div class="form-line">
      <input class="input time" type="time" bind:value={from} aria-label="Studeren vanaf" />
      en
      <input class="input time" type="time" bind:value={to} aria-label="Studeren tot" />
    </div>
  </div>
  <div class="form-row">
    <span class="form-label">Een blok duurt</span>
    <div class="seg" role="group" aria-label="Lengte van een studieblok">
      {#each BLOCK_LENGTHS as length (length)}
        <button type="button" class:selected={block === length} aria-pressed={block === length} onclick={() => (block = length)}>
          {lengthText(length)}
        </button>
      {/each}
    </div>
  </div>
  <p class="hint">Voor de voorstellen van studieblokken. Daarbuiten stelt de app niets voor.</p>

  {#if formError}<p class="problem">{formError}</p>{/if}

  <footer class="dialog-foot">
    {#if period}<button type="button" class="text-btn danger" onclick={remove}>Periode weghalen</button>{/if}
    <span class="grow"></span>
    <button type="button" class="btn" onclick={onclose}>Annuleren</button>
    <button type="button" class="btn primary" onclick={save}>Bewaren</button>
  </footer>
</div>

<style>
  .intro {
    margin: 0;
    color: var(--label-2);
    font-size: 12px;
    line-height: 1.45;
  }

  .hint {
    margin: -4px 0 0 102px;
    color: var(--label-2);
    font-size: 11px;
  }

  h3 {
    margin: 6px 0 0;
    font-size: 12px;
    font-weight: 650;
  }

  .time {
    width: 84px;
  }

  .problem {
    margin: 0;
    color: var(--status-failed);
    font-size: 12px;
  }
</style>
