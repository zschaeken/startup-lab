// De gsm praat alleen met onze Worker (`worker/gsm.js`), op hetzelfde adres als de app zelf.
// Alles wat meegaat is versleuteld, behalve het id van de koppeling en de tokens in de kop.
import type { StoredPairing } from "./store.ts";

const API = "/api/gsm";
const TIMEOUT_MS = 15_000;

/** Een mislukte vraag. `status` 0: geen internet of geen antwoord. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function auth(pairing: Pick<StoredPairing, "id" | "phoneToken" | "deviceSecret">): string {
  return `Bearer ${pairing.id}.${pairing.phoneToken}.${pairing.deviceSecret}`;
}

async function call(method: string, path: string, authorization: string, body?: unknown): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(API + path, {
      method,
      headers: { Authorization: authorization, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new ApiError(0, "Geen internet.");
  }
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, String((answer as { fout?: string }).fout ?? `fout ${response.status}`));
  return answer;
}

/** De eerste keer: deze gsm meldt zich met zijn eigen toestelgeheim. */
export function claim(pairing: Pick<StoredPairing, "id" | "phoneToken" | "deviceSecret">) {
  return call("POST", "/claim", auth(pairing));
}

export type PhoneAnswer = {
  kopie: { versie: number; blob: string } | null;
  bewijzen: { id: string; seq: number; blob: string }[];
  wachtend: string[];
  pc_dag: string | null;
};

/** De kopie als er een nieuwere is, en de ontvangstbewijzen na `after`. */
export function fetchNews(pairing: StoredPairing, version: number, after: number) {
  return call("GET", `/toestel?versie=${version}&na=${after}`, auth(pairing)) as Promise<PhoneAnswer>;
}

/** Een versleutelde opdracht. Hetzelfde id twee keer sturen geeft er maar een. */
export function sendCommand(pairing: StoredPairing, id: string, blob: string) {
  return call("POST", "/opdracht", auth(pairing), { id, blob });
}

/**
 * Eén zin naar het AI-model op onze server (stap 3). Alleen als "AI gebruiken" aan staat en na
 * een tik op "Vraag het AI-model". Alleen de zin gaat mee: geen datum en niets van je agenda.
 * Dit is de enige vraag die niet versleuteld is: het model moet de zin kunnen lezen.
 */
export async function askAi(pairing: StoredPairing, sentence: string): Promise<unknown> {
  const answer = (await call("POST", "/ai", auth(pairing), { zin: sentence })) as { antwoord?: unknown };
  return answer.antwoord ?? null;
}

export function unpair(pairing: StoredPairing) {
  return call("DELETE", "/koppeling", auth(pairing));
}
