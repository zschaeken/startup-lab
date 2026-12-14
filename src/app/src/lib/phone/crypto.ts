// Versleuteling tussen de gsm en de pc (plan: docs/product/phone-plan.md, punt 2.1).
// Alleen wat elke browser ingebouwd heeft (crypto.subtle), zodat er geen pakket nodig is.
// Rust doet exact hetzelfde in hub-core/src/crypto.rs: scripts/crypto-vectors.json bewijst dat
// beide kanten dezelfde bytes uitrekenen.
//
// Uit het koppelgeheim (32 willekeurige bytes) komen met HKDF-SHA256 drie dingen, elk met een
// eigen label: het id van de koppeling, het gsm-token en de sleutel voor AES-256-GCM.
// Een blob is: versie (1 byte) | nonce (12 bytes) | versleutelde tekst met controlecode.
// In de controle zit ook mee waar de blob hoort (koppeling, soort, opdracht of versie), zodat de
// server een blob niet op een andere plaats kan leggen.

const encoder = new TextEncoder();

export const LABELS = {
  id: "onefold-gsm id v1",
  token: "onefold-gsm token v1",
  key: "onefold-gsm key v1",
} as const;

export const BLOB_VERSION = 1;
const NONCE_BYTES = 12;
/** Het geheim in de QR-code: 32 bytes, als base64url 43 tekens. */
export const SECRET_BYTES = 32;

/** Opdracht, ontvangstbewijs of agendakopie. */
export type BlobKind = "cmd" | "rcp" | "snap";

type Bytes = Uint8Array<ArrayBuffer>;

function copy(bytes: Uint8Array): Bytes {
  const out = new Uint8Array(bytes.length);
  out.set(bytes);
  return out;
}

export function randomBytes(length: number): Bytes {
  return crypto.getRandomValues(new Uint8Array(length));
}

/** Base64url zonder "=": past in een adres en in JSON. */
export function toB64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Gooit een fout bij iets wat geen base64url is. */
export function fromB64url(text: string): Bytes {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error("geen base64url");
  const padded = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function fromHex(text: string): Bytes {
  const bytes = new Uint8Array(text.length / 2);
  for (let index = 0; index < bytes.length; index += 1) bytes[index] = parseInt(text.slice(index * 2, index * 2 + 2), 16);
  return bytes;
}

/** SHA-256 van een token, als hex. Zo bewaart de Worker een token zonder het te kennen. */
export async function sha256Hex(text: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text))));
}

/** HKDF-SHA256 (RFC 5869). Algemeen, zodat de officiële testwaarden te proberen zijn. */
export async function hkdf(ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number): Promise<Bytes> {
  const base = await crypto.subtle.importKey("raw", copy(ikm), "HKDF", false, ["deriveBits"]);
  const params = { name: "HKDF", hash: "SHA-256", salt: copy(salt), info: copy(info) };
  return new Uint8Array(await crypto.subtle.deriveBits(params, base, length * 8));
}

export type Pairing = {
  /** Id van de koppeling (16 bytes, base64url). Niet geheim: staat in elke aanvraag. */
  id: string;
  /** Het gsm-token (32 bytes, base64url). De Worker kent alleen de SHA-256 ervan. */
  phoneToken: string;
  /** AES-256-GCM. Op de gsm niet uitleesbaar (`extractable: false`). */
  key: CryptoKey;
};

const NO_SALT = new Uint8Array(0);

/** Id, gsm-token en sleutel uit het koppelgeheim. Pc en gsm rekenen hetzelfde uit. */
export async function derivePairing(secret: Uint8Array, extractable = false): Promise<Pairing> {
  if (secret.length !== SECRET_BYTES) throw new Error("het koppelgeheim heeft niet de juiste lengte");
  const id = toB64url(await hkdf(secret, NO_SALT, encoder.encode(LABELS.id), 16));
  const phoneToken = toB64url(await hkdf(secret, NO_SALT, encoder.encode(LABELS.token), 32));
  const raw = await hkdf(secret, NO_SALT, encoder.encode(LABELS.key), 32);
  const key = await crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, extractable, ["encrypt", "decrypt"]);
  raw.fill(0);
  return { id, phoneToken, key };
}

/** Wat mee in de controle zit: waar deze blob hoort. */
function context(pairId: string, kind: BlobKind, ref: string): Bytes {
  return encoder.encode(`onefold-gsm|${pairId}|${kind}|${ref}`);
}

/** Versleutelt `plain`. `nonce` alleen in tests: anders altijd nieuw en willekeurig. */
export async function seal(
  key: CryptoKey,
  pairId: string,
  kind: BlobKind,
  ref: string,
  plain: Uint8Array,
  nonce: Uint8Array = randomBytes(NONCE_BYTES),
): Promise<Bytes> {
  const params = { name: "AES-GCM", iv: copy(nonce), additionalData: context(pairId, kind, ref) };
  const sealed = new Uint8Array(await crypto.subtle.encrypt(params, key, copy(plain)));
  const blob = new Uint8Array(1 + NONCE_BYTES + sealed.length);
  blob[0] = BLOB_VERSION;
  blob.set(nonce, 1);
  blob.set(sealed, 1 + NONCE_BYTES);
  return blob;
}

/** Ontsleutelt een blob. Gooit een fout als hij veranderd is of niet op deze plaats hoort. */
export async function open(key: CryptoKey, pairId: string, kind: BlobKind, ref: string, blob: Uint8Array): Promise<Bytes> {
  if (blob.length < 1 + NONCE_BYTES + 16 || blob[0] !== BLOB_VERSION) throw new Error("onbekende blob");
  const params = { name: "AES-GCM", iv: copy(blob.subarray(1, 1 + NONCE_BYTES)), additionalData: context(pairId, kind, ref) };
  return new Uint8Array(await crypto.subtle.decrypt(params, key, copy(blob.subarray(1 + NONCE_BYTES))));
}

/** JSON versleutelen tot een base64url-tekst, zoals de Worker hem bewaart. */
export async function sealJson(key: CryptoKey, pairId: string, kind: BlobKind, ref: string, value: unknown): Promise<string> {
  return toB64url(await seal(key, pairId, kind, ref, encoder.encode(JSON.stringify(value))));
}

/** Omgekeerd. Null als de blob niet te openen is of geen JSON bevat. */
export async function openJson(key: CryptoKey, pairId: string, kind: BlobKind, ref: string, blob: string): Promise<unknown> {
  try {
    const plain = await open(key, pairId, kind, ref, fromB64url(blob));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    return null;
  }
}

/** Het koppelgeheim uit een koppellink (".../gsm/#k=..."), of uit de 43 tekens zelf. */
export function secretFromLink(text: string): Bytes | null {
  const match = /(?:#k=|^)([A-Za-z0-9_-]{43})\s*$/.exec(text.trim());
  if (!match) return null;
  try {
    const secret = fromB64url(match[1]);
    return secret.length === SECRET_BYTES ? secret : null;
  } catch {
    return null;
  }
}
