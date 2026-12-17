// Zelfde vorm als de structs in hub-core (week.rs, status.rs, links.rs, activities.rs).
// Verandert daar een veld, dan moet het hier ook veranderen.

export type ColorName = "blue" | "green" | "indigo" | "purple" | "pink" | "orange" | "teal" | "brown";

export type WeekItem = {
  source: string;
  kind: string;
  /** Sleutel voor de kleur: het vak als hub-core het herkent, anders de titel. */
  course: string;
  /** Naam van het vak om te tonen (Canvas). */
  course_name: string | null;
  color: ColorName;
  title: string;
  description: string | null;
  location: string | null;
  url: string | null;
  /** Outlook-les: docent en soort les. */
  teacher: string | null;
  activity: string | null;
  is_deadline: boolean;
  start_time: string | null;
  end_time: string | null;
  start_minute: number | null;
  end_minute: number | null;
  lane: number;
  lanes: number;
  /** Alleen bij een eigen activiteit. */
  activity_id: number | null;
  /** Hoort bij een wekelijkse reeks. */
  repeats: boolean;
  /** Sleutel om voorrang te geven. */
  item_key: string;
  /** De gebruiker koos dit event boven wat ermee overlapt. */
  priority: boolean;
  /** Overlapt met een event dat voorrang heeft: vager tonen. */
  yielded: boolean;
  /** Zelf aangeduid als "gaat niet door": vager en doorstreept. Bij een deadline: klaar (zie isDone). */
  cancelled: boolean;
  /** Een gesyncte les die je zelf op een ander uur zette. */
  moved: boolean;
  overlaps: { key: string; title: string; priority: boolean }[];
};

/** Wordt er in de agenda gesleept, en hangt het blok boven de prullenbak? */
export type DragState = "none" | "drag" | "trash";

/** Een regel in de prullenbak van de agenda. */
export type TrashItem = {
  item_key: string;
  title: string;
  source: string;
  date: string;
  start_time: string | null;
  end_time: string | null;
  days_left: number;
};

export type DayView = { date: string; is_today: boolean; top: WeekItem[]; timed: WeekItem[] };
export type WeekView = { start: string; week_number: number; first_hour: number; last_hour: number; days: DayView[] };
export type MonthView = { month: string; weeks: WeekView[] };

export type SyncState = "ok" | "old" | "failed" | "never";
export type StatusView = { name: string; state: SyncState; label: string; short: string };
export type StatusSummary = { state: SyncState; text: string };
export type Overview = {
  settings_path: string;
  problem: string | null;
  feeds: StatusView[];
  summary: StatusSummary | null;
  needs_sync: boolean;
};

export type Link = {
  id: number;
  name: string;
  url: string;
  group: string;
  favorite: boolean;
  color: ColorName;
  letter: string;
  /** Logo van de website als data-URL, null zolang er geen is. */
  icon: string | null;
};

export type ActivityKind = "work" | "training" | "match" | "free";

export type Template = {
  id: number;
  kind: ActivityKind;
  name: string;
  location: string | null;
  start_time: string | null;
  end_time: string | null;
  break_minutes: number;
  color: ColorName;
};

/** Wat het formulier "Nieuwe activiteit" al ingevuld krijgt, bv. na een dubbelklik in het rooster. */
export type ActivityDraft = { date: string; start_time: string; end_time: string; template_id: number | null };

/** Een bestaande activiteit om aan te passen: het item uit de week en zijn dag. */
export type ActivityEditTarget = { item: WeekItem; date: string };

/** De plekken in de zijbalk. Instellingen vervangt de zijbalk door zijn eigen navigatie. */
export type Place = "start" | "agenda" | "settings";

/** Categorieen in Instellingen (Figma "5. Instellingen"). */
export type SettingsCategory = "algemeen" | "weergave" | "agendas" | "sjablonen" | "over";

/** Een kaart op Start: "canvas", "outlook", "clock", "photo", "link:<id>" of "group:<naam>". */
export type StartCardId = string;

/** Keuze in Instellingen, zie hub-core/src/appearance.rs. */
export interface Appearance {
  background: "plain" | "photo";
  /** Zacht (sterke blur) of duidelijk (je herkent de foto). */
  photo_style: "soft" | "clear";
  /** Kleur van knoppen en selectie, zie ACCENTS in lib/accent.ts. */
  accent: AccentName;
  text_size: "normal" | "large";
  /** Licht is de standaard, ook als Windows donker staat. */
  theme: "light" | "dark";
}

export type AccentName = "orange" | "blue" | "green" | "teal" | "indigo" | "purple" | "pink" | "graphite";

/** Gewerkte en geplande minuten van de studentenjob, zie hub-core/src/cards.rs. */
export type WorkHours = {
  week_done: number;
  week_planned: number;
  month_done: number;
  month_planned: number;
  year_done: number;
  year_planned: number;
};

/** Wat de kleine kaarten op Start nodig hebben (commando `load_start_extras`). */
export type StartExtras = {
  /** Bewaarde tekst (JSON) van de kaarten Aftellen en Werkuren, en de tekst van het Kladblok. */
  countdown: string | null;
  notes: string | null;
  hours: string | null;
  /** De takenlijsten per dag (JSON), zie cards.ts. */
  todo: string | null;
  /** Spaardoel en de reis voor Openbaar vervoer (JSON). */
  savings: string | null;
  travel: string | null;
  /** De examenperiode en de studie-uren (JSON), zie exams.ts. */
  exams: string | null;
  work: WorkHours;
  /** Nummers van de foto's in de fotorol. */
  roll: number[];
};

/** Een nieuwsstuk voor de kaart op Start, zie hub-core/src/news.rs. */
export type NewsItem = {
  link: string;
  source: string;
  /** Het onderwerp in woorden, bv. "AI". */
  topic: string;
  title: string;
  summary: string;
  /** Adres van een beeld (https), of null. */
  image: string | null;
  /** UTC, bv. "2026-12-09T19:14:55Z". */
  published: string;
  /** Geschatte leestijd, alleen als de bron de hele tekst gaf. */
  minutes: number | null;
  deep: boolean;
};

export type NewsFeed = {
  items: NewsItem[];
  /** Er is een onderwerp of een eigen bron gekozen. */
  active: boolean;
};

export type NewsSettings = {
  topics: { id: string; label: string; chosen: boolean; sources: string[] }[];
  custom: { id: number; name: string; host: string; deep: boolean }[];
  checked: string | null;
  failed: string[];
};

/** Een deadline met de dag erbij, voor de lijst in de zijbalk. */
export type DatedItem = { date: string; item: WeekItem };
export type CalendarView = "week" | "month";

/** Wat de popover nodig heeft: het item, de dag en waar het blok op het scherm staat. */
export type Selection = { item: WeekItem; date: string; anchor: DOMRect };

/** Soort agenda, zie FeedKind in hub-core/src/settings.rs. */
export type FeedKind = "canvas" | "outlook" | "other";

/** Een gekoppelde agenda (FeedRow in src-tauri/src/lib.rs). De volledige link zit er
 *  bewust niet in: die bevat een geheime token en komt alleen via "Toon". */
export type FeedRow = {
  id: number;
  name: string;
  kind: FeedKind;
  /** Alleen het begin van de link, bv. "https://school.instructure.com/...". */
  url_hint: string;
  status: StatusView;
};

/** Een eigen feed op Home, zie hub-core/src/cardfeed.rs. Zonder de link van de feed zelf. */
export type CardFeedView = {
  id: number;
  name: string;
  host: string;
  items: { title: string; link: string; published: string | null }[];
  failed: boolean;
};

/** Wat er van buiten opgehaald is voor een kaart (Openbaar vervoer). */
export type Fetched = {
  /** Waarvoor gevraagd werd: de reis, of de zoekterm. */
  key: string;
  /** Wanneer (ms), zodat de pagina niet te vaak vraagt. */
  at: number;
  /** Het antwoord, of null als het mislukte of nog loopt. */
  body: string | null;
  problem: string | null;
};

/** De namen waaronder een kaart een eigen tekst bewaart (cards::CARD_NAMES in Rust). */
export type CardDataName = "countdown" | "notes" | "hours" | "todo" | "savings" | "travel" | "exams";

// ---- Onefold op je gsm (hub-core/src/phone.rs) ----

/** Een gekoppelde gsm zoals het venster hem ziet: nooit het geheim of het token. */
export type PhoneView = {
  id: string;
  name: string;
  /** "2026-12-14T15:00:00", lokale tijd. */
  paired_at: string;
  /** Heeft de gsm de QR-code al gebruikt? */
  claimed: boolean;
  /** De laatste dag dat de gsm bij de server was, "2026-12-14". */
  last_seen: string | null;
  /** De laatste vijf opdrachten, de nieuwste eerst. */
  recent: { at: string; ok: boolean; summary: string }[];
};

/** De QR-code als een SVG-pad: viewBox 0 0 size size. */
export type NewPairing = { id: string; qr: { size: number; path: string } };

/** Wat een ronde van `phone_sync` opleverde. */
export type PhoneSync = {
  /** Wat er uitgevoerd is. `phone` en `id` zijn voor `phone_undo`, als `undoable` waar is. */
  arrived: { summary: string; keys: string[]; phone: string; id: string; undoable: boolean }[];
  /** Namen van gsm's die aan de andere kant ontkoppeld zijn. */
  removed: string[];
};
