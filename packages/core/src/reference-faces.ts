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

/** The host's faces of them, to the page. */
export const REFERENCE_FACES = "cawco:reference-faces";
/** The page's ask to open one. */
export const OPEN_REFERENCE_ASK = "cawco/open-reference";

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
  /** A spot an update changed. */
  | { of: "change" }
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
 * How a thing stands, its chip's trail: a status glyph or its share done as
 * a bar, never words (the owner's rule, 2026-12-16: "the STATUS slot is
 * ICON ONLY"). `words` say it to a screen reader and in the chip's peek.
 */
export type ReferenceStanding =
  | {
      as: "glyph";
      glyph: StandingGlyph;
      /** On now (a machine online, a routine on): the glyph in the live ink. */
      live: boolean;
      words: string;
    }
  | { as: "share"; done: number; total: number; words: string };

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
    case "decision":
    case "change":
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

/** Whether `href` is a destination a page may ask a face of, or to open. */
export const isReferenceHref = (href: unknown): href is string =>
  typeof href === "string" && href.startsWith("cawco:");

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

/** A run of a page's words: text as written, or a reference with its written label. */
export type ReferenceRun = { text: string } | { href: string; label: string };

/** What every reference's destination starts with, after its label. */
const LINK_SCHEME = "](cawco:";
/** A backslash escape in a link's label (references.ts `referenceLink` writes them). */
const ESCAPED = /\\([\\[\]])/gu;

/**
 * `text`'s runs, in order: its text as written, and each `cawco:`
 * reference in it (`[label](cawco:<kind>/<id>)`) with its destination and
 * its written label, read by marked's inline lexer, a CommonMark reader as
 * the transcript's markdown is (@pierre/words). Only a
 * reference is taken out of the words: every other token, a link to any
 * other address among them, stays the characters it was written as, so
 * words with no reference are one run of exactly what was written.
 */
export function referenceRuns(text: string): ReferenceRun[] {
  if (!text.includes(LINK_SCHEME)) {
    return [{ text }];
  }
  const runs: ReferenceRun[] = [];
  let written = "";
  for (const token of Lexer.lexInline(text)) {
    if (token.type === "link" && isReferenceHref(token.href)) {
      if (written) {
        runs.push({ text: written });
        written = "";
      }
      runs.push({
        href: token.href,
        label: token.text.replace(ESCAPED, "$1"),
      });
    } else {
      written += token.raw;
    }
  }
  if (written) {
    runs.push({ text: written });
  }
  return runs;
}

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
