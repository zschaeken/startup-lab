// Teksten en schermafbeeldingen van de gids "Hoe vind ik deze link?" (Figma, pagina
// "Round 4: agenda's koppelen"). De afbeeldingen staan in static/guide en zijn wazig
// gemaakt waar persoonlijke gegevens stonden.

import { APP_NAME } from "./brand.ts";
import type { IconName } from "./icons.ts";
import type { ColorName, FeedKind } from "./types.ts";

export type KindInfo = {
  kind: FeedKind;
  label: string;
  description: string;
  /** Kleur van het tegeltje, uit de vakkleuren van theme.css. */
  color: ColorName;
  /** Eigen neutraal icoon op het tegeltje, niet het logo van het merk. */
  icon: IconName;
};

export const KINDS: KindInfo[] = [
  { kind: "canvas", label: "Canvas", description: "Lessen, taken en deadlines van school", color: "pink", icon: "tasks" },
  { kind: "outlook", label: "Outlook", description: "Je lesrooster uit Outlook op het web", color: "blue", icon: "lessons" },
  {
    kind: "other",
    label: "Andere agenda",
    description: "Google Agenda, iCloud, je sportclub: elke ICS-link",
    color: "teal",
    icon: "calendar",
  },
];

export function kindInfo(kind: FeedKind): KindInfo {
  return KINDS.find((info) => info.kind === kind) ?? KINDS[2];
}

/** Een uitleg in het venster "Agenda toevoegen". Google en iCloud zijn voor de app gewone
 *  "andere" agenda's: alleen de uitleg en de voorgestelde naam verschillen. */
export type GuideId = FeedKind | "google" | "icloud";

export type GuideChoice = KindInfo & { id: GuideId; /** Voorgestelde naam bij "Naam". */ name: string };

export const GUIDE_CHOICES: GuideChoice[] = [
  { ...KINDS[0], id: "canvas", name: "" },
  { ...KINDS[1], id: "outlook", name: "" },
  {
    id: "google",
    kind: "other",
    label: "Google Agenda",
    description: "Je eigen agenda van Google",
    color: "green",
    icon: "calendar",
    name: "Google Agenda",
  },
  {
    id: "icloud",
    kind: "other",
    label: "iCloud",
    description: "De agenda van je iPhone of Mac",
    color: "indigo",
    icon: "calendar",
    name: "iCloud",
  },
  { ...KINDS[2], id: "other", description: "Je sportclub, een andere app: elke ICS-link", name: "" },
];

export function guideChoice(id: GuideId): GuideChoice {
  return GUIDE_CHOICES.find((choice) => choice.id === id) ?? GUIDE_CHOICES[GUIDE_CHOICES.length - 1];
}

/** Gemarkeerd vak op een afbeelding, in procent: links, boven, breedte, hoogte.
 *  Procenten, zodat het vak mee schaalt met de breedte van het venster. */
export type Highlight = [number, number, number, number];

export type GuideStep = {
  title: string;
  text: string;
  image: string | null;
  highlights: Highlight[];
  /** Knop die een pagina opent, bv. de juiste instellingen in Outlook. */
  button: { label: string; url: string } | null;
};

// Rechtstreeks naar Gedeelde agenda's. Getest op 2026-12-08: Microsoft stuurt door
// naar outlook.cloud.microsoft, dus de link blijft werken.
const OUTLOOK_SETTINGS = "https://outlook.office.com/calendar/options/calendar/SharedCalendars";
// Instellingen van Google Agenda en Agenda op iCloud.com. De woorden in de stappen komen uit
// de Nederlandse hulppagina's (nagekeken op 2026-12-14): Google "Je agenda synchroniseren met een
// andere computer-app" (support.google.com/calendar/answer/37648) en Apple "Een agenda delen op
// iCloud.com" (support.apple.com/nl-be/guide/icloud/mm6b1a9479). Geen schermafbeeldingen: die
// zouden een echte agenda tonen.
const GOOGLE_SETTINGS = "https://calendar.google.com/calendar/r/settings";
const ICLOUD_CALENDAR = "https://www.icloud.com/calendar/";

export const GUIDES: Record<GuideId, GuideStep[]> = {
  canvas: [
    {
      title: "Open je kalender in Canvas",
      text: "Open Canvas en klik links op Kalender. Rechtsonder, onder de lijst met kalenders, staat Kalenderfeed. Klik erop.",
      image: "/guide/canvas-1-kalender.webp",
      highlights: [[74.4, 96.5, 12.7, 3.5]],
      button: null,
    },
    {
      title: "Kopieer de link",
      text: "Er opent een venster met een lange link. Selecteer de hele link, kopieer hem met Ctrl+C en plak hem hieronder.",
      image: "/guide/canvas-2-feed.webp",
      highlights: [[6.5, 61.2, 83.0, 24.8]],
      button: null,
    },
  ],
  outlook: [
    {
      title: "Open Gedeelde agenda's",
      text: "Open Outlook op het web en ga naar Instellingen, Agenda, Gedeelde agenda's. Sneller: de knop hieronder opent die pagina meteen.",
      image: "/guide/outlook-1-gedeelde-agendas.webp",
      highlights: [
        [4.9, 33.0, 10.2, 3.6],
        [24.8, 29.1, 15.0, 3.6],
      ],
      button: { label: "Open Outlook-instellingen", url: OUTLOOK_SETTINGS },
    },
    {
      title: "Kies je agenda",
      text: "Scroll naar Agenda publiceren. Kies bij Agenda selecteren je agenda. Meestal heet die gewoon Agenda.",
      image: "/guide/outlook-2-agenda-kiezen.webp",
      highlights: [[3.7, 56.2, 49.1, 29.2]],
      button: null,
    },
    {
      title: "Kies alle details en publiceer",
      text: `Kies Kan alle details weergeven, zodat ${APP_NAME} ook het lokaal en de docent toont. Klik daarna op Publiceren. Staan de links er al? Dan sla je deze stap over.`,
      image: "/guide/outlook-3-machtigingen.webp",
      highlights: [
        [3.7, 55.9, 61.1, 41.2],
        [69.6, 55.3, 18.9, 10.0],
      ],
      button: null,
    },
    {
      title: "Kopieer de ICS-link",
      text: "Klik met de rechtermuisknop op de link naast ICS en kies Linkadres kopiëren. Plak hem hieronder.",
      image: "/guide/outlook-4-ics-link.webp",
      highlights: [[7.4, 59.6, 65.9, 31.2]],
      button: null,
    },
  ],
  google: [
    {
      title: "Open de instellingen",
      text: "Open Google Agenda op je computer. Klik rechtsboven op het tandwiel en dan op Instellingen. Sneller: de knop hieronder opent die pagina meteen.",
      image: null,
      highlights: [],
      button: { label: "Open Google Agenda", url: GOOGLE_SETTINGS },
    },
    {
      title: "Kies je agenda",
      text: "Klik links onder Instellingen voor mijn agenda's op de naam van je agenda. Klik daarna op Agenda integreren.",
      image: null,
      highlights: [],
      button: null,
    },
    {
      title: "Kopieer het geheime adres",
      text: "Kopieer de link onder Geheim adres in iCal-indeling en plak hem hieronder. Zie je dat adres niet bij een account van school of werk? Dan heeft de beheerder het uitgezet.",
      image: null,
      highlights: [],
      button: null,
    },
  ],
  icloud: [
    {
      title: "Open Agenda op iCloud.com",
      text: "Log in op iCloud.com en open Agenda. Houd de muis links op de agenda die je wilt koppelen en klik op het symbool voor delen ernaast.",
      image: null,
      highlights: [],
      button: { label: "Open iCloud Agenda", url: ICLOUD_CALENDAR },
    },
    {
      title: "Zet Openbare agenda aan",
      text: "Schakel Openbare agenda in en klik op Kopieer. Plak de link hieronder. Let op: iedereen met die link kan de agenda zien, dus deel hem niet.",
      image: null,
      highlights: [],
      button: null,
    },
  ],
  other: [
    {
      title: "Een andere agenda koppelen",
      text: "Veel agenda-apps kunnen een agenda delen als link. Zoek in de instellingen van die agenda naar iCal, ICS of agenda publiceren. Kopieer die link en plak hem hieronder.",
      image: null,
      highlights: [],
      button: null,
    },
  ],
};

/** Hint onder het linkveld, per soort. */
export const LINK_HINTS: Record<GuideId, string> = {
  canvas: "Een Canvas-link eindigt op .ics.",
  outlook: `Plakte je per ongeluk de HTML-link? Geen probleem, ${APP_NAME} zet hem zelf om.`,
  google: "Het geheime adres begint met https://calendar.google.com en eindigt op basic.ics.",
  icloud: `De link begint met webcal://. Dat is goed: ${APP_NAME} zet hem zelf om.`,
  other: "De link begint met https:// of webcal:// en eindigt meestal op .ics.",
};
