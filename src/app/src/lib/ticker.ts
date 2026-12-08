// Een tik per minuut, precies op de minuutgrens, en alleen zolang het venster te zien is.
// Zonder uitlijnen loopt de klok tot 59 seconden achter: wie om 20:35:50 opent,
// zou pas om 20:36:50 "20:36" zien.

const MINUTE_MS = 60_000;
// Net na de grens mikken: een timer die een paar ms te vroeg afgaat, zou nog de oude minuut tonen.
const AFTER_MS = 20;

function untilNextMinute(): number {
  const now = new Date();
  return MINUTE_MS - (now.getSeconds() * 1000 + now.getMilliseconds()) + AFTER_MS;
}

/** Roept `tick` elke minuut aan. Geeft een functie terug die de timer stopt. */
export function everyMinute(tick: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;

  // Elke keer opnieuw uitlijnen in plaats van setInterval: zo schuift de tik niet weg
  // als de computer even sliep of het venster traag was.
  function plan() {
    timer = setTimeout(() => {
      tick();
      plan();
    }, untilNextMinute());
  }

  // Verborgen venster (geminimaliseerd): er is niets te tonen, dus geen timer die de
  // computer wakker houdt. Komt het venster terug, dan meteen bijwerken.
  function onVisibility() {
    clearTimeout(timer);
    if (document.hidden) return;
    tick();
    plan();
  }

  document.addEventListener("visibilitychange", onVisibility);
  if (!document.hidden) plan();
  return () => {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisibility);
  };
}
