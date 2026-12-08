/**
 * `find` as an agent reads it (find-tool.ts): each hit a line, best first,
 * by its kind, title and where it is, how long ago, the words that matched,
 * and the handle `around` (or the hit's own tool) takes back; `around`'s
 * turns, a line each. The detailed form is the hits as JSON, every id whole.
 */

import { shortId } from "@cawco/core/short-id";
import { ago, count, excerpt, lines, quote } from "./words";

/** A task hit's id, `<project>:tsk-1`. */
const TASK_HIT = /:(tsk-\d+)$/u;
/** A whole id. */
const WHOLE_ID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/u;
/** A whole id in brackets, as find's `where` names a project or session. */
const BRACKETED_ID = /\(([0-9a-f]{8})-[0-9a-f-]{27}\)/gu;
/** A whole id anywhere in words find quotes (a delivery header's `id=<uuid>` in a conversation's line). */
const ID_IN_WORDS =
  /\b([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/giu;

/** A hit's id as its tools take it back: a full id's handle; a task's (`<project>:tsk-1`) its task id. */
const idWords = (id: string): string => {
  const task = TASK_HIT.exec(id);
  if (task?.[1]) {
    return task[1];
  }
  return WHOLE_ID.test(id) ? shortId(id) : id;
};

/** A ref, `<hit id>#<record>@<when>`, as `around` takes it back: the id's and the record's handles, the time whole. */
const refWords = (ref: string): string => {
  const [id, record] = ref.split("#");
  if (record === undefined) {
    return idWords(ref);
  }
  const at = record.lastIndexOf("@");
  return at < 0
    ? `${idWords(id ?? "")}#${shortId(record)}`
    : `${idWords(id ?? "")}#${shortId(record.slice(0, at))}${record.slice(at)}`;
};

/** Where a hit is, its ids as handles. */
const whereWords = (where: string): string =>
  where.replace(BRACKETED_ID, "($1)");

/** The words a hit matched, each whole id in them its handle, as every other id find names. */
const excerptWords = (words: string): string =>
  words.replace(ID_IN_WORDS, "$1");

/** `when`, as find writes it (`2026-10-22 06:03Z`), as how long ago. */
const whenWords = (when: string | null | undefined, now: number): string =>
  when ? ago(Date.parse(when.replace(" ", "T")), now) : "at no time it knows";

interface Hit {
  excerpt?: string;
  id: string;
  kind: string;
  moments?: {
    excerpt?: string;
    ref: string;
    when: string | null;
    who: string;
  }[];
  ref?: string;
  title: string;
  when: string | null;
  where: string;
  who?: string;
}

interface Turn {
  here?: true;
  ref?: string;
  text: string;
  when?: string | null;
  who: string;
}

/** What a search answers; a listing (no words, `by`) is newest first, its total unknown. */
type Searched = {
  has_more: boolean;
  hits: Hit[];
  next_cursor: string | null;
  note?: string;
  unsearched?: string[];
} & ({ total: number } | { newest_first: true });

/** What `around` answers: the ▶ turn whole, or the page of it its cursor asked. */
interface Around {
  around: { id: string; kind: string; title: string; where: string };
  next_cursor?: string;
  note?: string;
  turns: Turn[];
}

const hitLine = (hit: Hit, now: number): string =>
  `- ${hit.kind} ${quote(hit.title)}${hit.where ? ` · ${whereWords(hit.where)}` : ""} · ${whenWords(hit.when, now)}${hit.who ? ` · ${hit.who}` : ""}${hit.excerpt ? `: ${quote(excerptWords(hit.excerpt))}` : ""} · ${hit.ref ? `around takes ${refWords(hit.ref)}` : `id ${idWords(hit.id)}`}`;

/** A neighbour on a line, cut; the ▶ turn its line, then its words as they came, line breaks kept. */
const turnLine = (turn: Turn, now: number): string => {
  const head = `- ${turn.here ? "▶ " : ""}${turn.who}${turn.when ? `, ${whenWords(turn.when, now)}` : ""}`;
  const ref = turn.ref ? ` (${refWords(turn.ref)})` : "";
  return turn.here
    ? `${head}${ref}:\n${turn.text}`
    : `${head}: ${excerpt(turn.text, 2000)}${ref}`;
};

/** A page's first line: how many, in which order; a listing's total is unknown. */
const headOf = (answer: Searched): string => {
  if (answer.hits.length === 0) {
    return "No hits.";
  }
  return "total" in answer
    ? `${count(answer.total, "hit")}, best first:`
    : `${count(answer.hits.length, "thing")} said, newest first:`;
};

/** A statement's page (`sql`): each machine's rows under its name. */
interface Logged {
  columns: string[];
  conversations?: Record<string, string>;
  machines: { has_more: boolean; machine: string; rows: unknown[][] }[];
  next_cursor?: string;
  scoped_to?: string;
  unsearched?: string[];
}

/** What `describe` answers. */
interface Described {
  examples: { call: Record<string, string>; does: string }[];
  machines: (Record<string, string | number> & { machine: string })[];
  rules: string[];
  scoped_to?: string;
  tables: { columns: string[]; holds: string; name: string }[];
  unsearched?: string[];
}

/** A cell as a row line shows it: a ref or a whole id as the handle `around` takes, null as NULL, the rest as it came. */
const cellLine = (cell: unknown): string => {
  if (cell === null || cell === undefined) {
    return "NULL";
  }
  if (typeof cell !== "string") {
    return String(cell);
  }
  return WHOLE_ID.test(cell) || REF.test(cell) ? refWords(cell) : cell;
};

/** A ref, `<id>#<record>`, its id a whole one or `<machine>:<session>`. */
const REF = /^[0-9a-f:-]{20,}#\S+$/u;

/** A statement's page, a block per machine: its columns, then a line per row, a row's words on the line under it. */
const loggedWords = (answer: Logged): string => {
  const words = answer.columns.at(-1) === "words";
  const shown = words ? answer.columns.slice(0, -1) : answer.columns;
  const head =
    answer.machines.length > 1
      ? `${count(answer.machines.length, "machine")}, each its own rows: ORDER BY, LIMIT and aggregates are per machine.`
      : undefined;
  return lines(
    head,
    answer.machines.flatMap(({ machine, rows, has_more }) => [
      `${machine}, ${count(rows.length, "row")}${has_more ? ", more on the next page" : ""}:`,
      ...(rows.length > 0 ? [`  ${shown.join(" | ")}`] : []),
      ...rows.flatMap((row) => {
        const cells = words ? row.slice(0, -1) : row;
        const said = words ? row.at(-1) : undefined;
        return [
          `  - ${cells.map(cellLine).join(" | ")}`,
          ...(typeof said === "string" && said
            ? [`    ${quote(excerptWords(said))}`]
            : []),
        ];
      }),
    ]),
    answer.machines.length === 0 && "No machine gave rows.",
    words &&
      answer.machines.some(({ rows }) => rows.length > 0) &&
      "A row's words are cut: around its ref reads that turn whole.",
    answer.conversations &&
      `Conversations: ${Object.entries(answer.conversations)
        .map(([id, named]) => `${id} ${quote(named)}`)
        .join("; ")}.`,
    answer.scoped_to && `Narrowed to ${answer.scoped_to}.`,
    answer.next_cursor && `next_cursor: ${answer.next_cursor}`,
    !!answer.unsearched?.length &&
      `Not queried, or queried short: ${answer.unsearched.join("; ")}.`
  );
};

/** What describe answers, as lines: the tables and their columns, the rules, each machine's values, the calls that work. */
const describedWords = (answer: Described): string =>
  lines(
    answer.tables.flatMap((table) => [
      `${table.name}: ${table.holds}`,
      ...table.columns.map((column) => `  - ${column}`),
    ]),
    "Rules:",
    answer.rules.map((rule) => `- ${rule}`),
    answer.machines.flatMap(({ machine, ...held }) => [
      `${machine}:`,
      ...Object.entries(held).map(([key, value]) => `  - ${key}: ${value}`),
    ]),
    "Calls that work:",
    answer.examples.map(
      (example) => `- ${example.does}: ${JSON.stringify(example.call)}`
    ),
    answer.scoped_to && `Narrowed to ${answer.scoped_to}.`,
    !!answer.unsearched?.length &&
      `Not described, or described short: ${answer.unsearched.join("; ")}.`
  );

/** `find`: a page of hits, the turns `around` one, a statement's rows, or what describe tells. */
export const findWords = (
  answer: Searched | Around | Logged | Described
): string => {
  const now = Date.now();
  if ("tables" in answer) {
    return describedWords(answer);
  }
  if ("columns" in answer) {
    return loggedWords(answer);
  }
  if ("around" in answer) {
    return lines(
      `${answer.around.kind} ${quote(answer.around.title)} ${idWords(answer.around.id)}${answer.around.where ? ` · ${whereWords(answer.around.where)}` : ""}:`,
      answer.turns.map((turn) => turnLine(turn, now)),
      answer.note,
      answer.next_cursor && `next_cursor: ${answer.next_cursor}`
    );
  }
  return lines(
    headOf(answer),
    answer.hits.map((hit) => hitLine(hit, now)),
    answer.note,
    answer.has_more &&
      answer.next_cursor &&
      `next_cursor: ${answer.next_cursor}`,
    !!answer.unsearched?.length &&
      `Not searched, or searched short: ${answer.unsearched.join("; ")}.`
  );
};
