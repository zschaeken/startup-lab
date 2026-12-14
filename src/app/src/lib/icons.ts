// De eigen iconen van de app (Figma, sectie "7. Iconen"). Zelf getekend, niet uit een pakket:
// een icoon is hier een paar lijnen tekst, dus de hele set weegt minder dan 4 KB.
//
// Regels van de set, zodat een nieuw icoon erbij past:
// - raster van 24 x 24, tekenen tussen 3 en 21;
// - een lijn van 1,75 dik met ronde uiteinden (staat in Icon.svelte);
// - rechte lijnen en schuine kanten van 45 graden waar het kan, zoals de vouw in het logo;
// - bladen (agenda, taken) krijgen een omgevouwen hoek rechts onderaan;
// - hoogstens vier lijnen per icoon, geen vullingen, kleurverloop of afbeeldingen.

export const ICONS = {
  // Plaatsen
  home: ["M4 10.5 12 4l8 6.5V19a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z", "M10 21v-5.5h4V21"],
  calendar: [
    "M6 5h12a3 3 0 0 1 3 3v8l-5 5H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3z",
    "M21 16h-3a2 2 0 0 0-2 2v3",
    "M3 10h18",
    "M8 3v4M16 3v4",
  ],
  settings: [
    "M4 8h9M17 8h3M15 6a2 2 0 1 0 0 4a2 2 0 1 0 0-4",
    "M4 16h3M11 16h9M9 14a2 2 0 1 0 0 4a2 2 0 1 0 0-4",
  ],

  // Kaarten en soorten agenda's. Canvas en Outlook krijgen een eigen neutraal teken
  // (taken en lessen), niet het logo van het merk.
  tasks: [
    "M7 3h10a2 2 0 0 1 2 2v11l-5 5H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z",
    "M19 16h-3a2 2 0 0 0-2 2v3",
    "m8.5 10.5 2.5 2.5 4.5-4.5",
  ],
  news: [
    "M7 3h10a2 2 0 0 1 2 2v11l-5 5H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z",
    "M19 16h-3a2 2 0 0 0-2 2v3",
    "M9 8h6M9 12h6",
    "M9 16h2",
  ],
  bars: ["M4 20h16", "M7 16v-5", "M12 16V6", "M17 16V9"],
  // Trein: een bak met een raam en twee wielen, en de rails eronder.
  train: ["M8 3h8a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z", "M5 10h14", "M9 13.5h.01M15 13.5h.01", "m8 21 2-4m6 4-2-4"],
  // Bus: langer en hoger dan de trein, met een ruit over de hele breedte en twee wielen recht onder.
  bus: ["M6 3h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M4 11h16", "M8 14.5h.01M16 14.5h.01", "M7 18v3m10-3v3"],
  // Route: van een punt naar een punt langs een bocht, zoals een reis met een overstap.
  route: ["M6 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4z", "M18 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4z", "M8 19h7.5a3.5 3.5 0 0 0 0-7h-7a3.5 3.5 0 0 1 0-7H16"],
  // Spaardoel: een munt met een vlag erboven.
  coin: ["M12 9a6 6 0 1 0 0 12a6 6 0 1 0 0-12", "M12 12.5v5", "M12 9V3h5l-1.5 2 1.5 2h-5"],
  // Eigen feed: het bekende teken van RSS, twee bogen en een punt.
  rss: ["M5 4a15 15 0 0 1 15 15", "M5 10a9 9 0 0 1 9 9", "M5.5 18.5h.01"],
  // Weekoverzicht: drie regels tekst met een vonkje, voor "je week in drie zinnen".
  summary: ["M4 7h9M4 12h12M4 17h8", "M18 3v4M16 5h4"],
  hourglass: ["M7 3h10M7 21h10", "M8 3v3.5l4 5.5 4-5.5V3", "M8 21v-3.5l4-5.5 4 5.5V21"],
  briefcase: [
    "M5 8h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z",
    "M9 8V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2",
    "M3 13h18",
  ],
  lessons: ["M2.5 9 12 4.5 21.5 9 12 13.5z", "M6.5 11v4.5c0 1 2.5 2.5 5.5 2.5s5.5-1.5 5.5-2.5V11", "M21.5 9v5"],
  clock: ["M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18", "M12 7.5V12l3 2"],
  image: [
    "M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z",
    "M9 7.5a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3",
    "m3.5 17 5-5 5 5M12 15.5l3-3 5.5 5.5",
  ],
  link: ["M9 7H7a5 5 0 0 0 0 10h2", "M15 7h2a5 5 0 0 1 0 10h-2", "M8.5 12h7"],
  folder: ["M3 7a2 2 0 0 1 2-2h4l2.5 3H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"],
  layers: ["M12 4 3.5 8.5 12 13l8.5-4.5z", "m3.5 12.5 8.5 4.5 8.5-4.5", "m3.5 16.5 8.5 4.5 8.5-4.5"],
  flag: ["M5 21V4", "M5 4h11l-2.5 4.5L16 13H5"],
  info: ["M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18", "M12 11v5.5", "M12 7.5h.01"],
  lock: ["M6 11h12v9H6z", "M8.5 11V7.5a3.5 3.5 0 0 1 7 0V11"],

  // Een afgevinkte taak (takenlijst, deadline die klaar is).
  check: ["m5 12.5 4.5 4.5L19 7.5"],
  checklist: ["m4 6.5 1.5 1.5L8 5.5", "M11.5 7H20", "m4 12.5 1.5 1.5L8 11.5", "M11.5 13H20", "M4.5 19h2.5M11.5 19H17"],

  // Acties
  plus: ["M12 5v14M5 12h14"],
  minus: ["M5 12h14"],
  // Twee schuine streepjes: de hoek waaraan je een kaart groter trekt.
  grip: ["M19 11 11 19", "M19 16l-3 3"],
  // Vier pijlen: iets in zijn vak verschuiven (de foto in de fotokaart).
  move: ["M12 3v18M3 12h18", "m9.5 5.5 2.5-2.5 2.5 2.5M9.5 18.5 12 21l2.5-2.5", "M5.5 9.5 3 12l2.5 2.5M18.5 9.5 21 12l-2.5 2.5"],
  close: ["M6 6l12 12M18 6 6 18"],
  search: ["M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13", "m20 20-4.9-4.9"],
  pencil: ["M4 20l1-4L16.5 4.5a2.12 2.12 0 0 1 3 3L8 19z", "m14.5 6.5 3 3"],
  trash: ["M4 7h16", "M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2", "M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12"],
  refresh: ["M19.5 14.7A8 8 0 1 1 17.66 6.34L20 8.7", "M20 3.5v5.2h-5.2"],
  undo: ["M8 5 4 9l4 4", "M4 9h10.5a5.5 5.5 0 0 1 0 11H9"],
  arrowUpRight: ["M8 7h9v9", "M17 7 7 17"],
  chevronDown: ["m7 10 5 5 5-5"],
  chevronLeft: ["m14 7-5 5 5 5"],
  chevronRight: ["m10 7 5 5-5 5"],
} as const;

export type IconName = keyof typeof ICONS;
