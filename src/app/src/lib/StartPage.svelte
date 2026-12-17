<script lang="ts" module>
  // De kaarten komen alleen de eerste keer na het opstarten een voor een binnen.
  // Buiten het component, zodat het zo blijft als je naar Agenda gaat en terugkomt.
  let firstLoad = true;
</script>

<script lang="ts">
  import Icon, { type IconName } from "./Icon.svelte";
  import { HOME_NAME } from "./brand.ts";
  import { COLORS, COLOR_NAMES, WEEKDAYS, dayLabel, dateText, longDay, parseDate, weekdayIndex } from "./format.ts";
  import { kindInfo } from "./guide.ts";
  import {
    BASE_COLS,
    fitColumns,
    inReadingOrder,
    moveCard,
    resizeCard,
    rowsUsed,
    trimRows,
    type Box,
    type CardStyle,
    type StartCard,
  } from "./grid.ts";
  import {
    SINGLE_CARDS,
    addCard,
    cardColor,
    cardKind,
    cardStyle,
    clampSize,
    cleanLayout,
    feedId,
    groupName,
    groupNames,
    linkId,
    nextUp,
    searchStart,
    todayItems,
    type ActionId,
    type CardKind,
    type SearchHit,
  } from "./start.ts";
  import { COLOR_HEX, logoColor, textOn } from "./tone.ts";
  import { ago, newsSlot, pickNews } from "./news.ts";
  import { isChange, isQuestion, parseQuickAdd, quickText, type QuickAdd } from "./quickadd.ts";
  import {
    MAX_TASKS,
    MAX_TASK_TEXT,
    TASK_DAYS_AHEAD,
    TASK_DAYS_KEPT,
    addTask,
    barHeight,
    busiest,
    busyDays,
    carryOver,
    earned,
    euroText,
    halfHours,
    hoursData,
    hoursToGo,
    hoursText,
    limitShare,
    openBefore,
    parseCountdowns,
    parseHourLimit,
    parseSavings,
    parseTasks,
    parseWage,
    removeTask,
    rollIndex,
    savedShare,
    shiftDate,
    tasksJson,
    toggleTask,
    untilText,
    upcoming,
    type TaskLists,
  } from "./cards.ts";
  import { weekSentences } from "./overview.ts";
  import { countdown, findExams, periodLabel, periodSentence, type ExamPeriod } from "./exams.ts";
  import {
    badge,
    boarding,
    clock as hhmm,
    duration,
    firstRide,
    heading,
    joinTrips,
    leavesIn,
    shortTrack,
    trackLabel,
    parseTravel,
    rideName,
    rides,
    shownIndex,
    SOURCES_URL,
    timeline,
    transfersText,
    travelJson,
    tripKey,
    type Shown,
    type TravelView,
  } from "./travel.ts";
  import type { SetupKind } from "./CardSetupDialog.svelte";
  import { FAST, MEDIUM, drop, ms, pop, reduced } from "./motion.ts";
  import { tick, untrack } from "svelte";
  import type {
    CardDataName,
    CardFeedView,
    ColorName,
    DatedItem,
    FeedKind,
    Link,
    NewsFeed,
    StartCardId,
    StartExtras,
    Template,
    WeekItem,
    WeekView,
  } from "./types.ts";

  // Start (v7): een begroeting met wat er nu komt, een zoekbalk die ook de agenda en de
  // acties vindt (Ctrl K), en kaarten op een vrij raster.
  // Achter het potloodje zit de bewerkmodus: slepen, groter of kleiner trekken, stijl en
  // kleur kiezen, weghalen en kaarten toevoegen.
  let {
    cards,
    links,
    weeks,
    now,
    photoUrl,
    news,
    extras,
    cardFeeds,
    travelView,
    ontravellater,
    ontravelswap,
    rollUrls,
    ready,
    onscreen,
    modalOpen,
    connected,
    searchRequest,
    templates,
    onaction,
    onquickadd,
    onconnect,
    onsave,
    onopen,
    onlink,
    onselect,
    onphoto,
    onnews,
    onread,
    oncarddata,
    oncountdown,
    period,
    examWeeks,
    onexams,
    onstudy,
    onsetup,
    onfeeddelete,
    onrollwant,
    onrolladd,
    onrollremove,
  }: {
    /** Home is de plek die je nu ziet. De pagina blijft bestaan als je naar de Agenda gaat. */
    onscreen: boolean;
    /** Bewaarde kaarten met hun plek, grootte en stijl. */
    cards: StartCard[];
    links: Link[];
    /** Deze week en volgende week, voor de kaarten Canvas en Outlook. */
    weeks: WeekView[];
    now: Date;
    photoUrl: string | null;
    /** Het bewaarde nieuws. Null zolang het nog niet geladen is. */
    news: NewsFeed | null;
    /** Gegevens van de kaarten Aftellen, Kladblok, Werkuren, Taken en Fotorol. Null zolang ze laden. */
    extras: StartExtras | null;
    /** De eigen feeds, ook die zonder kaart. Null zolang ze laden. */
    cardFeeds: CardFeedView[] | null;
    /** De geladen reizen voor de kaart Openbaar vervoer, of null als er nog niets gevraagd is. */
    travelView: TravelView | null;
    /** Laadt latere reizen. Geeft een foutzin, of null als het lukte. */
    ontravellater: () => Promise<string | null>;
    /** Dezelfde reis terug: van en naar wisselen. */
    ontravelswap: () => void;
    /** Geladen foto's van de fotorol, per nummer. */
    rollUrls: Record<number, string>;
    /** De indeling is geladen. Daarvoor tonen we geen "Start is leeg". */
    ready: boolean;
    /** Er staat een venster of popover open: Escape is dan voor dat venster. */
    modalOpen: boolean;
    /** Welke soorten agenda gekoppeld zijn. Null zolang we dat nog niet weten. */
    connected: FeedKind[] | null;
    /** Telt op bij Ctrl K: de zoekbalk krijgt dan de focus. */
    searchRequest: number;
    /** Sjablonen, zodat "werk za 9-17" in de zoekbalk het sjabloon Werk vindt. */
    templates: Template[];
    /** Een actie uit de zoekbalk die de pagina moet uitvoeren (bv. "Nieuwe activiteit"). */
    onaction: (id: ActionId) => void;
    /** Snel toevoegen vanuit de zoekbalk ("training morgen 19u"). */
    onquickadd: (quick: QuickAdd) => void;
    /** Opent de gids om een agenda van die soort te koppelen. */
    onconnect: (kind: FeedKind) => void;
    onsave: (cards: StartCard[]) => void;
    onopen: (link: Link) => void;
    /** Venster om een link toe te voegen (null) of aan te passen. */
    onlink: (link: Link | null, group?: string) => void;
    onselect: (item: WeekItem, date: string, element: HTMLElement) => void;
    /** Naar Instellingen > Weergave om een foto te kiezen. */
    onphoto: () => void;
    /** Venster om onderwerpen en bronnen voor het nieuws te kiezen. */
    onnews: () => void;
    /** Opent een nieuwsstuk in de browser. */
    onread: (url: string) => void;
    /** Bewaart de tekst van een kaart ("notes", "hours", "todo"). */
    oncarddata: (name: CardDataName, data: string) => void;
    /** Venster om de dagen van de kaart Aftellen te kiezen. */
    oncountdown: () => void;
    /** De examenperiode, of null als er geen ingesteld is. */
    period: ExamPeriod | null;
    /** De weken van nu tot het einde van de periode. Leeg zolang ze laden of als geen kaart ze vraagt. */
    examWeeks: WeekView[];
    /** Venster om de examenperiode te kiezen. */
    onexams: () => void;
    /** Venster met voorstellen voor studieblokken. */
    onstudy: () => void;
    /** Venster om de kaart Openbaar vervoer of Spaardoel in te stellen, of een nieuwe feed. */
    onsetup: (kind: SetupKind) => void;
    /** Haalt een eigen feed helemaal weg, met zijn kaart. */
    onfeeddelete: (id: number) => void;
    /** De fotorol wil deze foto tonen: de pagina laadt haar. */
    onrollwant: (id: number) => void;
    onrolladd: (files: File[]) => void;
    onrollremove: (id: number) => void;
  } = $props();

  const visible = $derived(cleanLayout(cards, links, cardFeeds?.map((feed) => feed.id) ?? null));

  // Tijd tussen twee kaarten bij het binnenkomen. Kort, zodat ook twaalf kaarten vlot klaar zijn.
  const STAGGER_MS = 30;

  function introDelay(index: number): number {
    return firstLoad ? index * STAGGER_MS : 0;
  }

  // Zodra de eerste kaarten er staan is het opstarten voorbij: een kaart die je later
  // toevoegt komt meteen, zonder wachttijd.
  $effect(() => {
    if (visible.length > 0 && firstLoad) setTimeout(() => (firstLoad = false), 0);
  });
  const today = $derived(dateText(now));

  const greeting = $derived.by(() => {
    const hour = now.getHours();
    if (hour < 6) return "Goedenacht";
    if (hour < 12) return "Goedemorgen";
    if (hour < 18) return "Goedemiddag";
    return "Goedenavond";
  });

  // ---- Kaarten met agenda ----
  // Zoveel regels passen er in een kaart van h rijen hoog. Is er meer, dan staat onderaan
  // "en nog 2", zodat er nooit een halve regel te zien is. De getallen zijn de hoogte van
  // een kaart zonder rand en titel (104 per rij, min 60) gedeeld door de hoogte van een regel.
  function deadlineRoom(h: number): number {
    return Math.max(1, Math.floor((104 * h - 78) / 42));
  }

  function lessonRoom(h: number): number {
    return Math.max(2, Math.floor((104 * h - 60) / 21));
  }

  const allDeadlines = $derived<DatedItem[]>(
    weeks
      .flatMap((week) => week.days)
      .filter((day) => day.date >= today)
      .flatMap((day) => day.top.filter((item) => item.is_deadline).map((item) => ({ date: day.date, item }))),
  );

  // Zonder gekoppelde agenda zou "Niets in te leveren" een geruststelling zijn die niet klopt.
  function missing(kind: FeedKind): boolean {
    return connected !== null && !connected.includes(kind);
  }

  const nowMinute = $derived(now.getHours() * 60 + now.getMinutes());

  // Alles van vandaag dat nog niet voorbij is: lessen, je shift, je training. Anders staat de
  // kaart 's avonds vol oude lessen en mis je wat niet uit Outlook komt.
  const allLessons = $derived(todayItems(weeks, today, nowMinute));

  /** De lessen die in een kaart van h rijen passen. Is er meer, dan maakt de laatste plaats voor "en nog". */
  function lessonsFor(h: number): WeekItem[] {
    const room = lessonRoom(h);
    return allLessons.length <= room ? allLessons : allLessons.slice(0, room - 1);
  }

  // De regel onder de begroeting. Verandert alleen als de minuut of de agenda verandert.
  const next = $derived(nextUp(weeks, today, nowMinute));

  const clock = $derived(`${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`);

  // ---- Zoeken ----
  let query = $state("");
  // De resultaten gaan dicht bij een klik ernaast, maar wat je typte blijft staan.
  let searchOpen = $state(false);
  let searchInput = $state<HTMLInputElement>();
  // Het resultaat dat Enter uitvoert. Pijltjes verplaatsen het.
  let active = $state(0);
  // Een zin als "werk za 9-17" is ook een activiteit om toe te voegen. Dat staat dan bovenaan,
  // maar de gewone resultaten blijven eronder: wie iets zocht, vindt het nog.
  type Hit = SearchHit | { type: "quick"; key: string; quick: QuickAdd };
  const quick = $derived(parseQuickAdd(query, today, templates));
  const hits = $derived<Hit[]>([
    ...(quick ? [{ type: "quick" as const, key: "quick", quick }] : []),
    ...searchStart(query, links, weeks, today),
  ]);

  const GROUP_TITLES: Record<Hit["type"], string> = { quick: "Toevoegen", link: "Links", item: "Agenda", action: "Acties" };

  // Niets gevonden is een doodlopend straatje voor wie een zin typt zoals op de gsm ("verwijder
  // training", "wat heb ik morgen"). Dan zegt de regel wat hier wel kan.
  const emptyNote = $derived.by(() => {
    if (isChange(query)) return "Aanpassen of verwijderen doe je in de Agenda: klik daar op het blok.";
    if (isQuestion(query, today)) return "Zoek op een woord, bv. training. Iets toevoegen kan ook: tandarts morgen 15u.";
    return "Niets gevonden.";
  });

  // Ctrl K (in +page.svelte) telt searchRequest op. Bij het openen van Start telt de stand
  // van dat moment niet mee, anders kreeg de balk de focus bij elke wissel naar Start.
  let seenRequest = untrack(() => searchRequest);
  $effect(() => {
    if (searchRequest === seenRequest) return;
    seenRequest = searchRequest;
    editing = false;
    searchOpen = true;
    searchInput?.focus();
    searchInput?.select();
  });

  function closeSearch() {
    query = "";
    searchOpen = false;
    active = 0;
  }

  function run(hit: Hit) {
    // Er ontbreekt nog iets (bv. tegen wie de match is): de regel zegt wat, de balk blijft open.
    if (hit.type === "quick" && hit.quick.problem) return;
    // De popover van een agenda-item hangt aan de zoekbalk: het resultaat zelf verdwijnt.
    const anchor = searchInput?.closest<HTMLElement>(".search") ?? searchInput;
    closeSearch();
    searchInput?.blur();
    if (hit.type === "quick") onquickadd(hit.quick);
    else if (hit.type === "link") onopen(hit.link);
    else if (hit.type === "item" && anchor) onselect(hit.item, hit.date, anchor);
    else if (hit.type === "action" && hit.action.id === "edit") startEditing();
    else if (hit.type === "action") onaction(hit.action.id);
  }

  function searchKey(event: KeyboardEvent) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const step = event.key === "ArrowDown" ? 1 : -1;
      active = (active + step + hits.length) % Math.max(hits.length, 1);
      event.preventDefault();
    } else if (event.key === "Enter" && hits[active]) {
      run(hits[active]);
    } else if (event.key === "Escape") {
      closeSearch();
      searchInput?.blur();
    }
  }

  // Je gaat naar een andere plek: de pagina blijft bestaan, dus ruimen we zelf op.
  // Anders stond Home bij terugkomen nog in de bewerkmodus of met een open menu.
  $effect(() => {
    if (onscreen) return;
    untrack(() => {
      if (gesture || pan) cancelGesture();
      if (editing) stopEditing();
      searchOpen = false;
      // Wie terugkomt, staat weer op vandaag en op deze week.
      taskStep = 0;
      busyNext = false;
      // En op de eerstvolgende reis.
      shownTrip = null;
      laterProblem = null;
    });
  });

  // Klik naast het menu of de zoekresultaten: dicht, zoals elk menu.
  function closeOnOutside(event: PointerEvent) {
    if (!onscreen) return;
    const target = event.target as HTMLElement;
    if (adding && !target.closest(".add-wrap")) {
      adding = false;
      pickingGroup = false;
      pickingFeed = false;
    }
    if (searchOpen && !target.closest(".search-wrap")) searchOpen = false;
    // Klik naast de kaarten: geen kaart meer gekozen.
    if (editing && !target.closest("[data-card], .dock, .hero")) selected = null;
  }

  // Escape sluit eerst het menu en pas daarna de bewerkmodus.
  function escapeKey(event: KeyboardEvent) {
    if (!onscreen) return;
    // Ctrl Z zet een weggehaalde kaart terug, zolang de melding er staat.
    if (event.key === "z" && (event.ctrlKey || event.metaKey) && undo && !modalOpen) {
      undoRemove();
      event.preventDefault();
      return;
    }
    if (event.key !== "Escape" || !editing || modalOpen) return;
    if (adding) {
      adding = false;
      pickingGroup = false;
      pickingFeed = false;
    } else if (gesture || pan) {
      cancelGesture();
    } else if (selected) {
      selected = null;
    } else {
      stopEditing();
    }
  }

  // ---- Raster ----
  // Vakjes van een vaste maat: een breder venster krijgt meer kolommen, geen bredere kaarten.
  const GAP = 12;
  const ROW = 92;
  const MIN_CELL = 64;
  let gridEl = $state<HTMLElement>();
  let scroller = $state<HTMLElement>();
  let cols = $state(BASE_COLS);

  // Meet de breedte alleen als ze verandert (geen timer). De eerste meting komt voor het
  // eerste beeld, dus de kaarten springen niet.
  $effect(() => {
    if (!gridEl) return;
    const observer = new ResizeObserver(([entry]) => {
      // Verborgen (je bent op een andere plek): de breedte is dan 0 en zegt niets.
      if (entry.contentRect.width === 0) return;
      cols = Math.max(4, Math.floor((entry.contentRect.width + GAP) / (MIN_CELL + GAP)));
    });
    observer.observe(gridEl);
    return () => observer.disconnect();
  });

  // In een smal venster schuiven kaarten die niet passen op. Wat je dan verplaatst, bewaren we
  // zoals je het ziet.
  const fitted = $derived(fitColumns(visible, cols));

  /** Breedte en hoogte van een vakje met zijn tussenruimte, in pixels. */
  function pitch() {
    return { x: ((gridEl?.clientWidth ?? 0) + GAP) / cols, y: ROW + GAP };
  }

  function place(box: Box): string {
    return `grid-column: ${box.x + 1} / span ${box.w}; grid-row: ${box.y + 1} / span ${box.h}`;
  }

  // ---- Bewerkmodus ----
  let editing = $state(false);
  let adding = $state(false);
  let pickingGroup = $state(false);
  let pickingFeed = $state(false);
  // De kaart waarvoor de balk onderaan stijl en kleur toont.
  let selected = $state<StartCardId | null>(null);
  const selectedCard = $derived(editing ? (fitted.find((card) => card.id === selected) ?? null) : null);

  // Er is meteen een kaart gekozen. Zo staat de balk onderaan er al helemaal als je iets
  // oppakt: wat pas tijdens het slepen verschijnt, moet de WebView dan nog opbouwen en dat
  // gaf een hapering bij de eerste sleep (gemeten in de geinstalleerde app). De foto slaan
  // we over: die heeft geen stijl of kleur, dus dan zou de balk bijna leeg zijn.
  function startEditing() {
    editing = true;
    const ordered = inReadingOrder(fitted);
    selected = (ordered.find((card) => cardKind(card.id) !== "photo") ?? ordered[0])?.id ?? null;
    clearTextSelection();
  }

  // Staat er tekst geselecteerd, dan begint de WebView bij het slepen zijn eigen tekst-sleep
  // en breekt hij de onze af (pointercancel). Daarom halen we een selectie altijd eerst weg.
  function clearTextSelection() {
    getSelection()?.removeAllRanges();
  }

  function stopEditing() {
    editing = false;
    adding = false;
    pickingGroup = false;
    pickingFeed = false;
    selected = null;
    // De kaarten in leesvolgorde bewaren, zodat Tab ze in die volgorde afloopt.
    const ordered = inReadingOrder(fitted);
    if (fitted === visible && ordered.some((card, index) => card.id !== fitted[index].id)) onsave(ordered);
  }

  // ---- Schuiven van de andere kaarten ----
  // Een kaart die van plek verandert glijdt erheen: we onthouden waar ze stond, laten de
  // indeling veranderen en spelen het verschil af als een transform (alleen transform, dus
  // de browser hoeft niets opnieuw te tekenen).
  const running = new Map<StartCardId, Animation>();

  function cardElements(): HTMLElement[] {
    return [...(gridEl?.querySelectorAll<HTMLElement>("[data-card]") ?? [])];
  }

  async function glide(change: () => void, skip?: StartCardId) {
    const before = new Map(cardElements().map((el) => [el.dataset.card as StartCardId, el.getBoundingClientRect()]));
    change();
    await tick();
    if (reduced()) return;
    for (const el of cardElements()) {
      const id = el.dataset.card as StartCardId;
      const old = before.get(id);
      if (id === skip || !old) continue;
      // Een glijbeweging die nog loopt stopt hier: de nieuwe vertrekt van waar de kaart nu is.
      running.get(id)?.cancel();
      const now = el.getBoundingClientRect();
      const dx = old.left - now.left;
      const dy = old.top - now.top;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      const animation = el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
        duration: MEDIUM,
        easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
      });
      running.set(id, animation);
      animation.finished.then(() => running.delete(id)).catch(() => {});
    }
  }

  // ---- Slepen en groter trekken ----
  // Met pointer events, niet met HTML drag and drop: dat start niet in de WebView van Windows.
  const DRAG_THRESHOLD = 5;
  // Bengelen: de kaart hangt aan het punt waar je ze vastpakt, als een slinger met een veer.
  // Hoe sneller je opzij beweegt, hoe schuiner ze hangt. Stop je, dan schommelt ze uit.
  const MAX_TILT = 13;
  const TILT_PER_SPEED = 0.011;
  const STIFFNESS = 150;
  const DAMPING = 10;
  const LIFT_SCALE = 1.03;
  const EDGE = 44;

  type Gesture = {
    type: "move" | "size";
    id: StartCardId;
    el: HTMLElement;
    /** De indeling bij het begin. Elke stap rekent opnieuw vanaf hier, zo keren de buren
     *  terug naar hun plek als je verder schuift. */
    base: StartCard[];
    origin: StartCard;
    startX: number;
    startY: number;
    scrollStart: number;
  };

  // Waar de muis neerging. Pas na een paar pixels is het slepen, anders is het een klik.
  let press: { id: StartCardId; el: HTMLElement; x: number; y: number } | null = null;
  let gesture = $state.raw<Gesture | null>(null);
  // De indeling terwijl je sleept of trekt. Pas bij loslaten bewaren we ze.
  let live = $state.raw<StartCard[] | null>(null);
  // De kaart die na het loslaten nog naar haar plek vliegt: ze blijft zolang bovenop liggen.
  let landing = $state<StartCardId | null>(null);
  // Na het slepen volgt nog een klik op wat onder de muis ligt. Die mag niets doen.
  let justDragged = false;

  const shown = $derived(live ?? fitted);
  const moving = $derived(gesture?.type === "move" ? gesture : null);

  // Voor de slinger. Gewone variabelen: ze veranderen elk beeldje en horen niet in de pagina.
  let pointerX = 0;
  let pointerY = 0;
  let lastX = 0;
  let lastTime = 0;
  let velocity = 0;
  let angle = 0;
  let spin = 0;
  let frame = 0;

  function scrolled(g: Gesture): number {
    return (scroller?.scrollTop ?? 0) - g.scrollStart;
  }

  function pointerDown(event: PointerEvent, id: StartCardId) {
    if (!editing || event.button !== 0 || gesture) return;
    if ((event.target as HTMLElement).closest(".remove, .grip, .pan")) return;
    clearTextSelection();
    press = { id, el: event.currentTarget as HTMLElement, x: event.clientX, y: event.clientY };
  }

  function startMove(card: StartCard) {
    if (!press) return;
    const { el, x, y } = press;
    const box = el.getBoundingClientRect();
    // Het punt onder de muis wordt het scharnier.
    el.style.transformOrigin = `${x - box.left}px ${y - box.top}px`;
    gesture = { type: "move", id: card.id, el, base: fitted, origin: card, startX: x, startY: y, scrollStart: scroller?.scrollTop ?? 0 };
    live = fitted;
    selected = card.id;
    velocity = angle = spin = 0;
    lastX = x;
    lastTime = performance.now();
  }

  function sizeDown(event: PointerEvent, card: StartCard) {
    if (event.button !== 0 || gesture) return;
    event.preventDefault();
    const el = (event.currentTarget as HTMLElement).closest<HTMLElement>("[data-card]");
    if (!el) return;
    gesture = { type: "size", id: card.id, el, base: fitted, origin: card, startX: event.clientX, startY: event.clientY, scrollStart: scroller?.scrollTop ?? 0 };
    live = fitted;
    selected = card.id;
  }

  function sameBox(a: Box | undefined, b: Box | undefined): boolean {
    return !!a && !!b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
  }

  /** Rekent uit waar de kaart nu zou landen (of hoe groot ze wordt) en schuift de rest opzij. */
  function retarget(g: Gesture) {
    const size = pitch();
    const dx = pointerX - g.startX;
    const dy = pointerY - g.startY + scrolled(g);
    let next: StartCard[];
    if (g.type === "move") {
      const x = Math.round(g.origin.x + dx / size.x);
      const y = Math.round(g.origin.y + dy / size.y);
      next = moveCard(g.base, g.id, x, y, cols);
    } else {
      const wanted = clampSize(g.id, g.origin.w + Math.round(dx / size.x), g.origin.h + Math.round(dy / size.y));
      next = resizeCard(g.base, g.id, wanted.w, wanted.h, cols);
    }
    const find = (cards: StartCard[] | null) => cards?.find((card) => card.id === g.id);
    if (sameBox(find(next), find(live))) return;
    glide(() => (live = next), g.id);
  }

  function pointerMove(event: PointerEvent) {
    pointerX = event.clientX;
    pointerY = event.clientY;
    if (pan) {
      panMove(event, pan);
      return;
    }
    if (!gesture && press) {
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_THRESHOLD) return;
      const card = fitted.find((entry) => entry.id === press?.id);
      if (card) startMove(card);
    }
    if (!gesture) return;
    retarget(gesture);
    if (gesture.type === "move" && !frame) frame = requestAnimationFrame(swing);
  }

  /** Een beeldje van de slinger. Loopt alleen terwijl je een kaart vasthebt en ze nog beweegt. */
  function swing(time: number) {
    frame = 0;
    const g = gesture;
    if (!g || g.type !== "move") return;
    const dt = Math.min(Math.max((time - lastTime) / 1000, 0.001), 0.05);
    velocity += ((pointerX - lastX) / dt - velocity) * 0.3;
    lastX = pointerX;
    lastTime = time;

    const target = reduced() ? 0 : Math.max(-MAX_TILT, Math.min(MAX_TILT, velocity * TILT_PER_SPEED));
    spin += (-STIFFNESS * (angle - target) - DAMPING * spin) * dt;
    angle = reduced() ? 0 : angle + spin * dt;

    // Aan de rand van het venster schuift de pagina mee, zodat je ook verder kan neerzetten.
    const view = scroller?.getBoundingClientRect();
    const edge = !view ? 0 : pointerY > view.bottom - EDGE ? 1 : pointerY < view.top + EDGE ? -1 : 0;
    if (edge && scroller) {
      const before = scroller.scrollTop;
      scroller.scrollTop += edge * 9;
      if (scroller.scrollTop !== before) retarget(g);
    }

    const dx = pointerX - g.startX;
    const dy = pointerY - g.startY + scrolled(g);
    g.el.style.transform = `translate(${dx}px, ${dy}px) rotate(${angle.toFixed(2)}deg) scale(${LIFT_SCALE})`;

    const swinging = Math.abs(angle) > 0.05 || Math.abs(spin) > 0.5 || Math.abs(velocity) > 2;
    if (swinging || edge) frame = requestAnimationFrame(swing);
  }

  function endGesture(): Gesture | null {
    const g = gesture;
    cancelAnimationFrame(frame);
    frame = 0;
    press = null;
    return g;
  }

  /** De kaart vliegt van waar ze hangt naar haar vakje en veert daar even na. */
  function land(g: Gesture, from: string) {
    const { el, id } = g;
    el.style.transform = "";
    landing = id;
    const flight = el.animate([{ transform: from }, { transform: "translate(0px, 0px) rotate(0deg) scale(1)" }], {
      duration: ms(280),
      easing: "cubic-bezier(0.2, 1.35, 0.4, 1)",
    });
    const done = () => {
      el.style.transformOrigin = "";
      if (landing === id) landing = null;
    };
    flight.finished.then(done).catch(done);
  }

  async function pointerUp() {
    if (pan) {
      panUp(pan);
      return;
    }
    const g = endGesture();
    if (!g) return;
    const final = trimRows(live ?? g.base);
    justDragged = true;
    // Volgt er geen klik, dan mag de volgende klik gewoon weer werken.
    setTimeout(() => (justDragged = false), 0);

    const end = final.find((card) => card.id === g.id) ?? g.origin;
    const size = pitch();
    const dx = pointerX - g.startX + (g.origin.x - end.x) * size.x;
    const dy = pointerY - g.startY + scrolled(g) + (g.origin.y - end.y) * size.y;
    const from = `translate(${dx}px, ${dy}px) rotate(${angle.toFixed(2)}deg) scale(${LIFT_SCALE})`;

    await glide(() => {
      gesture = null;
      live = null;
      onsave(final);
    }, g.id);
    if (g.type === "move") land(g, from);
  }

  /** Escape tijdens het slepen: alles terug zoals het stond. */
  function cancelGesture() {
    cancelPan();
    const g = endGesture();
    if (!g) return;
    const dx = pointerX - g.startX;
    const dy = pointerY - g.startY + scrolled(g);
    const from = `translate(${dx}px, ${dy}px) rotate(${angle.toFixed(2)}deg) scale(${LIFT_SCALE})`;
    glide(() => {
      gesture = null;
      live = null;
    }, g.id).then(() => {
      if (g.type === "move") land(g, from);
    });
  }

  function swallowClick(event: MouseEvent) {
    if (!justDragged) return;
    event.stopPropagation();
    event.preventDefault();
    justDragged = false;
  }

  // ---- De foto in de fotokaart verschuiven ----
  // De foto vult haar kaart, dus aan een kant steekt ze uit. Met het handvat in het midden
  // sleep je het stuk dat je wil zien in beeld. Bewaard bij de kaart als punt in procent (focus).
  type Pan = {
    id: StartCardId;
    el: HTMLElement;
    x: number;
    y: number;
    from: [number, number];
    now: [number, number];
    /** Hoeveel pixels de foto breder en hoger is dan het vak. */
    over: [number, number];
  };
  let pan: Pan | null = null;
  let photoSize = $state.raw<{ w: number; h: number } | null>(null);

  // De maat van de foto meten we als de bewerkmodus opengaat, niet pas bij het vastpakken.
  $effect(() => {
    if (!editing || !photoUrl) return;
    const image = new Image();
    image.onload = () => (photoSize = { w: image.naturalWidth, h: image.naturalHeight });
    image.src = photoUrl;
  });

  function focusOf(card: StartCard): [number, number] {
    return card.focus ?? [50, 50];
  }

  function panDown(event: PointerEvent, card: StartCard) {
    if (event.button !== 0 || gesture || !photoSize) return;
    const el = (event.currentTarget as HTMLElement).closest("[data-card]")?.querySelector<HTMLElement>(".photo");
    if (!el) return;
    event.preventDefault();
    clearTextSelection();
    const box = el.getBoundingClientRect();
    const scale = Math.max(box.width / photoSize.w, box.height / photoSize.h);
    const from = focusOf(card);
    const over: [number, number] = [photoSize.w * scale - box.width, photoSize.h * scale - box.height];
    pan = { id: card.id, el, x: event.clientX, y: event.clientY, from, now: from, over };
    selected = card.id;
  }

  /** Het nieuwe punt op een as. Waar de foto niet uitsteekt, valt er niets te schuiven. */
  function panAxis(from: number, moved: number, over: number): number {
    if (over < 1) return from;
    return Math.max(0, Math.min(100, from - (moved / over) * 100));
  }

  function panMove(event: PointerEvent, p: Pan) {
    p.now = [panAxis(p.from[0], event.clientX - p.x, p.over[0]), panAxis(p.from[1], event.clientY - p.y, p.over[1])];
    // Rechtstreeks op het element: zo hoeft de pagina niet bij elke beweging opnieuw te rekenen.
    p.el.style.backgroundPosition = `${p.now[0].toFixed(1)}% ${p.now[1].toFixed(1)}%`;
  }

  function panUp(p: Pan) {
    pan = null;
    const focus: [number, number] = [Math.round(p.now[0]), Math.round(p.now[1])];
    p.el.style.backgroundPosition = `${focus[0]}% ${focus[1]}%`;
    if (focus[0] === p.from[0] && focus[1] === p.from[1]) return;
    onsave(fitted.map((card) => (card.id === p.id ? { ...card, focus } : card)));
  }

  function cancelPan() {
    if (!pan) return;
    pan.el.style.backgroundPosition = `${pan.from[0]}% ${pan.from[1]}%`;
    pan = null;
  }

  // Ook zonder muis: pijltjes verplaatsen de kaart met de focus een vakje, Shift met een
  // pijltje maakt ze groter of kleiner, Delete haalt ze weg.
  const STEPS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

  function cardKey(event: KeyboardEvent, card: StartCard) {
    if (!editing || event.target !== event.currentTarget) return;
    const step = STEPS[event.key];
    if (step && event.shiftKey) {
      const wanted = clampSize(card.id, card.w + step[0], card.h + step[1]);
      const next = trimRows(resizeCard(fitted, card.id, wanted.w, wanted.h, cols));
      selected = card.id;
      glide(() => onsave(next), card.id);
    } else if (step) {
      const next = trimRows(moveCard(fitted, card.id, card.x + step[0], card.y + step[1], cols));
      selected = card.id;
      glide(() => onsave(next));
    } else if (event.key === "Delete" || event.key === "Backspace") {
      remove(card.id);
    } else if (event.key === "Enter" || event.key === " ") {
      selected = card.id;
    } else {
      return;
    }
    event.preventDefault();
  }

  // ---- Nieuws ----
  // Het uitgelichte stuk wisselt vanzelf om de twee uur (zie news.ts). Met het pijltje
  // blader je zelf verder: dat telt hier op tot je Start verlaat.
  let newsStep = $state(0);
  // Een beeld dat niet laadt (weggehaald, geblokkeerd): dan toont de kaart de letter van de bron.
  let brokenImages = $state<Record<string, true>>({});

  /** Het beeld naast de tekst in plaats van erboven: bij een lage of een heel brede kaart. */
  function newsSide(card: StartCard): boolean {
    return card.h <= 2 || card.w >= 7;
  }

  /** Hoeveel korte berichten er onder het uitgelichte stuk passen. */
  function newsRoom(card: StartCard): number {
    const room = newsSide(card) ? card.h - 2 : (card.h - 3) * 2;
    return Math.max(0, Math.min(room, 3));
  }

  // ---- Kleine kaarten: Drukte, Aftellen, Werkuren, Kladblok, Fotorol ----
  // De kaart Drukte toont deze week, of met het pijltje al de volgende.
  let busyNext = $state(false);
  const days = $derived(busyDays(weeks[busyNext ? 1 : 0]));
  const countdowns = $derived(upcoming(parseCountdowns(extras?.countdown ?? null), today));
  const hourLimit = $derived(parseHourLimit(extras?.hours ?? null));

  function weekdayName(date: string): string {
    return parseDate(date).toLocaleDateString("nl-BE", { weekday: "long" });
  }

  /** "ma 14 dec": zonder jaar, de kaart is smal. */
  function dayMonth(date: string): string {
    return parseDate(date).toLocaleDateString("nl-BE", { weekday: "short", day: "numeric", month: "short" });
  }

  /** Dezelfde uitleg als de balken, voor wie ze niet ziet. */
  function busySummary(): string {
    return days.map((day) => `${weekdayName(day.date)} ${hoursText(day.minutes)}`).join(", ");
  }

  const wage = $derived(parseWage(extras?.hours ?? null));

  function saveHourLimit(event: Event) {
    const hoursTyped = Number((event.currentTarget as HTMLInputElement).value);
    // Leeg of 0: de gebruiker wil geen limiet zien.
    oncarddata("hours", hoursData(hoursTyped > 0 ? Math.round(hoursTyped) : null, wage));
  }

  function saveWage(event: Event) {
    const typed = Number((event.currentTarget as HTMLInputElement).value);
    // Leeg of 0: geen schatting van wat je verdient.
    oncarddata("hours", hoursData(hourLimit, typed > 0 ? typed : null));
  }

  // Takenlijst: een lijst per dag. Met de pijltjes ga je naar gisteren (afvinken, aanvullen)
  // of naar morgen (klaarzetten). Wie Home verlaat en terugkomt, staat weer op vandaag.
  const taskLists = $derived(parseTasks(extras?.todo ?? null));
  let taskStep = $state(0);
  let taskDraft = $state("");
  const taskDate = $derived(shiftDate(today, taskStep));
  const tasks = $derived(taskLists[taskDate] ?? []);
  // Alleen op vandaag: wat er van een vorige dag nog openstaat.
  const leftOpen = $derived(taskStep === 0 ? openBefore(taskLists, today) : null);

  function saveTasks(lists: TaskLists) {
    if (lists !== taskLists) oncarddata("todo", tasksJson(lists, today));
  }

  function taskKey(event: KeyboardEvent) {
    if (event.key !== "Enter" || taskDraft.trim() === "") return;
    saveTasks(addTask(taskLists, taskDate, taskDraft));
    taskDraft = "";
  }

  // Kladblok: de tekst leeft hier terwijl je typt. Bewaren gebeurt even nadat je stopt,
  // en zeker als je het vak verlaat of naar een andere plek gaat.
  const NOTES_SAVE_MS = 800;
  let notesText = $state("");
  let notesSaved = "";
  let notesLoaded = false;
  let notesTimer: ReturnType<typeof setTimeout> | undefined;

  $effect(() => {
    if (!extras || notesLoaded) return;
    notesLoaded = true;
    notesSaved = extras.notes ?? "";
    notesText = notesSaved;
  });

  function saveNotes() {
    clearTimeout(notesTimer);
    notesTimer = undefined;
    if (!notesLoaded || notesText === notesSaved) return;
    notesSaved = notesText;
    oncarddata("notes", notesText);
  }

  function notesTyped() {
    clearTimeout(notesTimer);
    notesTimer = setTimeout(saveNotes, NOTES_SAVE_MS);
  }

  // Wie van Start weggaat terwijl de klok nog loopt, verliest zijn laatste woorden niet.
  $effect(() => saveNotes);

  // Fotorol: elk kwartier de volgende foto, en met de pijltjes blader je zelf.
  let rollStep = $state(0);
  let rollInput = $state<HTMLInputElement | null>(null);
  const rollIds = $derived(extras?.roll ?? []);
  const rollId = $derived(rollIds.length > 0 ? rollIds[rollIndex(now, rollStep, rollIds.length)] : null);

  $effect(() => {
    if (rollId !== null && !rollUrls[rollId] && has("roll")) onrollwant(rollId);
  });

  function rollPicked(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const files = [...(input.files ?? [])];
    // Leegmaken, zodat dezelfde foto daarna opnieuw gekozen kan worden.
    input.value = "";
    if (files.length > 0) onrolladd(files);
  }

  // ---- Spaardoel, Je week, Openbaar vervoer en eigen feeds ----
  const savings = $derived(parseSavings(extras?.savings ?? null));
  const savingsHours = $derived(hoursToGo(savings, wage));
  // Examenperiode: de examens die nog komen en het aftellen. Zolang de weken van de periode nog
  // laden, zoeken we in deze en volgende week.
  const periodWeeks = $derived(examWeeks.length > 0 ? examWeeks : weeks);
  const exams = $derived(findExams(periodWeeks, period, today));
  const examCount = $derived(period ? countdown(period, exams, periodWeeks, today) : null);
  const sentences = $derived(
    weekSentences(weeks[0], today, extras?.work ?? null, weeks[0] ? periodSentence(period, exams, weeks[0].start, today) : null),
  );

  // Openbaar vervoer: de kaart toont een reis tegelijk, de eerstvolgende eerst, als een tijdlijn
  // van boven naar beneden. De pijlen gaan naar een latere of vroegere reis; aan het einde van
  // wat geladen is vraagt de pijl de volgende pagina.
  const travel = $derived(parseTravel(extras?.travel ?? null));
  const travelKey = $derived(travel ? travelJson(travel) : "");
  const trips = $derived(travelView && travelView.key === travelKey ? joinTrips(travelView.plans, now) : []);
  let shownTrip = $state<Shown>(null);
  let laterProblem = $state<string | null>(null);
  let loadingLater = $state(false);
  const tripIndex = $derived(shownIndex(trips, shownTrip));

  // Een andere reis (aangepast of omgekeerd): opnieuw bij de eerstvolgende beginnen.
  $effect(() => {
    void travelKey;
    untrack(() => {
      shownTrip = null;
      laterProblem = null;
    });
  });

  function showTrip(index: number) {
    laterProblem = null;
    shownTrip = index > 0 && trips[index] ? { key: tripKey(trips[index]), index } : null;
  }

  async function laterTrip() {
    const next = tripIndex + 1;
    if (next >= trips.length) {
      if (loadingLater) return;
      loadingLater = true;
      const problem = await ontravellater();
      loadingLater = false;
      if (next >= trips.length) {
        laterProblem = problem ?? "Geen latere reizen gevonden.";
        return;
      }
    }
    showTrip(next);
  }

  function findFeed(id: StartCardId): CardFeedView | undefined {
    return cardFeeds?.find((feed) => feed.id === feedId(id));
  }

  /** Feeds die bewaard zijn maar geen kaart hebben: die kan je terugzetten. */
  const feedsOff = $derived((cardFeeds ?? []).filter((feed) => !has(`feed:${feed.id}`)));

  /** Zoveel titels passen in een feedkaart van die hoogte. */
  function feedRoom(card: StartCard): number {
    return Math.max(1, card.h * 2 - 1);
  }

  // ---- Weghalen en terugzetten ----
  // De indeling van voor het weghalen. Zes seconden lang kan je ze terugzetten.
  const UNDO_MS = 6000;
  let undo = $state<StartCard[] | null>(null);
  let undoTimer: ReturnType<typeof setTimeout> | undefined;

  function remove(id: StartCardId) {
    undo = fitted;
    clearTimeout(undoTimer);
    undoTimer = setTimeout(() => (undo = null), UNDO_MS);
    if (selected === id) selected = null;
    const rest = trimRows(fitted.filter((card) => card.id !== id));
    glide(() => onsave(rest));
  }

  function undoRemove() {
    if (!undo) return;
    clearTimeout(undoTimer);
    onsave(undo);
    undo = null;
  }

  // De pagina verlaten terwijl de melding er staat of je een kaart vasthebt: niets mag blijven lopen.
  $effect(() => () => {
    clearTimeout(undoTimer);
    cancelAnimationFrame(frame);
  });

  function add(id: StartCardId) {
    onsave(addCard(fitted, id, cols));
    adding = false;
    pickingGroup = false;
    pickingFeed = false;
    selected = id;
  }

  function has(id: StartCardId): boolean {
    return visible.some((card) => card.id === id);
  }

  // ---- Stijl en kleur ----
  const STYLE_CHOICES: { style: CardStyle; label: string; hint: string }[] = [
    { style: "glass", label: "Glas", hint: "Rustig, zonder kleur" },
    { style: "tint", label: "Tint", hint: "Een zachte tint van de kleur" },
    { style: "solid", label: "Vol", hint: "De volle kleur" },
  ];

  // De kleur van elk logo, een keer berekend per logo (zie tone.ts).
  let logoTones = $state<Record<number, { icon: string; color: string }>>({});

  $effect(() => {
    for (const { id, icon } of links) {
      if (!icon || untrack(() => logoTones[id]?.icon === icon)) continue;
      logoColor(icon).then((color) => {
        if (color) logoTones[id] = { icon, color };
      });
    }
  });

  /** De kleur van het logo van deze link, of zijn eigen kleur zolang er geen logo is. */
  function logoTone(link: Link | undefined): string {
    if (!link) return COLOR_HEX.blue;
    const tone = logoTones[link.id];
    return tone && tone.icon === link.icon ? tone.color : COLOR_HEX[link.color];
  }

  function toneOf(card: StartCard): string {
    const named = cardColor(card);
    return named ? COLOR_HEX[named] : logoTone(findLink(card.id));
  }

  function restyle(patch: { style?: CardStyle; color?: ColorName | null }) {
    onsave(
      fitted.map((card) => {
        if (card.id !== selected) return card;
        const next = { ...card };
        if (patch.style) next.style = patch.style;
        // Een kleur kiezen op een glazen kaart zou niets tonen: dan krijgt ze meteen een tint.
        if (patch.color !== undefined && cardStyle(card) === "glass") next.style = "tint";
        if (patch.color === null) delete next.color;
        else if (patch.color) next.color = patch.color;
        return next;
      }),
    );
  }

  const KIND_LABELS: Record<CardKind, string> = {
    canvas: "Canvas",
    outlook: "Vandaag",
    clock: "Klok",
    photo: "Foto",
    news: "Nieuws",
    busy: "Drukte",
    countdown: "Aftellen",
    hours: "Werkuren",
    notes: "Kladblok",
    todo: "Taken",
    roll: "Fotorol",
    savings: "Spaardoel",
    overview: "Je week",
    travel: "Openbaar vervoer",
    exams: "Examens",
    feed: "Feed",
    link: "Link",
    group: "Map",
  };

  function cardLabel(id: StartCardId): string {
    const kind = cardKind(id);
    if (kind === "link") return findLink(id)?.name ?? "Link";
    if (kind === "group") return groupName(id);
    if (kind === "feed") return findFeed(id)?.name ?? "Feed";
    return KIND_LABELS[kind];
  }

  /** Alleen de naam van de site, nooit de hele link: daar kan een sleutel in zitten. */
  function host(url: string): string {
    try {
      return new URL(url).host.replace(/^www\./, "");
    } catch {
      return "";
    }
  }

  // ---- Kaart toevoegen ----
  // In groepen, zodat je in een lange lijst snel vindt wat je zoekt. Een nieuwe kaart komt
  // in de groep waar ze bij hoort, en alleen als er geen past krijgt ze een eigen groep.
  type Choice = { kind: CardKind; label: string; hint: string; color: ColorName; icon: IconName };
  const CHOICE_GROUPS: { title: string; choices: Choice[] }[] = [
    {
      title: "Je dag",
      choices: [
        // De sleutel blijft "outlook" (bewaarde indelingen), maar de kaart toont alles van vandaag.
        { kind: "outlook", label: "Vandaag", hint: "Wat er vandaag nog komt", color: "blue", icon: "calendar" },
        { kind: "canvas", label: "Canvas", hint: "Wat je moet inleveren", color: kindInfo("canvas").color, icon: kindInfo("canvas").icon },
        { kind: "todo", label: "Taken", hint: "Een lijstje per dag", color: "green", icon: "checklist" },
        { kind: "busy", label: "Drukte", hint: "Hoe vol je week zit", color: "teal", icon: "bars" },
        { kind: "countdown", label: "Aftellen", hint: "Dagen tot een dag die je kiest", color: "purple", icon: "hourglass" },
        { kind: "exams", label: "Examens", hint: "Blok, aftellen en studieblokken", color: "purple", icon: "cap" },
        { kind: "overview", label: "Je week", hint: "Je week in drie zinnen", color: "indigo", icon: "summary" },
        { kind: "travel", label: "Openbaar vervoer", hint: "Bus en trein van hier naar daar", color: "blue", icon: "route" },
        { kind: "clock", label: "Klok", hint: "Uur en week", color: "indigo", icon: "clock" },
      ],
    },
    {
      title: "Werk en nieuws",
      choices: [
        { kind: "hours", label: "Werkuren", hint: "Uren en wat je verdient", color: "green", icon: "briefcase" },
        { kind: "notes", label: "Kladblok", hint: "Iets snel opschrijven", color: "brown", icon: "pencil" },
        { kind: "savings", label: "Spaardoel", hint: "Hoeveel uur nog werken", color: "green", icon: "coin" },
        { kind: "news", label: "Nieuws", hint: "Over wat jou interesseert", color: "orange", icon: "news" },
        { kind: "feed", label: "Feed", hint: "Een blog of club die je volgt", color: "orange", icon: "rss" },
      ],
    },
    {
      title: "Foto's",
      choices: [
        { kind: "photo", label: "Foto", hint: "Je achtergrond", color: "pink", icon: "image" },
        { kind: "roll", label: "Fotorol", hint: "Eigen foto's om de beurt", color: "pink", icon: "layers" },
      ],
    },
    {
      title: "Links",
      choices: [
        { kind: "link", label: "Link", hint: "Een site die je vaak opent", color: "blue", icon: "link" },
        { kind: "group", label: "Map", hint: "Een groep links", color: "orange", icon: "folder" },
      ],
    },
  ];

  const missingGroups = $derived(groupNames(links).filter((name) => !has(`group:${name}`)));

  function choose(kind: CardKind) {
    if (kind === "link") {
      adding = false;
      onlink(null);
    } else if (kind === "group") {
      pickingGroup = true;
    } else if (kind === "feed") {
      // Zonder bewaarde feeds meteen het venster voor een nieuwe, anders eerst de lijst.
      if (feedsOff.length === 0) newFeed();
      else pickingFeed = true;
    } else {
      add(kind);
    }
  }

  function newFeed() {
    adding = false;
    pickingFeed = false;
    onsetup("feed");
  }

  function chosen(kind: CardKind): boolean {
    return SINGLE_CARDS.includes(kind) && has(kind);
  }

  function findLink(id: StartCardId): Link | undefined {
    return links.find((link) => link.id === linkId(id));
  }

  function linksOf(id: StartCardId): Link[] {
    return links.filter((link) => link.group === groupName(id));
  }

  // In de bewerkmodus opent een klik op een link in een map het venster om hem aan te passen.
  function clickLink(link: Link) {
    if (editing) onlink(link);
    else onopen(link);
  }
</script>

<svelte:window
  onpointermove={pointerMove}
  onpointerup={pointerUp}
  onpointercancel={cancelGesture}
  onpointerdown={closeOnOutside}
  onkeydown={escapeKey}
/>

{#snippet tile(link: Link, size: number)}
  {#if link.icon}
    <span class="tile logo" style="--size: {size}px"><img src={link.icon} alt="" /></span>
  {:else}
    <span class="tile" data-color={link.color} style="--size: {size}px">{link.letter}</span>
  {/if}
{/snippet}

<!-- In de bewerkmodus mag de WebView nooit zelf iets gaan slepen (tekst, een logo, een link). -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="start" class:editing bind:this={scroller} ondragstart={(event) => editing && event.preventDefault()}>
  <header class="hero">
    <div class="hello">
      <h1>{greeting}</h1>
      <p class="date">
        <span class="day">{longDay(now)}</span>
        {#if next}
          <span class="dot" aria-hidden="true">·</span>
          <button class="next" onclick={(event) => onselect(next.item, next.date, event.currentTarget)}>
            <span class="lead">{next.lead}</span>
            <span class="next-title">{next.item.title}</span>
          </button>
        {/if}
      </p>
    </div>

    {#if editing}
      <p class="edit-hint">Sleep een kaart, trek aan haar hoek</p>
      <div class="add-wrap">
        <button class="btn" aria-expanded={adding} onclick={() => ((adding = !adding), (pickingGroup = false), (pickingFeed = false))}>
          <Icon name="plus" size={13} /> Kaart toevoegen
        </button>
        {#if adding}
          <div class="menu" class:wide={!pickingGroup && !pickingFeed} transition:drop>
            {#if pickingFeed}
              <button class="menu-back" onclick={() => (pickingFeed = false)}>
                <Icon name="chevronLeft" size={13} /> Kies een feed
              </button>
              {#each feedsOff as feed (feed.id)}
                <button class="choice" onclick={() => add(`feed:${feed.id}`)}>
                  <span class="choice-tile" data-color="orange"><Icon name="rss" size={14} /></span>
                  <span class="choice-text"><strong>{feed.name}</strong><span>{feed.host}</span></span>
                </button>
              {/each}
              <button class="choice" onclick={newFeed}>
                <span class="choice-tile" data-color="orange"><Icon name="plus" size={14} /></span>
                <span class="choice-text"><strong>Nieuwe feed</strong><span>Plak de link van een site</span></span>
              </button>
            {:else if pickingGroup}
              <button class="menu-back" onclick={() => (pickingGroup = false)}>
                <Icon name="chevronLeft" size={13} /> Kies een map
              </button>
              {#each missingGroups as name (name)}
                <button class="choice" onclick={() => add(`group:${name}`)}>
                  <span class="choice-tile" data-color="orange"><Icon name="folder" size={14} /></span>
                  <span class="choice-text"><strong>{name}</strong></span>
                </button>
              {:else}
                <p class="menu-note">Alle mappen staan er al. Een map ontstaat als je een link een map geeft.</p>
              {/each}
            {:else}
              {#each CHOICE_GROUPS as group (group.title)}
                <p class="group-title">{group.title}</p>
                <div class="choice-grid">
                  {#each group.choices as choice (choice.kind)}
                    {@const there = chosen(choice.kind)}
                    <button class="choice" class:there disabled={there} onclick={() => choose(choice.kind)}>
                      <span class="choice-tile" data-color={choice.color}><Icon name={choice.icon} size={16} /></span>
                      <span class="choice-text">
                        <strong>{choice.label}</strong>
                        <span>{there ? "Staat er al" : choice.hint}</span>
                      </span>
                      {#if there}<span class="choice-check"><Icon name="check" size={13} /></span>{/if}
                    </button>
                  {/each}
                </div>
              {/each}
            {/if}
          </div>
        {/if}
      </div>
      <button class="btn primary" onclick={stopEditing}>Klaar</button>
    {:else}
      <div class="search-wrap">
        <label class="search">
          <Icon name="search" size={14} />
          <input
            type="search"
            placeholder="Zoeken of toevoegen"
            bind:this={searchInput}
            bind:value={query}
            onkeydown={searchKey}
            oninput={() => ((searchOpen = true), (active = 0))}
            onfocus={() => (searchOpen = true)}
            aria-label="Zoek in links, agenda en acties"
            role="combobox"
            aria-expanded={searchOpen}
            aria-controls="start-results"
            aria-activedescendant={searchOpen && hits[active] ? `hit-${active}` : undefined}
          />
          {#if !query}<kbd>Ctrl K</kbd>{/if}
        </label>
        {#if searchOpen}
          <div class="results" id="start-results" role="listbox" transition:drop>
            {#each hits as hit, index (hit.key)}
              {#if index === 0 || hits[index - 1].type !== hit.type}
                <p class="group-title">{GROUP_TITLES[hit.type]}</p>
              {/if}
              <button
                class="result"
                class:quick={hit.type === "quick"}
                class:active={index === active}
                id="hit-{index}"
                role="option"
                aria-selected={index === active}
                onpointermove={() => (active = index)}
                onclick={() => run(hit)}
              >
                {#if hit.type === "quick"}
                  <span class="result-plus"><Icon name="plus" size={12} /></span>
                  <span class="result-name">{quickText(hit.quick)}</span>
                  <span class="result-group" class:result-problem={hit.quick.problem}>{hit.quick.problem ?? "Enter"}</span>
                {:else if hit.type === "link"}
                  {@render tile(hit.link, 18)}
                  <span class="result-name">{hit.link.name}</span>
                  <span class="result-group">{hit.link.group}</span>
                {:else if hit.type === "item"}
                  <span class="result-bar" data-color={hit.item.color}></span>
                  <span class="result-name">{hit.item.title}</span>
                  <span class="result-group">
                    {dayLabel(hit.date, today)}{hit.item.start_time ? ` ${hit.item.start_time}` : ""}
                  </span>
                {:else}
                  <span class="result-name">{hit.action.label}</span>
                {/if}
              </button>
            {:else}
              <p class="menu-note">{emptyNote}</p>
            {/each}
          </div>
        {/if}
      </div>
      <button class="pencil" title="{HOME_NAME} aanpassen" aria-label="{HOME_NAME} aanpassen" onclick={startEditing}>
        <Icon name="pencil" size={14} />
      </button>
    {/if}
  </header>

  <div
    class="grid"
    role={editing ? "list" : undefined}
    bind:this={gridEl}
    style="--cols: {cols}; --rows: {rowsUsed(shown) + (gesture ? 2 : editing ? 1 : 0)}"
  >
    {#if moving}
      {@const target = shown.find((card) => card.id === moving.id)}
      <!-- Het vakje waar de kaart landt als je nu loslaat. -->
      {#if target}<div class="slot" style={place(target)}></div>{/if}
    {/if}

    {#each shown as card, index (card.id)}
      {@const id = card.id}
      {@const kind = cardKind(id)}
      {@const tone = toneOf(card)}
      <!-- De kaart die je vasthebt blijft in haar oude vakje staan en volgt de muis met een transform. -->
      {@const box = moving?.id === id ? moving.origin : card}
      <!-- In de bewerkmodus krijgt een kaart de focus: pijltjes verplaatsen ze, Delete haalt ze weg. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div
        class="card {kind}"
        class:dragging={moving?.id === id}
        class:landing={landing === id}
        class:selected={editing && selected === id}
        data-style={cardStyle(card)}
        style="{place(box)}; --card-color: {tone}; --on-card: {textOn(tone)}"
        role={editing ? "listitem" : undefined}
        tabindex={editing ? 0 : undefined}
        data-card={id}
        onpointerdown={(event) => pointerDown(event, id)}
        onclickcapture={swallowClick}
        onclick={() => editing && (selected = id)}
        onkeydown={(event) => cardKey(event, card)}
        in:pop={{ from: 0.97, delay: introDelay(index) }}
        out:pop={{ from: 0.9, duration: FAST }}
      >
        {#if editing}
          <button class="remove" aria-label="Kaart weghalen" title="Weghalen" onclick={() => remove(id)}>
            <Icon name="minus" size={12} />
          </button>
          <!-- Trek aan de hoek om de kaart groter of kleiner te maken. Met het toetsenbord: Shift en een pijltje. -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <span class="grip" title="Trek om de grootte te kiezen" onpointerdown={(event) => sizeDown(event, card)}>
            <Icon name="grip" size={14} />
          </span>
        {/if}

        {#if kind === "canvas"}
          {@const deadlines = allDeadlines.slice(0, deadlineRoom(card.h))}
          <h2><span class="mini"><Icon name={kindInfo("canvas").icon} size={14} /></span> Canvas</h2>
          {#if missing("canvas")}
            <button class="btn small connect" onclick={() => onconnect("canvas")}>Canvas koppelen</button>
          {:else}
          <div class="list">
            {#each deadlines as { date, item }, index (index)}
              <button class="entry" data-color={item.color} onclick={(event) => onselect(item, date, event.currentTarget)}>
                <span class="bar"></span>
                <span class="entry-text">
                  <span class="entry-title">{item.title}</span>
                  <span class="entry-meta">{dayLabel(date, today)}{item.course_name ? ` · ${item.course_name}` : ""}</span>
                </span>
              </button>
            {:else}
              <p class="quiet">Niets in te leveren</p>
            {/each}
            {#if allDeadlines.length > deadlines.length}
              <p class="quiet rest">en nog {allDeadlines.length - deadlines.length}</p>
            {/if}
          </div>
          {/if}
        {:else if kind === "outlook"}
          {@const lessons = lessonsFor(card.h)}
          <h2><span class="mini"><Icon name="calendar" size={14} /></span> Vandaag</h2>
          {#if missing("outlook") && allLessons.length === 0}
            <button class="btn small connect" onclick={() => onconnect("outlook")}>Outlook koppelen</button>
          {:else}
          <div class="list">
            {#each lessons as item, index (index)}
              <button
                class="lesson"
                class:now={(item.start_minute ?? 0) <= nowMinute}
                onclick={(event) => onselect(item, today, event.currentTarget)}
              >
                <span class="lesson-time">{item.start_time}</span>
                <span class="entry-title">{item.title}</span>
              </button>
            {:else}
              <p class="quiet">Niets meer vandaag</p>
            {/each}
            {#if allLessons.length > lessons.length}
              <p class="quiet rest">en nog {allLessons.length - lessons.length}</p>
            {/if}
          </div>
          {/if}
        {:else if kind === "clock"}
          <div class="clock" class:big={card.h > 1}>
            <span class="time">{clock}</span>
            <span class="quiet">{weeks[0] ? `Week ${weeks[0].week_number}` : ""}</span>
          </div>
        {:else if kind === "photo"}
          {#if photoUrl}
            {@const focus = focusOf(card)}
            <div
              class="photo"
              style="background-image: url({photoUrl}); background-position: {focus[0]}% {focus[1]}%"
              role="img"
              aria-label="Je achtergrond"
            ></div>
            <!-- Nooit tekst rechtstreeks op de foto: het onderschrift staat op een eigen vlak. -->
            <span class="caption">Je achtergrond</span>
            {#if editing}
              <!-- Staat er al als de bewerkmodus opengaat, zodat er bij het vastpakken niets bijkomt. -->
              <!-- svelte-ignore a11y_no_static_element_interactions -->
              <span class="pan" title="Sleep om de foto te verschuiven" onpointerdown={(event) => panDown(event, card)}>
                <Icon name="move" size={15} />
              </span>
            {/if}
          {:else}
            <div class="photo empty">
              <button class="btn small" onclick={onphoto}>Kies een foto</button>
            </div>
          {/if}
        {:else if kind === "news"}
          {@const side = newsSide(card)}
          {@const pick = pickNews(news?.items ?? [], newsSlot(now) + newsStep, newsRoom(card))}
          {@const lead = pick.lead}
          {#if lead}
            <div class="story" class:side>
              <!-- Het beeld opent hetzelfde stuk als de tekst. Voor het toetsenbord is een van de twee genoeg. -->
              <button class="news-art" tabindex="-1" aria-hidden="true" onclick={() => onread(lead.link)}>
                {#if lead.image && !brokenImages[lead.link]}
                  <img
                    src={lead.image}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    referrerpolicy="no-referrer"
                    draggable="false"
                    onerror={() => (brokenImages[lead.link] = true)}
                  />
                {:else}
                  <span class="news-letter">{lead.source.slice(0, 1)}</span>
                {/if}
              </button>
              <div class="news-col">
                <button class="news-body" title={lead.title} onclick={() => onread(lead.link)}>
                  <span class="news-tags">
                    {#if lead.deep}<span class="chip accent">Diepgang</span>{/if}
                    <span class="chip">{lead.topic}</span>
                  </span>
                  <span class="news-title">{lead.title}</span>
                  {#if lead.summary && (card.h >= 3 || (side && card.w >= 5))}<span class="news-summary">{lead.summary}</span>{/if}
                  <span class="news-meta">{lead.source}{lead.minutes ? ` · ${lead.minutes} min lezen` : ""} · {ago(lead.published, now)}</span>
                </button>
                {#if pick.shorts.length > 0}
                  <div class="list news-list">
                    {#each pick.shorts as item (item.link)}
                      <button class="entry" data-color="orange" title={item.title} onclick={() => onread(item.link)}>
                        <span class="bar"></span>
                        <span class="entry-text">
                          <span class="entry-title">{item.title}</span>
                          <span class="entry-meta">{item.source} · {ago(item.published, now)}</span>
                        </span>
                      </button>
                    {/each}
                  </div>
                {/if}
              </div>
              {#if pick.leads > 1 && !editing}
                <button class="news-next" aria-label="Volgend stuk" title="Volgend stuk" onclick={() => (newsStep += 1)}>
                  <Icon name="chevronRight" size={13} />
                </button>
              {/if}
            </div>
          {:else}
            <h2><span class="mini"><Icon name="news" size={14} /></span> Nieuws</h2>
            {#if news && !news.active}
              <p class="quiet">Kies waarover je wil lezen. Daarna haalt de app de koppen op.</p>
              <button class="btn small connect" onclick={onnews}>Interesses kiezen</button>
            {:else if news}
              <p class="quiet">Nog geen nieuws. Het komt er zodra de app bijwerkt.</p>
            {/if}
          {/if}
        {:else if kind === "busy"}
          {@const top = busiest(days)}
          {@const tag = periodLabel(period, weeks[busyNext ? 1 : 0]?.start ?? "")}
          <div class="task-head">
            <h2>
              <span class="mini"><Icon name="bars" size={14} /></span>
              {busyNext ? "Volgende week" : "Deze week"}{#if tag}<span class="h2-tag">{tag}</span>{/if}
            </h2>
            <span class="task-days">
              <button class="task-nav" aria-label="Deze week" title="Deze week" disabled={!busyNext} onclick={() => (busyNext = false)}>
                <Icon name="chevronLeft" size={12} />
              </button>
              <button class="task-nav" aria-label="Volgende week" title="Volgende week" disabled={busyNext || !weeks[1]} onclick={() => (busyNext = true)}>
                <Icon name="chevronRight" size={12} />
              </button>
            </span>
          </div>
          <div class="busy-bars" role="img" aria-label={busySummary()}>
            {#each days as day (day.date)}
              <div class="busy-day" class:today={day.isToday} title="{weekdayName(day.date)}: {hoursText(day.minutes)}">
                <span class="busy-track">
                  <span class="busy-fill" style="height: {Math.round(barHeight(day, days) * 100)}%"></span>
                </span>
                <span class="busy-name">{WEEKDAYS[weekdayIndex(parseDate(day.date))]}</span>
                <span class="busy-dot" class:on={day.deadlines > 0}></span>
              </div>
            {/each}
          </div>
          <p class="quiet">
            {top ? `Drukste dag: ${weekdayName(top.date)}, ${hoursText(top.minutes)}` : `Niets met een uur ${busyNext ? "volgende" : "deze"} week`}
          </p>
        {:else if kind === "countdown"}
          {@const first = countdowns[0]}
          {#if first}
            <div class="count" class:wide={card.h === 1}>
              <span class="count-top">
                <span class="count-big">{first.days}</span>
                <span class="count-unit">{first.days === 1 ? "dag" : "dagen"}</span>
              </span>
              <span class="count-text">
                <span class="count-title" title={first.title}>{first.title}</span>
                <span class="quiet">{first.days === 0 ? "vandaag" : dayMonth(first.date)}</span>
              </span>
            </div>
            {#if card.h >= 2}
              {#each countdowns.slice(1, card.h >= 3 ? 4 : 2) as entry (entry.title + entry.date)}
                <p class="count-row" title="{entry.title}, {untilText(entry.days)}">
                  <span>{entry.title}</span><span class="quiet">{entry.days} d</span>
                </p>
              {/each}
            {/if}
          {:else}
            <h2><span class="mini"><Icon name="hourglass" size={14} /></span> Aftellen</h2>
            {#if extras}
              <p class="quiet">Tel af naar een examen, een deadline of de vakantie.</p>
              <button class="btn small connect" onclick={oncountdown}>Dag kiezen</button>
            {/if}
          {/if}
        {:else if kind === "exams"}
          {@const tag = weeks[0] ? periodLabel(period, weeks[0].start) : null}
          <h2><span class="mini"><Icon name="cap" size={14} /></span> {tag ?? "Examens"}</h2>
          {#if !extras}
            <p class="quiet">Even laden.</p>
          {:else if !period || !examCount}
            <p class="quiet">Zeg een keer wanneer je blok en je examens zijn. De app telt af en zoekt tijd om te studeren.</p>
            <button class="btn small connect" onclick={onexams}>Periode kiezen</button>
          {:else if examCount.state === "after"}
            <p class="quiet">De examens zijn voorbij. Geniet ervan.</p>
            <button class="btn small connect" onclick={onexams}>Nieuwe periode</button>
          {:else if !examCount.target}
            <p class="quiet">Geen examens meer gevonden in je agenda. De periode loopt tot {dayMonth(period.end)}.</p>
            <button class="btn small connect" onclick={onstudy}>Studieblokken</button>
          {:else}
            {@const next = examCount.next}
            <div class="count exam-count">
              <span class="count-top">
                <span class="count-big">{examCount.days}</span>
                <span class="count-unit">
                  {examCount.days === 1 ? "dag" : "dagen"}{#if examCount.free < examCount.days}, {examCount.free} zonder werk{/if}
                </span>
              </span>
              <span class="count-text">
                <span class="count-title" title={next?.title ?? ""}>{next ? next.title : "tot je eerste examendag"}</span>
                <span class="quiet">
                  {examCount.days === 0 ? "vandaag" : dayMonth(examCount.target)}{next?.time ? ` om ${next.time}` : ""}
                </span>
              </span>
            </div>
            {#if card.h >= 3}
              <div class="exam-list">
                {#each exams.slice(1, card.h >= 4 ? 5 : 3) as exam (exam.key)}
                  <p class="count-row" title={exam.title}><span>{exam.title}</span><span class="quiet">{dayMonth(exam.date)}</span></p>
                {/each}
              </div>
            {/if}
            <button class="btn small exam-plan" onclick={onstudy}>Studieblokken</button>
          {/if}
        {:else if kind === "hours"}
          {@const work = extras?.work}
          <h2><span class="mini"><Icon name="briefcase" size={14} /></span> Werkuren</h2>
          {#if work}
            <div class="hours-week">
              <span class="hours-big">{hoursText(work.week_done + work.week_planned)}</span>
              <span class="quiet">deze week{work.week_planned > 0 && work.week_done > 0 ? `, ${hoursText(work.week_done)} gedaan` : ""}</span>
            </div>
            <p class="count-row" title={wage ? "Een schatting: de uren van deze maand maal je uurloon" : undefined}>
              <span>Deze maand</span>
              <span class="quiet">
                {hoursText(work.month_done + work.month_planned)}{wage ? ` · ≈ ${euroText(earned(work.month_done + work.month_planned, wage))}` : ""}
              </span>
            </p>
            <p class="count-row">
              <span>Dit jaar</span>
              <span class="quiet">{hoursText(work.year_done + work.year_planned)}{hourLimit ? ` van ${hourLimit} u` : ""}</span>
            </p>
            {#if hourLimit}
              {@const share = limitShare(work, hourLimit)}
              <span class="hours-track" role="img" aria-label="Deel van je jaarlimiet">
                <span class="hours-done" style="width: {(share.done * 100).toFixed(1)}%"></span>
                <span class="hours-planned" style="width: {(share.planned * 100).toFixed(1)}%"></span>
              </span>
            {/if}
            {#if card.h >= 3}
              <p class="quiet">
                Telt de shiften van de soort Werk in je agenda.{wage ? "" : " Vul je uurloon in (potloodje) voor een schatting van wat je verdient."}
              </p>
            {/if}
          {/if}
        {:else if kind === "notes"}
          <textarea
            class="notes-text"
            bind:value={notesText}
            placeholder="Typ hier iets om te onthouden"
            aria-label="Kladblok"
            maxlength="8000"
            spellcheck="false"
            oninput={notesTyped}
            onblur={saveNotes}
          ></textarea>
        {:else if kind === "todo"}
          <div class="task-head">
            <h2><span class="mini"><Icon name="checklist" size={14} /></span> Taken</h2>
            <span class="task-days">
              <button class="task-nav" aria-label="Vorige dag" title="Vorige dag" disabled={taskStep <= -TASK_DAYS_KEPT} onclick={() => (taskStep -= 1)}>
                <Icon name="chevronLeft" size={12} />
              </button>
              <button
                class="task-day"
                class:other={taskStep !== 0}
                title={taskStep === 0 ? undefined : "Terug naar vandaag"}
                onclick={() => (taskStep = 0)}>{dayLabel(taskDate, today)}</button
              >
              <button class="task-nav" aria-label="Volgende dag" title="Volgende dag" disabled={taskStep >= TASK_DAYS_AHEAD} onclick={() => (taskStep += 1)}>
                <Icon name="chevronRight" size={12} />
              </button>
            </span>
          </div>
          <div class="task-list">
            {#each tasks as task, index (index)}
              <div class="task" class:done={task.done}>
                <button
                  class="task-tick"
                  role="checkbox"
                  aria-checked={task.done}
                  aria-label={task.text}
                  onclick={() => saveTasks(toggleTask(taskLists, taskDate, index))}
                >
                  <Icon name="check" size={10} />
                </button>
                <span class="task-text" title={task.text}>{task.text}</span>
                <button class="task-del" aria-label="Taak weghalen" title="Weghalen" onclick={() => saveTasks(removeTask(taskLists, taskDate, index))}>
                  <Icon name="close" size={11} />
                </button>
              </div>
            {:else}
              {#if extras}<p class="quiet">{taskStep === 0 ? "Nog niets voor vandaag" : "Niets op deze dag"}</p>{/if}
            {/each}
          </div>
          {#if leftOpen}
            {@const from = leftOpen.date}
            <button class="task-carry" onclick={() => saveTasks(carryOver(taskLists, from, today))}>
              {leftOpen.count} nog open van {dayLabel(from, today).toLowerCase()}: neem over
            </button>
          {/if}
          <input
            class="task-new"
            type="text"
            placeholder={tasks.length >= MAX_TASKS ? "De lijst is vol" : "Nieuwe taak"}
            aria-label="Nieuwe taak"
            maxlength={MAX_TASK_TEXT}
            disabled={!extras || tasks.length >= MAX_TASKS}
            bind:value={taskDraft}
            onkeydown={taskKey}
          />
        {:else if kind === "roll"}
          {#if rollId !== null}
            {#if rollUrls[rollId]}
              <div class="photo" style="background-image: url({rollUrls[rollId]})" role="img" aria-label="Foto uit je fotorol"></div>
            {:else}
              <div class="photo empty"></div>
            {/if}
            {#if rollIds.length > 1 && !editing}
              <!-- De pijltjes liggen op een eigen dicht vlakje, nooit rechtstreeks op de foto. -->
              <button class="roll-step back" aria-label="Vorige foto" title="Vorige foto" onclick={() => (rollStep -= 1)}>
                <Icon name="chevronLeft" size={13} />
              </button>
              <button class="roll-step" aria-label="Volgende foto" title="Volgende foto" onclick={() => (rollStep += 1)}>
                <Icon name="chevronRight" size={13} />
              </button>
            {/if}
          {:else}
            <div class="photo empty">
              {#if extras}<button class="btn small" onclick={() => rollInput?.click()}>Foto's kiezen</button>{/if}
            </div>
          {/if}
        {:else if kind === "savings"}
          <h2><span class="mini"><Icon name="coin" size={14} /></span> {savings.name || "Spaardoel"}</h2>
          {#if savings.goal > 0}
            <div class="hours-week">
              <span class="hours-big">{euroText(savings.saved)}</span>
              <span class="quiet">van {euroText(savings.goal)}</span>
            </div>
            <span class="hours-track" role="img" aria-label="{Math.round(savedShare(savings) * 100)} procent gespaard">
              <span class="hours-done" style="width: {(savedShare(savings) * 100).toFixed(1)}%"></span>
            </span>
            <p class="quiet">
              {#if savingsHours === null}
                Vul je uurloon in voor de uren die je nog moet werken.
              {:else if savingsHours === 0}
                Doel bereikt.
              {:else}
                Nog {halfHours(savingsHours)} werken
              {/if}
            </p>
          {:else if extras}
            <p class="quiet">Hoeveel uur moet je nog werken voor iets dat je wil kopen?</p>
            <button class="btn small connect" onclick={() => onsetup("savings")}>Doel kiezen</button>
          {/if}
        {:else if kind === "overview"}
          <h2><span class="mini"><Icon name="summary" size={14} /></span> Je week</h2>
          <div class="week-text">
            {#each sentences.slice(0, card.h >= 3 ? 3 : 2) as text (text)}
              <p>{text}</p>
            {:else}
              <p class="quiet">Even laden.</p>
            {/each}
          </div>
        {:else if kind === "travel"}
          {@const trip = trips[tripIndex]}
          <!-- Drie vakjes breed is krap: dan staat "over 6 min" onder de uren en vallen woorden weg. -->
          {@const narrow = card.w <= 3}
          <div class="task-head">
            <h2>
              <span class="mini"><Icon name="route" size={14} /></span>
              <span class="train-title">{travel ? `Naar ${travel.to.name}` : "Openbaar vervoer"}</span>
            </h2>
            {#if travel}
              <button class="task-nav" aria-label="Terugreis" title="Terug: van {travel.to.name} naar {travel.from.name}" onclick={ontravelswap}>
                <Icon name="swap" size={12} />
              </button>
            {/if}
          </div>
          {#if !travel}
            {#if extras}
              <p class="quiet">Van waar naar waar? De snelste weg met bus, tram, metro en trein, live waar het kan.</p>
              <button class="btn small connect" onclick={() => onsetup("travel")}>Reis kiezen</button>
            {/if}
          {:else if trip}
            {@const ride = firstRide(trip)}
            {@const late = Math.max(0, ...trip.parts.map((part) => part.delay))}
            {@const canceled = trip.parts.some((part) => part.canceled)}
            {#snippet leavePill()}
              <span class="trip-in" class:bad={canceled}>{canceled ? "geschrapt" : leavesIn(trip.leaves, now)}</span>
            {/snippet}
            <div class="trip-hero">
              <span class="trip-times" class:trip-off={canceled}>
                {hhmm(trip.leaves)}<span class="trip-arrow">→</span>{hhmm(trip.arrives)}
              </span>
              {#if !narrow}{@render leavePill()}{/if}
            </div>
            <p class="quiet trip-meta" class:narrow>
              {#if narrow}{@render leavePill()}{/if}
              <span class="trip-meta-text">
                {duration(trip)}{#if !narrow}{" · "}{transfersText(trip)}{/if}{#if late > 0 && !canceled}<span class="train-late trip-late">{narrow ? `+${late} min` : `${late} min vertraging`}</span>{/if}
              </span>
            </p>
            {#if card.h <= 2}
              <!-- Een lage kaart: de lijnen die je neemt, en eronder waar en wanneer je opstapt,
                   getekend zoals een regel van de tijdlijn. -->
              <p class="trip-lines">
                {#each rides(trip) as part, at (at)}
                  {#if at > 0}<span class="then">›</span>{/if}
                  <span class="line-no" data-line={part.kind} title={rideName(part)}>{badge(part)}</span>
                {/each}
              </p>
              {#if ride.kind !== "wandelen"}
                <p class="trip-board" class:narrow title="Opstappen: {boarding(ride)}">
                  <span class="tl-time">{hhmm(ride.leaves)}</span>
                  <span class="tl-name">{ride.from}</span>
                  {#if ride.track}<span class="tl-track" title={trackLabel(ride)}>{narrow ? ride.track : trackLabel(ride)}</span>{/if}
                </p>
              {/if}
            {:else}
              <!-- De reis van boven naar beneden: waar je bent, wat je neemt, waar je uitstapt. -->
              <ol class="tl">
                {#each timeline(trip, travel) as row, at (at)}
                  {#if row.type === "stop"}
                    <li class="tl-stop" class:tl-end={row.end} data-line={row.kind ?? "plek"}>
                      <span class="tl-time">{hhmm(row.at)}</span>
                      <span class="tl-mark">
                        {#if row.up}<span class="tl-seg tl-up" data-line={row.up}></span>{/if}
                        {#if row.down}<span class="tl-seg tl-down" data-line={row.down}></span>{/if}
                        <span class="tl-dot"></span>
                      </span>
                      <span class="tl-name">{row.name}{#if row.delay > 0}<span class="train-late trip-late">+{row.delay} min</span>{/if}</span>
                      {#if row.track}<span class="tl-track" title={row.track}>{narrow ? shortTrack(row.track) : row.track}</span>{/if}
                    </li>
                  {:else if row.type === "ride"}
                    <li class="tl-leg" class:tl-off={row.part.canceled} data-line={row.part.kind}>
                      <span class="tl-mark"><span class="tl-seg"></span></span>
                      <span class="tl-ride" title={[rideName(row.part), row.part.agency].filter(Boolean).join(", ")}>
                        <span class="line-no">{badge(row.part)}</span>
                        <span class="quiet tl-text">{row.part.canceled ? "geschrapt" : heading(row.part)}</span>
                      </span>
                    </li>
                  {:else}
                    <li class="tl-leg">
                      <span class="tl-mark"><span class="tl-seg" data-line="walk"></span></span>
                      <span class="quiet tl-text">{row.minutes} min {row.change ? "overstappen" : "te voet"}</span>
                    </li>
                  {/if}
                {/each}
              </ol>
            {/if}
            <div class="trip-foot">
              <button class="trip-nav" aria-label="Vroegere reis" title="Vroegere reis" disabled={tripIndex === 0} onclick={() => showTrip(tripIndex - 1)}>
                <Icon name="chevronLeft" size={13} />
              </button>
              <button class="trip-nav" aria-label="Latere reis" title="Latere reis" disabled={loadingLater} onclick={laterTrip}>
                <Icon name="chevronRight" size={13} />
              </button>
              <span class="quiet grow">{loadingLater ? "Laden..." : (laterProblem ?? (tripIndex > 0 ? `Reis ${tripIndex + 1}` : narrow ? "" : "Eerstvolgende reis"))}</span>
              <button class="maps source" title="Routeplanner Transitous: de bronnen" onclick={() => onread(SOURCES_URL)}>Transitous</button>
            </div>
{:else if travelView?.problem && travelView.key === travelKey}
            <p class="quiet">{travelView.problem}</p>
          {:else if travelView?.key === travelKey}
            <p class="quiet">Geen reis gevonden. Kies een plaats dichter bij een halte of station.</p>
          {:else}
            <p class="quiet">Reis zoeken...</p>
          {/if}
        {:else if kind === "feed"}
          {@const feed = findFeed(id)}
          <h2><span class="mini"><Icon name="rss" size={14} /></span> <span class="train-title">{feed?.name ?? "Feed"}</span></h2>
          {#if feed}
            <div class="list">
              {#each feed.items.slice(0, feedRoom(card)) as item, index (index)}
                <button class="feed-row" title={item.title} disabled={!item.link} onclick={() => onread(item.link)}>
                  <span class="entry-title">{item.title}</span>
                  {#if item.published}<span class="entry-meta">{ago(item.published, now)}</span>{/if}
                </button>
              {:else}
                <p class="quiet">Nog niets in deze feed.</p>
              {/each}
            </div>
            {#if feed.failed}<p class="quiet foot">Bijwerken lukte niet, dit is van eerder.</p>{/if}
          {/if}
        {:else if kind === "link"}
          {@const link = findLink(id)}
          {#if link}
            <button class="link-card" class:tall={card.h > 1} class:tiny={card.w === 1} title={link.url} onclick={() => onopen(link)}>
              <!-- Het logo nog eens, groot en vaag in de hoek: zo krijgt elke kaart haar eigen gezicht. -->
              <span class="mark" aria-hidden="true">
                {#if link.icon}<img src={link.icon} alt="" />{:else}{link.letter}{/if}
              </span>
              {@render tile(link, card.h > 1 ? 40 : card.w === 1 ? 32 : 30)}
              <span class="link-text">
                <span class="link-name">{link.name}</span>
                {#if card.w > 1}<span class="link-host">{host(link.url)}</span>{/if}
              </span>
              <span class="go" aria-hidden="true"><Icon name="arrowUpRight" size={14} /></span>
            </button>
          {/if}
        {:else if kind === "group"}
          <h2><Icon name="folder" size={13} /> {groupName(id)}</h2>
          <div class="apps">
            {#each linksOf(id) as link (link.id)}
              <button class="app" title={link.url} onclick={() => clickLink(link)}>
                {@render tile(link, 28)}
                <span class="app-name">{link.name}</span>
              </button>
            {/each}
            {#if editing}
              <button class="app" onclick={() => onlink(null, groupName(id))}>
                <span class="tile add" style="--size: 28px"><Icon name="plus" size={14} /></span>
                <span class="app-name">Toevoegen</span>
              </button>
            {/if}
          </div>
        {/if}
      </div>
    {/each}

    {#if ready && visible.length === 0 && !editing}
      <div class="empty-start">
        <p><strong>{HOME_NAME} is nog leeg</strong></p>
        <p class="quiet">Zet hier je deadlines, je dag en de sites die je vaak opent.</p>
        <button class="btn primary" onclick={() => (startEditing(), (adding = true))}>
          <Icon name="plus" size={13} /> Kaart toevoegen
        </button>
      </div>
    {/if}
  </div>

  {#if undo || editing}
    <div class="bottom">
      {#if undo}
        <div class="undo" role="status">
          <span>Kaart weggehaald</span>
          <button onclick={undoRemove}><Icon name="undo" size={13} /> Ongedaan maken</button>
        </div>
      {/if}
      {#if editing}
        <!-- Stijl en kleur van de gekozen kaart. Onderaan, zodat de kaarten zelf vrij blijven. -->
        <div class="dock" role="toolbar" aria-label="Kaart aanpassen">
          {#if selectedCard}
            {@const kind = cardKind(selectedCard.id)}
            {@const style = cardStyle(selectedCard)}
            <strong class="dock-name">{cardLabel(selectedCard.id)}</strong>
            {#if kind !== "photo"}
              <div class="seg" role="group" aria-label="Stijl">
                {#each STYLE_CHOICES as choice (choice.style)}
                  <button
                    class:selected={style === choice.style}
                    aria-pressed={style === choice.style}
                    title={choice.hint}
                    onclick={() => restyle({ style: choice.style })}>{choice.label}</button
                  >
                {/each}
              </div>
              <span class="dots" style="--dot-size: 14px">
                {#if kind === "link"}
                  <button
                    class="auto"
                    class:chosen={!selectedCard.color}
                    aria-pressed={!selectedCard.color}
                    title="De kleur van het logo"
                    onclick={() => restyle({ color: null })}
                  >
                    <span class="auto-dot" style="background: {logoTone(findLink(selectedCard.id))}"></span> Logo
                  </button>
                {/if}
                {#each COLORS as color (color)}
                  <button
                    class="dot-btn"
                    class:chosen={cardColor(selectedCard) === color}
                    data-color={color}
                    aria-label={COLOR_NAMES[color]}
                    aria-pressed={cardColor(selectedCard) === color}
                    title={COLOR_NAMES[color]}
                    onclick={() => restyle({ color })}
                  ></button>
                {/each}
              </span>
            {/if}
            {#if kind === "link"}
              {@const link = findLink(selectedCard.id)}
              {#if link}<button class="btn small" onclick={() => onlink(link)}>Link aanpassen</button>{/if}
            {/if}
            {#if kind === "news"}<button class="btn small" onclick={onnews}>Nieuws aanpassen</button>{/if}
            {#if kind === "countdown"}<button class="btn small" onclick={oncountdown}>Dagen aanpassen</button>{/if}
            {#if kind === "exams"}<button class="btn small" onclick={onexams}>Periode aanpassen</button>{/if}
            {#if kind === "travel"}<button class="btn small" onclick={() => onsetup("travel")}>Reis aanpassen</button>{/if}
            {#if kind === "savings"}<button class="btn small" onclick={() => onsetup("savings")}>Spaardoel aanpassen</button>{/if}
            {#if kind === "feed"}
              {@const id = feedId(selectedCard.id)}
              <button class="btn small danger" title="Haalt de feed weg, niet alleen de kaart" onclick={() => onfeeddelete(id)}>Feed verwijderen</button>
            {/if}
            {#if kind === "hours"}
              <label class="dock-field">
                Jaarlimiet
                <input class="input" type="number" min="0" max="5000" step="1" value={hourLimit ?? ""} placeholder="geen" onchange={saveHourLimit} />
                uur
              </label>
              <label class="dock-field">
                Uurloon €
                <input class="input" type="number" min="0" max="200" step="0.01" value={wage ?? ""} placeholder="geen" onchange={saveWage} />
              </label>
            {/if}
            {#if kind === "roll"}
              <button class="btn small" disabled={rollIds.length >= 12} onclick={() => rollInput?.click()}>Foto's toevoegen</button>
              {#if rollId !== null}
                {@const shown = rollId}
                <button class="btn small" onclick={() => onrollremove(shown)}>Deze foto weghalen</button>
              {/if}
            {/if}
            <button class="btn small" onclick={() => remove(selectedCard.id)}><Icon name="trash" size={13} /> Weghalen</button>
          {:else}
            <span class="dock-hint">Klik op een kaart voor stijl en kleur. Sleep om te verplaatsen, trek aan de hoek voor de grootte.</span>
          {/if}
        </div>
      {/if}
    </div>
  {/if}
  <!-- De bestandskiezer van de fotorol: de knoppen in de kaart en in de balk openen hem. -->
  <input class="roll-input" type="file" accept="image/jpeg,image/png,image/webp" multiple hidden bind:this={rollInput} onchange={rollPicked} />
</div>

<style>
  .start {
    container: start / inline-size;
    display: flex;
    flex-direction: column;
    gap: 18px;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    scrollbar-width: thin;
    /* Wat ruimte opzij binnen het scrollvak, anders snijdt het de min-knopjes van de eerste kolom af. */
    margin: 0 -8px;
    padding: 0 8px;
  }

  /* In de bewerkmodus selecteer je nergens tekst: een selectie zou het slepen afbreken. */
  .start.editing {
    user-select: none;
  }

  .hero {
    display: flex;
    align-items: flex-end;
    gap: 10px;
  }

  .hello {
    flex: 1;
    min-width: 0;
  }

  h1 {
    margin: 0;
    font-size: 28px;
    font-weight: 700;
  }

  .date {
    margin: 2px 0 0;
    font-size: 13px;
    color: var(--label-2);
  }

  .date {
    display: flex;
    align-items: baseline;
    gap: 6px;
    min-width: 0;
  }

  .day {
    flex-shrink: 0;
  }

  /* Eerste letter groot: "dinsdag 8 december" wordt "Dinsdag 8 december". */
  .day::first-letter {
    text-transform: uppercase;
  }

  /* Wat er nu komt: een stille regel naast de datum. Een klik toont de details. */
  .next {
    display: flex;
    align-items: baseline;
    gap: 6px;
    min-width: 0;
    padding: 0;
    border: none;
    background: none;
    font-size: 13px;
    color: var(--label);
    text-align: left;
  }

  .lead {
    flex-shrink: 0;
    color: var(--accent-text);
    font-weight: 600;
  }

  .next-title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .next:hover .next-title {
    text-decoration: underline;
  }

  .edit-hint {
    margin: 0 6px 7px 0;
    font-size: 12px;
    color: var(--label-2);
  }

  .search-wrap,
  .add-wrap {
    position: relative;
  }

  .search {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 320px;
    height: 32px;
    box-sizing: border-box;
    padding: 0 10px;
    border-radius: 8px;
    background: var(--bg-panel);
    color: var(--label-2);
  }

  .search input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    background: none;
    color: var(--label);
  }

  /* De focusrand staat rond het hele zoekvak, niet rond het veld binnenin. */
  .search:focus-within {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  /* Het potloodje is bewust stil: je past Start zelden aan. */
  .pencil {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border: none;
    border-radius: 50%;
    background: none;
    color: var(--label-2);
  }

  .pencil:hover {
    background: var(--bg-panel);
    color: var(--accent);
  }

  .pencil :global(svg) {
    transition: transform var(--dur-medium) var(--ease-out);
  }

  .pencil:hover :global(svg) {
    transform: rotate(-14deg);
  }

  .results,
  .menu {
    position: absolute;
    top: calc(100% + 6px);
    right: 0;
    z-index: 5;
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 280px;
    box-sizing: border-box;
    padding: 6px;
    border-radius: 12px;
    background: var(--bg-card);
    box-shadow: var(--shadow-popover);
  }

  /* Snel toevoegen: een plusje in de accentkleur, zodat je ziet dat Enter iets aanmaakt. */
  .result-plus {
    display: grid;
    place-items: center;
    flex: none;
    width: 18px;
    height: 18px;
    border-radius: 5px;
    background: var(--accent);
    color: #fff;
  }

  .result-problem {
    color: var(--accent-text);
  }

  .results {
    width: 320px;
  }

  /* Kaart toevoegen: twee kolommen per groep. Past het niet in een laag venster, dan schuift het. */
  .menu.wide {
    width: 452px;
    max-height: min(560px, calc(100vh - 150px));
    overflow-y: auto;
    scrollbar-width: thin;
  }

  .choice-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 2px;
  }

  .choice {
    min-width: 0;
  }

  /* Staat er al: het vinkje zegt het, de kaart zelf blijft leesbaar. */
  .choice-check {
    margin-left: auto;
    color: var(--label-2);
  }

  .result,
  .choice,
  .menu-back {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 8px;
    border: none;
    border-radius: 8px;
    background: none;
    text-align: left;
  }

  .choice:hover:not(:disabled),
  .menu-back:hover {
    background: var(--bg-control);
  }

  .choice:disabled {
    opacity: 0.55;
    cursor: default;
  }

  .menu-back {
    color: var(--accent-text);
    font-size: 12px;
  }

  .result-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* De regel Toevoegen is een hele zin (naam, dag, uren): die mag op twee regels, anders viel
     het einduur weg achter drie puntjes. */
  .result.quick .result-name {
    white-space: normal;
    line-height: 1.3;
  }

  .result-group,
  .menu-note {
    font-size: 12px;
    color: var(--label-2);
  }

  .result-group {
    flex-shrink: 0;
  }

  /* Het resultaat dat Enter uitvoert. De muis en de pijltjes delen dezelfde aanduiding. */
  .result.active {
    background: var(--bg-control);
  }

  .result-bar {
    align-self: stretch;
    width: 3px;
    flex-shrink: 0;
    border-radius: 2px;
    background: var(--solid);
  }

  .group-title {
    margin: 0;
    padding: 6px 8px 2px;
    font-size: 11px;
    font-weight: 600;
    color: var(--label-2);
  }

  kbd {
    flex-shrink: 0;
    padding: 1px 5px;
    border-radius: 4px;
    background: var(--bg-control);
    font: inherit;
    font-size: 11px;
    color: var(--label-2);
  }

  /* Het kruisje van de browser in een zoekveld: wij wissen met Escape. */
  .search input::-webkit-search-cancel-button {
    display: none;
  }

  .menu-note {
    margin: 0;
    padding: 6px 8px;
  }

  .choice-tile {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    flex-shrink: 0;
    border-radius: 8px;
    background: color-mix(in srgb, var(--accent) 13%, transparent);
    color: var(--accent-text);
    font-weight: 700;
  }

  .choice-text {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
    font-size: 12px;
    color: var(--label-2);
  }

  .choice-text span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .choice-text strong {
    font-size: 13px;
    font-weight: 600;
    color: var(--label);
  }

  /* Elke kaart heeft een eigen plek (grid-column en grid-row in de style). Het aantal kolommen
     komt uit de breedte van het venster (--cols, zie het script). */
  .grid {
    --gap: 12px;
    --row: 92px;
    position: relative;
    display: grid;
    grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
    grid-template-rows: repeat(var(--rows), var(--row));
    grid-auto-rows: var(--row);
    gap: var(--gap);
  }

  /* Bewerkmodus: een stip op elk kruispunt van het raster, zodat je ziet waar een kaart kan liggen. */
  .editing .grid {
    --step: calc((100% + var(--gap)) / var(--cols));
    background-image: radial-gradient(circle, var(--field-border) 1.3px, transparent 1.7px);
    background-size: var(--step) calc(var(--row) + var(--gap));
    background-position: calc(var(--step) / -2 - var(--gap) / 2) calc((var(--row) + var(--gap)) / -2 - var(--gap) / 2);
  }

  @container start (max-width: 760px) {
    .search {
      width: 220px;
    }

    /* Geen plaats naast de knoppen: de stippen zeggen het ook. */
    .edit-hint {
      display: none;
    }
  }

  @container start (max-width: 500px) {
    .dot,
    .next {
      display: none;
    }
  }

  .card {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    box-sizing: border-box;
    padding: 12px 14px;
    border-radius: 16px;
    background: var(--bg-panel);
    /* Eigen stapel, zodat wat in de kaart ligt nooit boven een andere kaart komt. */
    isolation: isolate;
  }

  /* Tint: een zacht verloop van de kleur van de kaart, met een dunne lijn in dezelfde kleur. */
  .card[data-style="tint"] {
    background: linear-gradient(
      135deg,
      color-mix(in srgb, var(--card-color) 30%, var(--bg-panel)),
      color-mix(in srgb, var(--card-color) 9%, var(--bg-panel))
    );
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--card-color) 16%, transparent);
  }

  /* Vol: de kleur zelf. De tekst (--on-card) is wit of donker, wat het best leest (tone.ts).
     De grijzen en de accentkleur van de app worden hier tinten van die tekstkleur. */
  .card[data-style="solid"] {
    --label: var(--on-card);
    --label-2: color-mix(in srgb, var(--on-card) 76%, transparent);
    --accent-text: var(--on-card);
    --bg-control: color-mix(in srgb, var(--on-card) 16%, transparent);
    background: linear-gradient(
      135deg,
      color-mix(in srgb, var(--card-color) 86%, #fff),
      var(--card-color) 55%,
      color-mix(in srgb, var(--card-color) 82%, #000)
    );
    color: var(--on-card);
  }

  /* Bewerkmodus: de kaarten krijgen een eigen laag (will-change), zodat oppakken meteen soepel
     gaat: de browser heeft alles dan al klaar. Geen schaduw: een vage schaduw moet de WebView
     na elke start eerst opbouwen, en dat maakte het openen van de bewerkmodus traag. */
  .editing .card {
    cursor: grab;
    user-select: none;
    touch-action: none;
    will-change: transform;
  }

  /* Wat in een kaart zit doet niets in de bewerkmodus: een klik kiest de kaart, slepen verplaatst ze.
     Links in een map blijven aanklikbaar om ze aan te passen. */
  .editing .card :is(.entry, .lesson, .link-card, .connect, .photo .btn, .news-art, .news-body, .notes-text) {
    pointer-events: none;
  }

  .card.selected {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  /* De kaart die je vasthebt: bovenop. Ze is iets groter, hangt schuin en heeft de rand van een
     gekozen kaart: dat leest als opgetild, zonder schaduw. De plek zelf komt uit het script. */
  .card.dragging,
  .card.landing {
    z-index: 20;
  }

  .card.dragging {
    cursor: grabbing;
  }

  /* Hier landt de kaart als je loslaat: een effen vlak, getekend zoals een kaart. Een
     stippellijn kostte bij elke sleep een hapering. */
  .slot {
    border-radius: 16px;
    background: color-mix(in srgb, var(--accent) 16%, transparent);
  }

  /* De hoek waaraan je de kaart groter of kleiner trekt. */
  .grip {
    position: absolute;
    right: 0;
    bottom: 0;
    z-index: 2;
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 8px 0 16px 0;
    color: var(--label-2);
    cursor: nwse-resize;
    touch-action: none;
  }

  .grip:hover {
    background: var(--bg-control);
    color: var(--accent);
  }

  .remove {
    position: absolute;
    top: -6px;
    left: -6px;
    z-index: 2;
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: var(--label-2);
    color: #fff;
  }

  .remove:hover {
    background: var(--status-failed);
  }

  /* Het knopje verschijnt bij de kaart onder de muis of de gekozen kaart, niet op alle tegelijk. */
  .card:not(:hover, .selected, :focus-visible) .remove {
    visibility: hidden;
  }

  h2 {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    font-size: 12px;
    font-weight: 600;
    color: var(--label-2);
  }

  /* Het icoon van een kaart: een lijntekening uit de eigen set in de accentkleur, zoals de rest
     van de app. Geen gekleurd vakje per kaart: dat vloekte met het thema. */
  .mini {
    display: grid;
    place-items: center;
    width: 16px;
    height: 16px;
    flex-shrink: 0;
    color: var(--accent-text);
  }

  /* Op een getinte kaart volgt het icoon de kleur van de kaart zelf. */
  .card[data-style="tint"] .mini {
    color: color-mix(in srgb, var(--card-color) 62%, var(--label));
  }

  .list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-height: 0;
    overflow: hidden;
  }

  .entry,
  .lesson {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    padding: 4px 6px;
    margin: 0 -6px;
    border: none;
    border-radius: 7px;
    background: none;
    text-align: left;
  }

  /* Lager dan een deadline: zo passen er twee lessen in de kaart van een rij hoog. */
  .lesson {
    padding: 1px 6px;
  }

  /* Staat gelijk met de titels erboven. */
  .rest {
    padding-left: 11px;
  }

  .lesson + .rest {
    padding-left: 46px;
  }

  .connect {
    align-self: flex-start;
  }

  .entry:hover,
  .lesson:hover {
    background: color-mix(in srgb, var(--bg-control) 60%, transparent);
  }

  /* De regel onder de muis schuift een paar pixels op, zodat je voelt welke je vast hebt. */
  .entry-text,
  .lesson .entry-title {
    transition: transform var(--dur-fast) var(--ease-out);
  }

  .entry:hover .entry-text,
  .lesson:hover .entry-title {
    transform: translateX(3px);
  }

  .bar {
    align-self: stretch;
    width: 3px;
    flex-shrink: 0;
    border-radius: 2px;
    background: var(--solid);
  }

  .entry-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .entry-title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .entry-meta {
    font-size: 11px;
    color: var(--label-2);
  }

  .lesson-time {
    width: 38px;
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
    color: var(--label-2);
  }

  /* De les van nu in de accentkleur. */
  .lesson.now,
  .lesson.now .lesson-time {
    color: var(--accent-text);
    font-weight: 600;
  }

  .quiet {
    margin: 0;
    font-size: 12px;
    color: var(--label-2);
  }

  .clock {
    display: flex;
    flex-direction: column;
    justify-content: center;
    flex: 1;
  }

  .clock.big .time {
    font-size: 56px;
  }

  .time {
    font-size: 34px;
    font-weight: 300;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .card.photo {
    padding: 0;
  }

  .photo {
    flex: 1;
    background-size: cover;
    background-position: center;
  }

  /* De foto wordt hier afgerond en niet op de kaart zelf (met overflow: hidden): anders
     snijdt de kaart het min-knopje af dat in de bewerkmodus over haar hoek steekt.
     Met "> ": de kaart zelf heet ook .photo en mag haar eigen hoek niet erven van het raster. */
  .card > .photo {
    border-radius: inherit;
  }

  .photo.empty {
    display: grid;
    place-items: center;
    background: linear-gradient(135deg, var(--bg-control), var(--bg-window));
  }

  .caption {
    position: absolute;
    left: 10px;
    bottom: 10px;
    padding: 3px 8px;
    border-radius: 6px;
    background: var(--bg-panel);
    font-size: 11px;
    font-weight: 600;
  }

  /* Nieuws: een beeld met daaronder (of ernaast) het uitgelichte stuk en een paar korte berichten.
     Bij hover verandert alleen een kleur: het beeld zelf beweegt nooit. */
  .card.news:has(.story) {
    padding: 0;
  }

  /* Het beeld wordt hier afgerond en niet op de kaart zelf: anders valt het knopje
     om de kaart weg te halen, dat over de rand steekt, mee weg. */
  .story {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    border-radius: inherit;
    overflow: hidden;
  }

  /* Plaats voor het pijltje rechtsboven. */
  .story.side .news-tags {
    padding-right: 26px;
  }

  .story.side {
    flex-direction: row;
  }

  .news-art {
    position: relative;
    flex: 1 1 0;
    min-height: 64px;
    padding: 0;
    border: none;
    overflow: hidden;
    background: linear-gradient(135deg, color-mix(in srgb, var(--card-color) 34%, var(--bg-control)), var(--bg-control));
  }

  .story.side .news-art {
    flex: 0 0 38%;
    max-width: 320px;
    min-height: 0;
  }

  /* Los van de maat van het beeld zelf: de kaart bepaalt hoe groot het vak is. */
  .news-art img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    user-select: none;
  }

  .news-letter {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font-size: 44px;
    font-weight: 700;
    color: color-mix(in srgb, var(--card-color) 55%, var(--label-2));
  }

  .news-col {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }

  .story.side .news-col {
    flex: 1;
  }

  .news-body {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
    padding: 10px 14px;
    border: none;
    background: none;
    text-align: left;
  }

  .news-tags {
    display: flex;
    gap: 5px;
    min-width: 0;
    overflow: hidden;
  }

  .chip {
    flex-shrink: 0;
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--bg-control);
    font-size: 10.5px;
    font-weight: 600;
    color: var(--label-2);
  }

  .chip.accent {
    background: color-mix(in srgb, var(--accent-text) 12%, transparent);
    color: var(--accent-text);
  }

  .news-title,
  .news-summary {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .news-title {
    -webkit-line-clamp: 3;
    line-clamp: 3;
    font-size: 14px;
    font-weight: 650;
    line-height: 1.25;
    transition: color var(--dur-fast) var(--ease-out);
  }

  .start:not(.editing) .news-body:hover .news-title {
    color: var(--accent-text);
  }

  .news-summary {
    -webkit-line-clamp: 2;
    line-clamp: 2;
    font-size: 12px;
    line-height: 1.4;
    color: var(--label-2);
  }

  .news-meta {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    color: var(--label-2);
  }

  .news-list {
    padding: 0 14px 10px;
  }

  /* Het pijltje ligt op het beeld, dus op een eigen dicht vlakje: nooit rechtstreeks op de foto. */
  .news-next {
    position: absolute;
    top: 8px;
    right: 8px;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: var(--bg-card);
    color: var(--label);
  }

  .news-next :global(svg) {
    transition: transform var(--dur-fast) var(--ease-out);
  }

  .news-next:hover :global(svg) {
    transform: translateX(1px);
  }

  /* Drukte: een balk per dag. Vaste hoogtes, er beweegt niets. */
  .busy-bars {
    display: flex;
    flex: 1;
    gap: 8px;
    min-height: 0;
  }

  .busy-day {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    min-width: 0;
  }

  .busy-track {
    display: flex;
    flex: 1;
    align-items: flex-end;
    width: 100%;
    max-width: 34px;
    min-height: 12px;
    border-radius: 6px;
    overflow: hidden;
    background: var(--bg-control);
  }

  .busy-fill {
    width: 100%;
    border-radius: 6px;
    background: color-mix(in srgb, var(--card-color) 55%, var(--bg-control));
  }

  .busy-day.today .busy-fill {
    background: var(--card-color);
  }

  .busy-name {
    font-size: 11px;
    color: var(--label-2);
  }

  .busy-day.today .busy-name {
    font-weight: 700;
    color: var(--label);
  }

  /* Een stip onder de dag: er is dan iets in te leveren. Zonder deadline blijft de plaats leeg,
     zodat de balken van alle dagen even hoog beginnen. */
  .busy-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
  }

  .busy-dot.on {
    background: var(--status-failed);
  }

  .card[data-style="solid"] :is(.busy-fill, .busy-dot.on, .hours-done) {
    background: var(--on-card);
  }

  .card[data-style="solid"] .busy-day:not(.today) .busy-fill,
  .card[data-style="solid"] .hours-planned {
    background: color-mix(in srgb, var(--on-card) 50%, transparent);
  }

  /* Aftellen: een groot getal met ernaast waar het naartoe telt. */
  .count {
    display: flex;
    flex: 1;
    flex-direction: column;
    justify-content: center;
    gap: 4px;
    min-width: 0;
    min-height: 0;
  }

  /* Een rij hoog: het getal links, de naam ernaast. */
  .count.wide {
    flex-direction: row;
    align-items: center;
    justify-content: flex-start;
    gap: 10px;
  }

  .count-top {
    display: flex;
    align-items: baseline;
    gap: 5px;
  }

  .count-big {
    font-size: 44px;
    font-weight: 300;
    line-height: 1;
    font-variant-numeric: tabular-nums;
    color: color-mix(in srgb, var(--card-color) 70%, var(--label));
  }

  .card[data-style="solid"] .count-big {
    color: var(--on-card);
  }

  .count-text {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .count-unit {
    font-size: 12px;
    color: var(--label-2);
  }

  .count-title {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    font-size: 13.5px;
    font-weight: 650;
    line-height: 1.25;
  }

  .count-row {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    margin: 0;
    font-size: 12.5px;
  }

  .count-row span:first-child {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .count-row .quiet {
    flex-shrink: 0;
  }

  /* Examens: het aftellen bovenaan, de knop voor studieblokken onderaan. */
  .exam-count {
    flex: 1 1 auto;
  }

  .exam-list {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-height: 0;
    overflow: hidden;
  }

  .exam-plan {
    align-self: flex-start;
    flex-shrink: 0;
  }

  /* "Blokweek 2" achter de titel van een kaart. */
  .h2-tag {
    margin-left: 6px;
    font-weight: 500;
    color: var(--accent-text);
  }

  /* Je week: drie korte zinnen. */
  .week-text {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-height: 0;
    overflow: hidden;
  }

  .week-text p {
    margin: 0;
    font-size: 13px;
    line-height: 1.35;
  }

  /* Trein en feed: een titel die te lang is (twee stations) wordt afgekapt. */
  .train-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Vertraging en afgeschaft: in rood, zoals op het bord in het station. */
  .train-late {
    font-weight: 600;
    color: var(--status-failed);
  }

  /* Openbaar vervoer: een reis tegelijk. Bovenaan groot wanneer je vertrekt en aankomt,
     daaronder de reis als tijdlijn (zoals in de app van de NMBS), onderaan de pijlen. */
  /* Past "over 1 u 5 min" niet naast de uren, dan zakt het naar een eigen regel in plaats van
     uit de kaart te steken. */
  .trip-hero {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 4px 8px;
  }

  .trip-times {
    display: flex;
    align-items: baseline;
    gap: 6px;
    font-size: 22px;
    font-weight: 700;
    line-height: 1.1;
    letter-spacing: -0.02em;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .trip-times.trip-off {
    text-decoration: line-through;
    color: var(--label-2);
  }

  .trip-arrow {
    font-size: 15px;
    font-weight: 500;
    color: var(--label-2);
  }

  /* Hoe lang nog tot je weg moet: het enige dat opvalt, zoals "over 6 min" in Google Maps. */
  .trip-in {
    flex-shrink: 0;
    padding: 3px 9px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--accent) 13%, transparent);
    color: var(--accent-text);
    font-size: 11.5px;
    font-weight: 650;
    white-space: nowrap;
  }

  .trip-in.bad {
    background: color-mix(in srgb, var(--status-failed) 14%, transparent);
    color: var(--status-failed);
  }

  .card[data-style="solid"] .trip-in {
    background: var(--bg-control);
  }

  .trip-meta {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    margin-top: -5px;
  }

  .trip-meta.narrow {
    margin-top: -3px;
  }

  .trip-meta-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .trip-late {
    margin-left: 6px;
  }

  /* De kleur van een lijn hangt af van het voertuig, zodat je bus en trein uit elkaar houdt. */
  [data-line] {
    --line: var(--label-2);
    --line-text: #fff;
  }

  [data-line="trein"] {
    --line: #1c5fb8;
  }

  [data-line="bus"] {
    --line: #f2b600;
    --line-text: #1d1d1f;
  }

  [data-line="tram"] {
    --line: #1f7a3a;
  }

  [data-line="metro"] {
    --line: #7b3fc4;
  }

  [data-line="boot"] {
    --line: #00796b;
  }

  [data-line="plek"] {
    --line: var(--label-3);
  }

  /* Op een volle kaart is de kaart zelf al gekleurd: daar is alles de tekstkleur. */
  .card[data-style="solid"] [data-line] {
    --line: var(--on-card);
    --line-text: var(--card-color);
  }

  /* Het lijnnummer als een klein bordje, zoals voorop de bus. */
  .line-no {
    flex-shrink: 0;
    min-width: 22px;
    padding: 1px 5px;
    box-sizing: border-box;
    border-radius: 5px;
    background: var(--line, var(--bg-control));
    color: var(--line-text, inherit);
    font-size: 11px;
    font-weight: 700;
    line-height: 1.35;
    text-align: center;
  }

  /* Lage kaart: de bordjes op een rij en waar je opstapt. */
  .trip-lines {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    margin: 2px 0 0;
    overflow: hidden;
  }

  /* Waar en wanneer je opstapt: het uur, de halte, en het perron in een kader. */
  .trip-board {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    margin: -2px 0 0;
    font-size: 12px;
  }

  .trip-board .tl-name {
    flex: 1;
  }

  /* Smalle kaart: een lange halte ("Geel Weg naar Thomas More") mag naar een tweede regel in
     plaats van afgekapt te worden. Het uur en het perron blijven op de eerste regel staan. */
  .trip-board.narrow {
    align-items: flex-start;
  }

  .trip-board.narrow .tl-name {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    white-space: normal;
    overflow-wrap: anywhere;
    line-height: 1.25;
  }

  /* In de tijdlijn mag een naam of richting zoveel regels als nodig: de lijst scrollt toch al.
     Nooit afkappen: wie de kaart smal zet, moet toch kunnen lezen waar hij uitstapt. */
  .tl :is(.tl-name, .tl-text) {
    white-space: normal;
    overflow-wrap: anywhere;
    line-height: 1.25;
  }

  /* Het bordje blijft bovenaan als de richting twee regels krijgt. */
  .tl .tl-ride {
    align-items: flex-start;
  }

  .then {
    color: var(--label-2);
    font-size: 11px;
  }

  /* De tijdlijn: uur, bolletje op de lijn, naam. Scrollt als de reis langer is dan de kaart. */
  .tl {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
    padding: 0 2px 0 0;
    margin: 0;
    overflow-y: auto;
    /* De schuifbalk toont zich pas onder de muis: in rust is de kaart rustig. */
    scrollbar-width: thin;
    scrollbar-color: transparent transparent;
    list-style: none;
    font-size: 12px;
  }

  .tl:hover {
    scrollbar-color: color-mix(in srgb, var(--label) 22%, transparent) transparent;
  }

  /* De regels krimpen eerst een beetje als de reis lang is; pas daarna scrollt de lijst. */
  .tl li {
    display: grid;
    flex: 0 1 19px;
    grid-template-columns: 34px 12px minmax(0, 1fr) auto;
    column-gap: 7px;
    align-items: center;
    /* Nooit kleiner dan wat erin staat: een naam van twee regels maakt de regel hoger. */
    min-height: auto;
  }

  /* Een plaats krijgt wat meer lucht dan de regel ertussen: de uren zijn wat je zoekt. */
  .tl li.tl-stop {
    flex-basis: 22px;
  }

  .tl-time {
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .tl-mark {
    position: relative;
    grid-column: 2;
    align-self: stretch;
  }

  /* Een plaats is een bolletje in de kleur van de rit. */
  .tl-dot {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 8px;
    height: 8px;
    margin: -4px 0 0 -4px;
    box-sizing: border-box;
    border-radius: 50%;
    background: var(--line);
  }

  /* Waar je aankomt: een ring, zodat het einde opvalt. */
  .tl-end .tl-dot {
    width: 10px;
    height: 10px;
    margin: -5px 0 0 -5px;
    border: 3px solid var(--label);
    background: none;
  }

  /* De lijn loopt door elke regel heen. Bij een plaats zijn het twee helften: boven de kleur
     van wat eraan voorafging, onder de kleur van wat volgt. Zo sluit ze altijd aan, ook als
     de regels krimpen. */
  .tl-seg {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 50%;
    width: 3px;
    margin-left: -1.5px;
    background: var(--line);
  }

  .tl-up {
    bottom: 50%;
  }

  .tl-down {
    top: 50%;
  }

  /* Wandelen en wachten: stippen in plaats van een lijn. */
  .tl-seg[data-line="walk"] {
    width: 0;
    margin-left: -1px;
    border-left: 2px dotted var(--label-3);
    background: none;
  }

  /* Onder het einde loopt niets door: de ring staat los boven de lijn. */
  .tl-end .tl-up {
    bottom: calc(50% + 5px);
  }

  .tl-name {
    min-width: 0;
    overflow: hidden;
    font-weight: 550;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Spoor of perron: een kader rechts, zoals op het bord in het station. */
  .tl-track {
    padding: 0 6px;
    border: 1px solid color-mix(in srgb, var(--label) 22%, transparent);
    border-radius: 5px;
    font-size: 10.5px;
    font-weight: 600;
    line-height: 1.45;
    white-space: nowrap;
  }

  .tl-ride {
    display: flex;
    grid-column: 3 / -1;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .tl-text {
    grid-column: 3 / -1;
    min-width: 0;
    overflow: hidden;
    font-size: 11.5px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tl-off .line-no {
    text-decoration: line-through;
  }

  .tl-off .tl-text {
    font-weight: 600;
    color: var(--status-failed);
  }

  /* Altijd onderaan de kaart, ook als er weinig boven staat. */
  .trip-foot {
    display: flex;
    align-items: center;
    gap: 5px;
    margin-top: auto;
  }

  .trip-foot .grow {
    flex: 1;
    min-width: 0;
    margin-left: 4px;
    overflow: hidden;
    font-size: 11px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* De pijlen naar een vroegere of latere reis: echte knoppen, zodat je ziet dat je kan bladeren. */
  .trip-nav {
    display: grid;
    place-items: center;
    width: 26px;
    height: 22px;
    flex-shrink: 0;
    padding: 0;
    border: none;
    border-radius: 7px;
    background: color-mix(in srgb, var(--bg-control) 75%, transparent);
    color: var(--label);
  }

  .trip-nav:hover:not(:disabled) {
    background: var(--bg-control);
  }

  .trip-nav:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .maps {
    padding: 0;
    border: none;
    background: none;
    color: var(--accent-text);
    font-size: 11px;
  }

  .maps:hover:not(:disabled) {
    text-decoration: underline;
  }

  .maps.source {
    color: var(--label-2);
  }

  .foot {
    font-size: 11px;
  }

  .feed-row {
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding: 4px 6px;
    margin: 0 -6px;
    border: none;
    border-radius: 7px;
    background: none;
    color: inherit;
    text-align: left;
  }

  .feed-row:not(:disabled):hover {
    background: color-mix(in srgb, var(--bg-control) 60%, transparent);
  }

  /* Werkuren */
  .hours-week {
    display: flex;
    flex: 1;
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    min-height: 0;
  }

  .hours-big {
    font-size: 26px;
    font-weight: 300;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .hours-track {
    display: flex;
    height: 6px;
    border-radius: 3px;
    overflow: hidden;
    background: var(--bg-control);
  }

  .hours-done {
    background: var(--card-color);
  }

  .hours-planned {
    background: color-mix(in srgb, var(--card-color) 40%, transparent);
  }

  .dock-field {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
    color: var(--label-2);
  }

  .dock-field .input {
    width: 76px;
  }

  /* Kladblok: het hele vak is de tekst. */
  .notes-text {
    flex: 1;
    min-height: 0;
    padding: 0;
    border: none;
    outline: none;
    resize: none;
    background: none;
    font: inherit;
    font-size: 13px;
    line-height: 1.45;
    color: inherit;
    scrollbar-width: thin;
  }

  .notes-text::placeholder {
    color: var(--placeholder);
  }

  .card[data-style="solid"] .notes-text::placeholder {
    color: var(--label-2);
  }

  /* Het handvat om de foto in haar kaart te verschuiven: een eigen dicht vlakje in het midden. */
  .pan {
    position: absolute;
    inset: 0;
    z-index: 2;
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    margin: auto;
    border-radius: 50%;
    background: var(--bg-card);
    color: var(--label);
    cursor: grab;
    touch-action: none;
  }

  .pan:active {
    cursor: grabbing;
  }

  /* Takenlijst */
  .task-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  .task-days {
    display: flex;
    align-items: center;
    gap: 1px;
  }

  .task-nav,
  .task-del {
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    flex-shrink: 0;
    padding: 0;
    border: none;
    border-radius: 6px;
    background: none;
    color: var(--label-2);
  }

  .task-nav:hover:not(:disabled),
  .task-del:hover {
    background: var(--bg-control);
    color: var(--label);
  }

  .task-nav:disabled {
    opacity: 0.35;
    cursor: default;
  }

  .task-day {
    min-width: 58px;
    padding: 2px 4px;
    border: none;
    border-radius: 6px;
    background: none;
    font-size: 12px;
    font-weight: 600;
    color: var(--label-2);
  }

  /* Een andere dag dan vandaag: de kleur zegt dat een klik je terugbrengt. */
  .task-day.other {
    color: var(--accent-text);
  }

  .task-list {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 1px;
    min-height: 0;
    overflow-y: auto;
    scrollbar-width: thin;
  }

  .task {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 24px;
  }

  .task-tick {
    display: grid;
    place-items: center;
    width: 16px;
    height: 16px;
    flex-shrink: 0;
    padding: 0;
    border: 1.5px solid var(--card-color);
    border-radius: 50%;
    background: none;
    color: transparent;
  }

  .task-tick:hover {
    color: var(--card-color);
  }

  .task.done .task-tick {
    background: var(--card-color);
    color: #fff;
  }

  .card[data-style="solid"] .task-tick {
    border-color: var(--on-card);
  }

  .card[data-style="solid"] .task-tick:hover {
    color: var(--on-card);
  }

  .card[data-style="solid"] .task.done .task-tick {
    background: var(--on-card);
    color: var(--card-color);
  }

  .task-text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
  }

  .task.done .task-text {
    text-decoration: line-through;
    color: var(--label-2);
  }

  /* Het kruisje komt pas bij de taak onder de muis (of met Tab). */
  .task-del {
    opacity: 0;
  }

  .task:hover .task-del,
  .task-del:focus-visible {
    opacity: 1;
  }

  .task-carry {
    align-self: flex-start;
    max-width: 100%;
    padding: 0;
    border: none;
    background: none;
    font-size: 12px;
    color: var(--accent-text);
    text-align: left;
  }

  .task-carry:hover {
    text-decoration: underline;
  }

  .task-new {
    flex-shrink: 0;
    height: 28px;
    box-sizing: border-box;
    padding: 0 9px;
    border: none;
    border-radius: 8px;
    outline: none;
    background: var(--bg-control);
    font: inherit;
    font-size: 13px;
    color: inherit;
  }

  .task-new::placeholder {
    color: var(--placeholder);
  }

  .card[data-style="solid"] .task-new::placeholder {
    color: var(--label-2);
  }

  .task-new:focus-visible {
    box-shadow: inset 0 0 0 1.5px var(--accent-text);
  }

  /* Fotorol: zelfde vak als de fotokaart, met twee pijltjes. */
  .card.roll {
    padding: 0;
  }

  .roll-step {
    position: absolute;
    right: 8px;
    bottom: 8px;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: var(--bg-card);
    color: var(--label);
  }

  .roll-step.back {
    right: 38px;
  }

  .card.link {
    padding: 0;
  }

  .link-card {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    height: 100%;
    min-width: 0;
    padding: 0 12px;
    border: none;
    border-radius: 16px;
    background: none;
    text-align: left;
    /* Knipt het grote logo in de hoek af op de ronde rand van de kaart. */
    overflow: hidden;
  }

  /* Hoge kaart: logo boven, naam onderaan. */
  .link-card.tall {
    flex-direction: column;
    align-items: flex-start;
    justify-content: space-between;
    padding: 14px;
  }

  /* Een vakje groot: alleen logo en naam, zoals een app op een telefoon. */
  .link-card.tiny {
    flex-direction: column;
    justify-content: center;
    gap: 5px;
    padding: 6px 4px;
    text-align: center;
  }

  .link-text {
    display: flex;
    flex-direction: column;
    min-width: 0;
    max-width: 100%;
  }

  .link-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }

  .tall .link-name {
    font-size: 16px;
  }

  .tiny .link-name {
    font-size: 11px;
  }

  .link-host {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    color: var(--label-2);
  }

  /* Het grote, vage logo rechts. Achter de tekst, en nooit aanklikbaar. */
  .mark {
    position: absolute;
    right: -20px;
    bottom: -26px;
    z-index: -1;
    display: grid;
    place-items: center;
    width: 78px;
    height: 78px;
    font-size: 76px;
    font-weight: 800;
    line-height: 1;
    color: var(--card-color);
    opacity: 0.13;
    transform: rotate(-12deg);
    transition: transform var(--dur-slow) var(--ease-out);
    pointer-events: none;
  }

  .mark img {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .tall .mark {
    right: -22px;
    bottom: -28px;
    width: 150px;
    height: 150px;
    font-size: 140px;
  }

  .tiny .mark,
  .card[data-style="glass"] .mark {
    display: none;
  }

  .card[data-style="solid"] .mark {
    color: var(--on-card);
    opacity: 0.2;
  }

  /* Pijltje dat pas verschijnt onder de muis: deze kaart opent een site. */
  .go {
    position: absolute;
    top: 10px;
    right: 10px;
    display: flex;
    color: var(--label-2);
    opacity: 0;
    transform: translate(-5px, 5px);
    transition:
      opacity var(--dur-medium) var(--ease-out),
      transform var(--dur-medium) var(--ease-out);
  }

  .tiny .go {
    display: none;
  }

  /* Leven onder de muis, zonder dat de kaart zelf beweegt of een schaduw krijgt: dat liet de
     app haperen bij de eerste keer na het opstarten (REPORT.md, 2026-12-09). Alleen kleine
     dingen verschuiven: het logo, het pijltje, het grote logo in de hoek. Niets wordt groter. */
  .start:not(.editing) .link-card:hover .go {
    opacity: 1;
    transform: none;
  }

  .link-card :global(.tile),
  .app :global(.tile) {
    transition: transform var(--dur-medium) var(--ease-out);
  }

  .start:not(.editing) .link-card:hover :global(.tile),
  .start:not(.editing) .app:hover :global(.tile) {
    transform: translateY(-2px);
  }

  .start:not(.editing) .link-card:hover .mark {
    transform: translate(-6px, -4px) rotate(-12deg);
  }

  .start:not(.editing) .link-card:active :global(.tile) {
    transform: translateY(0);
  }

  /* Meer dan twee rijen links: de map scrolt, zodat geen link (of "Toevoegen") buiten de kaart valt. */
  .apps {
    display: grid;
    /* Een bredere map toont meer links naast elkaar. */
    grid-template-columns: repeat(auto-fill, minmax(62px, 1fr));
    gap: 6px;
    min-height: 0;
    overflow-y: auto;
    scrollbar-width: thin;
  }

  .app {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    min-width: 0;
    padding: 4px 2px;
    border: none;
    border-radius: 8px;
    background: none;
  }

  /* De linkkaart zelf kleurt niet meer: ze stijgt al en krijgt de gloed. */
  .app:hover {
    background: color-mix(in srgb, var(--bg-control) 50%, transparent);
  }

  .app-name {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
  }

  .tile {
    display: grid;
    place-items: center;
    width: var(--size);
    height: var(--size);
    flex-shrink: 0;
    border-radius: calc(var(--size) / 4);
    background: var(--solid);
    color: #fff;
    font-size: calc(var(--size) / 2.2);
    font-weight: 700;
  }

  .tile.logo {
    background: var(--bg-card);
  }

  .tile.logo img {
    width: 70%;
    height: 70%;
    object-fit: contain;
  }

  .tile.add {
    background: var(--bg-control);
    color: var(--label-2);
  }

  .empty-start {
    grid-column: 1 / -1;
    grid-row: 1 / span 2;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    border-radius: 14px;
    background: var(--bg-panel);
    text-align: center;
  }

  .empty-start p {
    margin: 0;
  }

  .empty-start .btn {
    margin-top: 8px;
  }

  /* Blijft onderaan in beeld terwijl je scrolt: de melding na het weghalen en, in de
     bewerkmodus, de balk met stijl en kleur. Op een eigen vlak, nooit op de foto. */
  .bottom {
    position: sticky;
    bottom: 8px;
    z-index: 30;
    align-self: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    max-width: 100%;
    margin-top: auto;
  }

  .undo,
  .dock {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 8px 8px 14px;
    border-radius: 12px;
    /* Een lijn in plaats van een schaduw: goedkoper te tekenen, zie de kaarten hierboven. */
    border: 1px solid var(--field-border);
    background: var(--bg-card);
    font-size: 12px;
  }

  .dock {
    flex-wrap: wrap;
    justify-content: center;
    min-height: 30px;
  }

  .dock-name {
    max-width: 160px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .dock-hint {
    padding-right: 6px;
    color: var(--label-2);
  }

  /* "Logo": de kleur die uit het logo van de link komt. */
  .auto {
    display: flex;
    align-items: center;
    gap: 5px;
    height: 22px;
    padding: 0 8px 0 6px;
    border: none;
    border-radius: 11px;
    background: var(--bg-control);
    font-size: 11px;
  }

  .auto.chosen {
    box-shadow: 0 0 0 1.5px var(--accent);
  }

  .auto-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
  }

  .undo button {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 4px 8px;
    border: none;
    border-radius: 6px;
    background: none;
    color: var(--accent-text);
    font-weight: 600;
  }

  .undo button:hover {
    background: var(--bg-control);
  }

</style>
