/**
 * Naming a session, a task or a machine while writing (T2), on the
 * finder's own rows and ranking (find-rows.ts): the words after an "@"
 * keep narrowing through spaces; ↵ inserts a chip that reads as the title
 * and is sent as the reference for its kind (core references.ts),
 * `[@<title>](cawco:<kind>/<id>)` — `[@<title> · <machine>](…)` when
 * another candidate shares the title — which the markdown draws as that
 * kind's chip and the hub's handle reader takes (hub handles.ts).
 *
 * Every candidate comes from the hub's names (never what this device holds),
 * the session being written in is never one, and a stored session the hub
 * never started (no handle) cannot be named.
 */
import { LET_GO } from "@cawco/core/let-go";
import {
  artifactLink,
  commitLink,
  fileLink,
  machineLink,
  parseReference,
  projectLink,
  routineLink,
  sessionLink,
  taskLink,
} from "@cawco/core/references";
import { SvelteMap } from "svelte/reactivity";
import {
  type FindAnswer,
  type FindKind,
  type FindResult,
  findNames,
} from "./find-client";
import { age, rowOf } from "./find-rows";
import type { Answer } from "./finder-state.svelte";

const SPACES = /\s+/u;
const ENDS_IN_SPACE = /\s$/u;

/**
 * How many candidates the menu holds, all in view over the composer with no
 * scroll: eight one-line rows, or a phone's six of two lines over its
 * keyboard; another letter typed narrows it to any other.
 */
const MENU_ROWS = { desk: 8, phone: 6 } as const;

/** What @ offers without a kind word: what a message hands work to, and the tasks it is about. */
const NAMED: FindKind[] = ["conversation", "task", "machine"];
/** Kind words that widen it to things a message can point at (T7). */
const KIND_WORDS = new Set([
  "task",
  "tasks",
  "preview",
  "previews",
  "page",
  "decision",
  "decisions",
  "artifact",
  "routine",
  "commit",
  "file",
]);

/** A result that has a handle: one a chip can be made of. */
export type Handled = FindResult & { handle: string };

export interface Chip {
  /** The result's handle, said under its facts on hover or press. */
  handle: string;
  /** What the chip reads, in his words: the title, and what tells it apart when another shares it. */
  label: string;
  result: FindResult;
  /** Sent in the message. */
  serialised: string;
  /** Said on hover or press: the row's facts. */
  tip: string;
}

/** The fact that tells `result` apart from others with its title, as the row shows it. */
function apart(result: FindResult, twins: FindResult[], now: number): string {
  if (result.kind === "conversation") {
    const machines = twins.map((t) =>
      t.kind === "conversation" ? t.machine.name : ""
    );
    if (!machines.includes(result.machine.name)) {
      return result.machine.name;
    }
    const row = rowOf(result, now);
    const states = twins.map((t) => rowOf(t, now).state.word);
    if (!states.includes(row.state.word)) {
      return row.state.word;
    }
  }
  if (
    result.project &&
    !twins.some((t) => t.project?.id === result.project?.id)
  ) {
    return result.project.name;
  }
  return age(result.lastActivity, now);
}

/** The facts a chip says on hover or press: its row's state, meta and age. */
const tipOf = (result: FindResult, now: number): string => {
  const row = rowOf(result, now);
  return [row.state.word, ...row.meta, age(result.lastActivity, now)]
    .filter(Boolean)
    .join(", ");
};

/**
 * The one writer of a mention: `result` as the reference for its kind,
 * labelled `@<label>` (core references.ts). A task's names its project; a
 * commit's and a file's the work item they were made in.
 */
function serialisedOf(result: Handled, label: string): string {
  const at = `@${label}`;
  switch (result.kind) {
    case "conversation":
      return sessionLink(result.handle, at);
    case "task":
      return taskLink(
        result.id.slice(0, -(result.taskId.length + 1)),
        result.taskId,
        at
      );
    case "routine":
      return routineLink(result.id, at);
    case "project":
      return projectLink(result.id, at);
    case "machine":
      return machineLink(result.id, at);
    case "artifact":
    case "decision":
      return artifactLink(result.id, at);
    case "commit":
      return commitLink(result.workItemId, result.handle, at);
    case "file":
      return fileLink(result.workItemId, result.handle, at);
    default:
      return result satisfies never;
  }
}

/** The chip `result` becomes, beside the other candidates it was chosen from. */
function chipOf(result: Handled, candidates: Handled[], now: number): Chip {
  const { handle } = result;
  const title = result.title.trim();
  const twins = candidates.filter(
    (c) => c !== result && c.title.trim().toLowerCase() === title.toLowerCase()
  );
  const label =
    twins.length > 0 ? `${title} (${apart(result, twins, now)})` : title;
  return {
    result,
    handle,
    label,
    serialised: serialisedOf(result, label),
    tip: tipOf(result, now),
  };
}

/** A mention as the composer writes it: `[@<label>](cawco:<kind>/<id>)`, its label escaped as core references.ts escapes it. */
const LINKED = String.raw`\[@((?:\\.|[^\\\]\n])+)\]\((cawco:[a-z][a-z-]*\/[^()\s]+)\)`;
/**
 * A mention as the composer wrote it before mentions were references,
 * `@<label> <handle>`: read in the messages and drafts written then, and
 * never written.
 */
const OLD = String.raw`@([^\n<>@]+?) <([^\s<>]+)>`;
/** Either form, the first that stands at each place. */
const MENTION = new RegExp(`${LINKED}|${OLD}`, "gu");
/** A backslash a label escapes `[`, `]` or `\` with. */
const ESCAPED = /\\(.)/gu;

/** One mention in a message's text, in either form. */
export interface Written {
  /** Where it starts in the text. */
  at: number;
  /** The old form's handle; null for a reference. */
  handle: string | null;
  /** The reference's `cawco:` destination; null for the old form. */
  href: string | null;
  /** What it reads as, after its "@": a title, and what tells it apart after " · ". */
  label: string;
  /** Its text whole. */
  whole: string;
}

/** Each mention in `text`, in order (a draft put back is parsed by it into its chips again). */
export function* mentionsIn(text: string): Generator<Written> {
  for (const match of text.matchAll(MENTION)) {
    const [whole, linkedLabel, href, oldLabel, handle] = match;
    const at = match.index ?? 0;
    yield href
      ? {
          at,
          whole,
          label: (linkedLabel ?? "").replace(ESCAPED, "$1"),
          href,
          handle: null,
        }
      : { at, whole, label: oldLabel ?? "", href: null, handle: handle ?? "" };
  }
}

/** A message's text with each chip as it reads, `@<label>`: what a copy of the words shows. */
export const readAs = (text: string): string => {
  let out = "";
  let from = 0;
  for (const one of mentionsIn(text)) {
    out += `${text.slice(from, one.at)}@${one.label}`;
    from = one.at + one.whole.length;
  }
  return out + text.slice(from);
};

/** A session's handle: `<dir>#<id8>` (hub labels.ts). */
const SESSION_HANDLE = /#[0-9a-f]{6,}$/iu;
/** What a label says after its title to tell it from a twin of the same title: " (…)". */
const TWIN_APART = /\s\([^()]*\)$/u;

/** What would make a label's words markdown. */
const MARKDOWN = /[\\`*_[\]<>]/gu;

/**
 * The chip each old-form mention of anything but a session stands for, by
 * its text whole, as the hub's names answered it ({@link lookUp}): null
 * when they name nothing by it. Read as a message is drawn, so the words
 * draw again as each answer lands.
 */
const oldChips = new SvelteMap<string, Chip | null>();

/** The chip old-form mention `one` stands for: asked of the hub's names once, undefined until they answer. */
function oldChipOf(one: Written): Chip | null | undefined {
  if (!oldChips.has(one.whole)) {
    lookUp(one).then(
      (chip) => oldChips.set(one.whole, chip),
      () => {
        // An unreached hub leaves it unasked: the next draw asks again.
      }
    );
  }
  return oldChips.get(one.whole);
}

/**
 * Words of a message (outside code, core outside-code.ts) with each mention
 * in them as the reference the markdown draws as its kind's chip. A
 * reference stands as written. The old form (`@<label> <handle>`) is read
 * for the messages written before mentions were references: a session's
 * handle is that session's reference (the hub's names say which session it
 * is, wherever it lives); any other handle is looked up through the hub's
 * names as a draft's is ({@link lookUp}) and drawn as the reference for
 * the kind they answer, `@<label>` while they are asked or when they name
 * nothing, never its handle. The person's own (`said`) are every old
 * mention the composer wrote; in anyone else's words only a session's
 * handle is one, so `@param <T>` stays as written. `between` runs over the
 * words between them.
 */
export function markMentions(
  words: string,
  said: boolean,
  between: (words: string) => string = (w) => w
): string {
  let out = "";
  let from = 0;
  for (const one of mentionsIn(words)) {
    const session = one.handle !== null && SESSION_HANDLE.test(one.handle);
    if (one.handle !== null && !(said || session)) {
      continue;
    }
    out += between(words.slice(from, one.at));
    if (one.handle === null) {
      out += one.whole;
    } else if (session) {
      out += sessionLink(one.handle, `@${one.label}`);
    } else {
      out +=
        oldChipOf(one)?.serialised ?? `@${one.label.replace(MARKDOWN, "\\$&")}`;
    }
    from = one.at + one.whole.length;
  }
  return out + between(words.slice(from));
}

/** Every chip made in this tab, by its serialised form: a draft put back finds its chips here. */
const made = new Map<string, Chip>();

/** `chip` was put in a message: its draft finds it again when put back. */
export function remember(chip: Chip): void {
  made.set(chip.serialised, chip);
}

/** The chip a serialised mention was made as in this tab, if it was. */
export const madeChip = (serialised: string): Chip | undefined =>
  made.get(serialised);

const looking = new Map<string, Promise<Chip | null>>();

/**
 * The chip a mention in a draft stands for, asked of the hub's names (a
 * draft kept from another visit, whose chips this tab never made): the
 * result it names, written as {@link serialisedOf} writes it with the label
 * it was written with, so a draft of the old form is written as a reference
 * from then on. A session is asked for by its handle, its folder and id
 * being words the hub knows it by however it is titled now; anything else
 * by the title its label was written with. Null when the hub names nothing
 * by it.
 */
export function lookUp(written: Written): Promise<Chip | null> {
  const known = looking.get(written.whole);
  if (known) {
    return known;
  }
  const { label, href, handle } = written;
  const reference = href ? parseReference(href) : null;
  const oldSession = handle !== null && SESSION_HANDLE.test(handle);
  const sessionHandle =
    reference?.kind === "session" ? reference.id : oldSession && handle;
  // The title the label was written with, before what told it from its
  // twins: "(…)", or " · …" in a draft kept from before.
  const title = (label.split(" · ")[0] ?? label).replace(TWIN_APART, "").trim();
  const names = (result: Handled): boolean =>
    href === null
      ? result.handle === handle
      : serialisedOf(result, label) === written.whole;
  const asked = findNames(sessionHandle || title).then((answer) => {
    const read = answer.kind === "answered" ? answer.read : null;
    const result = read?.ok
      ? read.value.results
          .filter((r): r is Handled => r.handle !== null)
          .find(names)
      : undefined;
    if (!result) {
      looking.delete(written.whole);
      return null;
    }
    const chip: Chip = {
      result,
      handle: result.handle,
      label,
      serialised: serialisedOf(result, label),
      tip: tipOf(result, Date.now()),
    };
    made.set(chip.serialised, chip);
    return chip;
  });
  looking.set(written.whole, asked);
  return asked;
}

export class MentionState {
  /** The words after the "@", or null while no mention is being typed. */
  query = $state<string | null>(null);
  answer = $state<Answer<FindAnswer>>({ state: "idle" });
  chosen = $state<string | null>(null);
  now = $state(Date.now());

  readonly #here: () => string | null;
  readonly #phone: () => boolean;
  #ask = 0;
  #abort: AbortController | null = null;

  constructor(here: () => string | null, phone: () => boolean) {
    this.#here = here;
    this.#phone = phone;
  }

  open = $derived(this.query !== null);
  words = $derived((this.query ?? "").trim());
  kindNamed = $derived(
    this.words
      .toLowerCase()
      .split(SPACES)
      .some((w) => KIND_WORDS.has(w))
  );

  /** Candidates for the words typed now (the last answer while the next is asked). */
  candidates: Handled[] = $derived.by(() => {
    if (this.answer.state !== "ok") {
      return [];
    }
    const here = this.#here();
    return this.answer.value.results
      .filter((r): r is Handled => r.handle !== null)
      .filter(
        (r) =>
          !(
            r.kind === "conversation" &&
            (r.id === here || r.instanceId === here)
          )
      )
      .slice(0, this.#phone() ? MENU_ROWS.phone : MENU_ROWS.desk);
  });

  /** The answer is for the words typed now. */
  current = $derived(
    this.answer.state !== "idle" &&
      this.answer.state !== "asking" &&
      this.answer.for === this.words
  );

  active = $derived(
    this.candidates.find((c) => `${c.kind}:${c.id}` === this.chosen) ??
      this.candidates[0] ??
      null
  );

  /** The text after "@" changed. Returns false when a whole word matched nothing: the mention closes. */
  type(query: string): boolean {
    const missed =
      ENDS_IN_SPACE.test(query) &&
      this.answer.state === "ok" &&
      this.answer.for === query.trim() &&
      this.candidates.length === 0;
    if (missed) {
      this.close();
      return false;
    }
    const before = this.words;
    this.query = query;
    if (this.words !== before || this.answer.state === "idle") {
      this.chosen = null;
      this.#fetch(this.words);
    }
    return true;
  }

  close() {
    this.query = null;
    this.chosen = null;
    this.#abort?.abort(LET_GO);
  }

  move(step: number) {
    const list = this.candidates;
    if (list.length === 0) {
      return;
    }
    const at = Math.max(0, this.active ? list.indexOf(this.active) : 0);
    const next = list[Math.min(list.length - 1, Math.max(0, at + step))];
    if (next) {
      this.chosen = `${next.kind}:${next.id}`;
    }
  }

  chip(result: Handled | null = this.active): Chip | null {
    if (!result) {
      return null;
    }
    return chipOf(result, this.candidates, this.now);
  }

  retry() {
    this.#fetch(this.words);
  }

  async #fetch(words: string) {
    this.#abort?.abort(LET_GO);
    const abort = new AbortController();
    this.#abort = abort;
    this.#ask += 1;
    const n = this.#ask;
    this.now = Date.now();
    if (this.answer.state !== "ok") {
      this.answer = { state: "asking", for: words, since: Date.now() };
    }
    const asked = await findNames(words, {
      kinds: this.kindNamed ? undefined : NAMED,
      signal: abort.signal,
    });
    if (asked.kind === "superseded" || n !== this.#ask) {
      return;
    }
    const { read } = asked;
    if (read.ok) {
      this.answer = { state: "ok", for: words, value: read.value };
    } else if (read.unreached) {
      this.answer = { state: "unreached", for: words };
    } else {
      this.answer = { state: "refused", for: words, detail: read.detail };
    }
  }
}
