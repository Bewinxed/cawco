/**
 * What an artifact owes its session, read from its doc: its marks (marks.ts
 * delivers them) and the person's answers (service.ts `sendAnswered` sends
 * them). One rule for the delivery and for what the row keeps of it
 * (schema.ts `artifacts.marksOwed`, `answersOwed`, written with each update:
 * docs.ts `keep`).
 */
import { answersIn } from "@cawco/core/choices";
import { withoutHeld } from "@cawco/core/comments/deliver";
import {
  type Pin,
  pinReady,
  pinSaid,
  pinUnsent,
  unheardEntries,
} from "@cawco/core/comments/model";
import { docMeta, getMeta } from "@cawco/core/doc-meta";
import { artifactToolWords } from "@cawco/core/words/artifact-tools";
import type { Doc } from "yjs";
import type { ArtifactRow, Owed } from "../db/artifacts";
import { metaOf, stateOf } from "./doc-state";
import { sheetOf } from "./served";
import {
  heardFromBuild,
  type OwedError,
  storyErrorsOwed,
} from "./story-errors";

/** A section's problem as a delivery has heard it: the same one again is not news. */
export const errorKey = (error: OwedError): string =>
  error.previewed ??
  `${error.kind}:${error.file}:${error.line}:${error.column}:${error.message}`;

/**
 * The person's marks the session has not heard: each pin ready to go (core
 * `pinReady`, which holds back an apps' tap pin until its words are written;
 * until tsk-59), by number, what the person holds left out (core
 * `withoutHeld`). Ink goes only with its comment: a group no pin stands on
 * is never owed (the owner's pick, 2026-11-11: "Only when you comment on
 * it").
 */
export const pinsOwed = (pins: Iterable<Pin>): Pin[] =>
  [...pins]
    .map(withoutHeld)
    .filter((pin) => pinUnsent(pin) && pinReady(pin))
    .sort((a, b) => a.number - b.number);

/** The build's failure its session has yet to hear: a design's that waits on its first (unbuilt.ts), where no call of its heard it, or one's whose last build stands. */
const unbuiltOwed = (row: ArtifactRow, doc: Doc): OwedError[] => {
  const unbuilt = getMeta(doc, "unbuilt");
  const unbuildable = getMeta(doc, "unbuildable");
  let message: string | undefined;
  if (unbuilt) {
    message =
      unbuilt.why === undefined || unbuilt.heard
        ? undefined
        : artifactToolWords.unbuiltTold(unbuilt.why);
  } else if (unbuildable !== undefined) {
    message = artifactToolWords.unbuildableTold(unbuildable);
  }
  const file = sheetOf(row)?.files[0] ?? "";
  return message === undefined
    ? []
    : [
        {
          column: null,
          file,
          frame: null,
          kind: "page",
          line: null,
          message,
          sheets: [file],
        },
      ];
};
/** The sheet's errors the session has not heard: its stage's, its build's ({@link unbuiltOwed}), and those its stories threw where a Preview shows them (story-errors.ts). */
export const errorsOwed = (row: ArtifactRow, doc: Doc): OwedError[] => {
  if (row.kind !== "component") {
    return [];
  }
  const meta = docMeta(doc);
  const stage = meta.get("stage");
  const already = new Set(meta.get("errorsHeard") ?? []);
  const staged = stage?.errors ?? [];
  return [
    ...[...staged, ...unbuiltOwed(row, doc)].filter(
      (error) =>
        !(already.has(errorKey(error)) || heardFromBuild(error, already))
    ),
    ...storyErrorsOwed(row.id, meta.get("faults"), staged, already),
  ];
};
/** What the person saved from a sheet's inspector, or kept with Tune on a sheet's stage or a served preview, that the session has not heard: one section each. */
export const savesOwed = (row: ArtifactRow, doc: Doc): string[] =>
  row.kind === "component" || row.kind === "preview"
    ? (getMeta(doc, "saves") ?? [])
    : [];

const digestOf = (set: unknown): string =>
  Bun.hash(JSON.stringify(set)).toString(36);

/** A short name for one set of marks owed: its pins as each says itself, its errors, its saves. */
const marksNamedBy = (
  pins: readonly Pin[],
  errors: readonly OwedError[],
  saves: readonly string[]
): string | null =>
  pins.length + errors.length + saves.length === 0
    ? null
    : digestOf([
        pins.map((pin) => [
          pin.id,
          pinSaid(pin),
          unheardEntries(pin).map((entry) => entry.id),
        ]),
        errors.map(errorKey),
        saves,
      ]);

/** The name a row's set has when `errors` alone are owed: what a delivery that a project holds leaves, which no session has. */
export const errorsAloneDigest = (
  errors: readonly OwedError[]
): string | null => marksNamedBy([], errors, []);

/**
 * A short name for the set artifact `row` owes its session, null when it
 * owes nothing: it changes when what is owed does (a new or edited word, a
 * resolve, another error or save), so a set no one took is told apart from
 * one not tried yet.
 */
const marksDigest = (
  row: ArtifactRow,
  doc: Doc,
  pins: Iterable<Pin>
): string | null =>
  marksNamedBy(pinsOwed(pins), errorsOwed(row, doc), savesOwed(row, doc));

/**
 * A short name for the answers of the person's `doc` has not sent (needs.ts
 * `answeredWhole` sends none without one), null when there is none: it
 * changes with an answer, and with what else in the doc decides whether they
 * go (the agent's closes, a question back after its change, a draft, a
 * hand-over, a build, an option's media, a source gone). Whether they are whole, and what other rows say (a page
 * that shows it, a held next version), is read where they are sent.
 */
const answersDigest = (doc: Doc): string | null => {
  const { sentAt } = metaOf(doc);
  const unsent = Object.entries(answersIn(stateOf(doc)))
    .filter(([, entry]) => !sentAt || entry.at > sentAt)
    .map(([key, entry]) => [key, entry.at])
    .sort();
  if (unsent.length === 0) {
    return null;
  }
  const meta = docMeta(doc);
  return digestOf([
    unsent,
    meta.get("questionsClosed") ?? null,
    meta.get("questionsBack") ?? null,
    meta.get("draft") === true,
    meta.get("handed") === true,
    meta.has("unbuilt"),
    meta.has("mediaOf"),
    meta.has("sourceGone"),
  ]);
};

/** What artifact `row`'s row keeps of its `doc`, `pins` its pins. */
export const owedBy = (
  row: ArtifactRow,
  doc: Doc,
  pins: Iterable<Pin>
): Owed => ({
  marks: marksDigest(row, doc, pins),
  answers: answersDigest(doc),
});
