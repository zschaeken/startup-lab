// Worker van onefold.zschaeken.com.
// De pagina zelf (map site/, ook de gsm-app in site/gsm/) serveert Cloudflare rechtstreeks: deze
// code draait alleen voor adressen zonder bestand. Dat zijn twee soorten vragen:
// - /api/reis/... van de kaart Openbaar vervoer (hieronder);
// - /api/gsm/... van Onefold op je gsm (worker/gsm.js). Die bewaart versleutelde blobs in D1.
//
// De kaart plant een reis met bus, tram, metro en trein samen. Dat doet Transitous
// (transitous.org), een gratis routeplanner van vrijwilligers voor heel Europa, met de
// dienstregeling en live tijden van De Lijn, NMBS, MIVB en TEC.
// Hun regels (transitous.org/api, gelezen op 2026-12-14): alleen voor open source en niet
// commercieel, een User-Agent met app en contact, een zichtbare link naar transitous.org/sources,
// en overleg als het veel vragen worden (meer dan 720 routes per dag).
//
// Waarom via deze Worker: Transitous ziet dan het IP-adres van de Worker en niet dat van de
// gebruiker, de antwoorden blijven kort in de cache, en een andere planner kiezen kan hier
// zonder de app te vervangen. Voor reizen bewaart de Worker niets (geen logboek, geen database).

import { cleanUp, handleGsm } from "./gsm.js";

const API = "https://api.transitous.org/api";
const USER_AGENT = "Onefold/0.1 (https://onefold.zschaeken.com)";
/** Zoeken naar plaatsen leunt naar België (Brussel), zodat "Kerkstraat 1" hier blijft. */
const BELGIUM = "50.85,4.35";
/** Plaatsen veranderen niet, een plan wel (live tijden). */
const PLACES_SECONDS = 24 * 60 * 60;
const PLAN_SECONDS = 60;
const MAX_PLACES = 8;
const ITINERARIES = 5;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/gsm/")) return handleGsm(request, env);
    if (!url.pathname.startsWith("/api/reis/")) return new Response("Niet gevonden", { status: 404 });
    if (request.method !== "GET") return reply({ fout: "alleen GET" }, 405);
    try {
      if (url.pathname === "/api/reis/zoek") return await searchPlaces(url, ctx);
      if (url.pathname === "/api/reis/plan") return await plan(url, ctx);
      return reply({ fout: "onbekende vraag" }, 404);
    } catch (err) {
      const status = err instanceof UpstreamError ? err.status : 502;
      return reply({ fout: "de routeplanner gaf geen antwoord" }, status);
    }
  },

  // Eén keer per dag (Cron Trigger in wrangler.jsonc): oude koppelingen en opdrachten opruimen.
  async scheduled(event, env, ctx) {
    ctx.waitUntil(cleanUp(env));
  },
};

class UpstreamError extends Error {
  constructor(status) {
    super(`Transitous ${status}`);
    this.status = status === 429 ? 429 : status === 400 || status === 404 ? 404 : 502;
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

async function ask(address) {
  const response = await fetch(address, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } });
  if (!response.ok) throw new UpstreamError(response.status);
  return response.json();
}

/** Het bewaarde antwoord voor `key`, of een nieuw dat `seconds` lang bewaard blijft. */
async function cached(ctx, key, seconds, make) {
  const cache = caches.default;
  const hit = await cache.match(key);
  if (hit) return hit;
  const response = reply(await make(), 200, seconds);
  ctx.waitUntil(cache.put(key, response.clone()));
  return response;
}

// ---- Plaatsen zoeken: een halte, een station, een adres of een plek ----

const KINDS = { STOP: "halte", ADDRESS: "adres", PLACE: "plek" };

async function searchPlaces(url, ctx) {
  const query = (url.searchParams.get("q") ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  if (query.length < 2 || query.length > 60 || /[\u0000-\u001f]/.test(query)) {
    return reply({ fout: "typ minstens twee letters" }, 400);
  }
  const key = `${url.origin}/api/reis/zoek?q=${encodeURIComponent(query)}`;
  return cached(ctx, key, PLACES_SECONDS, async () => {
    const found = await ask(`${API}/v1/geocode?text=${encodeURIComponent(query)}&language=nl&place=${BELGIUM}&placeBias=2`);
    const places = (Array.isArray(found) ? found : [])
      .map((place) => ({
        naam: String(place?.name ?? "").trim(),
        // De gemeente: het gebied dat Transitous als standaard aanduidt.
        gemeente: String((place?.areas ?? []).find((area) => area?.default)?.name ?? "").trim(),
        soort: KINDS[place?.type] ?? "plek",
        lat: round(place?.lat),
        lon: round(place?.lon),
      }))
      .filter((place) => place.naam && place.lat !== null && place.lon !== null)
      .slice(0, MAX_PLACES);
    return { plaatsen: places };
  });
}

/** Vijf cijfers na de komma is ongeveer een meter: genoeg, en niet preciezer dan nodig. */
function round(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number * 1e5) / 1e5 : null;
}

// ---- Een reis plannen ----

const POINT = /^-?\d{1,2}(\.\d{1,6})?,-?\d{1,3}(\.\d{1,6})?$/;
/** Een cursor van Transitous: letters, cijfers en wat base64 gebruikt. */
const CURSOR = /^[A-Za-z0-9+/=_|:-]{1,400}$/;

async function plan(url, ctx) {
  const from = url.searchParams.get("van") ?? "";
  const to = url.searchParams.get("naar") ?? "";
  const cursor = url.searchParams.get("verder") ?? "";
  if (!POINT.test(from) || !POINT.test(to) || from === to || (cursor && !CURSOR.test(cursor))) {
    return reply({ fout: "dat is geen geldige plaats" }, 400);
  }
  const key = `${url.origin}/api/reis/plan?van=${from}&naar=${to}&verder=${encodeURIComponent(cursor)}`;
  return cached(ctx, key, PLAN_SECONDS, async () => {
    const query = new URLSearchParams({ fromPlace: from, toPlace: to, numItineraries: String(ITINERARIES) });
    if (cursor) query.set("pageCursor", cursor);
    const data = await ask(`${API}/v5/plan?${query.toString()}`);
    const trips = (Array.isArray(data?.itineraries) ? data.itineraries : []).map(trip).filter((item) => item.stukken.length > 0);
    return { reizen: trips, later: typeof data?.nextPageCursor === "string" ? data.nextPageCursor : null };
  });
}

/** Wat de kaart van een reis toont: vertrek, aankomst en de stukken (wandelen, bus, trein...). */
function trip(itinerary) {
  return {
    vertrek: String(itinerary?.startTime ?? ""),
    aankomst: String(itinerary?.endTime ?? ""),
    overstappen: Number(itinerary?.transfers ?? 0),
    stukken: (Array.isArray(itinerary?.legs) ? itinerary.legs : []).map(leg),
  };
}

function leg(part) {
  const walking = part?.mode === "WALK";
  return {
    soort: modeOf(part?.mode),
    lijn: walking ? "" : String(part?.routeShortName || part?.displayName || "").trim(),
    naam: walking ? "" : String(part?.displayName ?? "").trim(),
    richting: walking ? "" : String(part?.headsign ?? "").trim(),
    maatschappij: walking ? "" : String(part?.agencyName ?? "").trim(),
    kleur: /^[0-9a-f]{6}$/i.test(part?.routeColor ?? "") ? part.routeColor : null,
    van: String(part?.from?.name ?? "").trim(),
    naar: String(part?.to?.name ?? "").trim(),
    spoor: walking ? "" : String(part?.from?.track ?? "").trim(),
    vertrek: String(part?.startTime ?? ""),
    gepland: String(part?.scheduledStartTime ?? part?.startTime ?? ""),
    aankomst: String(part?.endTime ?? ""),
    live: part?.realTime === true,
    geschrapt: part?.cancelled === true,
    minuten: Math.round(Number(part?.duration ?? 0) / 60),
  };
}

function modeOf(mode) {
  if (mode === "WALK") return "wandelen";
  if (mode === "BUS" || mode === "COACH") return "bus";
  if (mode === "TRAM") return "tram";
  if (mode === "SUBWAY" || mode === "METRO") return "metro";
  if (mode === "FERRY") return "boot";
  if (mode === "BIKE" || mode === "CAR" || mode === "FLEX") return "ander";
  return "trein";
}
