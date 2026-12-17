<script lang="ts">
  import { otherReading, sheetDay, sheetHours, sheetName } from "../lib/phone/sheet.ts";
  import { dateText } from "../lib/format.ts";
  import type { QuickAdd, QuickTemplate } from "../lib/quickadd.ts";
  import { clashText, clashes } from "../lib/phone/answer.ts";
  import { changeSheet, otherMove, type Change } from "../lib/phone/change.ts";
  import type { Agenda } from "../lib/phone/command.ts";

  // Het blad dat van onder komt: wat de gsm begreep. Pas de knop rechts verstuurt iets.
  // Hoogstens een andere lezing als knop ("16:00?" of "Morgen"), de gsm raadt nooit zelf.
  // Het blad toont ofwel iets om toe te voegen (`quick`), ofwel een wijziging (`change`, stap 3).
  let {
    quick = null,
    change = null,
    text,
    templates,
    agenda,
    now,
    byAi = false,
    onai = null,
    onadd,
    onchange,
    onedit,
  }: {
    quick?: QuickAdd | null;
    change?: Change | null;
    text: string;
    templates: QuickTemplate[];
    /** De agenda uit de kopie, om te waarschuwen als iets samenvalt. */
    agenda: Agenda | null;
    now: Date;
    /** Het AI-model las de zin (stap 3). Het blad zegt dat erbij, zodat je extra goed nakijkt. */
    byAi?: boolean;
    /** "AI gebruiken" staat aan en de regels lazen dit: een knop om het aan het AI-model te vragen. */
    onai?: (() => void) | null;
    onadd: (quick: QuickAdd, text: string) => void;
    onchange: (change: Change, text: string) => void;
    onedit: () => void;
  } = $props();

  const today = $derived(dateText(now));

  // ---- Toevoegen ----
  // De lezing die nu getoond wordt. De andere lezing ruilt ze om.
  let chosen = $state<QuickAdd | null>(null);
  const shown = $derived(chosen ?? quick);
  const other = $derived(quick && !chosen ? otherReading(quick, text, now) : null);
  const clash = $derived(shown ? clashText(clashes(shown.date, shown.start, shown.end, agenda)) : null);
  const template = $derived(shown ? (templates.find((item) => item.id === shown.templateId)?.name ?? shown.templateName) : null);

  // ---- Wijzigen ----
  let chosenChange = $state<Change | null>(null);
  const shownChange = $derived(chosenChange ?? change);
  const otherChange = $derived(change && !chosenChange ? otherMove(change, text) : null);
  const page = $derived(shownChange ? changeSheet(shownChange, today) : null);
  // Op de nieuwe plaats kan al iets staan. Het blok zelf telt niet mee: dat gaat daar weg.
  const moveClash = $derived.by(() => {
    const moved = shownChange;
    if (!moved?.to || !agenda) return null;
    const others = { ...agenda, blocks: agenda.blocks.filter((block) => !(block.key === moved.block.key && block.date === moved.block.date)) };
    return clashText(clashes(moved.to.date, moved.to.start_time, moved.to.end_time, others));
  });
</script>

<div class="backdrop" role="presentation" onclick={onedit}></div>
{#if shownChange && page}
  <div class="sheet" role="dialog" aria-label="Nakijken">
    <span class="grabber" aria-hidden="true"></span>
    <p class="label">{page.label}</p>
    <h2>{page.title}</h2>
    <dl>
      {#each page.rows as row (row.name)}
        <div>
          <dt>{row.name}</dt>
          <dd>{row.value}{#if row.sub}<span class="sub">{row.sub}</span>{/if}</dd>
        </div>
      {/each}
    </dl>
    {#if page.note}
      <p class="note">{page.note}</p>
    {/if}
    {#if moveClash}
      <p class="clash" role="status">{moveClash}</p>
    {/if}
    {#if otherChange?.to}
      <button class="other" onclick={() => (chosenChange = otherChange)}>Bedoel je {otherChange.to.start_time}?</button>
    {/if}
    {#if byAi}
      <p class="byai">Begrepen door het AI-model. Kijk het goed na.</p>
    {:else if onai}
      <button class="other" onclick={onai}>Niet wat je bedoelt? Vraag het AI-model</button>
    {/if}
    <div class="actions">
      <button class="btn wide" onclick={onedit}>Aanpassen</button>
      <button class="btn primary wide" class:remove={shownChange.kind === "delete"} onclick={() => onchange(shownChange, text)}>{page.action}</button>
    </div>
  </div>
{:else if shown}
  <div class="sheet" role="dialog" aria-label="Nakijken">
    <span class="grabber" aria-hidden="true"></span>
    <p class="label">Klopt dit?</p>
    <h2>{sheetName(shown, templates)}</h2>
    <dl>
      <div><dt>Dag</dt><dd>{sheetDay(shown, today)}</dd></div>
      <div><dt>Uren</dt><dd>{sheetHours(shown, now)}</dd></div>
      <!-- Alleen als het sjabloon niet al de naam is ("Werk" met sjabloon Werk). -->
      {#if template && template !== sheetName(shown, templates)}<div><dt>Sjabloon</dt><dd>{template}</dd></div>{/if}
    </dl>
    {#if clash}
      <p class="clash" role="status">{clash}</p>
    {/if}
    {#if other}
      <button class="other" onclick={() => (chosen = other.quick)}>Bedoel je {other.label.endsWith("?") ? other.label : `${other.label.toLowerCase()}?`}</button>
    {/if}
    {#if byAi}
      <p class="byai">Begrepen door het AI-model. Kijk het goed na.</p>
    {:else if onai}
      <button class="other" onclick={onai}>Niet wat je bedoelt? Vraag het AI-model</button>
    {/if}
    <div class="actions">
      <button class="btn wide" onclick={onedit}>Aanpassen</button>
      <button class="btn primary wide" onclick={() => onadd(shown, text)}>Toevoegen</button>
    </div>
  </div>
{/if}

<style>
  .clash {
    margin: 12px 0 0;
    padding: 10px 12px;
    border-radius: 12px;
    background: color-mix(in srgb, var(--accent) 12%, transparent);
    color: var(--accent-text);
    font-size: 14px;
    font-weight: 600;
  }

  .byai {
    margin: 12px 0 0;
    color: var(--label-2);
    font-size: 13px;
  }

  .sub {
    display: block;
    color: var(--label-2);
    font-weight: 500;
  }

  .note {
    margin: 2px 0 0;
    color: var(--label-2);
    font-size: 14px;
    line-height: 1.4;
  }

  /* Verwijderen is geen gewone knop: rood, zodat je even kijkt voor je tikt. */
  .btn.remove {
    background: var(--status-failed);
  }

  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 10;
    background: rgb(0 0 0 / 0.3);
  }

  .sheet {
    position: fixed;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: 11;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 8px 20px calc(env(safe-area-inset-bottom) + 18px);
    border-radius: 20px 20px 0 0;
    background: var(--bg-card);
    animation: rise var(--dur-medium, 220ms) var(--ease-out, ease-out);
  }

  @keyframes rise {
    from {
      transform: translateY(40px);
      opacity: 0;
    }
  }

  .grabber {
    align-self: center;
    width: 38px;
    height: 5px;
    border-radius: 3px;
    background: var(--label-3);
  }

  .label {
    margin: 6px 0 0;
    color: var(--label-2);
    font-size: 14px;
  }

  h2 {
    margin: 0;
    overflow-wrap: anywhere;
    font-size: 24px;
    font-weight: 750;
  }

  dl {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin: 4px 0;
  }

  dl div {
    display: flex;
    gap: 12px;
    font-size: 16px;
  }

  dt {
    width: 76px;
    color: var(--label-2);
  }

  dd {
    margin: 0;
    font-weight: 600;
  }

  .other {
    align-self: flex-start;
    padding: 8px 14px;
    border: 0;
    border-radius: 18px;
    background: color-mix(in srgb, var(--accent) 13%, transparent);
    color: var(--accent-text);
    font-size: 15px;
    font-weight: 600;
  }

  .actions {
    display: flex;
    gap: 10px;
    margin-top: 6px;
  }

  .wide {
    flex: 1;
    height: 50px;
    font-size: 17px;
  }
</style>
