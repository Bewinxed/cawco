/**
 * A `cawco:` reference (references.ts) written in the words of a decision
 * page: its text, a card's question and `why`, an option's words. The page
 * stands on another origin than the dashboard's and reads none of its
 * store, so the dashboard that frames it says how each reference draws now,
 * as data, and the page draws that face on the dashboard's own chip
 * (ReferenceFace.svelte); a press asks the dashboard to open it, as a chip
 * of it pressed in the dashboard opens.
 *
 * What a page may learn of and open is the product's to say, never the
 * page's: its links ({@link PageLinks}), every reference its program's
 * words name ({@link programReferences}) and every artifact its Canvas and
 * Preview pieces show, read by the hub off the program it checked and kept
 * (`GET /api/artifacts/:artifact/links`). Nothing the page, or any script
 * in it, says adds to them; a page with no program has none.
 *
 * - The host to the page through the overlay: {@link REFERENCE_FACES}
 *   `{ faces }`, the face of each reference in the set, again each time
 *   one changes. A reference with no face (null, or none said) draws as
 *   its label alone, as a reference the dashboard knows nothing by draws
 *   everywhere.
 * - The page asks its host, a JSON-RPC ask: {@link OPEN_REFERENCE_ASK}
 *   `{ href }`, or `cawco/open-artifact` `{ artifact }` (a Canvas's Open to
 *   draw, a Preview's Open full), answered with the refusal's words, or
 *   null once it opened; a reference or an artifact outside its links is
 *   refused.
 */
import { Lexer } from "marked";
import { ARTIFACT_KINDS, type ArtifactKind } from "./artifact-kinds";
import {
  CHANGED_HOWS,
  CHANGED_THINGS,
  type ChangedHow,
  type ChangedThing,
} from "./changed-things";
import { isOneOf } from "./one-of";
import { isReferenceHref } from "./reference-href";

/** The host's faces of them, to the page. */
export const REFERENCE_FACES = "cawco:reference-faces";
/** What a session's mark plays (the dashboard's AgentMark states). */
const SESSION_MARK_STATES = [
  "idle",
  "working",
  "thinking",
  "needs",
  "done",
  "failed",
  "away",
] as const;
export type SessionMarkState = (typeof SESSION_MARK_STATES)[number];

const isSessionMarkState = (value: unknown): value is SessionMarkState =>
  SESSION_MARK_STATES.some((state) => state === value);

/** A reference's mark before its words. */
export type ReferenceMark =
  /** A session's: its harness's live mark (`agent`, null for the neutral one) playing `state`. */
  | { of: "session"; agent: string | null; state: SessionMarkState }
  /** An artifact's kind's glyph: an artifact's chip, and a pin's on its page. */
  | { of: "artifact"; kind: ArtifactKind }
  /** A decision card's. */
  | { of: "decision" }
  /** A spot an update changed: the kind of thing it is, or the kind of artifact it is on (`thing` null: written before the hub said which). */
  | { of: "change"; kind: ArtifactKind; thing: ChangedThing | null }
  /** A task's, a commit's and a file's: the mark their finder row wears. */
  | { of: "task" }
  | { of: "commit" }
  | { of: "file" }
  /** A routine's, as its finder row wears it; and an event's (a webhook, an inbound event). */
  | { of: "routine" }
  | { of: "event" };

/** The status glyphs a thing's standing draws as (a subset of the dashboard's `GlyphStatus`). */
const STANDING_GLYPHS = [
  "idle",
  "away",
  "working",
  "needs",
  "queued",
  "done",
] as const;
type StandingGlyph = (typeof STANDING_GLYPHS)[number];

/**
 * How a thing stands, its chip's trail: a status glyph, its share done as
 * a bar, never words (the owner's rule, 2026-12-16: "the STATUS slot is
 * ICON ONLY"); what an update did to it, its one word (the owner's pin on
 * the change chip, 2026-12-25). `words` say it to a screen reader and in the chip's peek.
 */
export type ReferenceStanding =
  | {
      as: "glyph";
      glyph: StandingGlyph;
      /** On now (a machine online, a routine on): the glyph in the live ink. */
      live: boolean;
      words: string;
    }
  | { as: "share"; done: number; total: number; words: string }
  /** What an update did to the thing: put in, changed, or taken out. */
  | { as: "change"; how: ChangedHow; words: string };

/** A reference's face: what its chip shows, as the dashboard reads it now. */
export interface ReferenceFace {
  /** Its mark before its words; null: none. */
  mark: ReferenceMark | null;
  /** How it stands, after its words (a task's stage, a step's status); null: none. */
  standing: ReferenceStanding | null;
  /** Its whole name, its tip and its accessible name; null: its words. */
  title: string | null;
  /** Its words; null: the link's written label. */
  words: string | null;
}

/** A string, or null; undefined when it is neither. */
const wordsOf = (value: unknown): string | null | undefined => {
  if (value === null) {
    return null;
  }
  return typeof value === "string" ? value : undefined;
};

const isArtifactKind = (value: unknown): value is ArtifactKind =>
  ARTIFACT_KINDS.some((kind) => kind === value);

/** A JSON object, as the hub's words carry one. */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function markOf(value: unknown): ReferenceMark | null | undefined {
  if (value === null) {
    return null;
  }
  if (!isRecord(value)) {
    return undefined;
  }
  switch (value.of) {
    case "session":
      return (typeof value.agent === "string" || value.agent === null) &&
        isSessionMarkState(value.state)
        ? { of: "session", agent: value.agent, state: value.state }
        : undefined;
    case "artifact":
      return isArtifactKind(value.kind)
        ? { of: "artifact", kind: value.kind }
        : undefined;
    case "change":
      return isArtifactKind(value.kind) &&
        (value.thing === null || isOneOf(CHANGED_THINGS, value.thing))
        ? { of: "change", kind: value.kind, thing: value.thing }
        : undefined;
    case "decision":
    case "task":
    case "commit":
    case "file":
    case "routine":
    case "event":
      return { of: value.of };
    default:
      return undefined;
  }
}

function standingOf(value: unknown): ReferenceStanding | null | undefined {
  if (value === null) {
    return null;
  }
  if (!isRecord(value) || typeof value.words !== "string") {
    return undefined;
  }
  const { words } = value;
  if (value.as === "glyph") {
    const glyph = STANDING_GLYPHS.find((one) => one === value.glyph);
    return glyph && typeof value.live === "boolean"
      ? { as: "glyph", glyph, live: value.live, words }
      : undefined;
  }
  if (value.as === "change") {
    return isOneOf(CHANGED_HOWS, value.how)
      ? { as: "change", how: value.how, words }
      : undefined;
  }
  return value.as === "share" &&
    typeof value.done === "number" &&
    typeof value.total === "number"
    ? { as: "share", done: value.done, total: value.total, words }
    : undefined;
}

/** A host's face, whole; null when it is not one. */
function faceOf(value: unknown): ReferenceFace | null {
  if (!isRecord(value)) {
    return null;
  }
  const words = wordsOf(value.words);
  const standing = standingOf(value.standing);
  const title = wordsOf(value.title);
  const mark = markOf(value.mark);
  return words === undefined ||
    standing === undefined ||
    title === undefined ||
    mark === undefined
    ? null
    : { words, standing, mark, title };
}

/** The faces a host said, each one whole; any other entry left out. */
export function referenceFacesOf(
  value: unknown
): Record<string, ReferenceFace | null> {
  if (typeof value !== "object" || value === null) {
    return {};
  }
  const faces: Record<string, ReferenceFace | null> = {};
  for (const [href, face] of Object.entries(value)) {
    if (!isReferenceHref(href)) {
      continue;
    }
    faces[href] = faceOf(face);
  }
  return faces;
}

/** A run of a page's words: text as written, a reference with its written label, or a link to the web with its own. */
export type ReferenceRun =
  | { text: string }
  | { href: string; label: string }
  | { web: string; label: string };

/** What stands in every written link, its label before it. */
const LINK = "](";
/** An address on the web. */
const WEB = /^https?:/iu;
/** A backslash escape in a link's label (references.ts `referenceLink` writes them). */
const ESCAPED = /\\([\\[\]])/gu;

/**
 * `text`'s runs, in order: its text as written, and each `cawco:`
 * reference in it (`[label](cawco:<kind>/<id>)`) and each link to the web
 * (`[label](https://…)`) with its destination and its written label, read
 * by marked's inline lexer, a CommonMark reader as the transcript's
 * markdown is (@pierre/words). Every other token, a bare address and a link
 * to anywhere else among them, stays the characters it was written as, so
 * words with neither are one run of exactly what was written.
 */
export function referenceRuns(text: string): ReferenceRun[] {
  if (!text.includes(LINK)) {
    return [{ text }];
  }
  const runs: ReferenceRun[] = [];
  let written = "";
  for (const token of Lexer.lexInline(text)) {
    const reference = token.type === "link" && isReferenceHref(token.href);
    // A bare address is a link token too, its raw the address itself.
    if (
      reference ||
      (token.type === "link" &&
        token.raw.startsWith("[") &&
        WEB.test(token.href))
    ) {
      if (written) {
        runs.push({ text: written });
        written = "";
      }
      const label = token.text.replace(ESCAPED, "$1");
      runs.push(
        reference ? { href: token.href, label } : { web: token.href, label }
      );
    } else {
      written += token.raw;
    }
  }
  if (written) {
    runs.push({ text: written });
  }
  return runs;
}

/** `text` with each reference and link in it as its written label: words on one line, and a name read out. */
export const plainReferences = (text: string): string =>
  referenceRuns(text)
    .map((run) => ("text" in run ? run.text : run.label))
    .join("");

/** The references `words` name, each once, in the order first written. */
export function programReferences(words: Iterable<string>): string[] {
  const found = new Set<string>();
  for (const text of words) {
    for (const run of referenceRuns(text)) {
      if ("href" in run) {
        found.add(run.href);
      }
    }
  }
  return [...found];
}

/** What a page's program links to: all its frame may learn the faces of, and ask its host to open. */
export interface PageLinks {
  /** The artifacts its Canvas and Preview pieces show, by id. */
  artifacts: string[];
  /** The `cawco:` references its words name. */
  references: string[];
}

/** A page's links as the hub said them, each entry whole; anything else left out. */
export function pageLinksOf(value: unknown): PageLinks {
  const raw: Record<string, unknown> = isRecord(value) ? value : {};
  return {
    references: Array.isArray(raw.references)
      ? [...new Set(raw.references.filter(isReferenceHref))]
      : [],
    artifacts: Array.isArray(raw.artifacts)
      ? [
          ...new Set(
            raw.artifacts.filter(
              (one): one is string => typeof one === "string" && one.length > 0
            )
          ),
        ]
      : [],
  };
}
