// Worker van onefold.zschaeken.com.
// De pagina zelf (map site/) serveert Cloudflare rechtstreeks: deze code draait alleen voor
// adressen zonder bestand, en dat zijn hier enkel de vragen van de buskaart.
//
// Waarom een doorgeefroute: De Lijn geeft open data alleen met een persoonlijke sleutel.
// Die sleutel mag niet in de app (de repo is publiek en een setup kan je uitpakken), dus hij
// staat hier als geheim: `npx wrangler@4 secret put DELIJN_KEY`. De app vraagt deze Worker,
// de Worker vraagt De Lijn en geeft een klein, eigen antwoord terug.
//
// Wat hier binnenkomt: de zoekterm voor een halte of het nummer van een halte. Niets anders,
// en de Worker bewaart niets (geen logboek, geen database). Antwoorden blijven kort in de
// cache van Cloudflare, zodat veel gebruikers aan dezelfde halte De Lijn maar een keer vragen.

const KERN = "https://api.delijn.be/DLKernOpenData/api/v1";
const ZOEK = "https://api.delijn.be/DLZoekOpenData/v1";

/** Vertrektijden veranderen snel, maar vaker dan om de 30 seconden vragen helpt niemand. */
const DEPARTURES_SECONDS = 30;
/** Haltes en lijnnummers veranderen bijna nooit. */
const STOPS_SECONDS = 24 * 60 * 60;
const LINE_SECONDS = 7 * 24 * 60 * 60;
/** Genoeg vertrekken om er na het filter op richting nog drie over te houden. */
const MAX_DEPARTURES = 12;
/** Een groot station heeft veel perrons (Leuven Station: 15). */
const MAX_STOPS = 16;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/bus/")) return new Response("Niet gevonden", { status: 404 });
    if (request.method !== "GET") return reply({ fout: "alleen GET" }, 405);
    if (!env.DELIJN_KEY) return reply({ fout: "de busdienst heeft nog geen sleutel" }, 503);

    try {
      if (url.pathname === "/api/bus/haltes") return await searchStops(url, env, ctx);
      if (url.pathname === "/api/bus/vertrek") return await departures(url, env, ctx);
      return reply({ fout: "onbekende vraag" }, 404);
    } catch (err) {
      // Een fout van De Lijn zelf krijgt zijn eigen code mee (zie ask), de rest is "geen antwoord".
      const status = err instanceof UpstreamError ? err.status : 502;
      return reply({ fout: "De Lijn gaf geen antwoord" }, status);
    }
  },
};

class UpstreamError extends Error {
  constructor(status) {
    super(`De Lijn ${status}`);
    // 401 en 403: de sleutel is fout of verlopen. Dat is ons probleem, niet dat van de gebruiker.
    this.status = status === 401 || status === 403 ? 503 : status === 404 || status === 429 ? status : 502;
  }
}

function reply(body, status = 200, seconds = 0) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": seconds > 0 ? `public, max-age=${seconds}` : "no-store",
    },
  });
}

/** Vraagt De Lijn, met de sleutel in de header (nooit in het adres). */
async function ask(env, address) {
  const response = await fetch(address, {
    headers: { "Ocp-Apim-Subscription-Key": env.DELIJN_KEY, Accept: "application/json" },
  });
  if (!response.ok) throw new UpstreamError(response.status);
  return response.json();
}

/**
 * Geeft het bewaarde antwoord voor `key`, of maakt het met `make` en bewaart het `seconds` lang.
 * De sleutel is een adres op ons eigen domein, zodat de cache bij deze site hoort.
 */
async function cached(ctx, key, seconds, make) {
  const cache = caches.default;
  const hit = await cache.match(key);
  if (hit) return hit;
  const response = reply(await make(), 200, seconds);
  ctx.waitUntil(cache.put(key, response.clone()));
  return response;
}

// ---- Haltes zoeken ----

async function searchStops(url, env, ctx) {
  const query = (url.searchParams.get("q") ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  if (query.length < 2 || query.length > 40 || /[\u0000-\u001f]/.test(query)) {
    return reply({ fout: "typ minstens twee letters van de halte" }, 400);
  }
  const key = `${url.origin}/api/bus/haltes?q=${encodeURIComponent(query)}`;
  return cached(ctx, key, STOPS_SECONDS, async () => {
    const data = await ask(env, `${ZOEK}/zoek/haltes/${encodeURIComponent(query)}?maxAantalHits=${MAX_STOPS}`);
    const stops = (Array.isArray(data?.haltes) ? data.haltes : [])
      .map((stop) => ({
        nummer: String(stop?.haltenummer ?? ""),
        naam: String(stop?.omschrijving ?? "").trim(),
        // De zoekdienst geeft (nagekeken op 2026-12-14) geen gemeente mee, de kerndienst wel.
        gemeente: String(stop?.omschrijvingGemeente ?? "").trim(),
      }))
      .filter((stop) => /^\d{5,6}$/.test(stop.nummer) && stop.naam);
    return { haltes: stops };
  });
}

// ---- Vertrekken aan een halte ----

async function departures(url, env, ctx) {
  const stop = url.searchParams.get("halte") ?? "";
  if (!/^\d{5,6}$/.test(stop)) return reply({ fout: "dat is geen haltenummer" }, 400);
  const key = `${url.origin}/api/bus/vertrek?halte=${stop}`;
  return cached(ctx, key, DEPARTURES_SECONDS, async () => {
    // Het eerste cijfer van het haltenummer is de entiteit (de provincie), zo wil De Lijn het.
    const data = await ask(env, `${KERN}/haltes/${stop[0]}/${stop}/real-time?maxAantalDoorkomsten=${MAX_DEPARTURES}`);
    const passes = [];
    for (const group of Array.isArray(data?.halteDoorkomsten) ? data.halteDoorkomsten : []) {
      for (const pass of Array.isArray(group?.doorkomsten) ? group.doorkomsten : []) passes.push(pass);
    }
    const leaving = [];
    for (const pass of passes) {
      const line = await publicLine(url, env, ctx, pass);
      const statuses = [].concat(pass?.predictionStatussen ?? []);
      leaving.push({
        lijn: line,
        bestemming: String(pass?.bestemming ?? "").trim(),
        gepland: String(pass?.dienstregelingTijdstip ?? ""),
        // De handleiding zegt doorkomstTijdstip, de echte API stuurt real-timeTijdstip (nagekeken).
        // Zonder live positie (GEENREALTIME) is er geen van beide: dan blijft alleen het geplande uur.
        verwacht: String(pass?.["real-timeTijdstip"] ?? pass?.doorkomstTijdstip ?? "") || null,
        geschrapt: pass?.status === "CANCELLED" || statuses.includes("GESCHRAPT"),
      });
    }
    return { vertrek: leaving.filter((item) => item.gepland) };
  });
}

/**
 * Het lijnnummer dat op de bus staat ("2", "N1"). De Lijn geeft in de vertrekken een intern
 * nummer; het publieke nummer vraagt een extra vraag per lijn, die een week bewaard blijft.
 */
async function publicLine(url, env, ctx, pass) {
  if (pass?.lijnnummerPubliek) return String(pass.lijnnummerPubliek);
  const entity = String(pass?.entiteitnummer ?? "");
  const number = String(pass?.lijnnummer ?? "");
  if (!/^\d{1,2}$/.test(entity) || !/^\d{1,6}$/.test(number)) return number;
  try {
    const response = await cached(ctx, `${url.origin}/api/bus/lijn/${entity}/${number}`, LINE_SECONDS, async () => {
      const line = await ask(env, `${KERN}/lijnen/${entity}/${number}`);
      return { publiek: String(line?.lijnnummerPubliek ?? number) };
    });
    return (await response.json()).publiek;
  } catch {
    // Zonder publiek nummer toont de kaart het interne: beter dan geen vertrek.
    return number;
  }
}
