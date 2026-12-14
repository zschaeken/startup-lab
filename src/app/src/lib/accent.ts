// Keuzes voor Instellingen > Weergave: accentkleur en tekstgrootte.
// De kleuren zelf staan in theme.css (data-accent), de namen ook in hub-core (appearance.rs).

import type { AccentName } from "./types.ts";

/** De bolletjes in Instellingen. `hex` is dezelfde kleur als --accent in theme.css. */
export const ACCENTS: { id: AccentName; label: string; hex: string }[] = [
  { id: "orange", label: "Oranje", hex: "#dc5200" },
  { id: "blue", label: "Blauw", hex: "#0a66d6" },
  { id: "green", label: "Groen", hex: "#1f7a3a" },
  { id: "teal", label: "Blauwgroen", hex: "#00796b" },
  { id: "indigo", label: "Indigo", hex: "#4f46e5" },
  { id: "purple", label: "Paars", hex: "#7b3fc4" },
  { id: "pink", label: "Roze", hex: "#c2185b" },
  { id: "graphite", label: "Grafiet", hex: "#4a4a55" },
];

/** Waar het venster het thema onthoudt voor de volgende start. Dezelfde naam staat in app.html. */
export const THEME_KEY = "onefold-theme";

/** Zoom van het venster bij tekstgrootte Groot. Meer past niet in het venster van 720 px hoog
 *  zonder dat de weekweergave moet schuiven voor een gewone schooldag. */
export const LARGE_ZOOM = 1.125;
