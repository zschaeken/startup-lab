// Beweging in de app. CSS leest de tokens uit theme.css zelf (--dur-fast, --ease-out).
// Een Svelte-overgang leest geen CSS en krijgt een getal: daarom staan dezelfde waarden hier,
// en worden ze 0 als de gebruiker "minder beweging" aanzette in Windows of macOS.
//
// Regels: alleen transform en opacity, nooit de lagen met de foto (.app, .wallpaper),
// tussen 120 en 320 ms, niets dat blijft lopen als er niets verandert.
import { tick } from "svelte";
import { cubicOut } from "svelte/easing";

export const FAST = 120;
export const MEDIUM = 200;
export const SLOW = 320;

const lessMotion = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;

export function reduced(): boolean {
  return lessMotion?.matches ?? false;
}

/** De duur, of 0 bij "minder beweging". */
export function ms(duration: number): number {
  return reduced() ? 0 : duration;
}

type Options = { duration?: number; delay?: number; from?: number; origin?: string; y?: number };

/** Vervagen, voor de waas achter een venster. */
export function fade(_node: Element, { duration = MEDIUM, delay = 0 }: Options = {}) {
  return { delay, duration: ms(duration), css: (t: number) => `opacity: ${t}` };
}

/** Een klein beetje groeien en vervagen, voor vensters, popovers en kaarten.
 *  Na afloop blijft er geen transform achter: de datumkiezer (position: fixed) in een
 *  venster moet op de juiste plek blijven openen. */
export function pop(_node: Element, { duration = MEDIUM, delay = 0, from = 0.96, origin = "center" }: Options = {}) {
  return {
    delay,
    duration: ms(duration),
    easing: cubicOut,
    css: (t: number) => `opacity: ${t}; transform: scale(${from + (1 - from) * t}); transform-origin: ${origin}`,
  };
}

/** Een menu valt een paar pixels uit zijn knop. */
export function drop(_node: Element, { duration = FAST, y = -6 }: Options = {}) {
  return {
    duration: ms(duration),
    easing: cubicOut,
    css: (t: number) => `opacity: ${t}; transform: translateY(${(1 - t) * y}px)`,
  };
}

// Telt de overgangen, zodat een oude die afloopt het soort van een nieuwe niet wist.
let running = 0;

/** Soorten overgang. theme.css kiest per soort welke delen bewegen. */
export type TransitionKind = "place" | "settings" | "agenda-fade" | "agenda-next" | "agenda-prev";

/** Voert `update` uit met een korte overgang van het oude naar het nieuwe beeld
 *  (View Transitions API). `kind` komt als data-vt op <html>. Bestaat de API niet, of wil
 *  de gebruiker minder beweging, dan gebeurt de wijziging gewoon meteen.
 *  Klaar zodra de wijziging in beeld staat: wie hierop wacht, wacht niet op de animatie. */
export async function viewTransition(kind: TransitionKind, update: () => unknown): Promise<void> {
  if (typeof document.startViewTransition !== "function" || reduced()) {
    await update();
    return;
  }
  const mine = ++running;
  const root = document.documentElement;
  root.dataset.vt = kind;
  const transition = document.startViewTransition(async () => {
    await update();
    await tick();
  });
  // Het soort pas weghalen als de animatie voorbij is, en alleen als er intussen geen
  // nieuwe overgang begon. Een afgebroken overgang is geen fout: het nieuwe beeld staat er.
  transition.finished
    .catch(() => {})
    .then(() => {
      if (mine === running) delete root.dataset.vt;
    });
  // Een fout in `update` zelf gaat wel door naar wie de overgang vroeg.
  await transition.updateCallbackDone;
}
