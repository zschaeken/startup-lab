<script lang="ts">
  import { onMount } from "svelte";
  import Pair from "./Pair.svelte";
  import Compose from "./Compose.svelte";
  import Confirm from "./Confirm.svelte";
  import Settings from "./Settings.svelte";
  import * as api from "./api.ts";
  import { ApiError } from "./api.ts";
  import { load, save, wipe, type OutboxItem, type Saved, type StoredPairing } from "./store.ts";
  import { derivePairing, openJson, randomBytes, sealJson, secretFromLink, toB64url } from "../lib/phone/crypto.ts";
  import { MAX_COMMAND_BYTES, WHY_TEXT, addCommand, checkReceipt, checkSnapshot } from "../lib/phone/command.ts";
  import { sheetDay, sheetHours, sheetName } from "../lib/phone/sheet.ts";
  import { dateText } from "../lib/format.ts";
  import type { QuickAdd } from "../lib/quickadd.ts";

  // Onefold op je gsm (decision 0019). De gsm stuurt niets zonder een tik: typen, lezen en het
  // blad openen gebeuren allemaal hier. Pas "Toevoegen" maakt een opdracht en verstuurt ze.

  const THEME_KEY = "onefold-gsm-theme";
  // Zolang er een opdracht wacht en de app te zien is: om de tien seconden het antwoord vragen.
  // Hoogstens tien minuten na de laatste opdracht. Daarna pas weer bij het openen.
  const POLL_MS = 10_000;
  const POLL_LIMIT_MS = 10 * 60 * 1000;
  const KEEP_ITEMS = 20;
  const KEEP_DAYS = 7;

  let saved = $state<Saved>({ pairing: null, snapshot: null, outbox: [], receiptSeq: 0 });
  let loaded = $state(false);
  let now = $state(new Date());
  let online = $state(navigator.onLine);
  let pairProblem = $state<string | null>(null);
  let pairing = $state(false);
  let sheet = $state<{ quick: QuickAdd; text: string } | null>(null);
  let settingsOpen = $state(false);
  let pcDay = $state<string | null>(null);
  let lastSent = 0;
  let pollTimer: number | undefined;
  // De tekst in het veld, zodat "Aanpassen" in het blad hem teruggeeft.
  let draft = $state("");

  // Een link met een koppelgeheim: de app op het beginscherm koppelt meteen. In de browser tonen
  // we eerst hoe je de app op je beginscherm zet (op iPhone heeft die een eigen opslag).
  const linkSecret = secretFromLink(location.hash);
  const standalone =
    matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

  let theme = $state<"auto" | "light" | "dark">((localStorage.getItem(THEME_KEY) as "auto" | "light" | "dark") ?? "auto");
  const systemDark = matchMedia("(prefers-color-scheme: dark)");
  let prefersDark = $state(systemDark.matches);

  $effect(() => {
    const dark = theme === "dark" || (theme === "auto" && prefersDark);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#000000" : "#f2f2f7");
  });

  function setTheme(next: "auto" | "light" | "dark") {
    theme = next;
    localStorage.setItem(THEME_KEY, next);
  }

  const today = $derived(dateText(now));
  const templates = $derived(saved.snapshot?.templates ?? []);
  const shown = $derived(saved.outbox.slice(0, 8));

  // ---- Koppelen ----

  function claimProblem(err: unknown): string {
    const status = err instanceof ApiError ? err.status : -1;
    if (status === 409) return "Deze code werd al gebruikt door een ander toestel. Ontkoppel op je pc en maak een nieuwe.";
    if (status === 410) return "Deze code is verlopen. Maak op je pc een nieuwe.";
    if (status === 404 || status === 401) return "De server kent deze code niet (meer). Maak op je pc een nieuwe.";
    if (status === 503) return "Onefold op je gsm is nog niet beschikbaar. Probeer het later opnieuw.";
    if (status === 0) return "Geen internet. Probeer opnieuw als je verbinding hebt.";
    return "Koppelen lukte niet. Probeer opnieuw.";
  }

  async function claimWith(secret: Uint8Array) {
    pairing = true;
    pairProblem = null;
    try {
      const derived = await derivePairing(secret);
      secret.fill(0);
      const stored: StoredPairing = { ...derived, deviceSecret: toB64url(randomBytes(32)) };
      await api.claim(stored);
      // Het geheim uit het adres: het is niet meer nodig en hoort niet in de geschiedenis.
      history.replaceState(null, "", location.pathname);
      saved = { pairing: stored, snapshot: null, outbox: [], receiptSeq: 0 };
      await save("pairing", stored);
      await Promise.all([save("snapshot", null), save("outbox", []), save("receiptSeq", 0)]);
      await refresh();
    } catch (err) {
      pairProblem = claimProblem(err);
    } finally {
      pairing = false;
    }
  }

  function pairWithLink(text: string) {
    const secret = secretFromLink(text);
    if (!secret) {
      pairProblem = "Dat is geen koppellink. Scan de QR-code op je pc opnieuw en kopieer de link op die pagina.";
      return;
    }
    claimWith(secret);
  }

  /** De server kent ons niet meer: op de pc ontkoppeld, of 90 dagen niet gebruikt. */
  async function forget(message: string | null) {
    stopPolling();
    await wipe();
    saved = { pairing: null, snapshot: null, outbox: [], receiptSeq: 0 };
    settingsOpen = false;
    pairProblem = message;
  }

  function gone(err: unknown): boolean {
    return err instanceof ApiError && (err.status === 404 || err.status === 401);
  }

  // ---- Nieuws van de server: kopie en ontvangstbewijzen ----

  async function refresh() {
    const pair = saved.pairing;
    if (!pair) return;
    now = new Date();
    let answer: api.PhoneAnswer;
    try {
      answer = await api.fetchNews(pair, saved.snapshot?.version ?? 0, saved.receiptSeq);
      online = true;
    } catch (err) {
      if (gone(err)) await forget("Deze gsm is niet meer gekoppeld. Koppel hem opnieuw vanaf je pc.");
      else if (err instanceof ApiError && err.status === 0) online = false;
      return;
    }
    pcDay = answer.pc_dag;
    if (answer.kopie) {
      const copy = checkSnapshot(await openJson(pair.key, pair.id, "snap", String(answer.kopie.versie), answer.kopie.blob));
      // Een oudere kopie dan wat we hebben, of een die niet bij haar versie past: niet nemen.
      if (copy && copy.version === answer.kopie.versie && copy.version > (saved.snapshot?.version ?? 0)) {
        saved.snapshot = copy;
        await save("snapshot", copy);
      }
    }
    let seq = saved.receiptSeq;
    for (const item of answer.bewijzen) {
      seq = Math.max(seq, item.seq);
      const receipt = checkReceipt(await openJson(pair.key, pair.id, "rcp", item.id, item.blob));
      const entry = saved.outbox.find((entry) => entry.id === item.id);
      if (!receipt || receipt.of !== item.id || !entry) continue;
      entry.state = receipt.ok ? "done" : "failed";
      if (!receipt.ok) entry.why = receipt.why;
    }
    // Wat de server al heeft maar wij nog als "bewaard" zagen (het antwoord ging verloren).
    for (const entry of saved.outbox) if (entry.state === "saved" && answer.wachtend.includes(entry.id)) entry.state = "waiting";
    saved.receiptSeq = seq;
    await Promise.all([save("outbox", saved.outbox), save("receiptSeq", seq)]);
    planPoll();
  }

  function stopPolling() {
    clearTimeout(pollTimer);
    pollTimer = undefined;
  }

  // Alleen een timer zolang er iets wacht, de app te zien is en de laatste opdracht recent is.
  function planPoll() {
    stopPolling();
    const busy = saved.outbox.some((entry) => entry.state === "waiting" || entry.state === "saved");
    if (!busy || document.hidden || Date.now() - lastSent > POLL_LIMIT_MS) return;
    pollTimer = window.setTimeout(async () => {
      await flush();
      await refresh();
    }, POLL_MS);
  }

  // ---- Opdrachten versturen ----

  async function send(entry: OutboxItem): Promise<void> {
    const pair = saved.pairing;
    if (!pair) return;
    try {
      await api.sendCommand(pair, entry.id, entry.blob);
      entry.state = "waiting";
      online = true;
    } catch (err) {
      if (gone(err)) return forget("Deze gsm is niet meer gekoppeld. Koppel hem opnieuw vanaf je pc.");
      if (err instanceof ApiError && err.status === 0) online = false;
      // Anders (te veel wachtend, server even weg): blijft bewaard en gaat later opnieuw.
    }
  }

  // Een flush tegelijk: "weer online", de timer en het openen kunnen samen vallen, en dan zou
  // dezelfde opdracht twee keer vertrekken. De server houdt er maar een, maar het is een vraag te veel.
  let flushing: Promise<void> | null = null;

  /** Alles wat nog op de gsm wacht, de oudste eerst. */
  function flush(): Promise<void> {
    flushing ??= (async () => {
      const waiting = saved.outbox.filter((entry) => entry.state === "saved").reverse();
      for (const entry of waiting) await send(entry);
      if (waiting.length > 0) await save("outbox", saved.outbox);
    })().finally(() => (flushing = null));
    return flushing;
  }

  async function add(quick: QuickAdd, text: string) {
    const pair = saved.pairing;
    if (!pair) return;
    sheet = null;
    draft = "";
    const id = crypto.randomUUID();
    const made = new Date();
    const command = addCommand(quick, text, id, made);
    const blob = await sealJson(pair.key, pair.id, "cmd", id, command);
    if (blob.length > MAX_COMMAND_BYTES * 1.4) return;
    const entry: OutboxItem = { id, quick, text, blob, made: command.made, state: "saved" };
    saved.outbox = trim([entry, ...saved.outbox]);
    await save("outbox", saved.outbox);
    lastSent = Date.now();
    await flush();
    planPoll();
  }

  /** Oude afgehandelde opdrachten weg: de lijst toont wat net gebeurde, geen archief. */
  function trim(list: OutboxItem[]): OutboxItem[] {
    const limit = new Date(Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const open = (entry: OutboxItem) => entry.state === "saved" || entry.state === "waiting";
    return list.filter((entry) => open(entry) || entry.made.slice(0, 10) >= limit).slice(0, KEEP_ITEMS);
  }

  async function unpair() {
    const pair = saved.pairing;
    if (!pair) return;
    try {
      await api.unpair(pair);
    } catch (err) {
      if (!gone(err)) throw err;
    }
    await forget(null);
  }

  function statusText(entry: OutboxItem): string {
    if (entry.state === "saved") return "Bewaard op je gsm. Ik verstuur het zodra je internet hebt.";
    if (entry.state === "waiting") return "Wacht op je pc";
    if (entry.state === "done") return "Staat in je agenda";
    return entry.why ? WHY_TEXT[entry.why] : WHY_TEXT.invalid;
  }

  function wake() {
    if (document.hidden) {
      stopPolling();
      return;
    }
    now = new Date();
    flush().then(refresh);
  }

  onMount(() => {
    load().then(async (stored) => {
      saved = stored;
      loaded = true;
      if (!stored.pairing && linkSecret && standalone) await claimWith(linkSecret);
      else if (stored.pairing) await flush().then(refresh);
    });
    const darkChanged = () => (prefersDark = systemDark.matches);
    const cameOnline = () => {
      online = true;
      flush().then(refresh);
    };
    const wentOffline = () => (online = false);
    systemDark.addEventListener("change", darkChanged);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", cameOnline);
    window.addEventListener("offline", wentOffline);
    return () => {
      stopPolling();
      systemDark.removeEventListener("change", darkChanged);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", cameOnline);
      window.removeEventListener("offline", wentOffline);
    };
  });
</script>

{#if !loaded}
  <main class="phone"></main>
{:else if !saved.pairing}
  <Pair {standalone} hasLink={linkSecret !== null} busy={pairing} problem={pairProblem} onpaste={pairWithLink} onclaim={() => linkSecret && claimWith(linkSecret)} />
{:else}
  <main class="phone">
    <header class="top">
      <div>
        <p class="eyebrow">Onefold</p>
        <h1>Toevoegen</h1>
      </div>
      <button class="round" aria-label="Instellingen" onclick={() => (settingsOpen = true)}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"
          ><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg
        >
      </button>
    </header>

    {#if !online}
      <p class="banner">Geen internet. Wat je toevoegt, wacht op je gsm en gaat vanzelf weg zodra je verbinding hebt.</p>
    {/if}
    {#if !saved.snapshot}
      <p class="banner soft">Je pc stuurde nog niets. Open Onefold op je pc, dan komen je sjablonen hier.</p>
    {/if}

    <section class="list" aria-label="Wat je toevoegde">
      {#each shown as entry (entry.id)}
        <article class="item" data-state={entry.state}>
          <span class="mark" aria-hidden="true"></span>
          <div class="what">
            <strong>{sheetName(entry.quick, templates)}</strong>
            <span>{sheetDay(entry.quick, today)} · {sheetHours(entry.quick, now)}</span>
            <span class="status">{statusText(entry)}</span>
          </div>
        </article>
      {:else}
        <div class="empty">
          <p>Typ of spreek in wat je wil toevoegen.</p>
          <p class="examples">"werk za 9-17"<br />"training morgen 19u"<br />"wednesday movie 4pm"</p>
          <p class="tip">Tip: de microfoon op je toetsenbord werkt ook.</p>
        </div>
      {/each}
    </section>

    <Compose bind:text={draft} {today} {templates} onready={(quick, text) => (sheet = { quick, text })} />
  </main>

  {#if sheet}
    <Confirm quick={sheet.quick} text={sheet.text} {templates} {now} onadd={add} onedit={() => (sheet = null)} />
  {/if}

  {#if settingsOpen}
    <Settings
      {theme}
      snapshot={saved.snapshot}
      {pcDay}
      {today}
      onthemechange={setTheme}
      onunpair={unpair}
      onclose={() => (settingsOpen = false)}
    />
  {/if}
{/if}

<style>
  .phone {
    display: flex;
    flex-direction: column;
    min-height: 100dvh;
    box-sizing: border-box;
    padding: calc(env(safe-area-inset-top) + 14px) 16px 0;
  }

  .top {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    margin-bottom: 12px;
  }

  .eyebrow {
    margin: 0;
    color: var(--accent-text);
    font-size: 13px;
    font-weight: 650;
  }

  h1 {
    margin: 2px 0 0;
    font-size: 28px;
    font-weight: 750;
    letter-spacing: -0.02em;
  }

  .round {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border: 0;
    border-radius: 50%;
    background: var(--bg-card);
    color: var(--label);
  }

  .round svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.75;
    stroke-linecap: round;
  }

  .banner {
    margin: 0 0 10px;
    padding: 10px 12px;
    border-radius: 12px;
    background: color-mix(in srgb, var(--status-failed) 14%, transparent);
    font-size: 14px;
    line-height: 1.4;
  }

  .banner.soft {
    background: var(--bg-card);
    color: var(--label-2);
  }

  .list {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 8px;
    padding-bottom: 12px;
  }

  .item {
    display: flex;
    gap: 10px;
    padding: 12px 14px;
    border-radius: 14px;
    background: var(--bg-card);
  }

  .mark {
    flex: none;
    width: 10px;
    height: 10px;
    margin-top: 5px;
    border-radius: 50%;
    background: var(--label-3);
  }

  .item[data-state="waiting"] .mark {
    background: var(--accent);
  }

  .item[data-state="done"] .mark {
    background: var(--status-ok);
  }

  .item[data-state="failed"] .mark {
    background: var(--status-failed);
  }

  .what {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    font-size: 14px;
  }

  .what strong {
    overflow-wrap: anywhere;
    font-size: 16px;
    font-weight: 650;
  }

  .what span {
    color: var(--label-2);
  }

  .what .status {
    color: var(--label);
    font-size: 13px;
  }

  .item[data-state="failed"] .status {
    color: var(--status-failed);
  }

  .empty {
    margin: auto 0;
    padding: 24px 8px;
    color: var(--label-2);
    font-size: 15px;
    line-height: 1.45;
    text-align: center;
  }

  .empty p {
    margin: 0 0 12px;
  }

  .examples {
    color: var(--label);
    font-weight: 600;
  }

  .tip {
    font-size: 13px;
  }
</style>
