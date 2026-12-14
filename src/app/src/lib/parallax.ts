// Proef: de foto achter de app schuift een paar pixels mee met de muis. Dit breekt met opzet
// de regel dat de lagen met de foto nooit bewegen, dus het staat uit tot de gebruiker het
// aanzet, en het blijft alleen als de metingen in de echte app goed zijn.

/** Waar het venster de keuze onthoudt. Een proef: nog niet in de database. */
export const MOVE_KEY = "onefold-bg-move";
/** Zoveel pixels schuift de foto hoogstens, in elke richting. */
export const MAX_SHIFT = 10;
/** Zoveel steekt de foto buiten het venster (zie `.wallpaper.moving`): meer dan `MAX_SHIFT`,
 *  zodat er bij het schuiven nooit een rand te zien is. */
export const BLEED = 16;

/** Staat de proef aan? Zonder opslag (of bij een fout): uit. */
export function moveWanted(): boolean {
  try {
    return localStorage.getItem(MOVE_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveMove(on: boolean) {
  try {
    if (on) localStorage.setItem(MOVE_KEY, "1");
    else localStorage.removeItem(MOVE_KEY);
  } catch {
    // Geen opslag: de proef werkt dan tot je de app sluit.
  }
}

/**
 * Hoeveel de foto verschuift voor een muis op (x, y) in een venster van die grootte. In het
 * midden niets, tegen de rand `MAX_SHIFT`, en tegen de muis in: zo lijkt de foto verder weg.
 */
export function shift(x: number, y: number, width: number, height: number): { x: number; y: number } {
  const part = (at: number, size: number) => {
    if (!(size > 0)) return 0;
    const fromMiddle = Math.max(-1, Math.min(1, (at / size - 0.5) * 2));
    // Een tiende pixel is fijn genoeg, en -0 wordt gewoon 0.
    return Math.round(-fromMiddle * MAX_SHIFT * 10) / 10 || 0;
  };
  return { x: part(x, width), y: part(y, height) };
}
