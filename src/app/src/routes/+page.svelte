<script lang="ts">
  import "#lib/theme.css";
  import { invoke } from "@tauri-apps/api/core";
  import { openUrl } from "@tauri-apps/plugin-opener";
  import { onMount, tick, untrack } from "svelte";
  import ActivityDialog from "#lib/ActivityDialog.svelte";
  import EventPopover from "#lib/EventPopover.svelte";
  import FeedDialog from "#lib/FeedDialog.svelte";
  import GuideDialog from "#lib/GuideDialog.svelte";
  import Icon from "#lib/Icon.svelte";
  import LinkDialog from "#lib/LinkDialog.svelte";
  import NewsDialog from "#lib/NewsDialog.svelte";
  import CountdownDialog from "#lib/CountdownDialog.svelte";
  import ExamDialog from "#lib/ExamDialog.svelte";
  import StudyDialog from "#lib/StudyDialog.svelte";
  import PhoneDialog from "#lib/PhoneDialog.svelte";
  import { parsePeriod, periodJson, periodLabel, weeksToLoad, type ExamPeriod } from "#lib/exams.ts";
  import { studyInput, type Proposal } from "#lib/study.ts";
  import CardSetupDialog, { type SetupKind, type SetupValues } from "#lib/CardSetupDialog.svelte";
  import { hoursData, parseCountdowns, parseHourLimit, savingsJson, type Countdown } from "#lib/cards.ts";
  import {
    joinTrips,
    parsePlaces,
    parsePlan,
    parseTravel,
    placeFromJson,
    swapped,
    travelJson,
    type Plan,
    type Travel,
    type TravelView,
  } from "#lib/travel.ts";
  import MonthGrid from "#lib/MonthGrid.svelte";
  import SettingsPage from "#lib/SettingsPage.svelte";
  import Sidebar from "#lib/Sidebar.svelte";
  import StartPage from "#lib/StartPage.svelte";
  import TemplateDialog from "#lib/TemplateDialog.svelte";
  import TitleBar from "#lib/TitleBar.svelte";
  import TrashPopover from "#lib/TrashPopover.svelte";
  import WeekGrid from "#lib/WeekGrid.svelte";
  import WelcomeScreen from "#lib/WelcomeScreen.svelte";
  import {
    WEEKDAYS,
    dateText,
    monthYear,
    monthsBetween,
    parseDate,
    rangeTitle,
    sentence,
    timeText,
    weekdayIndex,
    weeksBetween,
  } from "#lib/format.ts";
  import { drop, reduced, viewTransition } from "#lib/motion.ts";
  import { moveWanted, saveMove, shift } from "#lib/parallax.ts";
  import { blurPhoto, shrinkPhoto, type PhotoBytes } from "#lib/photo.ts";
  import { addCard, defaultLayout, feedId, groupNames, layoutJson, parseLayout, type ActionId } from "#lib/start.ts";
  import type { StartCard } from "#lib/grid.ts";
  import { everyMinute } from "#lib/ticker.ts";
  import { LARGE_ZOOM, THEME_KEY } from "#lib/accent.ts";
  import { getCurrentWebview } from "@tauri-apps/api/webview";
  import { quickInput, quickText, type QuickAdd } from "#lib/quickadd.ts";
  import type {
    ActivityDraft,
    ActivityEditTarget,
    Appearance,
    CalendarView,
    CardDataName,
    CardFeedView,
    ColorName,
    DatedItem,
    DragState,
    FeedKind,
    FeedRow,
    Fetched,
    Link,
    MonthView,
    NewsFeed,
    Overview,
    PhoneSync,
    PhoneView,
    Place,
    Selection,
    SettingsCategory,
    StartExtras,
    StartCardId,
    Template,
    TrashItem,
    WeekItem,
    WeekView,
  } from "#lib/types.ts";

  // Start is de eerste plek. Instellingen onthoudt waar je vandaan kwam, voor "Terug".
  let place = $state<Place>("start");
  let placeBeforeSettings = $state<Place>("start");
  let settingsCategory = $state<SettingsCategory>("algemeen");
  let view = $state<CalendarView>("week");
  let weekOffset = $state(0);
  let monthOffset = $state(0);
  // Weken en maanden worden alleen in hun geheel vervangen, nooit van binnen gewijzigd.
  // Met $state.raw hoeft Svelte ze dan niet stuk voor stuk te volgen.
  let week = $state.raw<WeekView | null>(null);
  let month = $state.raw<MonthView | null>(null);
  let overview = $state<Overview | null>(null);
  let links = $state<Link[]>([]);
  let templates = $state<Template[]>([]);
  // Start: de kaarten in hun volgorde, en deze en volgende week voor Canvas en Outlook.
  let startCards = $state<StartCard[]>([]);
  let startWeeks = $state.raw<WeekView[]>([]);
  // Open venster voor een link of een sjabloon. Binnenin null = een nieuwe.
  let linkEdit = $state<{ link: Link | null; group: string } | null>(null);
  // Nieuws voor de kaart op Start, en het venster om onderwerpen te kiezen.
  let news = $state.raw<NewsFeed | null>(null);
  let newsEdit = $state(false);
  // Gegevens van de kleine kaarten op Start (aftellen, kladblok, werkuren, fotorol).
  let extras = $state.raw<StartExtras | null>(null);
  let countdownEdit = $state(false);
  // Examenperiode: de bewaarde dagen, de weken tot het einde ervan, en de twee vensters.
  const period = $derived(parsePeriod(extras?.exams ?? null));
  let examWeeks = $state.raw<WeekView[]>([]);
  let examEdit = $state(false);
  let studyOpen = $state(false);
  // Onefold op je gsm: de gekoppelde gsm's (zonder geheim) en het venster om te koppelen.
  let phones = $state.raw<PhoneView[]>([]);
  let phoneOpen = $state(false);
  // Kaarten met iets van buiten: openbaar vervoer en eigen feeds.
  let travelView = $state.raw<TravelView | null>(null);
  let cardFeeds = $state.raw<CardFeedView[] | null>(null);
  // Het venster om zo'n kaart in te stellen (stations, project, spaardoel, nieuwe feed).
  let setupKind = $state<SetupKind | null>(null);
  // Geladen foto's van de fotorol. Ze blijven staan als je Start verlaat, zodat ze maar een keer laden.
  let rollUrls = $state.raw<Record<number, string>>({});
  const rollLoading = new Set<number>();
  let templateEdit = $state<{ template: Template | null } | null>(null);
  // Open venster voor een nieuwe activiteit (draft) of om er een aan te passen (editing).
  let draft = $state<ActivityDraft | null>(null);
  let editing = $state<ActivityEditTarget | null>(null);
  // De deadlines in de zijbalk volgen de week van de agenda. Met hun eigen pijltjes
  // kan je vooruit kijken zonder de agenda te verzetten.
  let deadlineOffset = $state(0);
  let deadlineWeek = $state.raw<WeekView | null>(null);
  let selection = $state<Selection | null>(null);
  // De prullenbakknop in de werkbalk is het doel van het slepen en de ingang van de lijst.
  let trashButton = $state<HTMLElement | null>(null);
  let dragState = $state<DragState>("none");
  let trashOpen = $state<DOMRect | null>(null);
  let trashItems = $state<TrashItem[] | null>(null);
  // De laatste verplaatsing of verwijdering kan je even ongedaan maken (balk onderaan, Ctrl Z).
  const UNDO_MS = 6000;
  let agendaUndo = $state<{ text: string; back: () => Promise<boolean> } | null>(null);
  let undoTimer = 0;
  let syncing = $state(false);
  // De laatste fout, met de opdracht die ze gaf. Ze blijft staan tot die opdracht weer lukt
  // of tot je ze sluit. Vroeger wiste elke andere geslaagde opdracht ze meteen weer.
  let error = $state<{ source: string; text: string } | null>(null);
  // Een melding die je sloot komt niet elke minuut terug zolang het dezelfde fout is.
  let dismissed = $state<string | null>(null);
  let now = $state(new Date());
  // Pas tekenen als we weten of er een foto is en of het welkomstscherm moet komen.
  // Anders flitst eerst het gewone scherm zonder foto voorbij.
  let booted = $state(false);
  // De indeling van Start is geladen. Daarvoor is "Start is leeg" nog niet waar.
  let startReady = $state(false);
  // De Agenda wordt pas gebouwd als de app even niets te doen heeft (of bij de eerste klik),
  // zodat het opstarten niet trager wordt. Daarna blijft ze staan.
  let agendaBuilt = $state(false);
  let appearance = $state<Appearance>({
    background: "plain",
    photo_style: "soft",
    accent: "orange",
    text_size: "normal",
    // Wat app.html bij het openen al zette (uit de vorige keer), zodat donker niet eerst wit flitst.
    theme: document.documentElement.dataset.theme === "dark" ? "dark" : "light",
  });
  // De foto als blob-URL: de bytes komen uit Rust, zonder het bestand open te zetten voor de WebView.
  let photoUrl = $state<string | null>(null);
  // Dezelfde foto, een keer vooraf wazig gemaakt: dat is wat achter het venster staat.
  // Een vaste afbeelding kan niet flikkeren, een live blur van de WebView wel (gezien door Zjef).
  let wallUrl = $state<string | null>(null);
  // Lukte het wazig maken niet, dan doet de WebView het zelf zoals vroeger.
  let liveBlur = $state(false);

  // Agenda's koppelen. `guide` is het open gidsvenster: `kind` leeg = eerst de soort kiezen,
  // `feed` gezet = de link van die agenda vervangen.
  let feeds = $state<FeedRow[]>([]);
  // Pas na het laden weten we welke agenda's er zijn. Daarvoor toont Start geen "koppelen".
  let feedsLoaded = $state(false);
  let guide = $state<{ kind: FeedKind | null; feed: FeedRow | null } | null>(null);
  let editingFeed = $state<FeedRow | null>(null);
  // Welkomstscherm bij de eerste start. De wachtrij is wat de gebruiker aanvinkte en
  // nog niet koppelde of oversloeg.
  let onboarding = $state(false);
  let queue = $state<FeedKind[]>([]);
  let queueTotal = $state(0);

  const progress = $derived(
    onboarding && queueTotal > 1 ? `Agenda ${queueTotal - queue.length + 1} van ${queueTotal}` : null,
  );

  // Op Windows tekent de app zijn eigen titelbalk (tauri.windows.conf.json zet de gewone uit).
  // Op de Mac blijft de balk van macOS zelf, met de drie gekleurde knopjes.
  const ownTitleBar = navigator.userAgent.includes("Windows");

  // Glas alleen als er echt een foto is, anders zou de app doorzichtig zijn zonder iets erachter.
  const glass = $derived(appearance.background === "photo" && photoUrl !== null);

  // Proef (idee 17): de foto schuift een paar pixels mee met de muis. Uit tot je het aanzet in
  // Instellingen, en altijd uit bij "minder beweging". Geen lus: alleen als de muis beweegt
  // komt er een frame bij, en de plek gaat rechtstreeks op het element, niet via state.
  let bgMove = $state(moveWanted());
  let wallEl = $state<HTMLDivElement | null>(null);
  const moving = $derived(glass && bgMove && !reduced());

  function setBgMove(on: boolean) {
    bgMove = on;
    saveMove(on);
  }

  $effect(() => {
    const wall = wallEl;
    if (!moving || !wall) return;
    let frame = 0;
    let last: PointerEvent | null = null;
    const onmove = (event: PointerEvent) => {
      // Niet terwijl je iets vasthoudt: bij slepen telt elke frame voor wat je sleept.
      if (event.buttons !== 0) return;
      last = event;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!last) return;
        const { x, y } = shift(last.clientX, last.clientY, window.innerWidth, window.innerHeight);
        wall.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      });
    };
    window.addEventListener("pointermove", onmove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onmove);
      cancelAnimationFrame(frame);
      wall.style.transform = "";
    };
  });

  $effect(() => {
    document.documentElement.dataset.background = glass ? "photo" : "plain";
    document.documentElement.dataset.photoStyle = appearance.photo_style;
    document.documentElement.dataset.accent = appearance.accent;
    document.documentElement.dataset.theme = appearance.theme;
    // Onthouden voor de volgende start: app.html leest dit voor de pagina er is.
    try {
      localStorage.setItem(THEME_KEY, appearance.theme);
    } catch {
      // Geen opslag: dan flitst het venster hoogstens even licht bij het openen.
    }
  });

  // Tekstgrootte Groot: de WebView zelf zoomt in, zoals Ctrl en + in een browser. Zo groeit alles
  // even hard mee (tekst, knoppen, het raster) en kloppen de muisposities bij het slepen nog.
  let appliedZoom = 1;
  $effect(() => {
    const zoom = appearance.text_size === "large" ? LARGE_ZOOM : 1;
    if (zoom === appliedZoom) return;
    appliedZoom = zoom;
    getCurrentWebview().setZoom(zoom).catch((err) => report("set_webview_zoom", err));
  });

  // Meer favorieten duwen Instellingen en de status uit de zijbalk (keuze van Zjef: hoogstens 5).
  const MAX_FAVORITES = 5;
  const favorites = $derived(links.filter((link) => link.favorite).slice(0, MAX_FAVORITES));
  const favoritesFull = $derived(links.filter((link) => link.favorite).length >= MAX_FAVORITES);

  // Er staat een venster of popover open. Dan zijn sneltoetsen en Escape voor dat venster.
  const modalOpen = $derived(
    Boolean(
      selection || draft || editing || guide || editingFeed || linkEdit || newsEdit || countdownEdit || examEdit || studyOpen || phoneOpen || setupKind || templateEdit || trashOpen,
    ),
  );

  const deadlines = $derived<DatedItem[]>(
    deadlineWeek?.days.flatMap((day) =>
      day.top.filter((item) => item.is_deadline).map((item) => ({ date: day.date, item })),
    ) ?? [],
  );

  const deadlineLabel = $derived.by(() => {
    if (deadlineOffset === 0) return "Deze week";
    if (deadlineOffset === 1) return "Volgende week";
    if (deadlineOffset === -1) return "Vorige week";
    return deadlineWeek ? `Week ${deadlineWeek.week_number}` : "";
  });

  const todayText = $derived(
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`,
  );

  const title = $derived.by(() => {
    if (view === "month") return month ? monthYear(parseDate(month.month)) : "";
    if (!week) return "";
    return rangeTitle(parseDate(week.days[0].date), parseDate(week.days[6].date));
  });

  const syncTitle = $derived.by(() => {
    if (syncing) return "Bezig met bijwerken...";
    const feeds = overview?.feeds ?? [];
    if (feeds.length === 0) return "Nu bijwerken";
    return "Nu bijwerken. " + feeds.map((feed) => `${feed.name}: ${feed.label}`).join(". ");
  });

  // Elke aanroep naar Rust op dezelfde manier: fout tonen in plaats van stil falen.
  async function call<T>(command: string, args?: Record<string, unknown>): Promise<T | null> {
    try {
      const result = await invoke<T>(command, args);
      solved(command);
      return result;
    } catch (err) {
      report(command, err);
      return null;
    }
  }

  // Voor een opdracht zonder antwoord: lukte ze of niet? (`call` geeft in beide gevallen null.)
  async function done(command: string, args?: Record<string, unknown>): Promise<boolean> {
    try {
      await invoke(command, args);
      solved(command);
      return true;
    } catch (err) {
      report(command, err);
      return false;
    }
  }

  function report(source: string, err: unknown) {
    const text = sentence(err);
    if (dismissed === `${source}: ${text}`) return;
    error = { source, text };
  }

  // De opdracht lukte: haar oude foutmelding is niet meer waar.
  function solved(source: string) {
    if (error?.source === source) error = null;
    if (dismissed?.startsWith(`${source}: `)) dismissed = null;
  }

  function dismissError() {
    if (error) dismissed = `${error.source}: ${error.text}`;
    error = null;
  }

  // Weken die al geladen zijn, per afstand tot deze week. De agenda, de deadlines en Start
  // vragen vaak dezelfde week: zo gaat er maar een vraag naar Rust in plaats van vier.
  // Ruim genoeg voor de weken van een examenperiode (hoogstens 10) plus wat je in de agenda bekijkt.
  const MAX_CACHED_WEEKS = 24;
  const weekCache = new Map<number, Promise<WeekView | null>>();

  function loadWeek(offset: number): Promise<WeekView | null> {
    const cached = weekCache.get(offset);
    if (cached) return cached;
    if (weekCache.size >= MAX_CACHED_WEEKS) weekCache.clear();
    const loading = call<WeekView>("load_week", { offsetWeeks: offset });
    weekCache.set(offset, loading);
    // Een mislukte vraag niet onthouden, anders blijft die week leeg tot de volgende wijziging.
    loading.then((loaded) => {
      if (loaded === null && weekCache.get(offset) === loading) weekCache.delete(offset);
    });
    return loading;
  }

  // Na een wijziging, een sync of een nieuwe dag klopt de cache niet meer.
  function agendaChanged() {
    weekCache.clear();
    return reloadAgenda();
  }

  async function loadCalendar() {
    if (view === "week") {
      week = (await loadWeek(weekOffset)) ?? week;
    } else {
      month = (await call<MonthView>("load_month", { offsetMonths: monthOffset })) ?? month;
    }
  }

  async function loadDeadlines() {
    deadlineWeek = (await loadWeek(deadlineOffset)) ?? deadlineWeek;
  }

  function moveDeadlines(step: number) {
    deadlineOffset += step;
    loadDeadlines();
  }

  async function loadOverview() {
    overview = (await call<Overview>("load_overview")) ?? overview;
  }

  // Een keer per start vragen we Rust altijd of er logo's opnieuw geprobeerd moeten worden:
  // na een update kan dat ook voor links die al een logo hebben (schema versie 12).
  let iconsAsked = false;

  async function loadLinks() {
    links = (await call<Link[]>("load_links")) ?? links;
    // Eerst de lijst tonen, de logo's volgen als ze binnen zijn. Zonder internet
    // blijft het tegeltje gewoon een letter.
    if (!iconsAsked || links.some((link) => link.icon === null)) fetchLinkIcons();
    iconsAsked = true;
  }

  async function fetchLinkIcons() {
    const found = await call<number>("fetch_link_icons");
    if (found) links = (await call<Link[]>("load_links")) ?? links;
  }

  async function loadFeeds() {
    const loaded = await call<FeedRow[]>("load_feeds");
    if (!loaded) return;
    feeds = loaded;
    feedsLoaded = true;
  }

  async function loadOnboarding() {
    onboarding = (await call<boolean>("load_onboarding")) ?? false;
  }

  function startOnboarding(kinds: FeedKind[]) {
    queue = kinds;
    queueTotal = kinds.length;
    guide = { kind: kinds[0], feed: null };
  }

  // Volgende aangevinkte agenda, of klaar.
  async function nextInQueue() {
    queue = queue.slice(1);
    if (queue.length > 0) {
      guide = { kind: queue[0], feed: null };
      return;
    }
    guide = null;
    await finishOnboarding();
  }

  async function finishOnboarding() {
    await call("finish_onboarding");
    onboarding = false;
    queue = [];
    await afterFeedChange();
  }

  // Een nieuwe of gewijzigde agenda meteen ophalen, zodat je ziet of de link werkt.
  async function afterFeedChange() {
    await loadFeeds();
    await syncNow();
  }

  async function guideDone() {
    if (onboarding) {
      await nextInQueue();
      return;
    }
    guide = null;
    await afterFeedChange();
  }

  // Annuleren tijdens het welkomstscherm: terug naar dat scherm, dan kan je opnieuw kiezen.
  function closeGuide() {
    guide = null;
    queue = [];
  }

  async function feedSaved() {
    editingFeed = null;
    await afterFeedChange();
  }

  async function loadTemplates() {
    templates = (await call<Template[]>("load_templates")) ?? templates;
  }

  // De werkuren hangen af van de agenda, dus de kleine kaarten laden mee.
  function reloadAgenda() {
    return Promise.all([loadCalendar(), loadDeadlines(), loadStartWeeks(), loadExtras()]);
  }

  async function loadExtras() {
    extras = (await call<StartExtras>("load_start_extras")) ?? extras;
    // De periode staat in die gegevens: pas nu weten we welke weken de kaart Examens nodig heeft.
    loadExamWeeks();
  }

  // ---- Examenperiode en studieblokken ----
  // De weken van nu tot het einde van de periode. Alleen als een kaart of het venster ze toont:
  // zonder dat gaat er geen enkele vraag extra naar Rust.
  async function loadExamWeeks() {
    const wanted = onHome("exams") || onHome("overview") || studyOpen;
    const count = wanted ? weeksToLoad(period, todayText) : 0;
    if (count === 0) {
      if (examWeeks.length > 0) examWeeks = [];
      return;
    }
    const loaded = await Promise.all(Array.from({ length: count }, (_, offset) => loadWeek(offset)));
    if (loaded.every((week) => week !== null)) examWeeks = loaded as WeekView[];
  }

  /** Bewaart de periode, of haalt ze weg (null). */
  function savePeriod(next: ExamPeriod | null) {
    saveCardData("exams", next ? periodJson(next) : "");
    loadExamWeeks();
  }

  // Zonder periode weten we niet tussen welke uren je studeert: dan eerst dat venster.
  function openStudy() {
    if (!period) {
      examEdit = true;
      return;
    }
    studyOpen = true;
    loadExamWeeks();
  }

  // De gekozen blokken worden gewone eigen activiteiten. Ongedaan maken zet ze in de prullenbak.
  async function addStudyBlocks(blocks: Proposal[]) {
    const keys: string[] = [];
    for (const block of blocks) {
      const added = await call<string[]>("add_activities", { input: studyInput(block) });
      if (!added) break;
      keys.push(...added);
    }
    if (keys.length === 0) return;
    await agendaChanged();
    offerUndo(keys.length === 1 ? "1 studieblok toegevoegd" : `${keys.length} studieblokken toegevoegd`, async () => {
      let ok = true;
      for (const item of keys) ok = (await done("trash_item", { item, following: false })) && ok;
      return ok;
    });
  }

  // De kaart toont de nieuwe tekst meteen. Lukt het bewaren niet, dan meldt `call` dat.
  function saveCardData(name: CardDataName, data: string) {
    if (extras) extras = { ...extras, [name]: data };
    call("save_card_data", { name, data });
  }

  function saveCountdowns(list: Countdown[]) {
    saveCardData("countdown", JSON.stringify(list));
  }

  async function loadRollPhoto(id: number) {
    if (rollUrls[id] || rollLoading.has(id)) return;
    rollLoading.add(id);
    const bytes = await call<ArrayBuffer>("load_roll_photo", { id });
    rollLoading.delete(id);
    if (bytes && bytes.byteLength > 0) rollUrls = { ...rollUrls, [id]: URL.createObjectURL(new Blob([bytes])) };
  }

  // Een foto per keer: zo staat er nooit meer dan een grote foto tegelijk in het geheugen.
  async function addRollPhotos(files: File[]) {
    for (const file of files) {
      try {
        const small = await shrinkPhoto(new Uint8Array(await file.arrayBuffer()));
        await invoke("add_roll_photo", small);
        solved("add_roll_photo");
      } catch (err) {
        report("add_roll_photo", err);
        break;
      }
    }
    await loadExtras();
  }

  async function removeRollPhoto(id: number) {
    if (!(await done("remove_roll_photo", { id }))) return;
    // De oude URL vrijgeven: een latere foto kan hetzelfde nummer krijgen.
    const { [id]: gone, ...rest } = rollUrls;
    if (gone) URL.revokeObjectURL(gone);
    rollUrls = rest;
    await loadExtras();
  }

  async function loadStartWeeks() {
    const loaded = await Promise.all([0, 1].map(loadWeek));
    if (loaded.every((week) => week !== null)) startWeeks = loaded as WeekView[];
  }

  // Zolang de gebruiker niets verplaatste, volgt Start de standaardindeling (met nieuwe favorieten).
  async function loadStartLayout() {
    const json = await call<string | null>("load_start_layout");
    startCards = parseLayout(json) ?? defaultLayout(links, photoUrl !== null);
    loadExamWeeks();
  }

  function saveStartLayout(cards: StartCard[]) {
    const hadNews = hasNewsCard();
    needsSetup(cards);
    const hadExams = onHome("exams") || onHome("overview");
    startCards = cards;
    if (!hadExams) loadExamWeeks();
    call("save_start_layout", { json: layoutJson(cards) });
    // De nieuwskaart staat er net: haal meteen op in plaats van te wachten op het bijwerken.
    if (!hadNews && hasNewsCard()) refreshNews(true);
    if (place === "start") loadOutside();
  }

  function hasNewsCard(): boolean {
    return onHome("news");
  }

  function onHome(id: StartCardId): boolean {
    return startCards.some((card) => card.id === id);
  }

  // ---- Openbaar vervoer en eigen feeds ----
  // Alleen voor kaarten die op Home staan, en alleen als Home in beeld is: zo gaat er niets naar
  // buiten voor een kaart die je niet ziet. Rust onthoudt de antwoorden ook nog even
  // (lib.rs, `remembered`), de Worker een minuut.
  // Een plan hoogstens om de 5 minuten opnieuw: Transitous is een gratis dienst van vrijwilligers
  // en vraagt om zuinig te zijn. Vroeger alleen als de reizen op de kaart bijna op zijn.
  const TRAVEL_EVERY_MS = 5 * 60_000;
  const asking = new Set<string>();

  // Een fout hoort bij de kaart zelf ("plaats niet gevonden"), niet in de balk bovenaan.
  async function fetchOutside(command: string, args: Record<string, unknown>, key: string): Promise<Fetched> {
    try {
      return { key, at: Date.now(), body: await invoke<string>(command, args), problem: null };
    } catch (err) {
      return { key, at: Date.now(), body: null, problem: sentence(err) };
    }
  }

  async function askPlan(travel: Travel, cursor: string | null): Promise<{ plan: Plan | null; problem: string | null }> {
    const args = { from: [travel.from.lat, travel.from.lon], to: [travel.to.lat, travel.to.lon], cursor };
    const answer = await fetchOutside("plan_trip", args, travelJson(travel));
    return { plan: answer.body ? parsePlan(answer.body) : null, problem: answer.problem };
  }

  async function loadTravel(force = false) {
    const travel = parseTravel(extras?.travel ?? null);
    if (!travel || !onHome("travel") || asking.has("travel")) return;
    const key = travelJson(travel);
    const old = travelView?.key === key ? travelView : null;
    const fresh = old !== null && Date.now() - old.at < TRAVEL_EVERY_MS && joinTrips(old.plans, now).length >= 3;
    if (!force && fresh) return;
    asking.add("travel");
    const { plan, problem } = await askPlan(travel, null);
    asking.delete("travel");
    // Latere pagina's die al geladen waren, blijven: de eerste pagina is vernieuwd.
    const later = old?.plans.slice(1) ?? [];
    travelView = { key, at: Date.now(), plans: plan ? [plan, ...later] : (old?.plans ?? []), problem: plan ? null : problem };
  }

  /** De volgende pagina met latere reizen. Geeft een foutzin, of null als het lukte. */
  async function travelLater(): Promise<string | null> {
    const travel = parseTravel(extras?.travel ?? null);
    const view = travelView;
    const cursor = view?.plans.at(-1)?.later ?? null;
    if (!travel || !view || asking.has("travel")) return null;
    if (!cursor) return "Geen latere reizen gevonden.";
    asking.add("travel");
    const { plan, problem } = await askPlan(travel, cursor);
    asking.delete("travel");
    if (!plan) return problem;
    if (travelView?.key === view.key) travelView = { ...travelView, plans: [...travelView.plans, plan] };
    return plan.trips.length === 0 ? "Geen latere reizen gevonden." : null;
  }

  /** Dezelfde reis terug (naar school, naar huis): van en naar wisselen. */
  function swapTravel() {
    const travel = parseTravel(extras?.travel ?? null);
    if (travel) saveCardData("travel", travelJson(swapped(travel)));
  }

  async function searchPlaces(query: string) {
    const answer = await fetchOutside("search_places", { query }, query);
    return { places: answer.body ? parsePlaces(answer.body) : [], problem: answer.problem };
  }

  async function loadCardFeeds() {
    cardFeeds = (await call<CardFeedView[]>("load_card_feeds")) ?? cardFeeds;
  }

  // Rust haalt elke feed hoogstens om de 50 minuten op, dus dit mag elke minuut gevraagd worden.
  async function refreshCardFeeds(force = false) {
    const ids = startCards.filter((card) => card.id.startsWith("feed:")).map((card) => feedId(card.id));
    if (ids.length === 0 || asking.has("feeds")) return;
    asking.add("feeds");
    if (await call<boolean>("refresh_card_feeds", { ids, force })) await loadCardFeeds();
    asking.delete("feeds");
  }

  function loadOutside() {
    loadTravel();
    refreshCardFeeds();
  }

  // Elke minuut (now) en als je naar Home gaat. Wat al vers genoeg is, wordt niet opnieuw gevraagd.
  $effect(() => {
    if (place !== "start" || !startReady || !extras) return;
    void now;
    untrack(loadOutside);
  });

  /** "14,50" of "14.50" wordt 14.5. Leeg wordt null, iets anders NaN. */
  function money(text: string | undefined): number | null {
    const typed = (text ?? "").trim().replace(",", ".");
    if (typed === "") return null;
    const value = Number(typed);
    return Number.isFinite(value) && value >= 0 ? value : NaN;
  }

  // Bewaart wat in het venster van een kaart ingevuld is. Een foutzin houdt het venster open.
  async function saveSetup(kind: SetupKind, values: SetupValues): Promise<string | null> {
    if (kind === "travel") {
      const from = placeFromJson(values.fromPlace);
      const to = placeFromJson(values.toPlace);
      if (!from || !to) return "Kies een plaats voor van en naar.";
      const travel = parseTravel(travelJson({ from, to }));
      if (!travel) return "Van en naar zijn dezelfde plaats. Kies een andere.";
      const { plan, problem } = await askPlan(travel, null);
      if (!plan) return problem;
      saveCardData("travel", travelJson(travel));
      travelView = { key: travelJson(travel), at: Date.now(), plans: [plan], problem: null };
      return null;
    }
    if (kind === "savings") {
      const goal = money(values.goal);
      const saved = money(values.saved) ?? 0;
      const wage = money(values.wage);
      if (goal === null || !(goal > 0)) return "Vul het bedrag in dat je wil sparen.";
      if (Number.isNaN(saved) || Number.isNaN(wage)) return "Dat is geen bedrag. Typ alleen een getal, bv. 14,50.";
      if (wage !== null && wage > 200) return "Een uurloon van meer dan 200 euro? Kijk het bedrag na.";
      saveCardData("savings", savingsJson({ name: values.name ?? "", goal, saved }));
      // Het uurloon hoort bij Werkuren: een uurloon op een plek, zodat beide kaarten kloppen.
      saveCardData("hours", hoursData(parseHourLimit(extras?.hours ?? null), wage && wage > 0 ? wage : null));
      return null;
    }
    const url = values.url?.trim() ?? "";
    if (!url) return "Plak de link van de feed of van de site.";
    try {
      const added = await invoke<CardFeedView>("add_card_feed", { name: values.name ?? "", url });
      await loadCardFeeds();
      saveStartLayout(addCard(startCards, `feed:${added.id}`));
      return null;
    } catch (err) {
      return sentence(err);
    }
  }

  // Een feed weghalen: ook zijn kaart gaat weg. Zonder kaart weghalen blijft hij bewaard,
  // en dan vind je hem terug bij "Kaart toevoegen".
  async function deleteCardFeed(id: number) {
    if (!(await done("delete_card_feed", { id }))) return;
    saveStartLayout(startCards.filter((card) => card.id !== `feed:${id}`));
    await loadCardFeeds();
  }

  // Een kaart die iets moet weten (een reis, een spaardoel) vraagt het meteen als ze erbij komt.
  function needsSetup(cards: StartCard[]) {
    const added = cards.find((card) => !onHome(card.id));
    if (added?.id === "travel" && !parseTravel(extras?.travel ?? null)) setupKind = "travel";
    else if (added?.id === "savings" && !extras?.savings) setupKind = "savings";
  }

  async function loadNews() {
    news = (await call<NewsFeed>("load_news")) ?? news;
  }

  // Alleen als de nieuwskaart op Start staat: anders gaat er geen verzoek naar nieuwssites.
  // Rust haalt zonder `force` hoogstens een keer per 50 minuten op.
  async function refreshNews(force = false) {
    if (!hasNewsCard()) return;
    if (news === null) await loadNews();
    if (await call<boolean>("refresh_news", { force })) await loadNews();
  }

  async function newsSaved() {
    await loadNews();
    refreshNews(true);
  }

  // Een nieuwe link krijgt meteen een kaart op Start, anders zou je hem niet terugvinden.
  async function linkSaved(saved: Link | null) {
    await loadLinks();
    if (saved) {
      const withLink = addCard(startCards, `link:${saved.id}`);
      if (withLink !== startCards) saveStartLayout(withLink);
    }
  }

  // Naar een andere plek. Home en de Agenda blijven allebei staan en we tonen er een van:
  // zo hoeft er bij een wissel niets opnieuw gebouwd te worden. Vroeger bouwde elke wissel
  // de hele plek opnieuw binnen een overgang die het beeld zolang bevroor (0,2 tot 0,3 s
  // flikkering, gemeten op 2026-12-12). De nieuwe plek komt nu meteen, met een korte fade in CSS.
  function goTo(next: Place, after?: () => unknown) {
    selection = null;
    if (next === "agenda") agendaBuilt = true;
    place = next;
    return Promise.resolve(after?.());
  }

  function openSettings(category: SettingsCategory | null = null) {
    if (place !== "settings") placeBeforeSettings = place;
    if (category) settingsCategory = category;
    goTo("settings");
  }

  // Nieuwe activiteit: vandaag als je deze week of maand bekijkt, anders de eerste dag die je ziet.
  function openNew(templateId: number | null = null) {
    selection = null;
    let date = dateText(new Date());
    if (view === "week" && weekOffset !== 0 && week) date = week.start;
    if (view === "month" && monthOffset !== 0 && month) date = month.month;
    draft = { date, start_time: "", end_time: "", template_id: templateId };
  }

  // Dubbelklik in het rooster: die dag, dat uur, een uur lang.
  function addAt(date: string, minute: number) {
    selection = null;
    draft = { date, start_time: timeText(minute), end_time: timeText(minute + 60), template_id: null };
  }

  // Dubbelklik op een dag in de maand: die dag, het uur kies je zelf. Zo kan je ook iets
  // in het weekend zetten, dat de week pas toont als er iets gepland is.
  function addOn(date: string) {
    selection = null;
    draft = { date, start_time: "", end_time: "", template_id: null };
  }

  function editActivity(item: WeekItem, date: string) {
    selection = null;
    editing = { item, date };
  }

  // ---- Slepen en de prullenbak ----

  function offerUndo(text: string, back: () => Promise<boolean>) {
    clearTimeout(undoTimer);
    agendaUndo = { text, back };
    undoTimer = window.setTimeout(() => (agendaUndo = null), UNDO_MS);
  }

  // Snel toevoegen uit de zoekbalk op Home. Ongedaan maken zet de nieuwe activiteit in de prullenbak.
  async function quickAdd(quick: QuickAdd) {
    const keys = await call<string[]>("add_activities", { input: quickInput(quick) });
    if (!keys) return;
    await agendaChanged();
    offerUndo(`Toegevoegd: ${quickText(quick)}`, async () => {
      let ok = true;
      for (const item of keys) ok = (await done("trash_item", { item, following: false })) && ok;
      return ok;
    });
  }

  // ---- Onefold op je gsm ----

  async function loadPhones() {
    phones = (await call<PhoneView[]>("load_phones")) ?? phones;
  }

  // Bij het openen en elke minuut (in refresh). Zonder gekoppelde gsm vragen we Rust niet eens:
  // dan gaat er niets naar de server.
  async function syncPhones() {
    if (phones.length === 0) return;
    const result = await call<PhoneSync>("phone_sync");
    if (!result) return;
    if (result.removed.length > 0) await loadPhones();
    if (result.arrived.length === 0) return;
    await Promise.all([agendaChanged(), loadPhones()]);
    // Wat de gsm zelf al terugdraaide, hoeft geen knop meer.
    const undoable = result.arrived.filter((entry) => entry.undoable);
    if (undoable.length === 0) return;
    const first = undoable[0].summary;
    const more = undoable.length - 1;
    offerUndo(more === 0 ? `Van je gsm: ${first}` : `Van je gsm: ${first} en nog ${more}`, async () => {
      let ok = true;
      // De laatste eerst: zo komt een blok dat twee keer verzet is weer op zijn eerste plaats.
      for (const entry of [...undoable].reverse()) ok = (await done("phone_undo", { phone: entry.phone, id: entry.id })) && ok;
      await loadPhones();
      return ok;
    });
  }

  async function runUndo() {
    const undo = agendaUndo;
    if (!undo) return;
    clearTimeout(undoTimer);
    agendaUndo = null;
    await undo.back();
    await agendaChanged();
  }

  // Slepen in de week: een andere dag of een ander uur. De duur blijft.
  async function moveItem(item: WeekItem, from: string, to: string, minute: number) {
    selection = null;
    const key = item.item_key;
    const moved = await done("move_item", { item: key, date: to, startTime: timeText(minute) });
    await agendaChanged();
    if (!moved) return;
    offerUndo(`Verplaatst naar ${WEEKDAYS[weekdayIndex(parseDate(to))]} ${timeText(minute)}`, moveBack(item, from));
  }

  // Slepen in de maand: een andere dag, hetzelfde uur.
  async function moveDay(item: WeekItem, from: string, to: string) {
    selection = null;
    const moved = await done(...dayMove(item, to));
    await agendaChanged();
    if (!moved) return;
    const day = parseDate(to);
    const back = item.start_time === null ? () => done(...dayMove(item, from)) : moveBack(item, from);
    offerUndo(`Verplaatst naar ${WEEKDAYS[weekdayIndex(day)]} ${day.getDate()}`, back);
  }

  /** De opdracht die `item` op dag `date` zet. Een eigen activiteit zonder uur blijft zonder uur. */
  function dayMove(item: WeekItem, date: string): [string, Record<string, unknown>] {
    if (item.start_time !== null) return ["move_item", { item: item.item_key, date, startTime: item.start_time }];
    const edit = { title: item.title, date, start_time: "", end_time: "", location: item.location ?? "", description: item.description ?? "" };
    return ["update_activity", { id: item.activity_id, edit }];
  }

  // Trekken aan de rand van een blok: een ander begin- of einduur op dezelfde dag.
  async function resizeItem(item: WeekItem, date: string, start: number, end: number) {
    selection = null;
    const times = { startTime: timeText(start), endTime: timeText(end) };
    const resized = await done("move_item", { item: item.item_key, date, ...times });
    await agendaChanged();
    if (resized) offerUndo(`Nu van ${times.startTime} tot ${times.endTime}`, moveBack(item, date));
  }

  /** Zet een versleept of uitgerekt blok terug zoals `item` was, op dag `date`. */
  function moveBack(item: WeekItem, date: string): () => Promise<boolean> {
    const key = item.item_key;
    // Een les uit een agenda die nog op het uur van de bron stond, gaat daar gewoon naar terug.
    if (item.activity_id === null && !item.moved) return () => done("reset_move", { item: key });
    // Een eigen activiteit die een hele dag duurde, wordt weer een hele dag.
    if (item.start_time === null) {
      const edit = { title: item.title, date, start_time: "", end_time: "", location: item.location ?? "", description: item.description ?? "" };
      return () => done("update_activity", { id: item.activity_id, edit });
    }
    return () => done("move_item", { item: key, date, startTime: item.start_time, endTime: item.end_time });
  }

  async function resetMove(item: WeekItem) {
    // De les springt terug naar een andere dag of een ander uur: de popover hangt dan fout.
    selection = null;
    clearTimeout(undoTimer);
    agendaUndo = null;
    await done("reset_move", { item: item.item_key });
    await agendaChanged();
  }

  // Naar de prullenbak, ook voor iets uit een gekoppelde agenda. `following`: ook de latere
  // activiteiten van dezelfde wekelijkse reeks.
  async function trashItem(item: WeekItem, following: boolean) {
    selection = null;
    const gone = await call<string[]>("trash_item", { item: item.item_key, following });
    await agendaChanged();
    if (!gone || gone.length === 0) return;
    const text = gone.length > 1 ? `${gone.length} activiteiten in de prullenbak` : `"${item.title}" in de prullenbak`;
    offerUndo(text, () => done("restore_items", { items: gone }));
  }

  async function openTrash() {
    if (!trashButton) return;
    // De lijst zelf is nu de manier om iets terug te halen: de balk onderaan mag weg.
    clearTimeout(undoTimer);
    agendaUndo = null;
    trashItems = null;
    trashOpen = trashButton.getBoundingClientRect();
    trashItems = (await call<TrashItem[]>("load_trash")) ?? [];
  }

  async function restoreItem(item: TrashItem) {
    await done("restore_items", { items: [item.item_key] });
    trashItems = (await call<TrashItem[]>("load_trash")) ?? [];
    await agendaChanged();
  }

  function closeDialog() {
    draft = null;
    editing = null;
  }

  // Na bewaren: toon de agenda op de dag van de activiteit.
  async function afterSave(date: string) {
    // "Bewaar als sjabloon" kan een nieuw sjabloon gemaakt hebben.
    loadTemplates();
    weekCache.clear();
    const show = () => {
      // Een nieuwe activiteit telt ook mee op Home (vandaag, drukte, werkuren).
      loadStartWeeks();
      loadExtras();
      if (view === "week") return showWeek(weeksBetween(new Date(), parseDate(date)));
      monthOffset = monthsBetween(new Date(), parseDate(date));
      return Promise.all([loadCalendar(), loadDeadlines()]);
    };
    if (place === "agenda") await viewTransition("agenda-fade", show);
    else await goTo("agenda", show);
  }

  async function syncNow() {
    // Een tweede klik tijdens een sync zou dezelfde feeds dubbel ophalen.
    if (syncing) return;
    syncing = true;
    await call("sync_now");
    syncing = false;
    // Het nieuws gaat mee met het bijwerken, maar het wachten op nieuwssites houdt de agenda niet op.
    refreshNews();
    await Promise.all([loadOverview(), agendaChanged(), loadFeeds()]);
  }

  // Bij openen en elke minuut: status vernieuwen en syncen als de data te oud is.
  async function refresh() {
    const before = todayText;
    now = new Date();
    // Een nieuwe dag: "deze week" en "vandaag" schuiven op, dus alles opnieuw laden.
    if (dateText(now) !== before) agendaChanged();
    // Ook de kaart Agenda's, anders blijft daar "net nu" staan terwijl de zijbalk verder telt.
    await Promise.all([loadOverview(), loadFeeds(), syncPhones()]);
    if (overview?.needs_sync) await syncNow();
  }

  // Zet de agenda op een week en laat de deadlines in de zijbalk meegaan.
  // Alleen de agenda zelf: bladeren verandert niets aan Home of aan de werkuren.
  function showWeek(offset: number) {
    weekOffset = offset;
    deadlineOffset = offset;
    return Promise.all([loadCalendar(), loadDeadlines()]);
  }

  // Vorige of volgende week of maand: het rooster schuift een klein stukje in die richting.
  // Alleen hier en bij de functies hieronder beweegt de agenda, nooit bij het verversen
  // per minuut of na het bijwerken.
  // Eerst laden, dan pas de overgang: tijdens een overgang staat het beeld stil, en dat
  // mag niet duren tot Rust geantwoord heeft.
  async function move(step: number) {
    selection = null;
    const kind = step > 0 ? "agenda-next" : "agenda-prev";
    if (view === "week") {
      const target = weekOffset + step;
      weekOffset = target;
      deadlineOffset = target;
      const loaded = await loadWeek(target);
      // Intussen al verder gebladerd: die latere klik toont zijn eigen week.
      if (weekOffset !== target || !loaded) return;
      viewTransition(kind, () => {
        week = loaded;
        deadlineWeek = loaded;
      });
    } else {
      const target = monthOffset + step;
      monthOffset = target;
      const loaded = await call<MonthView>("load_month", { offsetMonths: target });
      if (monthOffset !== target || !loaded) return;
      viewTransition(kind, () => {
        month = loaded;
      });
    }
  }

  function goToToday() {
    selection = null;
    const away = view === "week" ? weekOffset : monthOffset;
    // Vandaag ligt voor of achter wat je bekijkt: schuif in die richting.
    const kind = away === 0 ? "agenda-fade" : away > 0 ? "agenda-prev" : "agenda-next";
    viewTransition(kind, () => {
      monthOffset = 0;
      return showWeek(0);
    });
  }

  // Wisselen tussen week en maand blijft op dezelfde plek in de tijd:
  // de maand van de week die open stond, of de eerste week van de maand.
  function setView(next: CalendarView) {
    if (view === next) return;
    selection = null;
    viewTransition("agenda-fade", () => {
      if (next === "month" && week) {
        const thursday = parseDate(week.start);
        thursday.setDate(thursday.getDate() + 3);
        monthOffset = monthsBetween(new Date(), thursday);
      }
      view = next;
      if (next === "week" && month) {
        return showWeek(monthOffset === 0 ? 0 : weeksBetween(new Date(), parseDate(month.month)));
      }
      return loadCalendar();
    });
  }

  // Klik op een dag in de maand: toon de week van die dag.
  function openDay(date: string) {
    viewTransition("agenda-fade", () => {
      view = "week";
      return showWeek(weeksBetween(new Date(), parseDate(date)));
    });
  }

  function select(item: WeekItem, date: string, element: HTMLElement) {
    selection = { item, date, anchor: element.getBoundingClientRect() };
  }

  // Na een wijziging blijft de popover open met de vernieuwde gegevens van hetzelfde event.
  function refreshSelection() {
    if (!selection) return;
    const key = selection.item.item_key;
    const loaded = [week, deadlineWeek, ...startWeeks].flatMap((shown) => shown?.days ?? []);
    const updated = loaded.flatMap((day) => [...day.top, ...day.timed]).find((item) => item.item_key === key);
    if (updated) selection = { ...selection, item: updated };
  }

  async function setPriority(item: WeekItem, priority: boolean) {
    const others = item.overlaps.map((other) => other.key);
    await call("set_priority", { item: item.item_key, others, priority });
    await agendaChanged();
    refreshSelection();
  }

  async function setCancelled(item: WeekItem, cancelled: boolean) {
    await call("set_cancelled", { item: item.item_key, cancelled });
    await agendaChanged();
    refreshSelection();
  }

  // De notitie die je in de kaart van een eigen activiteit typt.
  async function saveNote(item: WeekItem, date: string, note: string) {
    // Meteen in de open kaart, zodat "Aanpassen" daarna de nieuwe notitie toont en niet de oude.
    if (selection?.item.item_key === item.item_key) {
      selection = { ...selection, item: { ...selection.item, description: note.trim() || null } };
    }
    const edit = {
      title: item.title,
      date,
      start_time: item.start_time ?? "",
      end_time: item.end_time ?? "",
      location: item.location ?? "",
      description: note,
    };
    if (await done("update_activity", { id: item.activity_id, edit })) await agendaChanged();
  }

  async function setColor(course: string, color: ColorName | null) {
    await call("set_course_color", { course, color });
    // Een template deelt zijn kleur met zijn activiteiten: ook die lijst vernieuwen.
    await Promise.all([agendaChanged(), loadTemplates()]);
    // De popover blijft open en toont meteen de nieuwe kleur.
    const loaded = [week, deadlineWeek, ...startWeeks].flatMap((view) => view?.days ?? []);
    const updated = loaded.flatMap((day) => [...day.top, ...day.timed]).find((item) => item.course === course);
    if (selection && updated) selection = { ...selection, item: { ...selection.item, color: updated.color } };
  }

  // Openen in de browser kan mislukken (kapotte link, geen browser): toon dat in plaats van niets.
  function openExternal(url: string) {
    openUrl(url).catch((err) => report("open_url", err));
  }

  function openLink(link: Link) {
    openExternal(link.url);
  }

  // Ctrl K: de zoekbalk op Start, vanaf elke plek. Eerst naar Start, dan pas het sein,
  // zodat de nieuwe pagina het sein als nieuw ziet.
  let searchRequest = $state(0);

  function openSearch() {
    goTo("start", async () => {
      await tick();
      searchRequest += 1;
    });
  }

  // Wat de zoekbalk op Start kan starten. "Start aanpassen" doet de pagina Start zelf.
  function runAction(id: ActionId) {
    if (id === "new") openNew();
    else if (id === "link") linkEdit = { link: null, group: "" };
    else if (id === "agenda") goTo("agenda");
    else if (id === "sync") syncNow();
    else if (id === "calendars") openSettings("agendas");
    else if (id === "photo") openSettings("weergave");
    else if (id === "templates") openSettings("sjablonen");
    else if (id === "news") newsEdit = true;
    else if (id === "exams") examEdit = true;
    else if (id === "study") openStudy();
    else if (id === "mini") call("open_mini");
    else if (id === "phone") phoneOpen = true;
    else if (id === "settings") openSettings();
  }

  // Sneltoetsen zoals in Apple Agenda. Niet tijdens het typen in een invoerveld.
  function onkeydown(event: KeyboardEvent) {
    if (event.key === "k" && (event.ctrlKey || event.metaKey) && !modalOpen && !onboarding && booted) {
      event.preventDefault();
      openSearch();
      return;
    }
    const target = event.target as HTMLElement;
    if (place !== "agenda" || modalOpen || onboarding || target.closest("input, textarea")) return;
    // Tijdens het slepen geen andere week of weergave: het blok hangt nog aan de muis.
    if (dragState !== "none") return;
    if (event.key === "z" && (event.ctrlKey || event.metaKey) && agendaUndo) {
      event.preventDefault();
      runUndo();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "ArrowLeft") move(-1);
    else if (event.key === "ArrowRight") move(1);
    else if (event.key === "t") goToToday();
    else if (event.key === "w") setView("week");
    else if (event.key === "m") setView("month");
    else if (event.key === "n") {
      // Anders komt de letter n ook nog in het veld Titel dat meteen de focus krijgt.
      event.preventDefault();
      openNew();
    }
  }

  // Een foto van voor het verkleinen (bv. 6 MB en 2900 px) een keer kleiner bewaren.
  // Onder deze grens kijken we niet eens: dan is ze al verkleind of klein genoeg.
  const BIG_PHOTO_BYTES = 2_000_000;

  async function slimStoredPhoto(bytes: PhotoBytes): Promise<PhotoBytes> {
    if (bytes.byteLength <= BIG_PHOTO_BYTES) return bytes;
    const small = await shrinkPhoto(bytes);
    if (small === bytes) return bytes;
    const chosen = appearance;
    await invoke("set_background_photo", small);
    // Die opdracht zet de achtergrond op "foto". Wie Effen koos, houdt Effen.
    if (chosen.background !== "photo") await invoke("save_appearance", { appearance: chosen });
    return small;
  }

  async function loadAppearance() {
    try {
      appearance = await invoke<Appearance>("load_appearance");
      const bytes = await slimStoredPhoto(new Uint8Array(await invoke<ArrayBuffer>("load_background_photo")));
      // De oude URL vrijgeven, anders blijft de vorige foto in het geheugen.
      const photo = bytes.byteLength > 0 ? new Blob([bytes]) : null;
      const blurred = photo ? await blurPhoto(photo, appearance.photo_style) : null;
      if (photoUrl) URL.revokeObjectURL(photoUrl);
      if (wallUrl) URL.revokeObjectURL(wallUrl);
      photoUrl = photo ? URL.createObjectURL(photo) : null;
      wallUrl = blurred ? URL.createObjectURL(blurred) : null;
      liveBlur = photo !== null && blurred === null;
      solved("load_appearance");
    } catch (err) {
      report("load_appearance", err);
    }
  }

  onMount(() => {
    const appearanceLoaded = loadAppearance();
    Promise.all([appearanceLoaded, loadOnboarding()]).then(() => (booted = true));
    // De standaardindeling van Start heeft de links en de foto nodig.
    Promise.all([appearanceLoaded, loadLinks()])
      .then(loadStartLayout)
      .then(() => {
        startReady = true;
        refreshNews();
        // De WebView van macOS kent requestIdleCallback niet: daar een korte wachttijd.
        if (typeof requestIdleCallback === "function") requestIdleCallback(() => (agendaBuilt = true), { timeout: 3000 });
        else setTimeout(() => (agendaBuilt = true), 500);
      });
    loadCalendar();
    loadDeadlines();
    loadStartWeeks();
    loadExtras();
    loadCardFeeds();
    loadTemplates();
    // Een keer bij het openen: wat de gsm stuurde terwijl de app dicht was.
    loadPhones().then(syncPhones);
    refresh();
    // Op de minuut zelf, zodat de klok en de rode "nu"-lijn niet tot een minuut achterlopen.
    return everyMinute(refresh);
  });
</script>

<svelte:window {onkeydown} />

{#if glass}
  <div class="wallpaper" class:raw={liveBlur} class:moving bind:this={wallEl} style="background-image: url({wallUrl ?? photoUrl})" aria-hidden="true"></div>
{/if}

<div class="app" class:live-blur={liveBlur}>
  {#if ownTitleBar}<TitleBar />{/if}
  <div class="body">
    {#if !booted}
      <!-- Leeg tot we weten wat er moet komen. Dat duurt maar even. -->
    {:else if onboarding}
      <WelcomeScreen onstart={startOnboarding} onlater={finishOnboarding} />
    {:else}
      {#if place === "settings"}
      <SettingsPage
        bind:category={settingsCategory}
        {feeds}
        {templates}
        {appearance}
        {photoUrl}
        onback={() => goTo(placeBeforeSettings)}
        onaddfeed={() => (guide = { kind: null, feed: null })}
        oneditfeed={(feed) => (editingFeed = feed)}
        onedittemplate={(template) => (templateEdit = { template })}
        onchange={loadAppearance}
        onstyle={(next) => (appearance = next)}
        {bgMove}
        onbgmove={setBgMove}
        {phones}
        onphone={() => (phoneOpen = true)}
      />
      {/if}

      <!-- De zijbalk en de plekken blijven bestaan terwijl Instellingen open is: alleen verborgen. -->
      <div class="shell" hidden={place === "settings"}>
      <Sidebar
        {place}
        feeds={overview?.feeds ?? []}
        summary={overview?.summary ?? null}
        {syncing}
        {favorites}
        {deadlines}
        {deadlineLabel}
        today={todayText}
        onplace={(next) => {
          if (next === "settings") {
            openSettings();
            return;
          }
          goTo(next);
        }}
        onopen={openLink}
        onsync={syncNow}
        ondeadlineweek={moveDeadlines}
        onselect={select}
        ondone={setCancelled}
      />

      <main>
        {#if overview?.problem}
          <p class="problem">{overview.problem}<br /><code>{overview.settings_path}</code></p>
        {:else if overview && overview.feeds.length === 0}
          <p class="notice">
            Nog geen agenda's gekoppeld.
            <button onclick={() => (guide = { kind: null, feed: null })}>Agenda koppelen</button>
          </p>
        {/if}

        <div class="stack">
        <div class="place" class:away={place !== "start"}>
          <StartPage
            onscreen={place === "start"}
            cards={startCards}
            {links}
            weeks={startWeeks}
            {now}
            {photoUrl}
            {news}
            ready={startReady}
            {modalOpen}
            connected={feedsLoaded ? feeds.map((feed) => feed.kind) : null}
            {searchRequest}
            {templates}
            onaction={runAction}
            onquickadd={quickAdd}
            onconnect={(kind) => (guide = { kind, feed: null })}
            onsave={saveStartLayout}
            onopen={openLink}
            onlink={(link, group = "") => (linkEdit = { link, group })}
            onselect={select}
            onphoto={() => openSettings("weergave")}
            onnews={() => (newsEdit = true)}
            onread={openExternal}
            {extras}
            {cardFeeds}
            {travelView}
            ontravellater={travelLater}
            ontravelswap={swapTravel}
            onsetup={(kind) => (setupKind = kind)}
            onfeeddelete={deleteCardFeed}
            {rollUrls}
            oncarddata={saveCardData}
            oncountdown={() => (countdownEdit = true)}
            {period}
            {examWeeks}
            onexams={() => (examEdit = true)}
            onstudy={openStudy}
            onrollwant={loadRollPhoto}
            onrolladd={addRollPhotos}
            onrollremove={removeRollPhoto}
          />
        </div>

        {#if agendaBuilt}
        <div class="place" class:away={place !== "agenda"}>
          <header class="toolbar">
            <div>
              <h1>{title}</h1>
              {#if view === "week" && week}
                {@const label = periodLabel(period, week.start)}
                <p class="subtitle">Week {week.week_number}{#if label}<span class="period-tag">{label}</span>{/if}</p>
              {/if}
            </div>
            <div class="actions">
              <button class="round" title="Activiteit toevoegen (N)" aria-label="Activiteit toevoegen" onclick={() => openNew()}>
                <Icon name="plus" />
              </button>
              <div class="seg" role="group" aria-label="Weergave">
                <button class:selected={view === "week"} aria-pressed={view === "week"} onclick={() => setView("week")}>
                  Week
                </button>
                <button class:selected={view === "month"} aria-pressed={view === "month"} onclick={() => setView("month")}>
                  Maand
                </button>
              </div>
              <div class="nav">
                <button aria-label={view === "week" ? "Vorige week" : "Vorige maand"} onclick={() => move(-1)}>
                  <Icon name="chevronLeft" />
                </button>
                <button class="today" onclick={goToToday}>Vandaag</button>
                <button aria-label={view === "week" ? "Volgende week" : "Volgende maand"} onclick={() => move(1)}>
                  <Icon name="chevronRight" />
                </button>
              </div>
              <button class="sync" class:spinning={syncing} title={syncTitle} aria-label={syncTitle} onclick={syncNow}>
                <Icon name="refresh" />
              </button>
              <!-- Altijd zichtbaar: je sleept er een blok naartoe, of je klikt om terug te zetten. -->
              <button
                class="bin"
                class:ready={dragState === "drag"}
                class:over={dragState === "trash"}
                title="Prullenbak. Sleep een blok hierheen om het weg te halen."
                aria-label="Prullenbak"
                bind:this={trashButton}
                onclick={openTrash}
              >
                <Icon name="trash" />
              </button>
            </div>
          </header>

          {#if view === "week" && week}
            <WeekGrid
              {week}
              {now}
              trash={trashButton}
              onselect={select}
              onadd={addAt}
              onmove={moveItem}
              onresize={resizeItem}
              ontrash={(item) => trashItem(item, false)}
              ondrag={(state) => (dragState = state)}
            />
          {:else if view === "month" && month}
            <MonthGrid {month} onday={openDay} onadd={addOn} onmove={moveDay} />
          {/if}

        </div>
        {/if}
        </div>

        <!-- Buiten de plekken: snel toevoegen op Home gebruikt dezelfde balk als de Agenda. -->
        {#if agendaUndo}
          <div class="undo-row">
            <div class="undo" role="status" in:drop={{ y: 8 }}>
              <span>{agendaUndo.text}</span>
              <button onclick={runUndo}><Icon name="undo" size={13} /> Ongedaan maken</button>
            </div>
          </div>
        {/if}
      </main>
      </div>
    {/if}
  </div>
</div>

<!-- Buiten .app, zodat de melding op elk scherm te zien is, ook in Instellingen en bij het welkom. -->
{#if error}
  <div class="alert" role="alert">
    <span>{error.text}</span>
    <button aria-label="Melding sluiten" title="Sluiten" onclick={dismissError}><Icon name="close" size={13} /></button>
  </div>
{/if}

{#if editingFeed}
  <FeedDialog
    feed={editingFeed}
    onclose={() => (editingFeed = null)}
    onsaved={feedSaved}
    onguide={(feed) => {
      editingFeed = null;
      guide = { kind: feed.kind, feed };
    }}
  />
{/if}

{#if guide}
  <!-- key: een nieuwe agenda in de wachtrij begint weer bij stap 1. -->
  {#key guide}
    <GuideDialog
      kind={guide.kind}
      feed={guide.feed}
      {progress}
      onclose={closeGuide}
      ondone={guideDone}
      onskip={onboarding ? nextInQueue : null}
    />
  {/key}
{/if}

{#if selection}
  <EventPopover
    {selection}
    onclose={() => (selection = null)}
    oncolor={setColor}
    onedit={editActivity}
    ondelete={trashItem}
    onreset={resetMove}
    onpriority={setPriority}
    oncancel={setCancelled}
    onnote={saveNote}
    onopenurl={openExternal}
  />
{/if}

{#if trashOpen}
  <TrashPopover items={trashItems} anchor={trashOpen} onclose={() => (trashOpen = null)} onrestore={restoreItem} />
{/if}

{#if draft || editing}
  <ActivityDialog
    {templates}
    {draft}
    {editing}
    onclose={closeDialog}
    onsaved={afterSave}
    onmanage={() => {
      closeDialog();
      openSettings("sjablonen");
    }}
    ondelete={(item, following) => {
      closeDialog();
      trashItem(item, following);
    }}
  />
{/if}

{#if countdownEdit}
  <CountdownDialog value={parseCountdowns(extras?.countdown ?? null)} {now} onclose={() => (countdownEdit = false)} onsave={saveCountdowns} />
{/if}

{#if phoneOpen}
  <PhoneDialog {phones} today={todayText} onclose={() => (phoneOpen = false)} onchanged={loadPhones} />
{/if}

{#if examEdit}
  <ExamDialog {period} today={todayText} onclose={() => (examEdit = false)} onsave={savePeriod} />
{/if}

{#if studyOpen && period}
  <StudyDialog
    {period}
    weeks={examWeeks}
    {now}
    onclose={() => (studyOpen = false)}
    onadd={addStudyBlocks}
    onhours={() => {
      studyOpen = false;
      examEdit = true;
    }}
  />
{/if}

{#if setupKind}
  {@const kind = setupKind}
  <CardSetupDialog {kind} {extras} onclose={() => (setupKind = null)} onsave={(values) => saveSetup(kind, values)} onsearch={searchPlaces} />
{/if}

{#if newsEdit}
  <NewsDialog {now} onclose={() => (newsEdit = false)} onsaved={newsSaved} />
{/if}

{#if linkEdit}
  <LinkDialog
    link={linkEdit.link}
    group={linkEdit.group}
    groups={groupNames(links)}
    {favoritesFull}
    onclose={() => (linkEdit = null)}
    onsaved={linkSaved}
  />
{/if}

{#if templateEdit}
  <TemplateDialog
    template={templateEdit.template}
    {templates}
    onclose={() => (templateEdit = null)}
    onsaved={async () => {
      // Een sjabloon deelt zijn kleur en naam met zijn activiteiten: ook de agenda vernieuwen.
      await loadTemplates();
      await agendaChanged();
    }}
  />
{/if}

<style>
  /* Bij een eigen foto de Acrylic-laag (tint en korrel) over het hele venster. Zonder foto
     "none", zie theme.css. De blur zelf zit al in de foto (blurPhoto in photo.ts). */
  .app {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100vh;
    background: var(--bg-material);
  }

  /* Alleen als het vooraf wazig maken mislukte: de WebView doet de blur dan zelf.
     Let op: backdrop-filter sluit kinderen met position: fixed op, net als transform.
     Daarom staan de popover en het activiteitvenster buiten .app. */
  .app.live-blur {
    backdrop-filter: var(--material-blur);
  }

  /* Zijbalk en inhoud naast elkaar, onder de titelbalk. */
  .body {
    display: flex;
    flex: 1;
    min-height: 0;
  }

  /* Eigen foto achter alles. De witte laag erover dempt donkere of felle foto's,
     zodat de acrylic erboven altijd licht blijft en de tekst donker kan blijven. */
  .wallpaper {
    position: fixed;
    inset: 0;
    background-size: cover;
    background-position: center;
  }

  /* Proef: de foto steekt 16 px buiten het venster (BLEED in parallax.ts) en schuift hoogstens
     10 px. Een eigen laag, zodat schuiven niets opnieuw tekent. */
  .wallpaper.moving {
    inset: -16px;
    will-change: transform;
    transition: transform var(--dur-slow) var(--ease-out);
  }

  /* De witte waas zit al in de vooraf wazig gemaakte foto. Alleen de ruwe foto heeft ze nog nodig. */
  .wallpaper.raw::after {
    content: "";
    position: absolute;
    inset: 0;
    background: rgb(255 255 255 / var(--photo-scrim));
  }

  /* Donker: de ruwe foto wordt gedempt met zwart in plaats van wit. */
  :global(:root[data-theme="dark"]) .wallpaper.raw::after {
    background: rgb(0 0 0 / var(--photo-scrim));
  }

  /* Zijbalk en inhoud samen. Zelf geen vak: de twee staan gewoon naast elkaar in .body. */
  .shell {
    display: contents;
  }

  .shell[hidden] {
    display: none;
  }

  /* Home en de Agenda liggen op elkaar in hetzelfde vak, en een van de twee is onzichtbaar.
     Niet display: none: dan gooit de WebView de opmaak weg en rekent hij ze bij elke wissel
     opnieuw uit. Zo is een wissel alleen nog tekenen. */
  .stack {
    display: grid;
    /* Het vak is zo groot als de inhoud van het venster, nooit zo groot als wat erin staat:
       Home schuift dan zelf. */
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    flex: 1;
    min-height: 0;
    min-width: 0;
  }

  /* Een plek komt met een korte fade in beeld: alleen opacity, en "minder beweging" zet de
     duur op 0. */
  .place {
    grid-area: 1 / 1;
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-height: 0;
    min-width: 0;
    animation: place-in var(--dur-fast) var(--ease-out);
  }

  /* Onzichtbaar is ook: geen klik, geen focus met Tab, niet voorgelezen. */
  .place.away {
    visibility: hidden;
    animation: none;
  }

  @keyframes place-in {
    from {
      opacity: 0;
    }
  }

  main {
    display: flex;
    flex-direction: column;
    gap: 14px;
    flex: 1;
    min-width: 0;
    padding: 20px;
    box-sizing: border-box;
    /* Bij een eigen foto een lichtere laag voor de inhoud, met een ronde hoek naast de
       zijbalk zoals in Windows 11. Zonder foto "none", zie theme.css. */
    background: var(--bg-content);
    border-top-left-radius: var(--content-radius);
  }

  .toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  h1 {
    margin: 0;
    font-size: 28px;
    font-weight: 700;
  }

  /* Maandnamen zijn in het Nederlands klein ("december"): in de titel met hoofdletter. */
  h1::first-letter {
    text-transform: uppercase;
  }

  .subtitle {
    margin: 2px 0 0;
    font-size: 12px;
    color: var(--label-2);
  }

  /* "Blokweek 2" naast het weeknummer: rustig, in de accentkleur, geen vlak of kader. */
  .period-tag {
    margin-left: 8px;
    font-weight: 600;
    color: var(--accent-text);
  }

  .actions {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  /* De schakelaar zelf komt uit theme.css (.seg). Hier alleen even brede knoppen. */
  .seg button {
    min-width: 60px;
  }

  .nav {
    display: flex;
    align-items: center;
    height: 30px;
    border-radius: 8px;
    background: var(--bg-card);
  }

  .nav button {
    display: flex;
    align-items: center;
    height: 100%;
    padding: 0 8px;
    border: none;
    border-radius: 8px;
    background: none;
    color: var(--accent-text);
  }

  .nav .today {
    font-weight: 600;
  }

  .nav button:hover,
  .sync:hover,
  .bin:hover,
  .round:hover {
    background: var(--bg-control);
  }

  /* De prullenbak licht op zodra je een blok vasthebt, en wordt vol rood als je erboven hangt.
     Alleen kleur en een kleine transform: niets nieuws om op te bouwen tijdens het slepen. */
  .bin {
    transition: transform var(--dur-fast) var(--ease-out);
  }

  .bin.ready {
    background: color-mix(in srgb, var(--status-failed) 14%, var(--bg-card));
    color: var(--status-failed);
  }

  /* Boven de kopie van het blok, zodat je ziet waar het in valt. */
  .bin.over {
    position: relative;
    z-index: 31;
    background: var(--status-failed);
    color: #fff;
    transform: scale(1.18);
  }

  /* De balk "ongedaan maken" hangt onderaan over het rooster, zonder plaats in te nemen. */
  main {
    position: relative;
  }

  .undo-row {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 32px;
    display: flex;
    justify-content: center;
    pointer-events: none;
  }

  .undo {
    display: flex;
    align-items: center;
    gap: 12px;
    max-width: calc(100% - 60px);
    padding: 8px 8px 8px 14px;
    border: 1px solid var(--field-border);
    border-radius: 12px;
    background: var(--bg-card);
    font-size: 12px;
    pointer-events: auto;
  }

  .undo span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .undo button {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
    padding: 4px 8px;
    border: none;
    border-radius: 6px;
    background: none;
    color: var(--accent-text);
    font-weight: 600;
    white-space: nowrap;
  }

  .undo button:hover {
    background: var(--bg-control);
  }

  .sync,
  .bin,
  .round {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border: none;
    border-radius: 50%;
    background: var(--bg-card);
    color: var(--accent);
  }

  /* Draaiend icoon tijdens het syncen, in plaats van een tekst die de knop breder maakt. */
  .sync.spinning :global(svg) {
    animation: spin 1s linear infinite;
  }

  /* Indrukken: de ronde knoppen van de werkbalk geven een klein beetje mee. */
  .round,
  .nav button,
  .sync {
    transition: transform var(--dur-fast) var(--ease-out);
  }

  .round:active,
  .nav button:active,
  .sync:active:not(.spinning) {
    transform: scale(0.94);
  }

  /* Onder de muis beweegt het icoon in de richting van wat de knop doet: de plus draait,
     de pijltjes wijzen verder, bijwerken draait een stukje aan. */
  .round :global(svg),
  .nav button :global(svg),
  .sync:not(.spinning) :global(svg) {
    transition: transform var(--dur-medium) var(--ease-out);
  }

  .round:hover :global(svg) {
    transform: rotate(90deg);
  }

  .sync:hover:not(.spinning) :global(svg) {
    transform: rotate(60deg);
  }

  .nav button:first-child:hover :global(svg) {
    transform: translateX(-2px);
  }

  .nav button:last-child:hover :global(svg) {
    transform: translateX(2px);
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .sync.spinning :global(svg) {
      animation: none;
    }
  }

  .notice {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 0;
    padding: 6px 10px;
    border-left: 3px solid var(--accent);
    border-radius: 4px;
    background: var(--bg-card);
  }

  .notice button {
    padding: 0;
    border: none;
    background: none;
    color: var(--accent-text);
    font-weight: 600;
  }

  .problem {
    margin: 0;
    padding: 6px 10px;
    border-left: 3px solid var(--status-failed);
    border-radius: 4px;
    background: var(--bg-card);
  }

  /* Foutmelding onderaan in het midden. Gecentreerd met marges, zonder transform. */
  .alert {
    position: fixed;
    inset: auto 16px 16px;
    z-index: 40;
    display: flex;
    align-items: center;
    gap: 10px;
    width: fit-content;
    max-width: min(520px, calc(100vw - 32px));
    box-sizing: border-box;
    margin: 0 auto;
    padding: 8px 8px 8px 12px;
    border-left: 3px solid var(--status-failed);
    border-radius: 8px;
    background: var(--bg-card);
    box-shadow: var(--shadow-popover);
    font-size: 12px;
  }

  .alert button {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    flex-shrink: 0;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: none;
    color: var(--label-2);
  }

  .alert button:hover {
    background: var(--bg-control);
  }
</style>
