// Wat de gsm onthoudt, in IndexedDB. De sleutel staat er als CryptoKey die het script niet kan
// uitlezen (`extractable: false`): IndexedDB bewaart zo'n sleutel zonder ze ooit als bytes te tonen.
//
// Er staat nooit een koppelgeheim in: na het koppelen is alleen de afgeleide sleutel nog nodig.
import type { QuickAdd } from "../lib/quickadd.ts";
import type { Snapshot, Why } from "../lib/phone/command.ts";
import type { Change } from "../lib/phone/change.ts";

export type StoredPairing = {
  id: string;
  phoneToken: string;
  /** Gemaakt bij de claim, alleen op deze gsm. Zonder dit is de QR-code alleen niet genoeg. */
  deviceSecret: string;
  key: CryptoKey;
};

/** Een opdracht in het postvak. */
export type OutboxItem = {
  id: string;
  /** Wat de gsm begreep bij toevoegen, om in de lijst te tonen. */
  quick?: QuickAdd;
  /** Een wijziging aan een blok uit de kopie (stap 3): verplaatsen, verwijderen, gaat niet door. */
  change?: Change;
  /** "Ongedaan maken": het id van de opdracht die terug moet. Zo'n regel staat niet apart in de lijst. */
  undoOf?: string;
  text: string;
  /** De versleutelde opdracht: zo gaat ze later zonder internet ook ongewijzigd weg. */
  blob: string;
  made: string;
  /** saved: nog niet bij de server. waiting: bij de server, de pc moet ze nog ophalen. */
  state: "saved" | "waiting" | "done" | "failed";
  why?: Why;
};

export type Saved = {
  pairing: StoredPairing | null;
  snapshot: Snapshot | null;
  outbox: OutboxItem[];
  /** Het nummer van het laatste ontvangstbewijs dat de gsm al heeft. */
  receiptSeq: number;
  /**
   * "AI gebruiken" (stap 3). Uit tot je het zelf aanzet, per gsm. Ontkoppelen wist het mee: een
   * nieuwe koppeling begint weer met AI uit.
   */
  ai: boolean;
};

const DB_NAME = "onefold-gsm";
const STORE = "kv";
const KEYS = ["pairing", "snapshot", "outbox", "receiptSeq", "ai"] as const;
type Key = (typeof KEYS)[number];

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await openDb();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request ? request.result : undefined);
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export async function load(): Promise<Saved> {
  const values = await Promise.all(KEYS.map((key) => run<unknown>("readonly", (store) => store.get(key))));
  const [pairing, snapshot, outbox, receiptSeq, ai] = values;
  return {
    pairing: (pairing as StoredPairing | undefined) ?? null,
    snapshot: (snapshot as Snapshot | undefined) ?? null,
    outbox: (outbox as OutboxItem[] | undefined) ?? [],
    receiptSeq: Number(receiptSeq ?? 0),
    ai: ai === true,
  };
}

export async function save(key: Key, value: unknown): Promise<void> {
  // $state-objecten van Svelte zijn proxies: IndexedDB wil een gewone kopie.
  const plain = key === "pairing" || value === null ? value : JSON.parse(JSON.stringify(value));
  await run("readwrite", (store) => store.put(plain, key));
}

/** Ontkoppeld: alles weg, ook de kopie van de agenda. */
export async function wipe(): Promise<void> {
  await run("readwrite", (store) => store.clear());
}
