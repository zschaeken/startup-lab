// Opdrachten van de gsm, ontvangstbewijzen van de pc en de agendakopie (plan, punt 3).
// Zonder DOM, zodat `npm test` alles kan proberen. Rust (hub-core/src/phone.rs) kijkt elke
// opdracht opnieuw na met dezelfde regels: de gsm-app kan een fout hebben, de pc blijft de baas.

import type { QuickAdd, QuickTemplate } from "../quickadd.ts";
import type { ActivityKind } from "../types.ts";

export const COMMAND_VERSION = 1;
/** Alle soorten uit het plan. Sinds stap 3 voert de pc ze allemaal uit. */
export const KNOWN_KINDS = ["add", "move", "delete", "cancel", "undo"] as const;
export type CommandKind = (typeof KNOWN_KINDS)[number];

export const MAX_TITLE = 120;
/** De sleutel van een blok ("feed:Outlook:...", "activity:12"). */
export const MAX_KEY = 300;
/** Grens van de Worker voor één opdracht, op de versleutelde blob. */
export const MAX_COMMAND_BYTES = 4096;
/** Een opdracht die langer bleef liggen, voert de pc niet meer uit. */
export const OLD_DAYS = 30;

export type AddFields = {
  template_id: number | null;
  title: string;
  date: string;
  start_time: string;
  end_time: string;
  opponent: string;
};

export type AddCommand = {
  v: 1;
  id: string;
  /** Lokale tijd zonder zone, zoals "2026-12-14T15:02:11". */
  made: string;
  kind: "add";
  /** Wat je typte. Alleen om te tonen, de pc leest `add`. */
  text: string;
  by: "rules";
  add: AddFields;
};

/** Welk blok de gsm bedoelt, en wat hij ervan zag. De pc kijkt na of dat nog klopt. */
export type Target = {
  /** De sleutel uit de kopie. */
  key: string;
  title: string;
  date: string;
  /** "19:00", of leeg bij een hele dag. */
  start_time: string;
};

export type MoveFields = { date: string; start_time: string; end_time: string };

type Base = { v: 1; id: string; made: string; text: string; by: "rules" };
/** Een blok op een andere dag of een ander uur zetten. */
export type MoveCommand = Base & { kind: "move"; target: Target; move: MoveFields };
/** Naar de prullenbak (`delete`), of aanduiden dat een les niet doorgaat (`cancel`). */
export type TargetCommand = Base & { kind: "delete" | "cancel"; target: Target };
/** Een eerdere opdracht van deze gsm terugdraaien. */
export type UndoCommand = Base & { kind: "undo"; of: string };
export type Command = AddCommand | MoveCommand | TargetCommand | UndoCommand;

export type Why = "changed" | "gone" | "invalid" | "version" | "old";

export type Receipt = { v: 1; of: string; ok: true; keys: string[] } | { v: 1; of: string; ok: false; why: Why };

/** Wat de gsm toont bij een ontvangstbewijs dat "nee" zegt. */
export const WHY_TEXT: Record<Why, string> = {
  changed: "Dat is intussen veranderd op je pc. Kijk even en probeer opnieuw.",
  gone: "Dat staat niet meer in je agenda.",
  invalid: "Dat kon je pc niet lezen.",
  version: "Werk Onefold op je pc bij.",
  old: "Deze opdracht bleef te lang liggen en is vervallen.",
};

/** De agendakopie. In stap 1 alleen de sjablonen en wat de pc kan. */
export type Snapshot = {
  v: 1;
  version: number;
  made: string;
  kinds: CommandKind[];
  templates: QuickTemplate[];
  /**
   * De agenda van `from` tot en met `until` (stap 2). Null van een pc die ouder is dan stap 2:
   * dan zegt de gsm dat je Onefold op je pc moet bijwerken om vragen te stellen.
   */
  agenda: Agenda | null;
};

/** Eén blok of deadline zoals de pc het stuurt (`phone::block` in Rust). Nooit notities of links. */
export type CopyBlock = {
  key: string;
  title: string;
  date: string;
  /** "08:30", of leeg bij een hele dag. */
  start: string;
  end: string;
  /** "work", "training", "match", "free" bij een eigen activiteit, anders de soort agenda. */
  kind: string;
  own: boolean;
  deadline: boolean;
  /** Vak van een deadline of sjabloon van een eigen activiteit. */
  course: string | null;
  /** Soort les ("Hoorcollege", "Examen"). */
  type: string | null;
  place: string | null;
  /** Gaat niet door, of bij een deadline: klaar. */
  off: boolean;
};

export type Agenda = { from: string; until: string; blocks: CopyBlock[] };

const ID = /^[A-Za-z0-9-]{8,64}$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const STAMP = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})$/;
const KINDS: ActivityKind[] = ["work", "training", "match", "free"];

const pad = (value: number) => String(value).padStart(2, "0");

/** "2026-12-14T15:02:11" in lokale tijd: de pc leest het zoals de app altijd doet (Brussel). */
export function localStamp(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** Bestaat deze datum echt? */
export function realDay(text: string): boolean {
  const match = DATE.exec(text);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

function stampDate(text: string): Date | null {
  const match = STAMP.exec(text);
  if (!match || !realDay(match[1])) return null;
  const [year, month, day] = match[1].split("-").map(Number);
  return new Date(year, month - 1, day, Number(match[2]), Number(match[3]), Number(match[4]));
}

/** Een nieuwe opdracht om toe te voegen, uit wat de parser las. */
export function addCommand(quick: QuickAdd, text: string, id: string, made: Date): AddCommand {
  return {
    v: COMMAND_VERSION,
    id,
    made: localStamp(made),
    kind: "add",
    text: text.slice(0, 300),
    by: "rules",
    add: {
      template_id: quick.templateId,
      title: quick.title,
      date: quick.date,
      start_time: quick.start,
      end_time: quick.end,
      opponent: quick.opponent,
    },
  };
}

/** Een opdracht om een blok uit de kopie te verplaatsen, te verwijderen of te schrappen. */
export function changeCommand(
  kind: "move" | "delete" | "cancel",
  block: CopyBlock,
  to: MoveFields | null,
  text: string,
  id: string,
  made: Date,
): MoveCommand | TargetCommand {
  const base = { v: COMMAND_VERSION, id, made: localStamp(made), text: text.slice(0, 300), by: "rules" } as const;
  // De titel is alleen om te tonen: de pc zoekt het blok op zijn sleutel.
  const target: Target = { key: block.key, title: block.title.slice(0, MAX_TITLE), date: block.date, start_time: block.start };
  if (kind === "move") return { ...base, kind, target, move: to ?? { date: block.date, start_time: block.start, end_time: block.end } };
  return { ...base, kind, target };
}

/** "Ongedaan maken" op de gsm: draait de opdracht met id `of` terug. */
export function undoCommand(of: string, id: string, made: Date): UndoCommand {
  return { v: COMMAND_VERSION, id, made: localStamp(made), kind: "undo", text: "", by: "rules", of };
}

export type Checked = { ok: true; command: Command } | { ok: false; why: Why };

const isText = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max;

/**
 * Kijkt een ontsleutelde opdracht na. Dezelfde regels als in Rust: gekende versie en soort,
 * jonger dan 30 dagen, een datum die bestaat, uren als "HH:MM" met het einde na het begin.
 */
export function checkCommand(value: unknown, now: Date): Checked {
  if (typeof value !== "object" || value === null) return { ok: false, why: "invalid" };
  const command = value as Record<string, unknown>;
  if (command.v !== COMMAND_VERSION) return { ok: false, why: "version" };
  if (typeof command.id !== "string" || !ID.test(command.id)) return { ok: false, why: "invalid" };
  if (!KNOWN_KINDS.includes(command.kind as CommandKind)) return { ok: false, why: "version" };
  const made = stampDate(String(command.made ?? ""));
  if (!made || !isText(command.text, 300) || command.by !== "rules") return { ok: false, why: "invalid" };
  if (now.getTime() - made.getTime() > OLD_DAYS * 24 * 3600 * 1000) return { ok: false, why: "old" };
  if (!checkKind(command)) return { ok: false, why: "invalid" };
  return { ok: true, command: value as Command };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** De velden die bij de soort horen. */
function checkKind(command: Record<string, unknown>): boolean {
  switch (command.kind as CommandKind) {
    case "add":
      return isObject(command.add) && checkAdd(command.add);
    case "move":
      // Alleen een blok met uren kan je vanaf de gsm verplaatsen.
      return checkTarget(command.target, false) && checkMove(command.move);
    case "delete":
    case "cancel":
      return checkTarget(command.target, true);
    case "undo":
      return typeof command.of === "string" && ID.test(command.of);
  }
}

function checkTarget(target: unknown, allDayToo: boolean): boolean {
  if (!isObject(target)) return false;
  if (!isText(target.key, MAX_KEY) || !/^(feed|activity):/.test(target.key)) return false;
  if (!isText(target.title, MAX_TITLE) || typeof target.date !== "string" || !realDay(target.date)) return false;
  const start = target.start_time;
  return typeof start === "string" && (TIME.test(start) || (allDayToo && start === ""));
}

function checkMove(move: unknown): boolean {
  if (!isObject(move)) return false;
  const { date, start_time: start, end_time: end } = move;
  if (typeof date !== "string" || !realDay(date)) return false;
  return typeof start === "string" && typeof end === "string" && TIME.test(start) && TIME.test(end) && end > start;
}

function checkAdd(add: Record<string, unknown>): boolean {
  const template = add.template_id;
  if (template !== null && !(Number.isInteger(template) && (template as number) > 0)) return false;
  if (!isText(add.title, MAX_TITLE) || !isText(add.opponent, MAX_TITLE)) return false;
  if (template === null && add.title.trim() === "") return false;
  if (typeof add.date !== "string" || !realDay(add.date)) return false;
  const start = add.start_time;
  const end = add.end_time;
  if (typeof start !== "string" || typeof end !== "string") return false;
  // Een hele dag heeft geen uren. Anders allebei, en het einde na het begin.
  if (start === "" && end === "") return true;
  return TIME.test(start) && TIME.test(end) && end > start;
}

/** Een ontsleuteld ontvangstbewijs, of null als het niet klopt. */
export function checkReceipt(value: unknown): Receipt | null {
  if (typeof value !== "object" || value === null) return null;
  const receipt = value as Record<string, unknown>;
  if (receipt.v !== COMMAND_VERSION || typeof receipt.of !== "string") return null;
  if (receipt.ok === true) {
    const keys = Array.isArray(receipt.keys) ? receipt.keys.filter((key) => typeof key === "string") : [];
    return { v: 1, of: receipt.of, ok: true, keys };
  }
  if (receipt.ok === false && typeof receipt.why === "string" && receipt.why in WHY_TEXT) {
    return { v: 1, of: receipt.of, ok: false, why: receipt.why as Why };
  }
  return null;
}

/** Een ontsleutelde agendakopie, of null als ze niet klopt. Onbekende soorten vallen weg. */
export function checkSnapshot(value: unknown): Snapshot | null {
  if (typeof value !== "object" || value === null) return null;
  const snapshot = value as Record<string, unknown>;
  if (snapshot.v !== 1 || !Number.isInteger(snapshot.version) || typeof snapshot.made !== "string") return null;
  const kinds = (Array.isArray(snapshot.kinds) ? snapshot.kinds : []).filter((kind) => KNOWN_KINDS.includes(kind)) as CommandKind[];
  const templates = (Array.isArray(snapshot.templates) ? snapshot.templates : [])
    .filter(
      (item) =>
        typeof item?.id === "number" &&
        isText(item?.name, MAX_TITLE) &&
        KINDS.includes(item?.kind) &&
        (item.start_time === null || TIME.test(item.start_time)) &&
        (item.end_time === null || TIME.test(item.end_time)),
    )
    .map((item) => ({ id: item.id, name: item.name, kind: item.kind, start_time: item.start_time, end_time: item.end_time }));
  return { v: 1, version: snapshot.version as number, made: snapshot.made, kinds, templates, agenda: checkAgenda(snapshot) };
}

const MAX_BLOCKS = 3000;
const optionalText = (value: unknown, max: number) => (isText(value, max) ? (value as string) : null);

/** De agenda uit de kopie. Een blok dat niet klopt valt weg, de rest blijft. */
function checkAgenda(snapshot: Record<string, unknown>): Agenda | null {
  const { from, until, blocks } = snapshot;
  if (typeof from !== "string" || !DATE.test(from) || typeof until !== "string" || !DATE.test(until) || !Array.isArray(blocks)) return null;
  const clean: CopyBlock[] = [];
  for (const item of blocks.slice(0, MAX_BLOCKS)) {
    if (typeof item !== "object" || item === null) continue;
    const block = item as Record<string, unknown>;
    const time = (value: unknown) => value === "" || (typeof value === "string" && TIME.test(value));
    if (!isText(block.key, 300) || !isText(block.title, 500) || typeof block.date !== "string" || !DATE.test(block.date)) continue;
    if (!time(block.start) || !time(block.end) || typeof block.kind !== "string") continue;
    clean.push({
      key: block.key as string,
      title: block.title as string,
      date: block.date,
      start: block.start as string,
      end: block.end as string,
      kind: block.kind,
      own: block.own === true,
      deadline: block.deadline === true,
      course: optionalText(block.course, 200),
      type: optionalText(block.type, 100),
      place: optionalText(block.place, 300),
      off: block.off === true,
    });
  }
  return { from, until, blocks: clean };
}
