<script lang="ts">
  import { otherReading, sheetDay, sheetHours, sheetName } from "../lib/phone/sheet.ts";
  import { dateText } from "../lib/format.ts";
  import type { QuickAdd, QuickTemplate } from "../lib/quickadd.ts";
  import { clashText, clashes } from "../lib/phone/answer.ts";
  import type { Agenda } from "../lib/phone/command.ts";

  // Het blad dat van onder komt: wat de gsm begreep. Pas Toevoegen verstuurt iets.
  // Hoogstens een andere lezing als knop ("16:00?" of "Morgen"), de gsm raadt nooit zelf.
  let {
    quick,
    text,
    templates,
    agenda,
    now,
    onadd,
    onedit,
  }: {
    quick: QuickAdd;
    text: string;
    templates: QuickTemplate[];
    /** De agenda uit de kopie, om te waarschuwen als iets samenvalt. */
    agenda: Agenda | null;
    now: Date;
    onadd: (quick: QuickAdd, text: string) => void;
    onedit: () => void;
  } = $props();

  // De lezing die nu getoond wordt. De andere lezing ruilt ze om.
  let chosen = $state<QuickAdd | null>(null);
  const shown = $derived(chosen ?? quick);
  const other = $derived(chosen ? null : otherReading(quick, text, now));
  const today = $derived(dateText(now));
  const clash = $derived(clashText(clashes(shown.date, shown.start, shown.end, agenda)));
  const template = $derived(templates.find((item) => item.id === shown.templateId)?.name ?? shown.templateName);
</script>

<div class="backdrop" role="presentation" onclick={onedit}></div>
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
  <div class="actions">
    <button class="btn wide" onclick={onedit}>Aanpassen</button>
    <button class="btn primary wide" onclick={() => onadd(shown, text)}>Toevoegen</button>
  </div>
</div>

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
