<script lang="ts">
  import { onDestroy } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import Icon from "./Icon.svelte";
  import { APP_NAME } from "./brand.ts";
  import { dayLabel, sentence } from "./format.ts";
  import { modal } from "./modal.ts";
  import { FAST, fade, pop } from "./motion.ts";
  import type { NewPairing, PhoneView } from "./types.ts";

  // Onefold op je gsm (decision 0019): koppelen met een QR-code, de gsm een naam geven, zien wat
  // er binnenkwam en ontkoppelen. Het koppelgeheim komt hier maar een keer langs, in de QR-code.
  let {
    phones,
    today,
    onclose,
    onchanged,
  }: {
    phones: PhoneView[];
    /** "2026-12-14", voor "Vandaag" en "Gisteren". */
    today: string;
    onclose: () => void;
    /** Na koppelen, hernoemen of ontkoppelen: de pagina laadt de lijst opnieuw. */
    onchanged: () => Promise<void>;
  } = $props();

  const MAX_PHONES = 3;
  // Zolang de QR-code openstaat: om de drie seconden vragen of de gsm ze gebruikte.
  // Hoogstens tien minuten, zo lang is de code geldig. Geen timer als het venster dicht is.
  const POLL_MS = 3000;
  const POLL_LIMIT_MS = 10 * 60 * 1000;

  let pairing = $state<NewPairing | null>(null);
  let pairedAt = 0;
  let expired = $state(false);
  let busy = $state(false);
  let problem = $state<string | null>(null);
  let pollTimer: number | undefined;
  // Ontkoppelen vraagt een tweede klik, zoals Terugzetten bij een back-up.
  let unpairAsked = $state<string | null>(null);
  // De naam die bewaard is, per gsm: een veld dat zijn focus verliest, bewaart alleen wat veranderde.
  const savedNames = new Map<string, string>();

  const claimed = $derived(phones.filter((phone) => phone.claimed));
  const waiting = $derived(pairing ? phones.find((phone) => phone.id === pairing?.id) : undefined);
  const justPaired = $derived(Boolean(waiting?.claimed));
  const full = $derived(claimed.length >= MAX_PHONES);

  function stopPolling() {
    clearTimeout(pollTimer);
    pollTimer = undefined;
  }

  onDestroy(stopPolling);

  async function pair() {
    busy = true;
    problem = null;
    try {
      stopPolling();
      pairing = await invoke<NewPairing>("pair_phone");
      pairedAt = Date.now();
      expired = false;
      await onchanged();
      schedulePoll();
    } catch (err) {
      problem = sentence(err);
    } finally {
      busy = false;
    }
  }

  function schedulePoll() {
    pollTimer = window.setTimeout(poll, POLL_MS);
  }

  async function poll() {
    const id = pairing?.id;
    if (!id) return;
    if (Date.now() - pairedAt > POLL_LIMIT_MS) {
      expired = true;
      return;
    }
    try {
      const phone = await invoke<PhoneView | null>("phone_status", { id });
      if (phone?.claimed) {
        await onchanged();
        return;
      }
    } catch {
      // Even geen antwoord: gewoon opnieuw proberen. De code blijft tien minuten geldig.
    }
    if (pairing?.id === id) schedulePoll();
  }

  async function rename(phone: PhoneView, event: Event) {
    const field = event.currentTarget as HTMLInputElement;
    const name = field.value.trim();
    if (name === (savedNames.get(phone.id) ?? phone.name)) return;
    try {
      await invoke("rename_phone", { id: phone.id, name });
      savedNames.set(phone.id, name);
      problem = null;
      await onchanged();
    } catch (err) {
      problem = sentence(err);
      field.value = savedNames.get(phone.id) ?? phone.name;
    }
  }

  async function unpair(phone: PhoneView) {
    if (unpairAsked !== phone.id) {
      unpairAsked = phone.id;
      return;
    }
    busy = true;
    try {
      await invoke("unpair_phone", { id: phone.id });
      if (pairing?.id === phone.id) {
        stopPolling();
        pairing = null;
      }
      unpairAsked = null;
      problem = null;
      await onchanged();
    } catch (err) {
      problem = sentence(err);
    } finally {
      busy = false;
    }
  }

  /** "Vandaag", "Gisteren" of "Vr 11 dec". */
  function seenText(phone: PhoneView): string {
    if (!phone.claimed) return "Wacht op je gsm";
    if (!phone.last_seen) return "Gekoppeld";
    return `Laatst gezien: ${dayLabel(phone.last_seen, today).toLowerCase()}`;
  }

  function whenText(at: string): string {
    return `${dayLabel(at.slice(0, 10), today)} ${at.slice(11, 16)}`;
  }
</script>

<div class="dialog-backdrop" role="presentation" in:fade|global out:fade|global={{ duration: FAST }} onclick={onclose}></div>

<div class="dialog phone-dialog" role="dialog" aria-label="{APP_NAME} op je gsm" in:pop|global out:pop|global={{ duration: FAST }} use:modal={onclose}>
  <header class="dialog-head">
    <h2>{APP_NAME} op je gsm</h2>
    <button type="button" class="close-btn" aria-label="Sluiten" onclick={onclose}><Icon name="close" size={14} /></button>
  </header>

  <p class="intro">
    Typ of spreek op je gsm een activiteit in, je pc zet ze in je agenda. Ze gaan via onze server, versleuteld: de server kan ze niet lezen.
    Op je gsm komt een kopie van je sjablonen, nooit de links van je agenda's.
  </p>

  {#if claimed.length > 0}
    <div class="group">
      {#each claimed as phone (phone.id)}
        <div class="phone">
          <div class="phone-head">
            <span class="tile"><Icon name="phone" size={15} /></span>
            <input
              class="input name"
              value={phone.name}
              maxlength="40"
              aria-label="Naam van deze gsm"
              onblur={(event) => rename(phone, event)}
              onkeydown={(event) => event.key === "Enter" && (event.currentTarget as HTMLInputElement).blur()}
            />
            <span class="seen">{seenText(phone)}</span>
            <button class="btn small" class:danger={unpairAsked === phone.id} disabled={busy} onclick={() => unpair(phone)}>
              {unpairAsked === phone.id ? "Zeker? Ontkoppelen" : "Ontkoppelen"}
            </button>
          </div>
          {#if phone.recent.length > 0}
            <ul class="recent">
              {#each phone.recent as command, index (index)}
                <li class:failed={!command.ok}>
                  <Icon name={command.ok ? "check" : "close"} size={12} />
                  <span class="what">{command.summary}</span>
                  <span class="when">{whenText(command.at)}</span>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="none">Nog niets ontvangen.</p>
          {/if}
        </div>
      {/each}
    </div>
  {/if}

  {#if pairing && !justPaired}
    <div class="pairing">
      <svg class="qr" viewBox="0 0 {pairing.qr.size} {pairing.qr.size}" role="img" aria-label="QR-code om je gsm te koppelen">
        <rect width={pairing.qr.size} height={pairing.qr.size} fill="#fff" />
        <path d={pairing.qr.path} fill="#000" />
      </svg>
      <div class="side">
      <ol class="steps">
        <li>Scan de code met de camera van je gsm.</li>
        <li>Zet de pagina op je beginscherm: op een iPhone Deel en dan Zet op beginscherm, op Android het menu en dan App installeren.</li>
        <li>Open {APP_NAME} vanaf je beginscherm. Dit venster ziet het vanzelf.</li>
      </ol>
      {#if expired}
        <p class="problem">De code is verlopen. Maak een nieuwe.</p>
      {:else}
        <p class="wait"><span class="dot"></span> Wacht op je gsm. De code werkt tien minuten.</p>
      {/if}
      </div>
    </div>
  {:else if justPaired}
    <p class="done"><Icon name="check" size={14} /> Gekoppeld. Geef je gsm hierboven een naam als je wil.</p>
  {/if}

  <p class="hint">
    Zet een schermvergrendeling op je gsm: wie hem ontgrendeld in handen heeft, kan de kopie lezen. Gsm kwijt? Ontkoppel hem hier.
  </p>

  {#if problem}<p class="problem">{problem}</p>{/if}

  <footer class="dialog-foot">
    <span class="grow"></span>
    <button type="button" class="btn" onclick={onclose}>Sluiten</button>
    {#if !full && (!pairing || expired || justPaired)}
      <button type="button" class="btn primary" disabled={busy} onclick={pair}>
        {claimed.length > 0 ? "Nog een gsm koppelen" : "Gsm koppelen"}
      </button>
    {/if}
  </footer>
</div>

<style>
  .phone-dialog {
    width: min(460px, calc(100vw - 32px));
  }

  .intro,
  .hint {
    margin: 0;
    color: var(--label-2);
    font-size: 12px;
    line-height: 1.45;
  }

  .hint {
    font-size: 11px;
  }

  .group {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .phone {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px 12px;
    border: 1px solid var(--separator);
    border-radius: 10px;
    background: var(--bg-card);
  }

  .phone-head {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .tile {
    display: grid;
    place-items: center;
    flex: none;
    width: 26px;
    height: 26px;
    border-radius: 7px;
    background: color-mix(in srgb, var(--accent) 13%, transparent);
    color: var(--accent-text);
  }

  .name {
    flex: 1;
    min-width: 0;
  }

  .seen {
    flex: none;
    color: var(--label-2);
    font-size: 11px;
  }

  .recent {
    display: flex;
    flex-direction: column;
    gap: 3px;
    margin: 0;
    padding: 0 0 0 34px;
    list-style: none;
    font-size: 12px;
  }

  .recent li {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--status-ok, var(--label));
  }

  .recent li.failed {
    color: var(--status-failed);
  }

  .what {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--label);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .when {
    flex: none;
    color: var(--label-2);
    font-size: 11px;
  }

  .none {
    margin: 0 0 0 34px;
    color: var(--label-2);
    font-size: 12px;
  }

  .pairing {
    display: flex;
    align-items: flex-start;
    gap: 16px;
  }

  .qr {
    flex: none;
    width: 168px;
    height: 168px;
    border-radius: 8px;
    /* Scherpe randen tussen de vakjes: anders leest een camera de code slechter. */
    shape-rendering: crispEdges;
  }

  .side {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .steps {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin: 0;
    padding-left: 18px;
    font-size: 12px;
    line-height: 1.4;
  }

  .wait,
  .done {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    font-size: 12px;
  }

  .wait {
    color: var(--label-2);
  }

  .done {
    color: var(--accent-text);
    font-weight: 600;
  }

  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--accent);
  }

  .problem {
    margin: 0;
    color: var(--status-failed);
    font-size: 12px;
  }
</style>
