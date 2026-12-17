<script lang="ts">
  import { onMount } from "svelte";
  import Pair from "./Pair.svelte";
  import Compose from "./Compose.svelte";
  import Confirm from "./Confirm.svelte";
  import Settings from "./Settings.svelte";
  import History, { type Row } from "./History.svelte";
  import * as api from "./api.ts";
  import { ApiError } from "./api.ts";
  import { load, save, wipe, type OutboxItem, type Saved, type StoredPairing } from "./store.ts";
  import { derivePairing, openJson, randomBytes, sealJson, secretFromLink, toB64url } from "../lib/phone/crypto.ts";
  import { MAX_COMMAND_BYTES, WHY_TEXT, addCommand, changeCommand, checkReceipt, checkSnapshot, undoCommand, type Command } from "../lib/phone/command.ts";
  import { DONE_TEXT, changeWhen, type Change } from "../lib/phone/change.ts";
  import { sheetDay, sheetHours, sheetName } from "../lib/phone/sheet.ts";
  import { dateText } from "../lib/format.ts";
  import type { QuickAdd } from "../lib/quickadd.ts";

  // Onefold op je gsm (decision 0019). De gsm stuurt niets zonder een tik: typen, lezen en het
  // blad openen gebeuren allemaal hier. Pas de knop op het blad ("Toevoegen", "Verplaatsen",
  // "Verwijderen") of "Ongedaan maken" in de lijst maakt een opdracht en verstuurt ze.

  const THEME_KEY = "onefold-gsm-theme";
  // Zolang er een opdracht wacht en de app te zien is: om de tien seconden het antwoord vragen.
  // Hoogstens tien minuten na de laatste opdracht. Daarna pas weer bij het openen.
  const POLL_MS = 10_000;
  const POLL_LIMIT_MS = 10 * 60 * 1000;
  const KEEP_ITEMS = 20;
  const KEEP_DAYS = 7;

  let saved = $state<Saved>({ pairing: null, snapshot: null, outbox: [], receiptSeq: 0, ai: false });
  let loaded = $state(false);
  let now = $state(new Date());
  let online = $state(navigator.onLine);
  let pairProblem = $state<string | null>(null);
  let pairing = $state(false);
  // `byAi`: het AI-model las de zin. Het blad zegt dat erbij.
  let sheet = $state<{ quick: QuickAdd; text: string; byAi: boolean } | null>(null);
  // Het blad voor een wijziging (stap 3): een blok verplaatsen, verwijderen of schrappen.
  let changing = $state<{ change: Change; text: string; byAi: boolean } | null>(null);
  let settingsOpen = $state(false);
  let historyOpen = $state(false);
  let composer = $state<{ focus: () => void; askAi: () => Promise<void> }>();
  let pcDay = $state<string | null>(null);
  let lastSent = 0;
  let pollTimer: number | undefined;
  // De tekst in het veld, zodat "Aanpassen" in het blad hem teruggeeft.
  let draft = $state("");
  let answering = $state(false);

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
  // Wat je toevoegde, de nieuwste eerst. Het beginscherm toont alleen de eerste, het blad alles.
  // Alleen als de pc het kan (hij zegt dat in de kopie): een oudere pc kent "undo" niet.
  const canUndo = $derived(saved.snapshot?.kinds.includes("undo") ?? false);
  // "Ongedaan maken" is ook een opdracht in het postvak, maar geen eigen regel: ze hoort bij de
  // regel die ze terugdraait.
  const rows = $derived<Row[]>(
    saved.outbox
      .filter((entry) => !entry.undoOf)
      .map((entry) => {
        const undo = saved.outbox.find((other) => other.undoOf === entry.id);
        return {
          id: entry.id,
          state: undo?.state === "done" ? "undone" : undo && undo.state !== "failed" ? "waiting" : entry.state,
          name: entry.change ? entry.change.block.title : entry.quick ? sheetName(entry.quick, templates) : entry.text,
          when: entry.change ? changeWhen(entry.change) : entry.quick ? `${sheetDay(entry.quick, today)} · ${sheetHours(entry.quick, now)}` : "",
          status: statusText(entry, undo),
          canUndo: entry.state === "done" && !undo && canUndo,
        };
      }),
  );
  const latest = $derived(rows[0]);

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
      saved = { pairing: stored, snapshot: null, outbox: [], receiptSeq: 0, ai: false };
      await save("pairing", stored);
      await Promise.all([save("snapshot", null), save("outbox", []), save("receiptSeq", 0), save("ai", false)]);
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
    saved = { pairing: null, snapshot: null, outbox: [], receiptSeq: 0, ai: false };
    settingsOpen = false;
    historyOpen = false;
    sheet = null;
    changing = null;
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

  /** Versleutelt een opdracht, zet ze in het postvak en probeert ze meteen te versturen. */
  async function queue(command: Command, about: Pick<OutboxItem, "quick" | "change" | "undoOf">) {
    const pair = saved.pairing;
    if (!pair) return;
    const blob = await sealJson(pair.key, pair.id, "cmd", command.id, command);
    if (blob.length > MAX_COMMAND_BYTES * 1.4) return;
    const entry: OutboxItem = { id: command.id, ...about, text: command.text, blob, made: command.made, state: "saved" };
    saved.outbox = trim([entry, ...saved.outbox]);
    await save("outbox", saved.outbox);
    lastSent = Date.now();
    await flush();
    planPoll();
  }

  async function add(quick: QuickAdd, text: string) {
    sheet = null;
    draft = "";
    await queue(addCommand(quick, text, crypto.randomUUID(), new Date()), { quick });
  }

  /** De knop op het blad van een wijziging: nu pas gaat ze naar de pc. */
  async function sendChange(change: Change, text: string) {
    changing = null;
    draft = "";
    await queue(changeCommand(change.kind, change.block, change.to, text, crypto.randomUUID(), new Date()), { change });
  }

  /** "Ongedaan maken" in de lijst: de pc draait die opdracht terug en zegt of het lukte. */
  async function sendUndo(id: string) {
    const entry = saved.outbox.find((item) => item.id === id);
    // Een keer is genoeg: een tweede tik mag geen tweede opdracht maken.
    if (!entry || entry.state !== "done" || saved.outbox.some((item) => item.undoOf === id)) return;
    await queue(undoCommand(id, crypto.randomUUID(), new Date()), { undoOf: id });
  }

  // ---- AI (stap 3, deel 2): uit tot je het aanzet ----

  async function setAi(on: boolean) {
    saved.ai = on;
    await save("ai", on);
  }

  /**
   * Eén zin naar het AI-model. Alleen aangeroepen door de knop "Vraag het AI-model", en nooit als
   * de schakelaar uit staat: dat kijken we hier nog eens na, los van wat het scherm toont.
   */
  async function askModel(text: string): Promise<{ ok: true; value: unknown } | { ok: false; status: number }> {
    const pair = saved.pairing;
    if (!pair || !saved.ai) return { ok: false, status: -1 };
    try {
      const value = await api.askAi(pair, text);
      online = true;
      return { ok: true, value };
    } catch (err) {
      if (gone(err)) await forget("Deze gsm is niet meer gekoppeld. Koppel hem opnieuw vanaf je pc.");
      const status = err instanceof ApiError ? err.status : -1;
      if (status === 0) online = false;
      return { ok: false, status };
    }
  }

  /** De knop op het blad: het blad dicht, en dezelfde zin naar het AI-model. */
  function askAiFromSheet() {
    sheet = null;
    changing = null;
    composer?.askAi();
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

  function statusText(entry: OutboxItem, undo?: OutboxItem): string {
    if (undo?.state === "done") return "Ongedaan gemaakt";
    if (undo?.state === "failed") return `Ongedaan maken lukte niet. ${WHY_TEXT[undo.why ?? "invalid"]}`;
    if (undo) return "Ongedaan maken: wacht op je pc";
    if (entry.state === "saved") return "Bewaard op je gsm. Ik verstuur het zodra je internet hebt.";
    if (entry.state === "waiting") return "Wacht op je pc";
    if (entry.state === "done") return entry.change ? DONE_TEXT[entry.change.kind] : "Staat in je agenda";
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
      <div class="brand">
        <img src="icon-256.png" alt="" width="28" height="28" />
        <span>Onefold</span>
      </div>
      <button class="round" aria-label="Instellingen" onclick={() => (settingsOpen = true)}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"
          ><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg
        >
      </button>
    </header>

    {#if !online}
      <p class="banner" data-kind="offline"><span class="dot" aria-hidden="true"></span>Geen internet. Wat je toevoegt, wacht op je gsm.</p>
    {:else if !saved.snapshot}
      <p class="banner">Je pc stuurde nog niets. Open Onefold op je pc, dan komen je sjablonen en je agenda hier.</p>
    {/if}

    <!-- Het invoerveld is de hoofdzaak: het staat in het midden, iets boven het midden zodat het
         boven het toetsenbord blijft. -->
    <div class="stage">
      <Compose
        bind:this={composer}
        bind:text={draft}
        bind:answering
        {today}
        {templates}
        snapshot={saved.snapshot}
        ai={saved.ai}
        onask={askModel}
        onready={(quick, text, byAi) => (sheet = { quick, text, byAi })}
        onchange={(change, text, byAi) => (changing = { change, text, byAi })}
      />
    </div>

    <!-- Alleen het laatste. De rest zit in het blad Toegevoegd. Niet onder een antwoord. -->
    {#if latest && !answering}
      <button class="recent" data-state={latest.state} onclick={() => (historyOpen = true)}>
        <span class="caption">
          {saved.outbox.find((entry) => entry.id === latest.id)?.change ? "Laatst aangepast" : "Laatst toegevoegd"}
          <span class="all">{rows.length > 1 ? `Alle ${rows.length}` : "Bekijk"}</span>
        </span>
        <span class="row">
          <span class="mark" aria-hidden="true"></span>
          <span class="what">
            <strong>{latest.name}</strong>
            <span class="status">{latest.status}</span>
          </span>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
        </span>
      </button>
    {/if}
  </main>

  {#if sheet}
    <Confirm
      quick={sheet.quick}
      text={sheet.text}
      {templates}
      agenda={saved.snapshot?.agenda ?? null}
      {now}
      byAi={sheet.byAi}
      onai={saved.ai ? askAiFromSheet : null}
      onadd={add}
      onchange={sendChange}
      onedit={() => {
        sheet = null;
        composer?.focus();
      }}
    />
  {/if}

  {#if changing}
    <Confirm
      change={changing.change}
      text={changing.text}
      {templates}
      agenda={saved.snapshot?.agenda ?? null}
      {now}
      byAi={changing.byAi}
      onai={saved.ai ? askAiFromSheet : null}
      onadd={add}
      onchange={sendChange}
      onedit={() => {
        changing = null;
        composer?.focus();
      }}
    />
  {/if}

  {#if historyOpen}
    <History {rows} onundo={sendUndo} onclose={() => (historyOpen = false)} />
  {/if}

  {#if settingsOpen}
    <Settings
      {theme}
      snapshot={saved.snapshot}
      {pcDay}
      {today}
      ai={saved.ai}
      onaichange={setAi}
      onthemechange={setTheme}
      onunpair={unpair}
      onclose={() => (settingsOpen = false)}
    />
  {/if}
{/if}

<style>
  .phone {
    position: relative;
    display: flex;
    flex-direction: column;
    max-width: 520px;
    min-height: 100dvh;
    box-sizing: border-box;
    margin: 0 auto;
    padding: calc(env(safe-area-inset-top) + 12px) 20px calc(env(safe-area-inset-bottom) + 16px);
  }

  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .brand {
    display: flex;
    align-items: center;
    gap: 9px;
    font-size: 17px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  .brand img {
    border-radius: 7px;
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

  .round svg,
  .recent svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.75;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  /* Een smalle melding onder de balk. Ze ligt los in de ruimte boven het veld, zodat het veld
     niet verspringt als het internet wegvalt terwijl je typt. */
  .banner {
    position: absolute;
    top: calc(env(safe-area-inset-top) + 66px);
    right: 20px;
    left: 20px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    margin: 0;
    padding: 9px 14px;
    border-radius: 12px;
    background: var(--bg-card);
    color: var(--label-2);
    font-size: 13px;
    line-height: 1.4;
    text-align: center;
  }

  .banner[data-kind="offline"] {
    background: color-mix(in srgb, var(--status-failed) 12%, var(--bg-card));
    color: var(--label);
  }

  .dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--status-failed);
  }

  .stage {
    display: flex;
    flex: 1;
    flex-direction: column;
    /* Een vaste afstand van boven, niet gecentreerd op wat eronder staat: het veld mag niet
       verspringen als de voorbeelden verdwijnen terwijl je typt. Het staat op ooghoogte en
       blijft boven het toetsenbord. */
    padding: clamp(84px, 17dvh, 170px) 0 24px;
  }

  .recent {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
    padding: 12px 14px 14px;
    border: 1px solid var(--separator);
    border-radius: 18px;
    background: var(--bg-card);
    color: var(--label);
    font: inherit;
    text-align: left;
  }

  .caption {
    display: flex;
    justify-content: space-between;
    color: var(--label-2);
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .all {
    color: var(--accent-text);
    letter-spacing: 0;
    text-transform: none;
    font-size: 13px;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .row svg {
    flex: none;
    color: var(--label-3);
  }

  .mark {
    flex: none;
    align-self: flex-start;
    width: 10px;
    height: 10px;
    margin-top: 6px;
    border-radius: 50%;
    background: var(--label-3);
  }

  .recent[data-state="waiting"] .mark {
    background: var(--accent);
  }

  .recent[data-state="done"] .mark {
    background: var(--status-ok);
  }

  .recent[data-state="failed"] .mark {
    background: var(--status-failed);
  }

  .what {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .what strong {
    overflow: hidden;
    font-size: 16px;
    font-weight: 650;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .status {
    color: var(--label-2);
    font-size: 14px;
    line-height: 1.35;
  }

  .recent[data-state="failed"] .status {
    color: var(--status-failed);
  }
</style>
